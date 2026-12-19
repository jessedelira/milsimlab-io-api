import Stripe from 'stripe'

let cached: Stripe | null = null

// Pin the API version so an SDK upgrade can't silently change payload shapes
// our webhook handlers depend on. Bump intentionally; verify the
// `Subscription`, `Invoice`, and `Checkout.Session` shapes after a bump.
// stripe-node only types its own release's API version, so this must match the
// installed SDK (stripe 23.x -> 2026-12-16.endive).
const STRIPE_API_VERSION = '2026-12-16.endive'

/**
 * Lazy-initialized Stripe client. Throws if STRIPE_SECRET_KEY is missing.
 * Lazy so the API can still boot in dev without billing configured.
 */
export function stripe(): Stripe {
  if (cached) return cached
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) {
    throw new Error(
      'STRIPE_SECRET_KEY is not configured; billing endpoints disabled.',
    )
  }
  cached = new Stripe(key, { apiVersion: STRIPE_API_VERSION })
  return cached
}
