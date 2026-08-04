export const APP_URL = process.env.APP_URL || 'http://localhost:3000'

// Pro is a one-time purchase: one payment buys PRO_TERM_DAYS of full access,
// then the account drops back to read-only until the user buys again. There
// is no subscription and no card on file.
export const PRO_TERM_DAYS = 365

// Read at call time (not module load) so env-file changes are picked up after
// the next request without rebooting the dev server.
export function stripePriceId(): string {
  return process.env.STRIPE_PRO_PRICE_ID || ''
}
