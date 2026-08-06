import type Stripe from 'stripe'
import { describe, expect, it, vi, beforeEach } from 'vitest'

import { Prisma } from '../../../generated/prisma/client.js'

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
    billingPortal: {
      sessions: {
        create: vi.fn().mockResolvedValue({ url: 'https://stripe.test/bps_x' }),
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
    stripeSupporterPriceId: () => 'price_supporter_test',
    APP_URL: 'http://localhost:3000',
  }
})

// Import AFTER mocks so the mocked modules are bound.
const {
  createCheckoutSession,
  createPortalSession,
  createSupporterCheckoutSession,
  handleWebhookEvent,
} = await import('./billing.service.js')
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

beforeEach(() => {
  vi.clearAllMocks()
  // Default success for the processed-events insert; individual tests override.
  prisma.processedStripeEvent.create.mockResolvedValue({})
  prisma.user.updateMany.mockResolvedValue({ count: 1 })
  prisma.user.update.mockResolvedValue({})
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
    expect(prisma.user.updateMany).not.toHaveBeenCalled()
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
      data: { object: { id: 'cs_x', mode: 'payment', payment_status: 'paid' } },
    } as unknown as Stripe.Event)

    expect(prisma.user.updateMany).not.toHaveBeenCalled()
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
    expect(prisma.user.updateMany).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Granting Pro on paid checkout
 * =========================================================== */

describe('handleWebhookEvent — paid checkout grants lifetime Pro', () => {
  it('stamps proPurchasedAt with the purchase time on first purchase', async () => {
    const before = Date.now()
    await handleWebhookEvent(paidCheckoutEvent('evt_paid', 'u_1'))
    const after = Date.now()

    const call = prisma.user.updateMany.mock.calls[0]![0]
    // Conditional write: only grants when Pro is not already owned, so a
    // duplicate delivery keeps the original timestamp.
    expect(call.where).toEqual({ id: 'u_1', proPurchasedAt: null })
    const granted = call.data.proPurchasedAt.getTime()
    expect(granted).toBeGreaterThanOrEqual(before)
    expect(granted).toBeLessThanOrEqual(after)
  })

  it('is a no-op when the user already owns Pro or does not exist', async () => {
    prisma.user.updateMany.mockResolvedValueOnce({ count: 0 })

    await expect(
      handleWebhookEvent(paidCheckoutEvent('evt_repeat', 'u_gone')),
    ).resolves.toBeUndefined()
  })

  it('does not grant Pro while an async payment is still unpaid', async () => {
    await handleWebhookEvent({
      id: 'evt_unpaid',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_x',
          mode: 'payment',
          payment_status: 'unpaid',
          client_reference_id: 'u_1',
        },
      },
    } as unknown as Stripe.Event)

    expect(prisma.user.updateMany).not.toHaveBeenCalled()
  })

  it('grants Pro when the async payment later succeeds', async () => {
    await handleWebhookEvent({
      id: 'evt_async_ok',
      type: 'checkout.session.async_payment_succeeded',
      data: {
        object: {
          id: 'cs_x',
          mode: 'payment',
          payment_status: 'paid',
          client_reference_id: 'u_1',
        },
      },
    } as unknown as Stripe.Event)

    expect(prisma.user.updateMany).toHaveBeenCalled()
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

  it('refuses checkout when the user already owns Pro', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({
        id: 'u_3',
        stripeCustomerId: 'cus_existing',
        proPurchasedAt: new Date(),
      }),
    )

    await expect(
      createCheckoutSession(
        makeUser({ id: 'u_3' }) as Parameters<typeof createCheckoutSession>[0],
      ),
    ).rejects.toMatchObject({ statusCode: 409 })
  })
})

/* ===========================================================
 * Supporter subscription
 * =========================================================== */

describe('handleWebhookEvent — supporter subscription sync', () => {
  it('does not grant Pro for a completed subscription-mode checkout', async () => {
    await handleWebhookEvent({
      id: 'evt_sub_checkout',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_sub',
          mode: 'subscription',
          payment_status: 'paid',
          client_reference_id: 'u_1',
        },
      },
    } as unknown as Stripe.Event)

    expect(prisma.user.updateMany).not.toHaveBeenCalled()
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it('grants supporter until the period end for an active subscription', async () => {
    const periodEnd = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60
    await handleWebhookEvent(
      subscriptionEvent('evt_sub_active', { status: 'active', periodEnd }),
    )

    const call = prisma.user.update.mock.calls[0]![0]
    expect(call.where).toEqual({ id: 'u_1' })
    expect(call.data.stripeSubscriptionId).toBe('sub_test')
    expect(call.data.supporterUntil.getTime()).toBe(periodEnd * 1000)
  })

  it('ends supporter access now when the subscription is canceled', async () => {
    const periodEnd = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60
    const before = Date.now()
    await handleWebhookEvent(
      subscriptionEvent('evt_sub_del', {
        status: 'canceled',
        periodEnd,
        type: 'customer.subscription.deleted',
      }),
    )

    const call = prisma.user.update.mock.calls[0]![0]
    expect(call.data.supporterUntil.getTime()).toBeGreaterThanOrEqual(before)
    expect(call.data.supporterUntil.getTime()).toBeLessThanOrEqual(Date.now())
  })

  it('falls back to the customer id when metadata has no userId', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(makeUser({ id: 'u_9' }))
    const periodEnd = Math.floor(Date.now() / 1000) + 1000
    await handleWebhookEvent(
      subscriptionEvent('evt_sub_meta', {
        status: 'active',
        periodEnd,
        metadata: {},
      }),
    )

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { stripeCustomerId: 'cus_test' },
    })
    expect(prisma.user.update.mock.calls[0]![0].where).toEqual({ id: 'u_9' })
  })

  it('logs and skips when no user matches the subscription', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null)
    await expect(
      handleWebhookEvent(
        subscriptionEvent('evt_sub_ghost', {
          status: 'active',
          periodEnd: Math.floor(Date.now() / 1000) + 1000,
          metadata: {},
        }),
      ),
    ).resolves.toBeUndefined()
    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})

describe('createSupporterCheckoutSession', () => {
  it('returns the Stripe checkout URL', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'u_4', stripeCustomerId: 'cus_existing' }),
    )

    const url = await createSupporterCheckoutSession(
      makeUser({ id: 'u_4' }) as Parameters<
        typeof createSupporterCheckoutSession
      >[0],
    )
    expect(url).toBe('https://stripe.test/cs_x')
  })

  it('refuses when a supporter period is already running', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({
        id: 'u_5',
        stripeCustomerId: 'cus_existing',
        supporterUntil: new Date(Date.now() + 86_400_000),
      }),
    )

    await expect(
      createSupporterCheckoutSession(
        makeUser({ id: 'u_5' }) as Parameters<
          typeof createSupporterCheckoutSession
        >[0],
      ),
    ).rejects.toMatchObject({ statusCode: 409 })
  })
})

describe('createPortalSession', () => {
  it('returns the billing portal URL for a user with a Stripe customer', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'u_6', stripeCustomerId: 'cus_existing' }),
    )

    const url = await createPortalSession(
      makeUser({ id: 'u_6' }) as Parameters<typeof createPortalSession>[0],
    )
    expect(url).toBe('https://stripe.test/bps_x')
  })

  it('404s when the user has no billing record', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(makeUser({ id: 'u_7' }))

    await expect(
      createPortalSession(
        makeUser({ id: 'u_7' }) as Parameters<typeof createPortalSession>[0],
      ),
    ).rejects.toMatchObject({ statusCode: 404 })
  })
})

/* ===========================================================
 * Helpers
 * =========================================================== */

function subscriptionEvent(
  eventId: string,
  opts: {
    status: string
    periodEnd: number
    type?: string
    metadata?: Record<string, string>
  },
): Stripe.Event {
  return {
    id: eventId,
    type: opts.type ?? 'customer.subscription.updated',
    data: {
      object: {
        id: 'sub_test',
        status: opts.status,
        customer: 'cus_test',
        metadata: opts.metadata ?? { userId: 'u_1' },
        items: { data: [{ current_period_end: opts.periodEnd }] },
      },
    },
  } as unknown as Stripe.Event
}

function paidCheckoutEvent(eventId: string, userId: string): Stripe.Event {
  return {
    id: eventId,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test',
        mode: 'payment',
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
    proPurchasedAt: Date | null
    supporterUntil: Date | null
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
    proPurchasedAt: null,
    supporterUntil: null,
    stripeSubscriptionId: null,
    trialEndsAt: null,
    ...overrides,
  }
}
