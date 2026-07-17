import { prisma } from '../../db/prisma.js'
import {
  findReforgerServer,
  type LiveServerInfo,
  type LiveServerMod,
  type LiveServerSummary,
  searchReforgerServers,
} from '../../util/battlemetrics.js'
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
  const { scenarioId, displayName } = await resolveScenario(
    server.scenarioName,
    server.mods,
  )
  const result: ServerLookupResult = {
    ...server,
    scenarioId,
    scenarioName: displayName ?? server.scenarioName,
  }

  if (lookupCache.size >= LOOKUP_CACHE_MAX) {
    // Simple pressure valve; a real LRU is overkill at this traffic level.
    lookupCache.clear()
  }
  lookupCache.set(key, { at: Date.now(), value: result })

  console.log(
    JSON.stringify({
      scope: 'servers',
      event: 'lookup.cache.miss',
      target: key,
      name: server.name,
      mods: server.mods.length,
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

interface ResolvedScenario {
  scenarioId: string | null
  /**
   * Friendly name to show instead of the raw upstream value — set when the
   * server reported a Bohemia string-table key (e.g.
   * '#AR-Campaign_ScenarioName_Everon') that we mapped to a known scenario.
   */
  displayName: string | null
}

/**
 * BattleMetrics only exposes the scenario's display name, but a serverconfig
 * needs the `{HASH}Missions/....conf` ID. Try to recover it:
 *   1. Bohemia string-table keys (what unmodded servers usually report)
 *   2. vanilla scenario display names
 *   3. scenarios declared by the server's own mods, via the workshop cache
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
  const cachedMods = await prisma.workshopModCache.findMany({
    where: { modId: { in: mods.map((m) => m.modId) }, upstreamOk: true },
  })
  for (const row of cachedMods) {
    const payload = row.payload as {
      scenarios?: Array<{ name?: string | null; gameId?: string | null }>
    } | null
    for (const scenario of payload?.scenarios ?? []) {
      if (scenario?.gameId && scenario.name?.trim().toLowerCase() === wanted) {
        return { scenarioId: scenario.gameId, displayName: null }
      }
    }
  }
  return { scenarioId: null, displayName: null }
}
