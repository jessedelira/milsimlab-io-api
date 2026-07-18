import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../db/prisma.js', () => ({
  prisma: { workshopModCache: { findMany: vi.fn() } },
}))
vi.mock('../workshop/workshop.service.js', () => ({
  resolveMod: vi.fn(),
  fetchAndCacheMod: vi.fn(),
}))

const { lookupServer, searchServers } = await import('./servers.service.js')
const { prisma } = (await import('../../db/prisma.js')) as unknown as {
  prisma: { workshopModCache: { findMany: ReturnType<typeof vi.fn> } }
}
const { resolveMod, fetchAndCacheMod } =
  (await import('../workshop/workshop.service.js')) as unknown as {
    resolveMod: ReturnType<typeof vi.fn>
    fetchAndCacheMod: ReturnType<typeof vi.fn>
  }

/** Cache row fixture whose payload declares direct dependencies. */
function depRow(modId: string, deps: string[]) {
  return {
    modId,
    upstreamOk: true,
    payload: {
      scenarios: [],
      dependencies: deps.map((id) => ({ id, name: `dep ${id}` })),
    },
  }
}

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

// The service caches successful lookups in module-level memory, so every
// test must query a distinct ip:port to stay isolated. This counter hands
// out a fresh IP per call.
let nextIpOctet = 1
function freshIp(): string {
  return `10.0.0.${nextIpOctet++}`
}

interface FixtureServer {
  id?: string
  ip: string
  port: number
  portQuery?: number
  name?: string
  scenarioName?: string | null
  mods?: Array<Record<string, unknown>>
}

function bmResponse(servers: FixtureServer[]) {
  return {
    ok: true,
    status: 200,
    json: () =>
      Promise.resolve({
        data: servers.map((s, i) => ({
          type: 'server',
          id: s.id ?? `bm_${i}`,
          attributes: {
            name: s.name ?? 'Test Server',
            ip: s.ip,
            port: s.port,
            portQuery: s.portQuery ?? s.port,
            status: 'online',
            players: 10,
            maxPlayers: 64,
            details: {
              reforger: {
                scenarioName: s.scenarioName ?? 'Conflict - Everon',
                mods: s.mods ?? [],
              },
            },
          },
        })),
      }),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  prisma.workshopModCache.findMany.mockResolvedValue([])
  resolveMod.mockResolvedValue({ scenarios: [], dependencies: [] })
  fetchAndCacheMod.mockResolvedValue({ scenarios: [], dependencies: [] })
})

describe('lookupServer — matching', () => {
  it('returns the server whose ip:port matches exactly', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        { ip, port: 2001, name: 'Other' },
        { ip, port: 2002, name: 'Wanted' },
      ]),
    )
    const result = await lookupServer(ip, 2002)
    expect(result.name).toBe('Wanted')
    expect(result.port).toBe(2002)
  })

  it('falls back to matching the query port', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([{ ip, port: 2001, portQuery: 17777, name: 'ByQueryPort' }]),
    )
    const result = await lookupServer(ip, 17777)
    expect(result.name).toBe('ByQueryPort')
  })

  it('404s with a port hint when the IP has servers on other ports', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        { ip, port: 2001 },
        { ip, port: 2005 },
      ]),
    )
    await expect(lookupServer(ip, 9999)).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringContaining('2001, 2005'),
    })
  })

  it('404s plainly when nothing matches', async () => {
    fetchMock.mockResolvedValueOnce(bmResponse([]))
    await expect(lookupServer(freshIp(), 2001)).rejects.toMatchObject({
      statusCode: 404,
    })
  })
})

describe('lookupServer — upstream failures', () => {
  it('maps a BattleMetrics 429 to 429', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 429 })
    await expect(lookupServer(freshIp(), 2001)).rejects.toMatchObject({
      statusCode: 429,
    })
  })

  it('maps other upstream errors to 502', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 })
    await expect(lookupServer(freshIp(), 2001)).rejects.toMatchObject({
      statusCode: 502,
    })
  })

  it('maps a network error to 502', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNRESET'))
    await expect(lookupServer(freshIp(), 2001)).rejects.toMatchObject({
      statusCode: 502,
    })
  })
})

describe('lookupServer — mod normalization', () => {
  it('uppercases IDs, drops junk entries, and omits blank versions', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          mods: [
            { modId: '5abd0cb57f7e9eb1', name: 'RIS Lasers', version: '1.7.0' },
            { modId: '5AAAC70D754245DD', name: 'Admin Tools', version: '' },
            { modId: 'not-a-mod-id', name: 'Junk' },
            { name: 'No ID at all' },
          ],
        },
      ]),
    )
    const result = await lookupServer(ip, 2001)
    expect(result.mods).toEqual([
      { modId: '5ABD0CB57F7E9EB1', name: 'RIS Lasers', version: '1.7.0' },
      { modId: '5AAAC70D754245DD', name: 'Admin Tools' },
    ])
  })
})

describe('lookupServer — scenarioId resolution', () => {
  it('resolves vanilla scenario names without touching the mod cache', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([{ ip, port: 2001, scenarioName: 'Conflict - Everon' }]),
    )
    const result = await lookupServer(ip, 2001)
    expect(result.scenarioId).toBe(
      '{ECC61978EDCC2B5A}Missions/23_Campaign.conf',
    )
    expect(prisma.workshopModCache.findMany).not.toHaveBeenCalled()
  })

  it('resolves Bohemia string-table keys and swaps in the friendly name', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        { ip, port: 2001, scenarioName: '#AR-Editor_Mission_GM_Eden_Name' },
      ]),
    )
    const result = await lookupServer(ip, 2001)
    expect(result.scenarioId).toBe('{59AD59368755F41A}Missions/21_GM_Eden.conf')
    expect(result.scenarioName).toBe('Game Master - Everon')
    expect(prisma.workshopModCache.findMany).not.toHaveBeenCalled()
  })

  it('resolves modded scenario names from the workshop cache', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          scenarioName: 'SH Black Hawk Down',
          mods: [{ modId: '69AD1ECD4F8842A8', name: 'SH-CORE' }],
        },
      ]),
    )
    prisma.workshopModCache.findMany.mockResolvedValueOnce([
      {
        modId: '69AD1ECD4F8842A8',
        upstreamOk: true,
        payload: {
          scenarios: [
            {
              name: 'SH Black Hawk Down',
              gameId: '{AAAA1111BBBB2222}Missions/BHD.conf',
            },
          ],
        },
      },
    ])
    const result = await lookupServer(ip, 2001)
    expect(result.scenarioId).toBe('{AAAA1111BBBB2222}Missions/BHD.conf')
    expect(prisma.workshopModCache.findMany).toHaveBeenCalledWith({
      where: { modId: { in: ['69AD1ECD4F8842A8'] } },
    })
    expect(resolveMod).not.toHaveBeenCalled()
  })

  it('returns null scenarioId when the name matches nothing', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          scenarioName: 'Some Custom Mission',
          mods: [{ modId: '69AD1ECD4F8842A8', name: 'SH-CORE' }],
        },
      ]),
    )
    const result = await lookupServer(ip, 2001)
    expect(result.scenarioId).toBeNull()
    expect(result.scenarioName).toBe('Some Custom Mission')
  })

  it('fetches uncached mods from the workshop on a cache miss', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          scenarioName: 'Game Master - Mogadishu',
          mods: [{ modId: '5F1D02080409E128', name: 'Mogadishu' }],
        },
      ]),
    )
    resolveMod.mockResolvedValueOnce({
      scenarios: [
        {
          name: 'Game Master - Mogadishu',
          gameId: '{7E75C79A9087A4B3}Missions/GameMaster_MOG.conf',
        },
      ],
    })
    const result = await lookupServer(ip, 2001)
    expect(result.scenarioId).toBe(
      '{7E75C79A9087A4B3}Missions/GameMaster_MOG.conf',
    )
    expect(resolveMod).toHaveBeenCalledWith('5F1D02080409E128')
  })

  it('fetches name-similar mods first and stops at the first match', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          scenarioName: 'Game Master - Mogadishu',
          mods: [
            { modId: 'AAAAAAAAAAAAAAA1', name: 'RIS Lasers' },
            { modId: 'AAAAAAAAAAAAAAA2', name: 'Mogadishu' },
            { modId: 'AAAAAAAAAAAAAAA3', name: 'Better Sounds' },
          ],
        },
      ]),
    )
    resolveMod.mockResolvedValueOnce({
      scenarios: [
        {
          name: 'Game Master - Mogadishu',
          gameId: '{7E75C79A9087A4B3}Missions/GameMaster_MOG.conf',
        },
      ],
    })
    const result = await lookupServer(ip, 2001)
    expect(result.scenarioId).toBe(
      '{7E75C79A9087A4B3}Missions/GameMaster_MOG.conf',
    )
    expect(resolveMod).toHaveBeenCalledTimes(1)
    expect(resolveMod).toHaveBeenCalledWith('AAAAAAAAAAAAAAA2')
  })

  it('skips mods already in the cache and survives fetch failures', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          scenarioName: 'Custom Op',
          mods: [
            { modId: 'BBBBBBBBBBBBBBB1', name: 'Cached Already' },
            { modId: 'BBBBBBBBBBBBBBB2', name: 'Broken Mod' },
          ],
        },
      ]),
    )
    // mockResolvedValue (not Once): the dependency sweep and the scenario
    // resolver each query the cache.
    prisma.workshopModCache.findMany.mockResolvedValue([
      depRow('BBBBBBBBBBBBBBB1', []),
    ])
    resolveMod.mockRejectedValueOnce(new Error('workshop down'))
    const result = await lookupServer(ip, 2001)
    expect(result.scenarioId).toBeNull()
    expect(resolveMod).toHaveBeenCalledTimes(1)
    expect(resolveMod).toHaveBeenCalledWith('BBBBBBBBBBBBBBB2')
  })
})

describe('lookupServer — parent/dependency classification', () => {
  it('moves mods other mods depend on out of the declared list', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          mods: [
            { modId: 'AAAAAAAAAAAAAA01', name: 'Big Modpack' },
            { modId: 'AAAAAAAAAAAAAA02', name: 'Pulled-in Core' },
            { modId: 'AAAAAAAAAAAAAA03', name: 'Standalone' },
          ],
        },
      ]),
    )
    prisma.workshopModCache.findMany.mockResolvedValue([
      depRow('AAAAAAAAAAAAAA01', ['AAAAAAAAAAAAAA02']),
      depRow('AAAAAAAAAAAAAA02', []),
      depRow('AAAAAAAAAAAAAA03', []),
    ])
    const result = await lookupServer(ip, 2001)
    expect(result.mods.map((m) => m.name)).toEqual([
      'Big Modpack',
      'Standalone',
    ])
    expect(result.dependencyMods.map((m) => m.name)).toEqual(['Pulled-in Core'])
    expect(result.dependenciesResolved).toBe(true)
    expect(fetchAndCacheMod).not.toHaveBeenCalled()
  })

  it('handles flattened transitive dependency lists', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          mods: [
            { modId: 'BBBBBBBBBBBBBB01', name: 'Scenario' },
            { modId: 'BBBBBBBBBBBBBB02', name: 'Framework' },
            { modId: 'BBBBBBBBBBBBBB03', name: 'Terrain' },
          ],
        },
      ]),
    )
    prisma.workshopModCache.findMany.mockResolvedValue([
      depRow('BBBBBBBBBBBBBB01', ['BBBBBBBBBBBBBB02', 'BBBBBBBBBBBBBB03']),
      depRow('BBBBBBBBBBBBBB02', ['BBBBBBBBBBBBBB03']),
      depRow('BBBBBBBBBBBBBB03', []),
    ])
    const result = await lookupServer(ip, 2001)
    expect(result.mods.map((m) => m.name)).toEqual(['Scenario'])
    expect(result.dependencyMods.map((m) => m.name)).toEqual([
      'Framework',
      'Terrain',
    ])
  })

  it('fetches uncached mods from the workshop to build the graph', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          mods: [
            { modId: 'CCCCCCCCCCCCCC01', name: 'Parent' },
            { modId: 'CCCCCCCCCCCCCC02', name: 'Child' },
          ],
        },
      ]),
    )
    fetchAndCacheMod.mockImplementation((id: string) =>
      Promise.resolve({
        scenarios: [],
        dependencies:
          id === 'CCCCCCCCCCCCCC01'
            ? [{ id: 'CCCCCCCCCCCCCC02', name: 'Child' }]
            : [],
      }),
    )
    const result = await lookupServer(ip, 2001)
    expect(fetchAndCacheMod).toHaveBeenCalledWith('CCCCCCCCCCCCCC01')
    expect(fetchAndCacheMod).toHaveBeenCalledWith('CCCCCCCCCCCCCC02')
    expect(result.mods.map((m) => m.name)).toEqual(['Parent'])
    expect(result.dependencyMods.map((m) => m.name)).toEqual(['Child'])
    expect(result.dependenciesResolved).toBe(true)
  })

  it('refreshes cache rows that predate dependency scraping', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          mods: [
            { modId: 'DDDDDDDDDDDDDD01', name: 'Legacy Cached' },
            { modId: 'DDDDDDDDDDDDDD02', name: 'Other' },
          ],
        },
      ]),
    )
    prisma.workshopModCache.findMany.mockResolvedValue([
      // Old payload shape: no dependencies key at all.
      {
        modId: 'DDDDDDDDDDDDDD01',
        upstreamOk: true,
        payload: { scenarios: [] },
      },
      depRow('DDDDDDDDDDDDDD02', []),
    ])
    const result = await lookupServer(ip, 2001)
    expect(fetchAndCacheMod).toHaveBeenCalledWith('DDDDDDDDDDDDDD01')
    expect(fetchAndCacheMod).not.toHaveBeenCalledWith('DDDDDDDDDDDDDD02')
    expect(result.dependenciesResolved).toBe(true)
  })

  it('keeps unverifiable mods as parents and reports an unresolved sweep', async () => {
    const ip = freshIp()
    const server = {
      ip,
      port: 2001,
      mods: [
        { modId: 'EEEEEEEEEEEEEE01', name: 'Fetch Fails' },
        { modId: 'EEEEEEEEEEEEEE02', name: 'Fetch Works' },
      ],
    }
    fetchMock.mockResolvedValue(bmResponse([server]))
    fetchAndCacheMod.mockImplementation((id: string) =>
      id === 'EEEEEEEEEEEEEE01'
        ? Promise.reject(new Error('workshop down'))
        : Promise.resolve({ scenarios: [], dependencies: [] }),
    )
    const result = await lookupServer(ip, 2001)
    expect(result.mods).toHaveLength(2)
    expect(result.dependencyMods).toEqual([])
    expect(result.dependenciesResolved).toBe(false)

    // An unresolved sweep must not be pinned in the lookup cache — the
    // retry should hit BattleMetrics again and re-run the sweep.
    await lookupServer(ip, 2001)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps both sides of a dependency cycle', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip,
          port: 2001,
          mods: [
            { modId: 'FFFFFFFFFFFFFF01', name: 'Cycle A' },
            { modId: 'FFFFFFFFFFFFFF02', name: 'Cycle B' },
          ],
        },
      ]),
    )
    prisma.workshopModCache.findMany.mockResolvedValue([
      depRow('FFFFFFFFFFFFFF01', ['FFFFFFFFFFFFFF02']),
      depRow('FFFFFFFFFFFFFF02', ['FFFFFFFFFFFFFF01']),
    ])
    const result = await lookupServer(ip, 2001)
    expect(result.mods).toHaveLength(2)
    expect(result.dependencyMods).toEqual([])
  })
})

describe('searchServers', () => {
  it('returns summaries with mod counts instead of full mod lists', async () => {
    fetchMock.mockResolvedValueOnce(
      bmResponse([
        {
          ip: freshIp(),
          port: 2001,
          name: 'MilSim Alpha',
          mods: [
            { modId: '5ABD0CB57F7E9EB1', name: 'RIS Lasers' },
            { modId: 'junk', name: 'Dropped' },
          ],
        },
        { ip: freshIp(), port: 2001, name: 'MilSim Bravo' },
      ]),
    )
    const results = await searchServers('MilSim')
    expect(results).toHaveLength(2)
    expect(results[0]).toMatchObject({ name: 'MilSim Alpha', modCount: 1 })
    expect(results[0]).not.toHaveProperty('mods')
    expect(results[1]).toMatchObject({ name: 'MilSim Bravo', modCount: 0 })
  })

  it('caches repeat queries case-insensitively', async () => {
    fetchMock.mockResolvedValueOnce(
      bmResponse([{ ip: freshIp(), port: 2001, name: 'Unique Query Hit' }]),
    )
    const first = await searchServers('unique query')
    const second = await searchServers('  UNIQUE QUERY ')
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('propagates upstream rate limiting as 429', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 429 })
    await expect(searchServers('rate limited query')).rejects.toMatchObject({
      statusCode: 429,
    })
  })
})

describe('lookupServer — caching', () => {
  it('serves a repeat lookup from memory without refetching', async () => {
    const ip = freshIp()
    fetchMock.mockResolvedValueOnce(bmResponse([{ ip, port: 2001 }]))
    const first = await lookupServer(ip, 2001)
    const second = await lookupServer(ip, 2001)
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledOnce()
  })
})
