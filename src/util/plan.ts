import type { User } from '../../generated/prisma/client.js'

// Length of the no-card free trial every new account gets at sign-up. After
// it lapses (and with no active Pro term) the account is read-only.
export const TRIAL_DAYS = 14

/**
 * True while the user's trial window is still open. New accounts get
 * trialEndsAt = sign-up + TRIAL_DAYS (see auth.service registerUser).
 */
export function isInTrial(user: User, now: Date = new Date()): boolean {
  return user.trialEndsAt != null && user.trialEndsAt.getTime() > now.getTime()
}

/**
 * True once the user has bought Pro. Pro is a one-time lifetime purchase —
 * it never expires (see billing.service applyProPurchase).
 */
export function hasPro(user: User): boolean {
  return user.proPurchasedAt != null
}

/**
 * True while the optional Supporter subscription's paid period is running.
 * Supporter does not gate app features — it buys priority support and direct
 * feature requests (see billing.service syncSupporterSubscription).
 */
export function isSupporter(user: User, now: Date = new Date()): boolean {
  return (
    user.supporterUntil != null && user.supporterUntil.getTime() > now.getTime()
  )
}

/**
 * The single gate that matters: may this user create/edit configs and use
 * paid features (workshop lookup, campaign guide, collections)? True during
 * the trial or forever after buying Pro. When the trial lapses without a
 * purchase the account drops to read-only — it can still view and export
 * existing data.
 */
export function hasFullAccess(user: User, now: Date = new Date()): boolean {
  return hasPro(user) || isInTrial(user, now)
}

/**
 * Milliseconds left in the trial, clamped at 0. Returns 0 for users with no
 * trial set or an expired one. Handy for a UI countdown.
 */
export function trialMsRemaining(user: User, now: Date = new Date()): number {
  if (!user.trialEndsAt) return 0
  return Math.max(0, user.trialEndsAt.getTime() - now.getTime())
}
