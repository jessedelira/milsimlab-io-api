import type { User } from '../../../generated/prisma/client.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../db/prisma.js', () => ({
  prisma: {
    workshopModCache: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    workshopSearchCache: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    workshopLookupQuota: {
      findUnique: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
  },
}))

const { lookupMod, searchMods } = await import('./workshop.service.js')
const { prisma } = (await import('../../db/prisma.js')) as unknown as {
  prisma: {
    workshopModCache: {
      findUnique: ReturnType<typeof vi.fn>
      upsert: ReturnType<typeof vi.fn>
    }
    workshopSearchCache: {
      findUnique: ReturnType<typeof vi.fn>
      upsert: ReturnType<typeof vi.fn>
    }
    workshopLookupQuota: {
      findUnique: ReturnType<typeof vi.fn>
      update: ReturnType<typeof vi.fn>
      upsert: ReturnType<typeof vi.fn>
    }
  }
}

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

// Most existing tests don't care about the user — they only exercise input
// parsing, caching, and upstream behavior. A Pro stub bypasses quota
// entirely so those tests can ignore quota mocks. Tests that DO care about
// quota build their own free/pro user inline.
function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'u_test',
    subscriptionTier: 'pro',
    ...overrides,
  } as User
}
const proUser = makeUser({ subscriptionTier: 'pro' })
const freeUser = makeUser({ id: 'u_free', subscriptionTier: 'free' })

beforeEach(() => {
  vi.clearAllMocks()
  prisma.workshopModCache.upsert.mockResolvedValue({})
  prisma.workshopSearchCache.upsert.mockResolvedValue({})
  // Default quota mocks — free-user tests override these explicitly.
  prisma.workshopLookupQuota.findUnique.mockResolvedValue(null)
  prisma.workshopLookupQuota.upsert.mockResolvedValue({})
  prisma.workshopLookupQuota.update.mockResolvedValue({})
})

/* ===========================================================
 * Input parsing
 * =========================================================== */

describe('lookupMod — input validation', () => {
  it('rejects strings without a 16-char hex ID', async () => {
    await expect(lookupMod(proUser, 'hello world')).rejects.toMatchObject({
      statusCode: 400,
    })
  })

  it('accepts a bare 16-char hex ID', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce(null)
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve(buildHtml(fixtureAsset())),
    })
    const mod = await lookupMod(proUser, '5965550F24A0C152')
    expect(mod.id).toBe('5965550F24A0C152')
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('extracts the ID from a workshop URL', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce(null)
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve(buildHtml(fixtureAsset())),
    })
    const mod = await lookupMod(
      proUser,
      'https://reforger.armaplatform.com/workshop/5965550F24A0C152-WhereAmI',
    )
    expect(mod.id).toBe('5965550F24A0C152')
  })
})

/* ===========================================================
 * Caching
 * =========================================================== */

describe('lookupMod — caching', () => {
  it('serves from cache on fresh hit without calling fetch', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce({
      modId: '5965550F24A0C152',
      payload: { id: '5965550F24A0C152', name: 'Where Am I' },
      fetchedAt: new Date(),
      upstreamOk: true,
    })
    const mod = await lookupMod(proUser, '5965550F24A0C152')
    expect(mod.name).toBe('Where Am I')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('re-fetches on stale cache (older than 1h)', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce({
      modId: '5965550F24A0C152',
      payload: { id: '5965550F24A0C152', name: 'Stale' },
      fetchedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      upstreamOk: true,
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve(buildHtml(fixtureAsset())),
    })
    const mod = await lookupMod(proUser, '5965550F24A0C152')
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(mod.name).toBe('Where Am I')
  })

  it('re-uses a recent failure cache without hitting upstream', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce({
      modId: '0000000000000001',
      payload: { __error: true, message: 'Workshop returned 404.' },
      fetchedAt: new Date(),
      upstreamOk: false,
    })
    await expect(lookupMod(proUser, '0000000000000001')).rejects.toMatchObject({
      statusCode: 502,
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Upstream errors
 * =========================================================== */

describe('lookupMod — upstream failures', () => {
  it('returns 502 when workshop returns 404', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce(null)
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 404,
      text: () => Promise.resolve(''),
    })
    await expect(lookupMod(proUser, '5965550F24A0C152')).rejects.toMatchObject({
      statusCode: 502,
    })
    // Failure should be cached
    expect(prisma.workshopModCache.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ upstreamOk: false }),
      }),
    )
  })

  it('returns 502 when the page has no __NEXT_DATA__ blob', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce(null)
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve('<html>no data</html>'),
    })
    await expect(lookupMod(proUser, '5965550F24A0C152')).rejects.toMatchObject({
      statusCode: 502,
    })
  })

  it('returns 502 when the payload shape mismatches', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce(null)
    const wrong = { props: { pageProps: { somethingElse: true } } }
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () =>
        Promise.resolve(
          `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(wrong)}</script></html>`,
        ),
    })
    await expect(lookupMod(proUser, '5965550F24A0C152')).rejects.toMatchObject({
      statusCode: 502,
    })
  })
})

/* ===========================================================
 * Scenario normalization
 * =========================================================== */

describe('lookupMod — scenarios', () => {
  it('exposes scenarios when present', async () => {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce(null)
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () =>
        Promise.resolve(
          buildHtml(
            fixtureAsset({
              id: '68957914EA45BA6C',
              name: 'AL Hadra',
              scenarios: [
                {
                  name: 'Al Hadra',
                  gameId: '{3666DFCEB7C10BC6}Missions/Gamemaster_1.conf',
                  gameMode: '#AR-Scenario_GameMode_GameMaster',
                  authorName: 'Venom',
                  playerCount: 64,
                },
              ],
            }),
          ),
        ),
    })
    const mod = await lookupMod(proUser, '68957914EA45BA6C')
    expect(mod.scenarios).toHaveLength(1)
    expect(mod.scenarios[0]?.gameId).toBe(
      '{3666DFCEB7C10BC6}Missions/Gamemaster_1.conf',
    )
  })
})

/* ===========================================================
 * Free-tier daily quota
 * =========================================================== */

describe('lookupMod — free-tier daily quota', () => {
  function today(): string {
    return new Date().toISOString().slice(0, 10)
  }

  function arrangeFreshUpstream() {
    prisma.workshopModCache.findUnique.mockResolvedValueOnce(null)
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve(buildHtml(fixtureAsset())),
    })
  }

  it('first lookup of the day succeeds and bumps the counter 0 → 1', async () => {
    // No existing quota row.
    prisma.workshopLookupQuota.findUnique.mockResolvedValue(null)
    arrangeFreshUpstream()

    const mod = await lookupMod(freeUser, '5965550F24A0C152')
    expect(mod.id).toBe('5965550F24A0C152')
    // First-time row creation goes through upsert with count=1.
    expect(prisma.workshopLookupQuota.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: freeUser.id },
        create: expect.objectContaining({ day: today(), count: 1 }),
      }),
    )
    expect(prisma.workshopLookupQuota.update).not.toHaveBeenCalled()
  })

  it('5th lookup of the day still succeeds and increments to 5', async () => {
    prisma.workshopLookupQuota.findUnique.mockResolvedValue({
      userId: freeUser.id,
      day: today(),
      count: 4,
      updatedAt: new Date(),
    })
    arrangeFreshUpstream()

    const mod = await lookupMod(freeUser, '5965550F24A0C152')
    expect(mod.id).toBe('5965550F24A0C152')
    expect(prisma.workshopLookupQuota.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: freeUser.id },
        data: { count: { increment: 1 } },
      }),
    )
  })

  it('6th lookup of the day rejects with 402 and the upgrade message', async () => {
    prisma.workshopLookupQuota.findUnique.mockResolvedValue({
      userId: freeUser.id,
      day: today(),
      count: 5,
      updatedAt: new Date(),
    })

    await expect(
      lookupMod(freeUser, '5965550F24A0C152'),
    ).rejects.toMatchObject({
      statusCode: 402,
      message:
        'Free plan is limited to 5 workshop lookups per day. Upgrade to Pro for unlimited.',
    })
    // Bailed before touching the cache or upstream.
    expect(prisma.workshopModCache.findUnique).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    // No counter mutation on a rejection.
    expect(prisma.workshopLookupQuota.update).not.toHaveBeenCalled()
    expect(prisma.workshopLookupQuota.upsert).not.toHaveBeenCalled()
  })

  it('pro user is unmetered — 100th lookup still goes through', async () => {
    // Pro users should never even read the quota table.
    arrangeFreshUpstream()
    const mod = await lookupMod(proUser, '5965550F24A0C152')
    expect(mod.id).toBe('5965550F24A0C152')
    expect(prisma.workshopLookupQuota.findUnique).not.toHaveBeenCalled()
    expect(prisma.workshopLookupQuota.update).not.toHaveBeenCalled()
    expect(prisma.workshopLookupQuota.upsert).not.toHaveBeenCalled()
  })

  it('yesterday\'s row resets to today on the next lookup', async () => {
    // Quota row from yesterday at the cap shouldn't carry over.
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)
    prisma.workshopLookupQuota.findUnique.mockResolvedValue({
      userId: freeUser.id,
      day: yesterday,
      count: 5,
      updatedAt: new Date(),
    })
    arrangeFreshUpstream()

    const mod = await lookupMod(freeUser, '5965550F24A0C152')
    expect(mod.id).toBe('5965550F24A0C152')
    // Stale row → overwritten via upsert.update with today + count=1.
    expect(prisma.workshopLookupQuota.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: freeUser.id },
        update: { day: today(), count: 1 },
        create: expect.objectContaining({ day: today(), count: 1 }),
      }),
    )
    expect(prisma.workshopLookupQuota.update).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Helpers
 * =========================================================== */

/* ===========================================================
 * Search
 * =========================================================== */

describe('searchMods', () => {
  it('rejects queries under 2 chars', async () => {
    await expect(searchMods('a')).rejects.toMatchObject({ statusCode: 400 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fetches and normalizes results, sorted upstream', async () => {
    prisma.workshopSearchCache.findUnique.mockResolvedValueOnce(null)
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve(buildSearchHtml([
        { id: 'ABC', name: 'Big Mod', subscriberCount: 1000 },
        { id: 'DEF', name: 'Smaller', subscriberCount: 5 },
      ])),
    })
    const hits = await searchMods('mod')
    expect(hits).toHaveLength(2)
    expect(hits[0]?.id).toBe('ABC')
    expect(hits[0]?.subscriberCount).toBe(1000)
    // Confirms we asked upstream for the sorted variant.
    const calledUrl = fetchMock.mock.calls[0]?.[0] as string
    expect(calledUrl).toContain('sort=subscribers')
  })

  it('serves search results from cache without re-fetching', async () => {
    prisma.workshopSearchCache.findUnique.mockResolvedValueOnce({
      query: 'mod',
      payload: [{ id: 'ABC', name: 'Cached', subscriberCount: 999 }],
      fetchedAt: new Date(),
    })
    const hits = await searchMods('mod')
    expect(hits[0]?.name).toBe('Cached')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

function buildSearchHtml(rows: Array<Record<string, unknown>>): string {
  const normalized = rows.map((r) => ({
    id: 'X',
    name: 'X',
    author: { username: 'u' },
    currentVersionNumber: '1.0',
    averageRating: 1,
    subscriberCount: 0,
    previews: [],
    ...r,
  }))
  const blob = JSON.stringify({
    props: { pageProps: { assets: { rows: normalized } } },
  })
  return `<html><script id="__NEXT_DATA__" type="application/json">${blob}</script></html>`
}

function fixtureAsset(overrides: Record<string, unknown> = {}) {
  return {
    id: '5965550F24A0C152',
    name: 'Where Am I',
    summary: 'Shows where you are on the map',
    description: 'Long description',
    author: { id: 'u_1', username: 'ValterB', roles: [] },
    currentVersionNumber: '1.2.0',
    currentVersionSize: 201541,
    gameVersion: '1.2.1.202',
    averageRating: 0.97,
    ratingCount: 12473,
    subscriberCount: 66677,
    license: 'Arma Public License (APL)',
    tags: [{ name: 'GPS', category: null }],
    previews: [{ url: 'https://cdn.example/preview.jpg' }],
    screenshots: [{ url: 'https://cdn.example/s.jpg' }],
    scenarios: [],
    ...overrides,
  }
}

function buildHtml(asset: Record<string, unknown>): string {
  const blob = JSON.stringify({ props: { pageProps: { asset } } })
  return `<html><body><script id="__NEXT_DATA__" type="application/json">${blob}</script></body></html>`
}
