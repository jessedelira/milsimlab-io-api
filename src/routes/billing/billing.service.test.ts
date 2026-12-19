import type Stripe from 'stripe'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
    stripeSupporterPriceId: () => 'price_supporter_test',
    APP_URL: 'http://localhost:3000',
  }
})

// Import AFTER mocks so the mocked modules are bound.
const { createCheckoutSession, createPortalSession, handleWebhookEvent } =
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
      type: 'invoice.payment_failed',
      data: { object: { id: 'in_1', customer: 'cus_1' } },
    } as unknown as Stripe.Event)

    expect(prisma.processedStripeEvent.create).toHaveBeenCalledWith({
      data: { eventId: 'evt_1', type: 'invoice.payment_failed' },
    })
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it('skips a duplicate event without re-dispatching', async () => {
    prisma.processedStripeEvent.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    )

    await handleWebhookEvent(
      subscriptionEvent('evt_dup', {
        status: 'active',
        periodEnd: Math.floor(Date.now() / 1000) + 1000,
      }),
    )

    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Unknown / non-state events
 * =========================================================== */

describe('handleWebhookEvent — events that do not change user state', () => {
  it('ignores event types we do not handle', async () => {
    await expect(
      handleWebhookEvent({
        id: 'evt_unknown',
        type: 'charge.refunded',
        data: { object: {} },
      } as unknown as Stripe.Event),
    ).resolves.toBeUndefined()
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it('does not touch the user for a completed checkout session', async () => {
    // Subscription state is driven by customer.subscription.* events.
    await handleWebhookEvent({
      id: 'evt_checkout',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_sub',
          mode: 'subscription',
          client_reference_id: 'u_1',
        },
      },
    } as unknown as Stripe.Event)

    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})

/* ===========================================================
 * Supporter subscription sync
 * =========================================================== */

describe('handleWebhookEvent — supporter subscription sync', () => {
  it('sets supporterUntil to the period end for an active subscription', async () => {
    const periodEnd = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60
    await handleWebhookEvent(
      subscriptionEvent('evt_sub_active', { status: 'active', periodEnd }),
    )

    const call = prisma.user.update.mock.calls[0]![0]
    expect(call.where).toEqual({ id: 'u_1' })
    expect(call.data.stripeSubscriptionId).toBe('sub_test')
    expect(call.data.supporterUntil.getTime()).toBe(periodEnd * 1000)
  })

  it('treats a trialing subscription as active', async () => {
    const periodEnd = Math.floor(Date.now() / 1000) + 1000
    await handleWebhookEvent(
      subscriptionEvent('evt_sub_trial', { status: 'trialing', periodEnd }),
    )

    expect(prisma.user.update.mock.calls[0]![0].data.supporterUntil).toEqual(
      new Date(periodEnd * 1000),
    )
  })

  it('clears the badge when the subscription is deleted', async () => {
    await handleWebhookEvent(
      subscriptionEvent('evt_sub_del', {
        status: 'canceled',
        periodEnd: Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60,
        type: 'customer.subscription.deleted',
      }),
    )

    const data = prisma.user.update.mock.calls[0]![0].data
    expect(data.supporterUntil).toBeNull()
    expect(data.stripeSubscriptionId).toBeNull()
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

/* ===========================================================
 * Checkout + portal
 * =========================================================== */

describe('createCheckoutSession', () => {
  it('returns the Stripe checkout URL', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({ id: 'u_4', stripeCustomerId: 'cus_existing' }),
    )

    const url = await createCheckoutSession(
      makeUser({ id: 'u_4' }) as Parameters<typeof createCheckoutSession>[0],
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
      createCheckoutSession(
        makeUser({ id: 'u_5' }) as Parameters<typeof createCheckoutSession>[0],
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

function makeUser(
  overrides: Partial<{
    id: string
    email: string
    username: string
    stripeCustomerId: string | null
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
    supporterUntil: null,
    stripeSubscriptionId: null,
    ...overrides,
  }
}
