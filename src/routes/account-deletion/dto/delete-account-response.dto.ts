/**
 * The deleted user row, trimmed to fields that are safe to echo back. Never
 * return the password hash, Stripe ids, or session data in an API response.
 */
export type DeleteAccountResponseDto = {
  deletedSessionsCount: number
  deletedUser: { id: string; username: string; email: string }
  stripeSubscriptionCanceled: boolean
}
