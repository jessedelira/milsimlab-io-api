import { Hono } from 'hono'
import type Stripe from 'stripe'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { stripe } from '../../util/stripe.js'
import {
  createCheckoutSession,
  createPortalSession,
  createSupporterCheckoutSession,
  handleWebhookEvent,
} from './billing.service.js'

export const billingRoute = new Hono().basePath('billing')

billingRoute.post('/create-checkout-session', requireUserSession, async (c) => {
  const user = c.get('user')
  const url = await createCheckoutSession(user)
  return c.json({ url })
})

billingRoute.post(
  '/create-supporter-checkout-session',
  requireUserSession,
  async (c) => {
    const user = c.get('user')
    const url = await createSupporterCheckoutSession(user)
    return c.json({ url })
  },
)

// Billing portal: where Supporters update their card or cancel.
billingRoute.post('/create-portal-session', requireUserSession, async (c) => {
  const user = c.get('user')
  const url = await createPortalSession(user)
  return c.json({ url })
})

/**
 * Stripe webhook. Reads the raw body for signature verification — must NOT
 * have global JSON-parsing middleware running upstream.
 */
billingRoute.post('/webhook', async (c) => {
  const signature = c.req.header('stripe-signature')
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!signature || !secret) {
    throw new AppError(
      'Missing webhook signature or secret.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }
  const rawBody = await c.req.raw.text()
  let event: Stripe.Event
  try {
    event = stripe().webhooks.constructEvent(rawBody, signature, secret)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'invalid signature'
    // 400 on signature failures — Stripe expects this and won't keep retrying.
    throw new AppError(
      `Webhook signature verification failed: ${message}`,
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  // Handler errors are logged but the webhook still responds 200 so Stripe
  // doesn't enter a retry storm over a bug on our side. The processed-events
  // table makes re-driving an event a deliberate operator action
  // (delete the row, then `stripe events resend evt_...`).
  try {
    await handleWebhookEvent(event)
  } catch (err) {
    console.error(
      JSON.stringify({
        scope: 'billing',
        message: 'webhook handler failed',
        stripeEventId: event.id,
        type: event.type,
        error: err instanceof Error ? err.message : String(err),
      }),
    )
  }
  return c.json({ received: true })
})
