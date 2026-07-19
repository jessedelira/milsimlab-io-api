import { z } from 'zod'

import { AppError } from './error-handler.js'
import { HTTP_STATUS } from './http-status.enum.js'

const WORKSHOP_BASE = 'https://reforger.armaplatform.com/workshop'

/* ===========================================================
 * Public API
 * =========================================================== */

export interface NormalizedMod {
  id: string
  name: string
  summary: string
  description: string
  author: { id: string; name: string }
  latestVersion: string
  gameVersion: string | null
  sizeBytes: number
  subscriberCount: number
  downloadCount: number
  rating: number
  ratingCount: number
  tags: string[]
  license: string | null
  thumbnailUrl: string | null
  screenshotUrls: string[]
  scenarios: Array<{
    name: string
    gameId: string
    gameMode: string | null
    authorName: string | null
    playerCount: number | null
  }>
  /**
   * Other workshop mods this mod depends on (Bohemia serves the flattened
   * list). Reforger auto-downloads these when the mod itself is declared
   * in a serverconfig.
   */
  dependencies: Array<{ id: string; name: string }>
}

export interface SearchHit {
  id: string
  name: string
  summary: string
  authorName: string
  latestVersion: string
  subscriberCount: number
  downloadCount: number
  rating: number
  thumbnailUrl: string | null
}

/**
 * Pull a mod ID out of either a bare ID or a workshop URL.
 * Returns null if no plausible ID is present.
 */
export function extractModId(input: string): string | null {
  const m = input.trim().match(/[0-9A-F]{16}/i)
  return m ? m[0].toUpperCase() : null
}

/**
 * Search the workshop by free-text query, sorted by subscriber count (descending)
 * so popular/canonical mods surface above niche modpack derivatives.
 *
 * Bohemia handles the sort upstream via the `sort=subscribers` query param.
 */
export async function searchWorkshop(query: string): Promise<SearchHit[]> {
  const url = `${WORKSHOP_BASE}?search=${encodeURIComponent(query)}&sort=subscribers`
  const res = await fetch(url, {
    headers: {
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      accept: 'text/html',
    },
  })
  if (!res.ok) {
    throw new AppError(
      `Workshop returned ${res.status}.`,
      HTTP_STATUS.BAD_GATEWAY,
    )
  }
  const html = await res.text()
  const blob = extractNextDataBlob(html)
  return parseSearchData(blob)
}

/**
 * Fetch + parse a single mod from the Reforger workshop.
 *
 * No public API exists. The site is a Next.js app that embeds the entire
 * payload inside a <script id="__NEXT_DATA__"> tag — we parse that.
 */
export async function fetchModFromWorkshop(
  modId: string,
): Promise<NormalizedMod> {
  const url = `${WORKSHOP_BASE}/${modId}`
  const res = await fetch(url, {
    headers: {
      // Wiki blocks default Node UA; pre-emptively spoof a browser.
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      accept: 'text/html',
    },
  })

  if (!res.ok) {
    throw new AppError(
      `Workshop returned ${res.status}.`,
      HTTP_STATUS.BAD_GATEWAY,
    )
  }

  const html = await res.text()
  const blob = extractNextDataBlob(html)
  return parseNextData(blob, modId)
}

/* ===========================================================
 * Internals
 * =========================================================== */

function extractNextDataBlob(html: string): unknown {
  const match = html.match(
    /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/,
  )
  if (!match) {
    throw new AppError(
      'Workshop payload not found in the page (no __NEXT_DATA__).',
      HTTP_STATUS.BAD_GATEWAY,
    )
  }
  try {
    return JSON.parse(match[1] ?? '')
  } catch {
    throw new AppError(
      'Workshop payload was not valid JSON.',
      HTTP_STATUS.BAD_GATEWAY,
    )
  }
}

// Narrow zod schema — picks ONLY the fields we render. If Bohemia restructures,
// schema.parse() throws and we surface a friendly error pointing at the canary.
const PreviewSchema = z.object({ url: z.string() }).passthrough()

const AssetSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    summary: z.string().nullish(),
    description: z.string().nullish(),
    author: z
      .object({ id: z.union([z.string(), z.number()]), username: z.string() })
      .nullish(),
    currentVersionNumber: z.string().nullish(),
    currentVersionSize: z.number().nullish(),
    gameVersion: z.string().nullish(),
    averageRating: z.number().nullish(),
    ratingCount: z.number().nullish(),
    subscriberCount: z.number().nullish(),
    license: z.string().nullish(),
    tags: z.array(z.object({ name: z.string() }).passthrough()).nullish(),
    previews: z.array(PreviewSchema).nullish(),
    screenshots: z.array(PreviewSchema).nullish(),
    scenarios: z
      .array(
        z
          .object({
            name: z.string(),
            gameId: z.string(),
            gameMode: z.string().nullish(),
            authorName: z.string().nullish(),
            playerCount: z.number().nullish(),
          })
          .passthrough(),
      )
      .nullish(),
    dependencies: z
      .array(
        z
          .object({
            asset: z
              .object({ id: z.string(), name: z.string().nullish() })
              .passthrough()
              .nullish(),
          })
          .passthrough(),
      )
      .nullish(),
  })
  .passthrough()

const NextDataSchema = z.object({
  props: z.object({
    pageProps: z.object({
      asset: AssetSchema,
      // Downloads live at pageProps level (not on the asset). Optional in case
      // Bohemia ever changes the shape — we fall back to 0.
      getAssetDownloadTotal: z.object({ total: z.number() }).nullish(),
    }),
  }),
})

function parseNextData(blob: unknown, modId: string): NormalizedMod {
  const parsed = NextDataSchema.safeParse(blob)
  if (!parsed.success) {
    console.error(
      '[workshop-scraper] payload shape mismatch',
      parsed.error.flatten(),
    )
    throw new AppError(
      'Workshop payload changed shape. Please report.',
      HTTP_STATUS.BAD_GATEWAY,
    )
  }
  const pp = parsed.data.props.pageProps
  const asset = pp.asset
  const downloadCount = pp.getAssetDownloadTotal?.total ?? 0
  if (asset.id.toUpperCase() !== modId.toUpperCase()) {
    // Defensive: the page rendered a different mod (e.g., redirect we didn't expect).
    throw new AppError(
      `Workshop returned a different mod (${asset.id}).`,
      HTTP_STATUS.BAD_GATEWAY,
    )
  }
  return {
    id: asset.id,
    name: asset.name,
    summary: asset.summary ?? '',
    description: asset.description ?? '',
    author: {
      id: asset.author ? String(asset.author.id) : '',
      name: asset.author?.username ?? '',
    },
    latestVersion: asset.currentVersionNumber ?? '',
    gameVersion: asset.gameVersion ?? null,
    sizeBytes: asset.currentVersionSize ?? 0,
    subscriberCount: asset.subscriberCount ?? 0,
    downloadCount,
    rating: asset.averageRating ?? 0,
    ratingCount: asset.ratingCount ?? 0,
    tags: (asset.tags ?? []).map((t) => t.name),
    license: asset.license ?? null,
    thumbnailUrl:
      asset.previews?.[0]?.url ?? asset.screenshots?.[0]?.url ?? null,
    screenshotUrls: (asset.screenshots ?? []).map((s) => s.url),
    scenarios: (asset.scenarios ?? []).map((s) => ({
      name: s.name,
      gameId: s.gameId,
      gameMode: s.gameMode ?? null,
      authorName: s.authorName ?? null,
      playerCount: s.playerCount ?? null,
    })),
    dependencies: (asset.dependencies ?? []).flatMap((d) =>
      d.asset?.id
        ? [{ id: d.asset.id.toUpperCase(), name: d.asset.name ?? '' }]
        : [],
    ),
  }
}

/* ===========================================================
 * Search parsing
 * =========================================================== */

const SearchRowSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    summary: z.string().nullish(),
    author: z.object({ username: z.string() }).passthrough().nullish(),
    currentVersionNumber: z.string().nullish(),
    averageRating: z.number().nullish(),
    subscriberCount: z.number().nullish(),
    previews: z.array(z.object({ url: z.string() }).passthrough()).nullish(),
  })
  .passthrough()

const SearchDataSchema = z.object({
  props: z.object({
    pageProps: z.object({
      assets: z.object({ rows: z.array(SearchRowSchema) }),
    }),
  }),
})

function parseSearchData(blob: unknown): SearchHit[] {
  const parsed = SearchDataSchema.safeParse(blob)
  if (!parsed.success) {
    console.error(
      '[workshop-scraper] search payload shape mismatch',
      parsed.error.flatten(),
    )
    throw new AppError(
      'Workshop search payload changed shape. Please report.',
      HTTP_STATUS.BAD_GATEWAY,
    )
  }
  return parsed.data.props.pageProps.assets.rows.map((row) => ({
    id: row.id,
    name: row.name,
    summary: row.summary ?? '',
    authorName: row.author?.username ?? '',
    latestVersion: row.currentVersionNumber ?? '',
    rating: row.averageRating ?? 0,
    subscriberCount: row.subscriberCount ?? 0,
    // Search rows do NOT include download count — service layer enriches.
    downloadCount: 0,
    thumbnailUrl: row.previews?.[0]?.url ?? null,
  }))
}
