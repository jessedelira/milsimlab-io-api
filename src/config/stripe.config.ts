export type SubscriptionTier = 'free' | 'pro'
export type PaidTier = Exclude<SubscriptionTier, 'free'>

export const APP_URL = process.env.APP_URL || 'http://localhost:3000'

// Read at call time (not module load) so env-file changes are picked up after
// the next request without rebooting the dev server. Param shape preserved
// for forward compat if more paid tiers ever come back.
export function stripePriceId(_tier: PaidTier): string {
  return process.env.STRIPE_PRO_PRICE_ID || ''
}

export function tierForPriceId(priceId: string): SubscriptionTier {
  if (priceId === process.env.STRIPE_PRO_PRICE_ID) return 'pro'
  return 'free'
}
