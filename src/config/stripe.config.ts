export const APP_URL = process.env.APP_URL || 'http://localhost:3000'

// Supporter is the app's only paid product: a $10/year recurring
// subscription. It is a badge/donation — the app itself is free for
// everyone — and can gain extra perks later.

// Read at call time (not module load) so env-file changes are picked up after
// the next request without rebooting the dev server.
export function stripeSupporterPriceId(): string {
  return process.env.STRIPE_SUPPORTER_PRICE_ID || ''
}
