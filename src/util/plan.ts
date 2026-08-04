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
 * True while a purchased Pro term is still running. Pro is a one-time
 * purchase, not a subscription — each purchase extends proExpiresAt by one
 * term (see billing.service). When it passes, access lapses until the user
 * buys again.
 */
export function hasActivePro(user: User, now: Date = new Date()): boolean {
  return (
    user.proExpiresAt != null && user.proExpiresAt.getTime() > now.getTime()
  )
}

/**
 * The single gate that matters: may this user create/edit configs and use
 * paid features (workshop lookup, campaign guide, collections)? True during
 * the trial OR while a Pro term is running. When both lapse the account
 * drops to read-only — it can still view and export existing data.
 */
export function hasFullAccess(user: User, now: Date = new Date()): boolean {
  return hasActivePro(user, now) || isInTrial(user, now)
}

/**
 * Milliseconds left in the trial, clamped at 0. Returns 0 for users with no
 * trial set or an expired one. Handy for a UI countdown.
 */
export function trialMsRemaining(user: User, now: Date = new Date()): number {
  if (!user.trialEndsAt) return 0
  return Math.max(0, user.trialEndsAt.getTime() - now.getTime())
}
