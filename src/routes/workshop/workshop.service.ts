import type { User } from '../../../generated/prisma/client.js'
import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import {
  extractModId,
  fetchModFromWorkshop,
  searchWorkshop,
  type NormalizedMod,
  type SearchHit,
} from '../../util/workshop-scraper.js'

const SUCCESS_TTL_MS = 60 * 60 * 1000 // 1 hour
const FAILURE_TTL_MS = 5 * 60 * 1000 // 5 minutes
const SEARCH_TTL_MS = 5 * 60 * 1000 // 5 minutes — rankings can shift
const SEARCH_MAX_RESULTS = 10
// How many of Bohemia's search rows we enrich with download counts before
// re-sorting and slicing. Bohemia returns 16 per page; 20 gives headroom for
// ranking shifts post-enrichment without bombing them with too many fetches.
const SEARCH_ENRICH_LIMIT = 20

interface FailurePayload {
  __error: true
  message: string
}

export async function lookupMod(
  _user: User,
  modIdOrUrl: string,
): Promise<NormalizedMod> {
  const modId = extractModId(modIdOrUrl)
  if (!modId) {
    throw new AppError(
      "That doesn't look like a workshop mod ID. Expected a 16-character hex string or a workshop URL.",
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  // Access is gated at the route (requireFullAccess); there's no per-day
  // lookup cap anymore — trial and subscribed users get unlimited lookups.
  return resolveMod(modId)
}

/**
 * The cache-aware resolution path, factored out of lookupMod() so the
 * quota increment only fires on a successful return. Throws on any
 * upstream/cache failure.
 *
 * Exported for the live-server scenario resolver, which fetches a
 * server's mods on a cache miss to find the scenario's real gameId.
 */
export async function resolveMod(modId: string): Promise<NormalizedMod> {
  const cached = await prisma.workshopModCache.findUnique({ where: { modId } })

  if (cached) {
    const age = Date.now() - cached.fetchedAt.getTime()
    const ttl = cached.upstreamOk ? SUCCESS_TTL_MS : FAILURE_TTL_MS
    if (age < ttl) {
      if (cached.upstreamOk) {
        console.log(
          JSON.stringify({
            scope: 'workshop',
            event: 'cache.hit',
            modId,
            ageSec: Math.round(age / 1000),
          }),
        )
        // Defensively backfill fields added since the cache row was written
        // (e.g. downloadCount). Cheaper than invalidating the whole cache.
        const raw = cached.payload as Partial<NormalizedMod>
        return {
          ...(raw as NormalizedMod),
          downloadCount: raw.downloadCount ?? 0,
          subscriberCount: raw.subscriberCount ?? 0,
        }
      }
      // Recent failure — fail fast without re-hitting upstream.
      const failure = cached.payload as unknown as FailurePayload
      throw new AppError(
        failure.message ?? 'Workshop lookup failed recently. Try again later.',
        HTTP_STATUS.BAD_GATEWAY,
      )
    }
  }

  return fetchAndCacheMod(modId)
}

/**
 * Fetch a mod from the workshop and upsert the cache row, bypassing any
 * cached payload. Exported for callers that need fields added to the
 * scraper after a row was cached (e.g. the live-server dependency sweep).
 */
export async function fetchAndCacheMod(modId: string): Promise<NormalizedMod> {
  try {
    const mod = await fetchModFromWorkshop(modId)
    await prisma.workshopModCache.upsert({
      where: { modId },
      create: { modId, payload: mod as never, upstreamOk: true },
      update: {
        payload: mod as never,
        upstreamOk: true,
        fetchedAt: new Date(),
      },
    })
    console.log(
      JSON.stringify({
        scope: 'workshop',
        event: 'cache.miss',
        modId,
        name: mod.name,
      }),
    )
    return mod
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unknown workshop error.'
    // Cache the failure briefly so we don't hammer Bohemia on a busted ID.
    await prisma.workshopModCache.upsert({
      where: { modId },
      create: {
        modId,
        payload: { __error: true, message } as never,
        upstreamOk: false,
      },
      update: {
        payload: { __error: true, message } as never,
        upstreamOk: false,
        fetchedAt: new Date(),
      },
    })
    throw err
  }
}

export async function searchMods(query: string): Promise<SearchHit[]> {
  const normalized = query.trim().toLowerCase()
  if (normalized.length < 2) {
    throw new AppError(
      'Search query must be at least 2 characters.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  const cached = await prisma.workshopSearchCache.findUnique({
    where: { query: normalized },
  })
  if (cached) {
    const age = Date.now() - cached.fetchedAt.getTime()
    if (age < SEARCH_TTL_MS) {
      console.log(
        JSON.stringify({
          scope: 'workshop',
          event: 'search.cache.hit',
          query: normalized,
          ageSec: Math.round(age / 1000),
        }),
      )
      return cached.payload as unknown as SearchHit[]
    }
  }

  const all = await searchWorkshop(query)
  // Bohemia doesn't expose a downloads sort in their search API — search
  // rows only carry subscriberCount. To rank by downloads we enrich the top
  // N hits with their detail page (which is cached for 1h in the per-mod
  // cache), resort, then slice to the final limit. Cold path costs N extra
  // fetches; warm path is nearly free.
  const candidates = all.slice(0, SEARCH_ENRICH_LIMIT)
  const enriched = await Promise.all(
    candidates.map(async (hit) => {
      try {
        // Use the cache-aware resolver directly (NOT lookupMod) so search
        // enrichment doesn't pump the per-user daily quota — search is
        // already Pro-gated at the route, and Pro is unlimited anyway, but
        // this also keeps the function pure (no User threading needed).
        const mod = await resolveMod(hit.id)
        return {
          ...hit,
          // Take canonical values from the detail when available.
          name: mod.name || hit.name,
          summary: mod.summary || hit.summary,
          authorName: mod.author.name || hit.authorName,
          latestVersion: mod.latestVersion || hit.latestVersion,
          subscriberCount: mod.subscriberCount || hit.subscriberCount || 0,
          downloadCount: mod.downloadCount ?? 0,
          rating: mod.rating || hit.rating || 0,
          thumbnailUrl: mod.thumbnailUrl ?? hit.thumbnailUrl,
        }
      } catch (err) {
        // If enrichment fails for one row, keep the bare row with no
        // download count — sorting falls back to 0 for it.
        console.warn(
          JSON.stringify({
            scope: 'workshop',
            event: 'search.enrich.failed',
            modId: hit.id,
            error: err instanceof Error ? err.message : String(err),
          }),
        )
        return { ...hit, downloadCount: hit.downloadCount ?? 0 }
      }
    }),
  )
  const sorted = enriched
    .slice()
    .sort((a, b) => (b.downloadCount ?? 0) - (a.downloadCount ?? 0))
  const hits = sorted.slice(0, SEARCH_MAX_RESULTS)
  await prisma.workshopSearchCache.upsert({
    where: { query: normalized },
    create: { query: normalized, payload: hits as never },
    update: { payload: hits as never, fetchedAt: new Date() },
  })
  console.log(
    JSON.stringify({
      scope: 'workshop',
      event: 'search.cache.miss',
      query: normalized,
      hits: hits.length,
      enriched: enriched.length,
      totalUpstream: all.length,
    }),
  )
  return hits
}
