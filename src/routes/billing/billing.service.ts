import { Prisma } from '../../../generated/prisma/client.js'
import type { User } from '../../../generated/prisma/client.js'
import type Stripe from 'stripe'

import {
  APP_URL,
  stripePriceId,
  tierForPriceId,
  type PaidTier,
  type SubscriptionTier,
} from '../../config/stripe.config.js'
import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { stripe } from '../../util/stripe.js'

/* ===========================================================
 * Public API
 * =========================================================== */

// New paying users get a free trial — they're charged on day TRIAL_PERIOD_DAYS
// unless they cancel before then. Bump this constant if you want to extend it.
export const TRIAL_PERIOD_DAYS = 30

export async function createCheckoutSession(
  user: User,
  tier: PaidTier,
): Promise<string> {
  const priceId = stripePriceId(tier)
  if (!priceId) {
    throw new AppError(
      `No Stripe price configured for tier "${tier}".`,
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
    )
  }

  // Re-read the user so we're not making decisions on stale session-cached
  // data (e.g., they may have subscribed in another tab).
  const fresh = await prisma.user.findUnique({ where: { id: user.id } })
  if (!fresh) {
    throw new AppError('User not found.', HTTP_STATUS.NOT_FOUND)
  }

  // Block double-subscribing. Active or trialing on any paid tier → bounce
  // to Customer Portal instead of creating a second Stripe Subscription.
  if (
    fresh.subscriptionTier !== 'free' &&
    (fresh.subscriptionStatus === 'active' ||
      fresh.subscriptionStatus === 'trialing')
  ) {
    throw new AppError(
      'You already have an active subscription. Use Manage subscription to change plans.',
      HTTP_STATUS.CONFLICT,
    )
  }

  const customerId = await getOrCreateCustomerId(fresh)

  const session = await stripe().checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${APP_URL}/checkout/done?status=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${APP_URL}/checkout/done?status=cancel`,
    client_reference_id: fresh.id,
    metadata: { userId: fresh.id, tier },
    subscription_data: {
      metadata: { userId: fresh.id, tier },
      // 30-day free trial. Card is collected up-front per Stripe default —
      // first charge happens on day 30 unless they cancel via Customer Portal.
      // Status is 'trialing' during the trial; existing webhook code already
      // treats trialing as paid (see isActive in applySubscription).
      trial_period_days: TRIAL_PERIOD_DAYS,
    },
  })

  if (!session.url) {
    throw new AppError(
      'Stripe did not return a checkout URL.',
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
    )
  }
  return session.url
}

export async function createPortalSession(user: User): Promise<string> {
  if (!user.stripeCustomerId) {
    throw new AppError(
      'No active subscription — nothing to manage.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }
  const session = await stripe().billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: `${APP_URL}/home`,
  })
  return session.url
}

/* ===========================================================
 * Race-safe Stripe Customer creation
 * =========================================================== */

/**
 * Returns the user's Stripe Customer id, creating one if needed.
 *
 * Race protection: if two concurrent requests both think the user is fresh,
 * one will lose the conditional update and we delete the orphaned Stripe
 * Customer rather than leaving it stranded.
 */
async function getOrCreateCustomerId(user: User): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId

  const customer = await stripe().customers.create({
    email: user.email,
    name: user.username,
    metadata: { userId: user.id },
  })

  // Conditional write: only set stripeCustomerId if it's still null.
  const result = await prisma.user.updateMany({
    where: { id: user.id, stripeCustomerId: null },
    data: { stripeCustomerId: customer.id },
  })

  if (result.count === 0) {
    // Another concurrent request already attached a customer. Use theirs
    // and delete the orphan we just created.
    try {
      await stripe().customers.del(customer.id)
    } catch (err) {
      logBilling({
        message: 'failed to delete orphaned Stripe customer',
        customerId: customer.id,
        error: err instanceof Error ? err.message : String(err),
      })
    }
    const reread = await prisma.user.findUnique({ where: { id: user.id } })
    if (!reread?.stripeCustomerId) {
      throw new AppError(
        'Could not determine Stripe customer after race.',
        HTTP_STATUS.INTERNAL_SERVER_ERROR,
      )
    }
    return reread.stripeCustomerId
  }

  return customer.id
}

/* ===========================================================
 * Webhook dispatcher
 * =========================================================== */

export async function handleWebhookEvent(event: Stripe.Event): Promise<void> {
  // Idempotency check: insert event id first. If the row already exists
  // (P2002 unique violation on the PK), the event was processed before.
  try {
    await prisma.processedStripeEvent.create({
      data: { eventId: event.id, type: event.type },
    })
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      logBilling({
        message: 'duplicate event, skipping',
        stripeEventId: event.id,
        type: event.type,
      })
      return
    }
    throw err
  }

  switch (event.type) {
    case 'checkout.session.completed': {
      await handleCheckoutCompleted(event.data.object)
      return
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      await syncSubscription(event.data.object)
      return
    }
    case 'invoice.payment_failed': {
      const invoice = event.data.object
      logBilling({
        message: 'invoice payment failed',
        stripeEventId: event.id,
        customerId:
          typeof invoice.customer === 'string'
            ? invoice.customer
            : invoice.customer?.id,
        invoiceId: invoice.id,
        amountDue: invoice.amount_due,
      })
      return
    }
    default:
      // Ignored — Stripe sends many events we don't care about.
      return
  }
}

async function handleCheckoutCompleted(
  session: Stripe.Checkout.Session,
): Promise<void> {
  const userId = session.client_reference_id ?? session.metadata?.['userId']
  const subscriptionId =
    typeof session.subscription === 'string'
      ? session.subscription
      : session.subscription?.id
  if (!userId || !subscriptionId) {
    logBilling({
      message: 'checkout.session.completed missing ids',
      sessionId: session.id,
    })
    return
  }
  const subscription = await stripe().subscriptions.retrieve(subscriptionId)
  await applySubscription(userId, subscription)
}

async function syncSubscription(
  subscription: Stripe.Subscription,
): Promise<void> {
  const userId = subscription.metadata?.['userId']
  if (userId) {
    await applySubscription(userId, subscription)
    return
  }
  // Fall back to looking up by customer id (e.g., admin-created subs).
  const customerId =
    typeof subscription.customer === 'string'
      ? subscription.customer
      : subscription.customer.id
  const user = await prisma.user.findUnique({
    where: { stripeCustomerId: customerId },
  })
  if (!user) {
    logBilling({
      message: 'subscription event for unknown user',
      subscriptionId: subscription.id,
      customerId,
    })
    return
  }
  await applySubscription(user.id, subscription)
}

async function applySubscription(
  userId: string,
  subscription: Stripe.Subscription,
): Promise<void> {
  const tier = inferTier(subscription)
  const status = subscription.status
  const isActive = status === 'active' || status === 'trialing'
  // current_period_end is on the first item in newer Stripe SDKs; fall back
  // to the top-level shape for older payload variants.
  const periodEndUnix =
    subscription.items.data[0]?.current_period_end ??
    (subscription as unknown as { current_period_end?: number })
      .current_period_end ??
    null
  const periodEnd = periodEndUnix ? new Date(periodEndUnix * 1000) : null

  await prisma.user.update({
    where: { id: userId },
    data: {
      stripeSubscriptionId: subscription.id,
      subscriptionTier: isActive ? tier : 'free',
      subscriptionStatus: status,
      subscriptionPeriodEnd: periodEnd,
    },
  })
}

function inferTier(subscription: Stripe.Subscription): SubscriptionTier {
  // Prefer metadata.tier set when we created the subscription; fall back to
  // matching the price id against our configured map.
  const meta = subscription.metadata?.['tier'] as SubscriptionTier | undefined
  if (meta === 'pro') return meta

  const priceId = subscription.items.data[0]?.price.id
  if (!priceId) return 'free'
  return tierForPriceId(priceId)
}

/* ===========================================================
 * Logging
 * =========================================================== */

function logBilling(record: Record<string, unknown>): void {
  console.log(JSON.stringify({ scope: 'billing', ...record }))
}
