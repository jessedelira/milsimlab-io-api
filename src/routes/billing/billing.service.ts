import type Stripe from 'stripe'

import { Prisma } from '../../../generated/prisma/client.js'
import type { User } from '../../../generated/prisma/client.js'
import {
  APP_URL,
  stripePriceId,
  stripeSupporterPriceId,
} from '../../config/stripe.config.js'
import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { isSupporter } from '../../util/plan.js'
import { stripe } from '../../util/stripe.js'

/* ===========================================================
 * Public API
 * =========================================================== */

/**
 * Starts a one-time Pro purchase. mode: 'payment' — a single charge, no
 * subscription and no card kept on file. Pro is a lifetime unlock, so a user
 * who already owns it is refused rather than allowed to pay twice for
 * nothing.
 */
export async function createCheckoutSession(user: User): Promise<string> {
  const priceId = stripePriceId()
  if (!priceId) {
    throw new AppError(
      'No Stripe price configured for Pro.',
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
    )
  }

  // Re-read the user so we're not making decisions on stale session-cached
  // data (e.g., they may have purchased in another tab).
  const fresh = await prisma.user.findUnique({ where: { id: user.id } })
  if (!fresh) {
    throw new AppError('User not found.', HTTP_STATUS.NOT_FOUND)
  }
  if (fresh.proPurchasedAt) {
    throw new AppError('You already have Pro.', HTTP_STATUS.CONFLICT)
  }

  const customerId = await getOrCreateCustomerId(fresh)

  const session = await stripe().checkout.sessions.create({
    mode: 'payment',
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${APP_URL}/checkout/done?status=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${APP_URL}/checkout/done?status=cancel`,
    client_reference_id: fresh.id,
    metadata: { userId: fresh.id },
  })

  if (!session.url) {
    throw new AppError(
      'Stripe did not return a checkout URL.',
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
    )
  }
  return session.url
}

/**
 * Starts the optional Supporter subscription ($10/year): priority support
 * and direct feature requests. mode: 'subscription' — renews yearly until
 * canceled (via the billing portal). Refused while a Supporter period is
 * already running.
 */
export async function createSupporterCheckoutSession(
  user: User,
): Promise<string> {
  const priceId = stripeSupporterPriceId()
  if (!priceId) {
    throw new AppError(
      'No Stripe price configured for Supporter.',
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
    )
  }

  const fresh = await prisma.user.findUnique({ where: { id: user.id } })
  if (!fresh) {
    throw new AppError('User not found.', HTTP_STATUS.NOT_FOUND)
  }
  if (isSupporter(fresh)) {
    throw new AppError(
      'You already have an active Supporter subscription.',
      HTTP_STATUS.CONFLICT,
    )
  }

  const customerId = await getOrCreateCustomerId(fresh)

  const session = await stripe().checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${APP_URL}/checkout/done?status=success&plan=supporter&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${APP_URL}/checkout/done?status=cancel`,
    client_reference_id: fresh.id,
    metadata: { userId: fresh.id },
    // Stamped onto the Subscription itself so every later
    // customer.subscription.* event carries the user id.
    subscription_data: { metadata: { userId: fresh.id } },
  })

  if (!session.url) {
    throw new AppError(
      'Stripe did not return a checkout URL.',
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
    )
  }
  return session.url
}

/**
 * Stripe Billing Portal session — where Supporters update their card or
 * cancel. Only meaningful for users who have a Stripe Customer.
 */
export async function createPortalSession(user: User): Promise<string> {
  const fresh = await prisma.user.findUnique({ where: { id: user.id } })
  if (!fresh?.stripeCustomerId) {
    throw new AppError('No billing record to manage.', HTTP_STATUS.NOT_FOUND)
  }
  const session = await stripe().billingPortal.sessions.create({
    customer: fresh.stripeCustomerId,
    return_url: `${APP_URL}/profile`,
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
      const session = event.data.object
      // Supporter checkouts (mode: 'subscription') are activated by the
      // customer.subscription.* events, not here — the session completing
      // says nothing about the subscription's ongoing state.
      if (session.mode !== 'payment') {
        logBilling({
          message: 'subscription checkout completed',
          sessionId: session.id,
        })
        return
      }
      // Card payments are 'paid' immediately. Delayed methods (bank debits
      // etc.) complete as 'unpaid' and settle later via
      // checkout.session.async_payment_succeeded.
      if (session.payment_status === 'paid') {
        await handlePaidCheckout(session)
      } else {
        logBilling({
          message: 'checkout completed, awaiting async payment',
          sessionId: session.id,
        })
      }
      return
    }
    case 'checkout.session.async_payment_succeeded': {
      if (event.data.object.mode === 'payment') {
        await handlePaidCheckout(event.data.object)
      }
      return
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      await syncSupporterSubscription(event.data.object)
      return
    }
    case 'checkout.session.async_payment_failed': {
      const session = event.data.object
      logBilling({
        message: 'async payment failed',
        stripeEventId: event.id,
        sessionId: session.id,
        userId: session.client_reference_id ?? session.metadata?.['userId'],
      })
      return
    }
    default:
      // Ignored — Stripe sends many events we don't care about.
      return
  }
}

async function handlePaidCheckout(
  session: Stripe.Checkout.Session,
): Promise<void> {
  const userId = session.client_reference_id ?? session.metadata?.['userId']
  if (!userId) {
    logBilling({
      message: 'paid checkout session missing userId',
      sessionId: session.id,
    })
    return
  }
  await applyProPurchase(userId)
}

/**
 * Grants lifetime Pro, stamped with the purchase time. Idempotent: a repeat
 * grant (duplicate webhook delivery) keeps the original timestamp.
 */
async function applyProPurchase(userId: string): Promise<void> {
  const result = await prisma.user.updateMany({
    where: { id: userId, proPurchasedAt: null },
    data: { proPurchasedAt: new Date() },
  })

  if (result.count === 0) {
    logBilling({
      message: 'paid checkout for unknown or already-Pro user',
      userId,
    })
    return
  }

  logBilling({ message: 'pro purchase applied', userId })
}

/**
 * Mirrors the Supporter subscription's state onto the user. Active or
 * trialing → access until the current period end (renewals arrive as
 * customer.subscription.updated with a new period end). Any other status
 * (canceled, unpaid, incomplete…) → access ends now.
 */
async function syncSupporterSubscription(
  subscription: Stripe.Subscription,
): Promise<void> {
  const userId =
    subscription.metadata?.['userId'] ??
    (await userIdForCustomer(subscription.customer))
  if (!userId) {
    logBilling({
      message: 'subscription event for unknown user',
      subscriptionId: subscription.id,
    })
    return
  }

  const status = subscription.status
  const isActive = status === 'active' || status === 'trialing'
  // current_period_end lives on the first item in newer Stripe SDKs; fall
  // back to the top-level shape for older payload variants.
  const periodEndUnix =
    subscription.items.data[0]?.current_period_end ??
    (subscription as unknown as { current_period_end?: number })
      .current_period_end ??
    null

  const supporterUntil =
    isActive && periodEndUnix ? new Date(periodEndUnix * 1000) : new Date()

  await prisma.user.update({
    where: { id: userId },
    data: { supporterUntil, stripeSubscriptionId: subscription.id },
  })

  logBilling({
    message: 'supporter subscription synced',
    userId,
    subscriptionId: subscription.id,
    status,
    supporterUntil: supporterUntil.toISOString(),
  })
}

async function userIdForCustomer(
  customer: Stripe.Subscription['customer'],
): Promise<string | null> {
  const customerId = typeof customer === 'string' ? customer : customer.id
  const user = await prisma.user.findUnique({
    where: { stripeCustomerId: customerId },
  })
  return user?.id ?? null
}

/* ===========================================================
 * Logging
 * =========================================================== */

function logBilling(record: Record<string, unknown>): void {
  console.log(JSON.stringify({ scope: 'billing', ...record }))
}
