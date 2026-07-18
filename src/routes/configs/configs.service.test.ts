import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../db/prisma.js', () => ({
  prisma: {
    config: {
      count: vi.fn(),
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
      delete: vi.fn(),
    },
    collection: { findUnique: vi.fn() },
    collectionMember: { findUnique: vi.fn() },
    workshopModCache: { findMany: vi.fn().mockResolvedValue([]) },
    configRevision: {
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}))

const { createConfig, deleteConfig, duplicateConfig, getConfig, updateConfig } =
  await import('./configs.service.js')
const { prisma } = (await import('../../db/prisma.js')) as unknown as {
  prisma: {
    config: {
      count: ReturnType<typeof vi.fn>
      create: ReturnType<typeof vi.fn>
      findFirst: ReturnType<typeof vi.fn>
      findUnique: ReturnType<typeof vi.fn>
      findMany: ReturnType<typeof vi.fn>
      update: ReturnType<typeof vi.fn>
      deleteMany: ReturnType<typeof vi.fn>
    }
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

/* ===========================================================
 * Access gating — trial / subscription / read-only
 * =========================================================== */

describe('createConfig — access gating', () => {
  it('rejects create for a read-only user (trial ended, no sub) with 402', async () => {
    await expect(
      createConfig(readOnlyUser(), {
        name: 'New',
        description: '',
        status: 'draft',
        serverConfig: { game: { name: 'X', mods: [] } },
        campaignGuide: '',
      }),
    ).rejects.toMatchObject({ statusCode: 402 })
    expect(prisma.config.create).not.toHaveBeenCalled()
  })

  it('lets a user in their trial create a config', async () => {
    prisma.config.create.mockResolvedValueOnce(makeConfigRow())
    const result = await createConfig(trialUser(), {
      name: 'Trial',
      description: '',
      status: 'draft',
      serverConfig: { game: { name: 'X', mods: [] } },
      campaignGuide: '',
    })
    expect(result.id).toBeDefined()
  })

  it('lets a subscribed user create a config', async () => {
    prisma.config.create.mockResolvedValueOnce(makeConfigRow())
    await expect(
      createConfig(subscribedUser(), {
        name: 'Paid',
        description: '',
        status: 'draft',
        serverConfig: { game: { name: 'X', mods: [] } },
        campaignGuide: '',
      }),
    ).resolves.toBeDefined()
  })
})

describe('duplicateConfig — access gating', () => {
  it('rejects duplication for a read-only user with 402', async () => {
    prisma.config.findUnique.mockResolvedValueOnce(makeConfigRow())
    await expect(duplicateConfig(readOnlyUser(), 'c_1')).rejects.toMatchObject({
      statusCode: 402,
    })
  })
})

/* ===========================================================
 * Campaign guide (full-access feature)
 * =========================================================== */

describe('campaign guide gating', () => {
  it('rejects a non-empty campaign guide from a read-only user on create', async () => {
    await expect(
      createConfig(readOnlyUser(), {
        name: 'X',
        description: '',
        status: 'draft',
        serverConfig: { game: {} },
        campaignGuide: 'briefing notes',
      }),
    ).rejects.toMatchObject({ statusCode: 402 })
  })

  it('blocks a read-only user from updating a config at all', async () => {
    prisma.config.findUnique.mockResolvedValueOnce(makeConfigRow())
    await expect(
      updateConfig(readOnlyUser(), 'c_1', {
        name: 'X',
        description: '',
        status: 'draft',
        serverConfig: { game: {} },
        campaignGuide: '',
      }),
    ).rejects.toMatchObject({ statusCode: 402 })
  })

  it('lets a full-access user write a campaign guide on update', async () => {
    prisma.config.findUnique.mockResolvedValueOnce(makeConfigRow())
    prisma.config.update.mockResolvedValueOnce(makeConfigRow())
    await expect(
      updateConfig(subscribedUser(), 'c_1', {
        name: 'X',
        description: '',
        status: 'draft',
        serverConfig: { game: {} },
        campaignGuide: 'briefing notes',
      }),
    ).resolves.toBeDefined()
  })
})

/* ===========================================================
 * Ownership
 * =========================================================== */

describe('ownership', () => {
  it('returns 404 when fetching a config that is not owned', async () => {
    prisma.config.findUnique.mockResolvedValueOnce(null)
    await expect(
      getConfig(makeUser({ id: 'u_other' }), 'c_alien'),
    ).rejects.toMatchObject({ statusCode: 404 })
  })
})

/* ===========================================================
 * Password masking (collection configs, non-owner viewers)
 * =========================================================== */

describe('password masking', () => {
  it('masks passwords for a collection member who is not the owner', async () => {
    const sharedRow = makeConfigRow()
    sharedRow.userId = 'u_creator'
    sharedRow.collectionId = 'col_1'
    sharedRow.serverConfig = {
      game: { password: 'secret', passwordAdmin: 'adminsecret', mods: [] },
      rcon: { password: 'rconsecret' },
    } as never
    prisma.config.findUnique.mockResolvedValueOnce(sharedRow)
    const prismaAny = prisma as unknown as {
      collection: { findUnique: ReturnType<typeof vi.fn> }
      collectionMember: { findUnique: ReturnType<typeof vi.fn> }
    }
    prismaAny.collection.findUnique.mockResolvedValueOnce({
      id: 'col_1',
      ownerId: 'u_owner',
    } as never)
    prismaAny.collectionMember.findUnique.mockResolvedValueOnce({
      status: 'accepted',
    } as never)

    const result = (await getConfig(
      makeUser({ id: 'u_member' }),
      'c_1',
    )) as unknown as {
      serverConfig: {
        game: { password: string; passwordAdmin: string }
        rcon: { password: string }
      }
      passwordsMasked: boolean
    }
    expect(result.passwordsMasked).toBe(true)
    expect(result.serverConfig.game.password).toBe('**********')
    expect(result.serverConfig.game.passwordAdmin).toBe('**********')
    expect(result.serverConfig.rcon.password).toBe('**********')
  })

  it('does NOT mask passwords for the collection owner', async () => {
    const sharedRow = makeConfigRow()
    sharedRow.userId = 'u_creator'
    sharedRow.collectionId = 'col_1'
    sharedRow.serverConfig = {
      game: { password: 'secret', passwordAdmin: 'adminsecret', mods: [] },
      rcon: { password: 'rconsecret' },
    } as never
    prisma.config.findUnique.mockResolvedValueOnce(sharedRow)
    ;(
      prisma as unknown as {
        collection: { findUnique: ReturnType<typeof vi.fn> }
      }
    ).collection.findUnique.mockResolvedValueOnce({
      id: 'col_1',
      ownerId: 'u_owner',
    } as never)

    const result = (await getConfig(
      makeUser({ id: 'u_owner' }),
      'c_1',
    )) as unknown as {
      serverConfig: { game: { password: string } }
      passwordsMasked: boolean
    }
    expect(result.passwordsMasked).toBe(false)
    expect(result.serverConfig.game.password).toBe('secret')
  })

  it('never masks personal configs', async () => {
    const personal = makeConfigRow()
    personal.serverConfig = {
      game: { password: 'secret', passwordAdmin: 'a', mods: [] },
      rcon: { password: 'r' },
    } as never
    prisma.config.findUnique.mockResolvedValueOnce(personal)
    const result = (await getConfig(
      makeUser({ id: 'u_test' }),
      'c_1',
    )) as unknown as {
      serverConfig: { game: { password: string } }
      passwordsMasked: boolean
    }
    expect(result.passwordsMasked).toBe(false)
    expect(result.serverConfig.game.password).toBe('secret')
  })
})

/* ===========================================================
 * Duplicate — password leak protection
 * =========================================================== */

describe('duplicateConfig — password leak protection', () => {
  it('strips passwords when a collection member (non-owner) duplicates a config', async () => {
    const sharedRow = makeConfigRow()
    sharedRow.userId = 'u_creator'
    sharedRow.collectionId = 'col_1'
    sharedRow.serverConfig = {
      game: { password: 'secret', passwordAdmin: 'adminsecret', mods: [] },
      rcon: { password: 'rconsecret' },
    } as never
    prisma.config.findUnique.mockResolvedValueOnce(sharedRow)
    const prismaAny = prisma as unknown as {
      collection: { findUnique: ReturnType<typeof vi.fn> }
      collectionMember: { findUnique: ReturnType<typeof vi.fn> }
    }
    // isCollectionAccessible() lookup
    prismaAny.collection.findUnique.mockResolvedValueOnce({
      id: 'col_1',
      ownerId: 'u_owner',
    } as never)
    prismaAny.collectionMember.findUnique.mockResolvedValueOnce({
      status: 'accepted',
    } as never)
    // second lookup to determine isCollectionOwner
    prismaAny.collection.findUnique.mockResolvedValueOnce({
      id: 'col_1',
      ownerId: 'u_owner',
    } as never)
    prisma.config.count.mockResolvedValueOnce(0)
    let captured: { serverConfig: unknown } | undefined
    prisma.config.create.mockImplementationOnce(async (args: unknown) => {
      const data = (args as { data: { serverConfig: unknown } }).data
      captured = { serverConfig: data.serverConfig }
      return { ...makeConfigRow(), serverConfig: data.serverConfig } as never
    })

    await duplicateConfig(subscribedUser('u_member'), 'c_1')

    const sc = captured?.serverConfig as {
      game: { password: string; passwordAdmin: string }
      rcon: { password: string }
    }
    expect(sc.game.password).toBe('')
    expect(sc.game.passwordAdmin).toBe('')
    expect(sc.rcon.password).toBe('')
  })
})

/* ===========================================================
 * Delete permissions
 * =========================================================== */

describe('deleteConfig — collection owner override', () => {
  it('lets a collection owner delete a config in their collection that they did not create', async () => {
    const sharedRow = makeConfigRow()
    sharedRow.userId = 'u_creator' // someone else created it
    sharedRow.collectionId = 'col_1'
    prisma.config.findUnique.mockResolvedValueOnce(sharedRow)
    ;(
      prisma as unknown as {
        collection: { findUnique: ReturnType<typeof vi.fn> }
      }
    ).collection.findUnique.mockResolvedValueOnce({
      id: 'col_1',
      ownerId: 'u_owner',
    } as never)
    ;(
      prisma.config as unknown as { delete: ReturnType<typeof vi.fn> }
    ).delete.mockResolvedValueOnce(sharedRow as never)

    await expect(
      deleteConfig(makeUser({ id: 'u_owner' }), 'c_1'),
    ).resolves.toBeUndefined()
    expect(
      (prisma.config as unknown as { delete: ReturnType<typeof vi.fn> }).delete,
    ).toHaveBeenCalledWith({ where: { id: 'c_1' } })
  })
})

/* ===========================================================
 * Helpers
 * =========================================================== */

function makeUser(
  overrides: Partial<{
    id: string
    subscriptionTier: string
    subscriptionStatus: string | null
    trialEndsAt: Date | null
  }>,
) {
  return {
    id: 'u_test',
    dateCreated: new Date(),
    username: 'tester',
    email: 't@example.com',
    emailVerifiedAt: new Date(),
    password: 'hash',
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    // Defaults to a read-only account: no live subscription, no open trial.
    subscriptionTier: 'free',
    subscriptionStatus: null,
    subscriptionPeriodEnd: null,
    trialEndsAt: null,
    ...overrides,
  } as unknown as Parameters<typeof createConfig>[0]
}

// A user with full access via an active paid subscription.
function subscribedUser(id = 'u_test') {
  return makeUser({ id, subscriptionTier: 'pro', subscriptionStatus: 'active' })
}

// A user with full access via an open trial window.
function trialUser(id = 'u_test') {
  return makeUser({ id, trialEndsAt: new Date(Date.now() + 86_400_000) })
}

// A read-only user: trial lapsed and no subscription.
function readOnlyUser(id = 'u_test') {
  return makeUser({ id, trialEndsAt: new Date(Date.now() - 86_400_000) })
}

function makeConfigRow() {
  return {
    id: 'c_1',
    userId: 'u_test',
    updatedById: 'u_test',
    collectionId: null as string | null,
    name: 'X',
    description: '',
    status: 'draft',
    scenarioId: '',
    maxPlayers: 0,
    modCount: 0,
    crossPlatform: false,
    serverConfig: {} as unknown,
    campaignGuide: '',
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}
