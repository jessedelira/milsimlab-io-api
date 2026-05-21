import { describe, expect, it, vi, beforeEach } from 'vitest'
import type Stripe from 'stripe'

import { Prisma } from '../../../generated/prisma/client.js'

// Inline factory so TypeScript sees vi.fn() everywhere and knows about
// .mockResolvedValueOnce / .mockRejectedValueOnce.
vi.mock('../../db/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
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
    subscriptions: { retrieve: vi.fn() },
    billingPortal: { sessions: { create: vi.fn() } },
  }),
}))

vi.mock('../../config/stripe.config.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../config/stripe.config.js')>()
  return {
    ...actual,
    stripePriceId: (tier: string) =>
      tier === 'pro' ? 'price_pro_test' : 'price_community_test',
    tierForPriceId: (id: string) => (id === 'price_pro_test' ? 'pro' : 'free'),
    APP_URL: 'http://localhost:3000',
  }
})

// Import AFTER mocks so the mocked modules are bound.
const { createCheckoutSession, handleWebhookEvent } = await import(
  './billing.service.js'
)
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
      type: 'invoice.payment_failed',
      data: {
        object: { customer: 'cus_x', id: 'in_x', amount_due: 999 },
      },
    } as unknown as Stripe.Event)

    expect(prisma.processedStripeEvent.create).toHaveBeenCalledWith({
      data: { eventId: 'evt_1', type: 'invoice.payment_failed' },
    })
    // No user-state write for invoice.payment_failed (logging only).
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
      type: 'customer.subscription.updated',
      data: { object: {} },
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
 * Duplicate-subscription guard
 * =========================================================== */

describe('createCheckoutSession — duplicate-subscription guard', () => {
  it('rejects when the user already has an active paid subscription', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({
        subscriptionTier: 'pro',
        subscriptionStatus: 'active',
        stripeCustomerId: 'cus_existing',
      }),
    )

    await expect(
      createCheckoutSession(
        makeUser({ id: 'u_1' }) as Parameters<
          typeof createCheckoutSession
        >[0],
        'pro',
      ),
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('allows checkout when subscriptionStatus is canceled', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(
      makeUser({
        subscriptionTier: 'free',
        subscriptionStatus: 'canceled',
        stripeCustomerId: 'cus_existing',
      }),
    )

    const url = await createCheckoutSession(
      makeUser({ id: 'u_2' }) as Parameters<typeof createCheckoutSession>[0],
      'pro',
    )
    expect(url).toBe('https://stripe.test/cs_x')
  })
})

/* ===========================================================
 * Subscription tier mapping (applySubscription via webhook)
 * =========================================================== */

describe('subscription tier mapping', () => {
  it('falls back to free when subscription status is canceled', async () => {
    await handleWebhookEvent({
      id: 'evt_canceled',
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: 'sub_x',
          status: 'canceled',
          customer: 'cus_x',
          items: {
            data: [{ price: { id: 'price_pro_test' }, current_period_end: 0 }],
          },
          metadata: { userId: 'u_1', tier: 'pro' },
        },
      },
    } as unknown as Stripe.Event)

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u_1' },
        data: expect.objectContaining({ subscriptionTier: 'free' }),
      }),
    )
  })

  it('writes the active tier from metadata when status is active', async () => {
    await handleWebhookEvent({
      id: 'evt_active',
      type: 'customer.subscription.updated',
      data: {
        object: {
          id: 'sub_x',
          status: 'active',
          customer: 'cus_x',
          items: {
            data: [{ price: { id: 'price_pro_test' }, current_period_end: 0 }],
          },
          metadata: { userId: 'u_1', tier: 'pro' },
        },
      },
    } as unknown as Stripe.Event)

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ subscriptionTier: 'pro' }),
      }),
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
    stripeCustomerId: string | null
    subscriptionTier: string
    subscriptionStatus: string | null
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
    stripeSubscriptionId: null,
    subscriptionTier: 'free',
    subscriptionStatus: null,
    subscriptionPeriodEnd: null,
    ...overrides,
  }
}
