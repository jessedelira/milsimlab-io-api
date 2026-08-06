export const APP_URL = process.env.APP_URL || 'http://localhost:3000'

// Pro is a one-time lifetime purchase: one payment unlocks full access
// forever. There is no subscription, no card on file, and nothing expires.

// Supporter is an optional $10/year subscription on top: priority support
// and direct feature requests. It does not gate app features.

// Read at call time (not module load) so env-file changes are picked up after
// the next request without rebooting the dev server.
export function stripePriceId(): string {
  return process.env.STRIPE_PRO_PRICE_ID || ''
}

export function stripeSupporterPriceId(): string {
  return process.env.STRIPE_SUPPORTER_PRICE_ID || ''
}
