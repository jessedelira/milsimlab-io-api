import type { User } from '../../generated/prisma/client.js'

// Length of the no-card free trial every new account gets at sign-up. After
// it lapses (and with no active subscription) the account is read-only.
export const TRIAL_DAYS = 14

/**
 * True while the user's trial window is still open. New accounts get
 * trialEndsAt = sign-up + TRIAL_DAYS (see auth.service registerUser).
 */
export function isInTrial(user: User, now: Date = new Date()): boolean {
  return user.trialEndsAt != null && user.trialEndsAt.getTime() > now.getTime()
}

/**
 * True if the user has a live paid subscription. Stripe reports `trialing`
 * for subs created with a trial period and `active` once charged — both
 * count as paid. (We no longer attach a Stripe trial; the trial is app-side.)
 */
export function hasActiveSubscription(user: User): boolean {
  return (
    user.subscriptionTier === 'pro' &&
    (user.subscriptionStatus === 'active' ||
      user.subscriptionStatus === 'trialing')
  )
}

/**
 * The single gate that matters: may this user create/edit configs and use
 * paid features (workshop lookup, campaign guide, collections)? True during
 * the trial OR with an active subscription. When both lapse the account
 * drops to read-only — it can still view and export existing data.
 */
export function hasFullAccess(user: User, now: Date = new Date()): boolean {
  return hasActiveSubscription(user) || isInTrial(user, now)
}

/**
 * Milliseconds left in the trial, clamped at 0. Returns 0 for users with no
 * trial set or an expired one. Handy for a UI countdown.
 */
export function trialMsRemaining(user: User, now: Date = new Date()): number {
  if (!user.trialEndsAt) return 0
  return Math.max(0, user.trialEndsAt.getTime() - now.getTime())
}
