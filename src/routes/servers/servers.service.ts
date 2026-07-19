import { prisma } from '../../db/prisma.js'
import {
  findReforgerServer,
  type LiveServerInfo,
  type LiveServerMod,
  type LiveServerSummary,
  searchReforgerServers,
} from '../../util/battlemetrics.js'
import { fetchAndCacheMod, resolveMod } from '../workshop/workshop.service.js'
import {
  VANILLA_SCENARIO_LOC_KEYS,
  VANILLA_SCENARIOS,
} from './vanilla-scenarios.js'

// BattleMetrics rate-limits unauthenticated clients aggressively, and live
// server state barely moves minute-to-minute, so successful lookups are held
// in memory briefly. No DB table needed — losing the cache on restart is fine.
const LOOKUP_TTL_MS = 5 * 60 * 1000 // 5 minutes
const LOOKUP_CACHE_MAX = 500

export interface ServerLookupResult extends LiveServerInfo {
  /**
   * The real `game.scenarioId` for a serverconfig, resolved from
   * BattleMetrics' human-readable scenarioName via the vanilla scenario
   * list or the workshop mod cache. Null when we couldn't match it — the
   * client should fall back to showing scenarioName and letting the user
   * pick in the editor.
   */
  scenarioId: string | null
  /**
   * Mods excluded from `mods` because another mod in the list depends on
   * them — Reforger downloads these automatically, so a serverconfig only
   * needs the parents. Returned so the UI can disclose what was trimmed.
   */
  dependencyMods: LiveServerMod[]
  /**
   * False when the dependency sweep couldn't inspect every mod (workshop
   * fetch failures or the time budget ran out) — some entries in `mods`
   * may actually be auto-downloaded children we couldn't verify.
   */
  dependenciesResolved: boolean
}

const lookupCache = new Map<string, { at: number; value: ServerLookupResult }>()

export async function lookupServer(
  ip: string,
  port: number,
): Promise<ServerLookupResult> {
  const key = `${ip}:${port}`
  const cached = lookupCache.get(key)
  if (cached && Date.now() - cached.at < LOOKUP_TTL_MS) {
    console.log(
      JSON.stringify({
        scope: 'servers',
        event: 'lookup.cache.hit',
        target: key,
        ageSec: Math.round((Date.now() - cached.at) / 1000),
      }),
    )
    return cached.value
  }

  const server = await findReforgerServer(ip, port)
  // Classify first: the sweep warms the workshop cache for the mods, which
  // the scenario resolver then reads instead of fetching again.
  const { parents, dependencies, resolved } = await classifyMods(server.mods)
  const { scenarioId, displayName } = await resolveScenario(
    server.scenarioName,
    server.mods,
  )
  const result: ServerLookupResult = {
    ...server,
    mods: parents,
    dependencyMods: dependencies,
    dependenciesResolved: resolved,
    scenarioId,
    scenarioName: displayName ?? server.scenarioName,
  }

  if (lookupCache.size >= LOOKUP_CACHE_MAX) {
    // Simple pressure valve; a real LRU is overkill at this traffic level.
    lookupCache.clear()
  }
  // An unresolved sweep is retryable — the workshop rows it DID fetch are
  // persisted, so a retry finishes the job. Don't pin the partial result
  // for 5 minutes.
  if (resolved) {
    lookupCache.set(key, { at: Date.now(), value: result })
  }

  console.log(
    JSON.stringify({
      scope: 'servers',
      event: 'lookup.cache.miss',
      target: key,
      name: server.name,
      mods: server.mods.length,
      parentMods: parents.length,
      dependencyMods: dependencies.length,
      dependenciesResolved: resolved,
      scenarioName: server.scenarioName,
      scenarioResolved: scenarioId !== null,
    }),
  )
  return result
}

const searchCache = new Map<
  string,
  { at: number; value: LiveServerSummary[] }
>()

export async function searchServers(
  query: string,
): Promise<LiveServerSummary[]> {
  const key = query.trim().toLowerCase()
  const cached = searchCache.get(key)
  if (cached && Date.now() - cached.at < LOOKUP_TTL_MS) {
    return cached.value
  }

  const servers = await searchReforgerServers(query.trim())

  if (searchCache.size >= LOOKUP_CACHE_MAX) {
    searchCache.clear()
  }
  searchCache.set(key, { at: Date.now(), value: servers })

  console.log(
    JSON.stringify({
      scope: 'servers',
      event: 'search',
      query: key,
      results: servers.length,
    }),
  )
  return servers
}

/* ===========================================================
 * Parent/dependency classification
 *
 * BattleMetrics reports every mod a server has LOADED — parents and the
 * dependencies they pulled in. A serverconfig only needs the parents;
 * Reforger auto-downloads the rest. We rebuild the dependency graph from
 * the workshop (each mod page lists its flattened dependencies) and keep
 * only mods that no other listed mod depends on.
 * =========================================================== */

// The sweep may need one workshop fetch per uncached mod. Bounded
// concurrency keeps us polite to Bohemia; the deadline and fetch cap keep
// the lookup request from hanging on huge lists. Anything unfetched just
// stays classified as a parent (the safe direction) with resolved=false.
const DEP_FETCH_CONCURRENCY = 6
const DEP_SWEEP_DEADLINE_MS = 25_000
const DEP_SWEEP_MAX_FETCHES = 200

interface ModClassification {
  parents: LiveServerMod[]
  dependencies: LiveServerMod[]
  resolved: boolean
}

async function classifyMods(mods: LiveServerMod[]): Promise<ModClassification> {
  if (mods.length < 2) {
    return { parents: mods, dependencies: [], resolved: true }
  }
  const startedAt = Date.now()
  const ids = mods.map((m) => m.modId)

  const rows = await prisma.workshopModCache.findMany({
    where: { modId: { in: ids } },
  })
  const rowById = new Map(rows.map((row) => [row.modId, row]))

  // Direct dependency edges per mod. A missing entry means "unknown".
  const depsById = new Map<string, string[]>()
  const toFetch: string[] = []
  let resolved = true

  for (const id of ids) {
    const row = rowById.get(id)
    if (!row) {
      toFetch.push(id)
      continue
    }
    if (!row.upstreamOk) {
      // Recent workshop failure — don't hammer it again; its edges stay
      // unknown, which can only under-trim, never over-trim.
      resolved = false
      continue
    }
    const payload = row.payload as {
      dependencies?: Array<{ id?: string | null }>
    } | null
    if (Array.isArray(payload?.dependencies)) {
      depsById.set(
        id,
        payload.dependencies.flatMap((d) =>
          d?.id ? [d.id.toUpperCase()] : [],
        ),
      )
    } else {
      // Cached before the scraper learned about dependencies — refresh.
      toFetch.push(id)
    }
  }

  let fetched = 0
  const queue = [...toFetch]
  const worker = async () => {
    for (;;) {
      const id = queue.shift()
      if (id === undefined) return
      if (
        fetched >= DEP_SWEEP_MAX_FETCHES ||
        Date.now() - startedAt > DEP_SWEEP_DEADLINE_MS
      ) {
        resolved = false
        return
      }
      fetched++
      try {
        const mod = await fetchAndCacheMod(id)
        depsById.set(
          id,
          mod.dependencies.map((d) => d.id),
        )
      } catch {
        resolved = false
      }
    }
  }
  await Promise.all(
    Array.from({ length: DEP_FETCH_CONCURRENCY }, () => worker()),
  )

  // Keep mods nothing else in the list depends on. The reachability pass
  // is a safety net: if a dependency cycle (or bad data) leaves some mods
  // referenced only by each other, keep them too rather than dropping a
  // mod nothing in the config would pull in.
  const inList = new Set(ids)
  const edges = new Map<string, string[]>()
  for (const [id, deps] of depsById) {
    edges.set(
      id,
      deps.filter((d) => inList.has(d) && d !== id),
    )
  }
  const referenced = new Set<string>()
  for (const deps of edges.values()) for (const d of deps) referenced.add(d)
  const kept = new Set(ids.filter((id) => !referenced.has(id)))

  for (;;) {
    const reachable = new Set(kept)
    const stack = [...kept]
    while (stack.length > 0) {
      const id = stack.pop() as string
      for (const dep of edges.get(id) ?? []) {
        if (!reachable.has(dep)) {
          reachable.add(dep)
          stack.push(dep)
        }
      }
    }
    const orphans = ids.filter((id) => !reachable.has(id))
    if (orphans.length === 0) break
    for (const id of orphans) kept.add(id)
  }

  return {
    parents: mods.filter((m) => kept.has(m.modId)),
    dependencies: mods.filter((m) => !kept.has(m.modId)),
    resolved,
  }
}

interface ResolvedScenario {
  scenarioId: string | null
  /**
   * Friendly name to show instead of the raw upstream value — set when the
   * server reported a Bohemia string-table key (e.g.
   * '#AR-Campaign_ScenarioName_Everon') that we mapped to a known scenario.
   */
  displayName: string | null
}

// How many of a server's uncached mods we'll fetch from the workshop while
// hunting for the scenario's gameId. Servers commonly run 100+ mods, so the
// candidates are ranked by name similarity to the scenario first, and the
// hunt stops at the first match.
const SCENARIO_MOD_FETCH_LIMIT = 6

/**
 * BattleMetrics only exposes the scenario's display name, but a serverconfig
 * needs the `{HASH}Missions/....conf` ID. Try to recover it:
 *   1. Bohemia string-table keys (what unmodded servers usually report)
 *   2. vanilla scenario display names
 *   3. scenarios declared by the server's own mods, via the workshop cache
 *   4. on a cache miss, fetch the most promising uncached mods from the
 *      workshop (also warming the cache for future lookups)
 */
async function resolveScenario(
  scenarioName: string | null,
  mods: LiveServerMod[],
): Promise<ResolvedScenario> {
  if (!scenarioName) return { scenarioId: null, displayName: null }
  const wanted = scenarioName.trim().toLowerCase()

  const fromLocKey = VANILLA_SCENARIO_LOC_KEYS[wanted]
  if (fromLocKey) {
    const vanillaName =
      VANILLA_SCENARIOS.find((s) => s.gameId === fromLocKey)?.name ?? null
    return { scenarioId: fromLocKey, displayName: vanillaName }
  }

  const vanilla = VANILLA_SCENARIOS.find((s) => s.name.toLowerCase() === wanted)
  if (vanilla) return { scenarioId: vanilla.gameId, displayName: null }

  if (mods.length === 0) return { scenarioId: null, displayName: null }
  const cachedRows = await prisma.workshopModCache.findMany({
    where: { modId: { in: mods.map((m) => m.modId) } },
  })
  for (const row of cachedRows) {
    if (!row.upstreamOk) continue
    const payload = row.payload as {
      scenarios?: Array<{ name?: string | null; gameId?: string | null }>
    } | null
    const hit = matchScenario(payload?.scenarios, wanted)
    if (hit) return { scenarioId: hit, displayName: null }
  }

  // Nothing cached declares this scenario — fetch the likeliest uncached
  // mods live. Mods with a recent failure row are skipped rather than
  // re-hammered; resolveMod() caches whatever it fetches either way.
  const cachedIds = new Set(cachedRows.map((row) => row.modId))
  const scenarioTokens = new Set(tokenize(wanted))
  const candidates = mods
    .filter((m) => !cachedIds.has(m.modId))
    .map((m) => ({
      modId: m.modId,
      score: overlapScore(m.name, scenarioTokens),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, SCENARIO_MOD_FETCH_LIMIT)

  for (const candidate of candidates) {
    let scenarios: Array<{ name?: string | null; gameId?: string | null }>
    try {
      scenarios = (await resolveMod(candidate.modId)).scenarios
    } catch {
      continue
    }
    const hit = matchScenario(scenarios, wanted)
    if (hit) {
      console.log(
        JSON.stringify({
          scope: 'servers',
          event: 'scenario.resolved.live',
          modId: candidate.modId,
          scenarioName: wanted,
        }),
      )
      return { scenarioId: hit, displayName: null }
    }
  }

  return { scenarioId: null, displayName: null }
}

function matchScenario(
  scenarios:
    | Array<{ name?: string | null; gameId?: string | null }>
    | null
    | undefined,
  wanted: string,
): string | null {
  for (const scenario of scenarios ?? []) {
    if (scenario?.gameId && scenario.name?.trim().toLowerCase() === wanted) {
      return scenario.gameId
    }
  }
  return null
}

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2)
}

/**
 * Fraction of the mod name's tokens that also appear in the scenario name.
 * "Mogadishu" scores 1.0 against "Game Master - Mogadishu", generic content
 * packs score near 0, so the map/scenario mod gets fetched first.
 */
function overlapScore(modName: string, scenarioTokens: Set<string>): number {
  const tokens = tokenize(modName)
  if (tokens.length === 0) return 0
  const matched = tokens.filter((t) => scenarioTokens.has(t)).length
  return matched / tokens.length
}
