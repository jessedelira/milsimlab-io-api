import type Stripe from 'stripe'
import { describe, expect, it, vi, beforeEach } from 'vitest'

import { Prisma } from '../../../generated/prisma/client.js'
import { PRO_TERM_DAYS } from '../../config/stripe.config.js'

// Inline factory so TypeScript sees vi.fn() everywhere and knows about
// .mockResolvedValueOnce / .mockRejectedValueOnce.
vi.mock('../../db/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    processedStripeEvent: { create: vi.fn() },
  },
}))

vi.mock('../../util/stripe.js', () => ({
  stripe: () => ({
    customers: { create: vi.fn(), del: vi.fn() },
    checkout: {
      sessions: {
        create: vi.fn().mockResolvedValue({ url: 'https://stripe.test/cs_x' }),
      },
    },
  }),
}))

vi.mock('../../config/stripe.config.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../config/stripe.config.js')>()
  return {
    ...actual,
    stripePriceId: () => 'price_pro_test',
    APP_URL: 'http://localhost:3000',
  }
})

// Import AFTER mocks so the mocked modules are bound.
const { createCheckoutSession, handleWebhookEvent } =
  await import('./billing.service.js')
const { prisma } = (await import('../../db/prisma.js')) as unknown as {
  prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>
      update: ReturnType<typeof vi.fn>
      updateMany: ReturnType<typeof vi.fn>
    }
    processedStripeEvent: { create: ReturnType<typeof vi.fn> }
  }
}

const PRO_TERM_MS = PRO_TERM_DAYS * 24 * 60 * 60 * 1000

beforeEach(() => {
  vi.clearAllMocks()
  // Default success for the processed-events insert; individual tests override.
  prisma.processedStripeEvent.create.mockResolvedValue({})
  prisma.user.update.mockResolvedValue({})
  prisma.user.updateMany.mockResolvedValue({ count: 1 })
})

/* ===========================================================
 * Webhook idempotency
 * =========================================================== */

describe('handleWebhookEvent — idempotency', () => {
  it('processes a new event', async () => {
    await handleWebhookEvent({
      id: 'evt_1',
      type: 'checkout.session.async_payment_failed',
      data: { object: { id: 'cs_x', metadata: { userId: 'u_1' } } },
    } as unknown as Stripe.Event)

    expect(prisma.processedStripeEvent.create).toHaveBeenCalledWith({
      data: { eventId: 'evt_1', type: 'checkout.session.async_payment_failed' },
    })
    // No user-state write for a failed payment (logging only).
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it('skips a duplicate event without re-dispatching', async () => {
    // Stripe-style duplicate: PK unique violation
    prisma.processedStripeEvent.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    )

    await handleWebhookEvent({
      id: 'evt_dup',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_x', payment_status: 'paid' } },
    } as unknown as Stripe.Event)

    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Unknown event types
 * =========================================================== */

describe('handleWebhookEvent — unknown types', () => {
  it('ignores event types we do not handle without throwing', async () => {
    await expect(
      handleWebhookEvent({
        id: 'evt_unknown',
        type: 'charge.refunded',
        data: { object: {} },
      } as unknown as Stripe.Event),
    ).resolves.toBeUndefined()
    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Granting Pro on paid checkout
 * =========================================================== */

describe('handleWebhookEvent — paid checkout grants a Pro term', () => {
  it('grants a full term from now for a first purchase', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'u_1', proExpiresAt: null }),
    )

    const before = Date.now()
    await handleWebhookEvent(paidCheckoutEvent('evt_paid', 'u_1'))
    const after = Date.now()

    const call = prisma.user.update.mock.calls[0]![0]
    expect(call.where).toEqual({ id: 'u_1' })
    const granted = call.data.proExpiresAt.getTime()
    expect(granted).toBeGreaterThanOrEqual(before + PRO_TERM_MS)
    expect(granted).toBeLessThanOrEqual(after + PRO_TERM_MS)
  })

  it('stacks a term on top of remaining time when Pro is still active', async () => {
    const existingExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'u_1', proExpiresAt: existingExpiry }),
    )

    await handleWebhookEvent(paidCheckoutEvent('evt_stack', 'u_1'))

    const call = prisma.user.update.mock.calls[0]![0]
    expect(call.data.proExpiresAt.getTime()).toBe(
      existingExpiry.getTime() + PRO_TERM_MS,
    )
  })

  it('restarts from now when the previous term already lapsed', async () => {
    const lapsed = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'u_1', proExpiresAt: lapsed }),
    )

    const before = Date.now()
    await handleWebhookEvent(paidCheckoutEvent('evt_lapsed', 'u_1'))

    const call = prisma.user.update.mock.calls[0]![0]
    expect(call.data.proExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + PRO_TERM_MS,
    )
  })

  it('does not grant Pro while an async payment is still unpaid', async () => {
    await handleWebhookEvent({
      id: 'evt_unpaid',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_x',
          payment_status: 'unpaid',
          client_reference_id: 'u_1',
        },
      },
    } as unknown as Stripe.Event)

    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it('grants Pro when the async payment later succeeds', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'u_1', proExpiresAt: null }),
    )

    await handleWebhookEvent({
      id: 'evt_async_ok',
      type: 'checkout.session.async_payment_succeeded',
      data: {
        object: {
          id: 'cs_x',
          payment_status: 'paid',
          client_reference_id: 'u_1',
        },
      },
    } as unknown as Stripe.Event)

    expect(prisma.user.update).toHaveBeenCalled()
  })

  it('logs and skips when the paying user no longer exists', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null)

    await expect(
      handleWebhookEvent(paidCheckoutEvent('evt_ghost', 'u_gone')),
    ).resolves.toBeUndefined()
    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Checkout session creation
 * =========================================================== */

describe('createCheckoutSession', () => {
  it('returns the Stripe checkout URL', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'u_2', stripeCustomerId: 'cus_existing' }),
    )

    const url = await createCheckoutSession(
      makeUser({ id: 'u_2' }) as Parameters<typeof createCheckoutSession>[0],
    )
    expect(url).toBe('https://stripe.test/cs_x')
  })

  it('allows buying again while a Pro term is still running (stacking)', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({
        id: 'u_3',
        stripeCustomerId: 'cus_existing',
        proExpiresAt: new Date(Date.now() + 86_400_000),
      }),
    )

    const url = await createCheckoutSession(
      makeUser({ id: 'u_3' }) as Parameters<typeof createCheckoutSession>[0],
    )
    expect(url).toBe('https://stripe.test/cs_x')
  })
})

/* ===========================================================
 * Helpers
 * =========================================================== */

function paidCheckoutEvent(eventId: string, userId: string): Stripe.Event {
  return {
    id: eventId,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test',
        payment_status: 'paid',
        client_reference_id: userId,
        metadata: { userId },
      },
    },
  } as unknown as Stripe.Event
}

function makeUser(
  overrides: Partial<{
    id: string
    email: string
    username: string
    stripeCustomerId: string | null
    proExpiresAt: Date | null
  }> = {},
) {
  return {
    id: 'u_test',
    dateCreated: new Date(),
    username: 'tester',
    email: 'tester@example.com',
    emailVerifiedAt: null,
    password: 'hash',
    stripeCustomerId: null,
    proExpiresAt: null,
    trialEndsAt: null,
    ...overrides,
  }
}
