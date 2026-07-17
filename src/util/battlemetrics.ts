import { z } from 'zod'

import { AppError } from './error-handler.js'
import { HTTP_STATUS } from './http-status.enum.js'

const BATTLEMETRICS_BASE = 'https://api.battlemetrics.com'
// Fuzzy search headroom: the exact ip:port match almost always ranks first,
// but popular IPs host several servers, so we ask for a wide page.
const SEARCH_PAGE_SIZE = 25

/* ===========================================================
 * Public API
 * =========================================================== */

export interface LiveServerMod {
  modId: string
  name: string
  version?: string
}

export interface LiveServerInfo {
  battlemetricsId: string
  name: string
  ip: string
  port: number
  status: string
  players: number
  maxPlayers: number
  scenarioName: string | null
  mods: LiveServerMod[]
}

/** Lightweight row for name-search results — enough to pick a server from. */
export interface LiveServerSummary {
  battlemetricsId: string
  name: string
  ip: string
  port: number
  status: string
  players: number
  maxPlayers: number
  scenarioName: string | null
  modCount: number
}

/**
 * Find a live Arma Reforger server by its public ip:port via the
 * BattleMetrics search API.
 *
 * Why BattleMetrics and not a direct A2S/UDP query: Reforger's A2S query
 * port is a separately-configured port that most hosts don't expose, so
 * querying the game port directly times out for nearly every server.
 * BattleMetrics already indexes every public Reforger server (including
 * the full mod list) and serves it over plain HTTP.
 */
export async function findReforgerServer(
  ip: string,
  port: number,
): Promise<LiveServerInfo> {
  const servers = await searchBattlemetrics(`${ip}:${port}`)
  // The search is fuzzy — insist on the exact ip:port pair. Players copy the
  // game port from the in-game browser, but accept the query port too in
  // case that's what they have.
  const match =
    servers.find((s) => s.attributes.ip === ip && s.attributes.port === port) ??
    servers.find(
      (s) => s.attributes.ip === ip && s.attributes.portQuery === port,
    )

  if (!match) {
    const otherPorts = [
      ...new Set(
        servers
          .filter((s) => s.attributes.ip === ip)
          .map((s) => s.attributes.port),
      ),
    ]
    const hint =
      otherPorts.length > 0
        ? ` Found Reforger servers at that IP on port${otherPorts.length === 1 ? '' : 's'} ${otherPorts.join(', ')} — did you mean one of those?`
        : ''
    throw new AppError(
      `No Reforger server found at ${ip}:${port}.${hint}`,
      HTTP_STATUS.NOT_FOUND,
    )
  }

  return normalizeServer(match)
}

/**
 * Fuzzy-search live Arma Reforger servers by name via BattleMetrics.
 * Returns lightweight summaries in BattleMetrics' own relevance order —
 * the caller looks the chosen server up by ip:port for full details.
 */
export async function searchReforgerServers(
  query: string,
): Promise<LiveServerSummary[]> {
  const servers = await searchBattlemetrics(query)
  return servers.map((server) => {
    const full = normalizeServer(server)
    const { mods, ...summary } = full
    return { ...summary, modCount: mods.length }
  })
}

/* ===========================================================
 * Internals
 * =========================================================== */

async function searchBattlemetrics(search: string): Promise<RawServer[]> {
  const url =
    `${BATTLEMETRICS_BASE}/servers` +
    `?filter[game]=reforger` +
    `&filter[search]=${encodeURIComponent(search)}` +
    `&page[size]=${SEARCH_PAGE_SIZE}`

  let res: Response
  try {
    res = await fetch(url, { headers: { accept: 'application/json' } })
  } catch (err) {
    throw new AppError(
      "Couldn't reach BattleMetrics. Try again in a minute.",
      HTTP_STATUS.BAD_GATEWAY,
      err,
    )
  }

  if (res.status === 429) {
    throw new AppError(
      'BattleMetrics is rate-limiting lookups right now. Try again in a minute.',
      HTTP_STATUS.TOO_MANY_REQUESTS,
    )
  }
  if (!res.ok) {
    throw new AppError(
      `BattleMetrics returned ${res.status}.`,
      HTTP_STATUS.BAD_GATEWAY,
    )
  }

  let body: unknown
  try {
    body = await res.json()
  } catch (err) {
    throw new AppError(
      'BattleMetrics returned an unreadable response.',
      HTTP_STATUS.BAD_GATEWAY,
      err,
    )
  }

  const parsed = SearchResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new AppError(
      'BattleMetrics returned an unexpected payload shape.',
      HTTP_STATUS.BAD_GATEWAY,
      parsed.error,
    )
  }

  return parsed.data.data
}

const ModSchema = z
  .object({
    modId: z.string().nullish(),
    name: z.string().nullish(),
    version: z.string().nullish(),
  })
  .passthrough()

const ServerSchema = z
  .object({
    id: z.string(),
    attributes: z
      .object({
        name: z.string(),
        ip: z.string(),
        port: z.number(),
        portQuery: z.number().nullish(),
        status: z.string().nullish(),
        players: z.number().nullish(),
        maxPlayers: z.number().nullish(),
        details: z
          .object({
            reforger: z
              .object({
                scenarioName: z.string().nullish(),
                mods: z.array(ModSchema).nullish(),
              })
              .passthrough()
              .nullish(),
          })
          .passthrough()
          .nullish(),
      })
      .passthrough(),
  })
  .passthrough()

const SearchResponseSchema = z
  .object({ data: z.array(ServerSchema) })
  .passthrough()

type RawServer = z.infer<typeof ServerSchema>

function normalizeServer(server: RawServer): LiveServerInfo {
  const attr = server.attributes
  const reforger = attr.details?.reforger

  const mods: LiveServerMod[] = []
  for (const raw of reforger?.mods ?? []) {
    // Reforger mod IDs are 16-char hex; drop anything that doesn't look
    // like one rather than importing junk into a config.
    const modId = raw.modId?.trim().toUpperCase() ?? ''
    if (!/^[0-9A-F]{16}$/.test(modId)) continue
    const version = raw.version?.trim()
    mods.push({
      modId,
      name: raw.name?.trim() || modId,
      ...(version ? { version } : {}),
    })
  }

  return {
    battlemetricsId: server.id,
    name: attr.name,
    ip: attr.ip,
    port: attr.port,
    status: attr.status ?? 'unknown',
    players: attr.players ?? 0,
    maxPlayers: attr.maxPlayers ?? 0,
    scenarioName: reforger?.scenarioName?.trim() || null,
    mods,
  }
}
