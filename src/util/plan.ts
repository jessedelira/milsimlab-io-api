import type { User } from '../../generated/prisma/client.js'

export const FREE_CONFIG_LIMIT = 3
export const FREE_DAILY_LOOKUP_LIMIT = 5

export type Feature = 'campaignGuide' | 'workshopLookup'

export function isFeatureEnabled(user: User, feature: Feature): boolean {
  if (feature === 'campaignGuide' || feature === 'workshopLookup') {
    return user.subscriptionTier === 'pro'
  }
  return false
}

export function isPaidTier(user: User): boolean {
  return user.subscriptionTier === 'pro'
}

export function isFreeTier(user: User): boolean {
  return user.subscriptionTier === 'free'
}
