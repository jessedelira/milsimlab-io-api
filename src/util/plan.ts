import type { User } from '../../generated/prisma/client.js'

/**
 * True while the Supporter subscription's paid period is running.
 * Supporter is a $10/year badge/donation — it does not gate app features.
 * Stripe renewals push `supporterUntil` to the new period end (see
 * billing.service syncSupporterSubscription).
 */
export function isSupporter(user: User, now: Date = new Date()): boolean {
  return (
    user.supporterUntil != null && user.supporterUntil.getTime() > now.getTime()
  )
}
