import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../db/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    pendingEmailChange: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    },
    userSession: {
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

vi.mock('../../util/email.js', () => ({
  sendVerificationCode: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../util/hashing.js')

const userService = await import('./user.service.js')
const {
  changePassword,
  confirmEmailChange,
  requestEmailChange,
} = userService
const { prisma } = (await import('../../db/prisma.js')) as unknown as {
  prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>
      update: ReturnType<typeof vi.fn>
    }
    pendingEmailChange: {
      findUnique: ReturnType<typeof vi.fn>
      upsert: ReturnType<typeof vi.fn>
      delete: ReturnType<typeof vi.fn>
    }
    userSession: {
      deleteMany: ReturnType<typeof vi.fn>
    }
    $transaction: ReturnType<typeof vi.fn>
  }
}
const { sendVerificationCode } = (await import('../../util/email.js')) as {
  sendVerificationCode: ReturnType<typeof vi.fn>
}
const { hashPassword, verifyPassword } = (await import(
  '../../util/hashing.js'
)) as {
  hashPassword: ReturnType<typeof vi.fn>
  verifyPassword: ReturnType<typeof vi.fn>
}

beforeEach(() => {
  vi.clearAllMocks()
  // $transaction in our service just runs the array of prisma promises and
  // returns their results. The actual prisma client honors this — for tests
  // we just resolve each promise in order so callers get the right shape.
  prisma.$transaction.mockImplementation(async (ops: unknown) => {
    if (Array.isArray(ops)) {
      return Promise.all(ops)
    }
    return ops
  })
})

/* ===========================================================
 * Email change — request
 * =========================================================== */

describe('requestEmailChange', () => {
  it('creates a pending row and sends a code to the new address', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null) // nobody else owns it
    prisma.pendingEmailChange.upsert.mockResolvedValueOnce({})

    await requestEmailChange(makeUser({ email: 'old@test.io' }), {
      newEmail: 'new@test.io',
    })

    expect(prisma.pendingEmailChange.upsert).toHaveBeenCalledTimes(1)
    const args = prisma.pendingEmailChange.upsert.mock.calls[0]?.[0] as {
      create: { newEmail: string; code: string }
    }
    expect(args.create.newEmail).toBe('new@test.io')
    expect(args.create.code).toMatch(/^\d{6}$/)

    expect(sendVerificationCode).toHaveBeenCalledTimes(1)
    expect(sendVerificationCode).toHaveBeenCalledWith(
      'new@test.io',
      expect.stringMatching(/^\d{6}$/),
      'tester',
    )
  })

  it('rejects when the new email is already taken by another user', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'someone_else' }),
    )

    await expect(
      requestEmailChange(makeUser({ id: 'me', email: 'old@test.io' }), {
        newEmail: 'taken@test.io',
      }),
    ).rejects.toMatchObject({ statusCode: 409 })
    expect(prisma.pendingEmailChange.upsert).not.toHaveBeenCalled()
    expect(sendVerificationCode).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Email change — confirm
 * =========================================================== */

describe('confirmEmailChange', () => {
  it('rejects an invalid code with 401', async () => {
    prisma.pendingEmailChange.findUnique.mockResolvedValueOnce({
      userId: 'u_1',
      newEmail: 'new@test.io',
      code: '123456',
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    })

    await expect(
      confirmEmailChange(makeUser({ id: 'u_1' }), { code: '000000' }),
    ).rejects.toMatchObject({ statusCode: 401 })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('swaps the email and deletes the pending row on the right code', async () => {
    prisma.pendingEmailChange.findUnique.mockResolvedValueOnce({
      userId: 'u_1',
      newEmail: 'new@test.io',
      code: '424242',
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    })
    prisma.user.update.mockResolvedValueOnce(
      makeUser({ id: 'u_1', email: 'new@test.io' }),
    )
    prisma.pendingEmailChange.delete.mockResolvedValueOnce({})

    const updated = await confirmEmailChange(
      makeUser({ id: 'u_1', email: 'old@test.io' }),
      { code: '424242' },
    )

    expect(updated.email).toBe('new@test.io')
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u_1' },
        data: expect.objectContaining({ email: 'new@test.io' }),
      }),
    )
    expect(prisma.pendingEmailChange.delete).toHaveBeenCalledWith({
      where: { userId: 'u_1' },
    })
  })
})

/* ===========================================================
 * Password change
 * =========================================================== */

describe('changePassword', () => {
  it('rejects when the current password is wrong with 401', async () => {
    verifyPassword.mockResolvedValueOnce(false)

    await expect(
      changePassword(makeUser({ id: 'u_1' }), 'sess_1', {
        currentPassword: 'wrong',
        newPassword: 'newpass123',
      }),
    ).rejects.toMatchObject({ statusCode: 401 })
    expect(hashPassword).not.toHaveBeenCalled()
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('updates the hash and wipes other sessions on the right current password', async () => {
    verifyPassword.mockResolvedValueOnce(true)
    hashPassword.mockResolvedValueOnce('hashed_new')
    prisma.user.update.mockResolvedValueOnce({})
    prisma.userSession.deleteMany.mockResolvedValueOnce({ count: 3 })

    await changePassword(makeUser({ id: 'u_1' }), 'sess_keep', {
      currentPassword: 'right',
      newPassword: 'brand-new-pass',
    })

    expect(hashPassword).toHaveBeenCalledWith('brand-new-pass')
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u_1' },
        data: { password: 'hashed_new' },
      }),
    )
    expect(prisma.userSession.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u_1', id: { not: 'sess_keep' } },
    })
  })
})

/* ===========================================================
 * Regression: no silent email-mutation path
 * ===========================================================
 *
 * The legacy `updateUser` / `POST /api/user/update` endpoint let a logged-in
 * user swap their email without proving ownership of the new address. It has
 * been deleted in favor of the two-step `requestEmailChange` +
 * `confirmEmailChange` flow. This test pins that down: the service module
 * exports nothing else that writes to `user.email`, and the removed function
 * cannot be imported back in by accident.
 */

describe('email-mutation surface area', () => {
  it('no longer exports a bypass `updateUser` function', () => {
    expect(
      (userService as Record<string, unknown>)['updateUser'],
    ).toBeUndefined()
  })

  it('confirmEmailChange is the only exported writer that touches user.email', () => {
    // Sanity: every exported function name that could plausibly mutate email
    // must be one of the documented two-step flow members. If anyone adds a
    // new email-touching export, they have to update this list deliberately.
    const exportedNames = Object.keys(userService).sort()
    expect(exportedNames).toEqual(
      [
        'changePassword',
        'changeUsername',
        'confirmEmailChange',
        'getUserById',
        'requestEmailChange',
      ].sort(),
    )
  })
})

/* ===========================================================
 * Helpers
 * =========================================================== */

function makeUser(
  overrides: Partial<{
    id: string
    email: string
    username: string
    password: string
  }> = {},
) {
  return {
    id: 'u_test',
    dateCreated: new Date(),
    username: 'tester',
    email: 'tester@example.com',
    emailVerifiedAt: new Date(),
    password: 'hash',
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    subscriptionTier: 'free',
    subscriptionStatus: null,
    subscriptionPeriodEnd: null,
    ...overrides,
  } as Parameters<typeof requestEmailChange>[0]
}
