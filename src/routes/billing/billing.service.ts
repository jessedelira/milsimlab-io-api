import type Stripe from 'stripe'

import { Prisma } from '../../../generated/prisma/client.js'
import type { User } from '../../../generated/prisma/client.js'
import {
  APP_URL,
  PRO_TERM_DAYS,
  stripePriceId,
} from '../../config/stripe.config.js'
import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { stripe } from '../../util/stripe.js'

/* ===========================================================
 * Public API
 * =========================================================== */

/**
 * Starts a one-time Pro purchase. mode: 'payment' — a single charge, no
 * subscription and no card kept on file. Buying while a Pro term is still
 * running is allowed and stacks: the new term is added on top of the time
 * left (see applyProPurchase).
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
      await handlePaidCheckout(event.data.object)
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
 * Grants one Pro term. If a term is still running, the new one stacks on top
 * of the remaining time — nobody loses days they already paid for by
 * renewing early.
 */
async function applyProPurchase(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) {
    logBilling({ message: 'paid checkout for unknown user', userId })
    return
  }

  const now = new Date()
  const base =
    user.proExpiresAt && user.proExpiresAt.getTime() > now.getTime()
      ? user.proExpiresAt
      : now
  const proExpiresAt = new Date(
    base.getTime() + PRO_TERM_DAYS * 24 * 60 * 60 * 1000,
  )

  await prisma.user.update({ where: { id: userId }, data: { proExpiresAt } })

  logBilling({
    message: 'pro purchase applied',
    userId,
    proExpiresAt: proExpiresAt.toISOString(),
  })
}

/* ===========================================================
 * Logging
 * =========================================================== */

function logBilling(record: Record<string, unknown>): void {
  console.log(JSON.stringify({ scope: 'billing', ...record }))
}
