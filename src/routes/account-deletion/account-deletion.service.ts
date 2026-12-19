import type { User } from '../../../generated/prisma/client.js'
import { prisma } from '../../db/prisma.js'
import { AppError } from '../../util/error-handler.js'
import { verifyPassword } from '../../util/hashing.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { stripe } from '../../util/stripe.js'
import type { DeleteAccountRequestDto } from './dto/delete-account-request.dto.js'
import type { DeleteAccountResponseDto } from './dto/delete-account-response.dto.js'

export async function deleteAllUserAccountInformation(
  currentUser: User,
  deleteAccountDto: DeleteAccountRequestDto,
) {
  if (currentUser.id !== deleteAccountDto.userId) {
    throw new AppError(
      'User cannot delete information of another user',
      HTTP_STATUS.FORBIDDEN,
    )
  }

  // Verify password
  const doesInputPwMatchEncryptedPw = await verifyPassword(
    currentUser.password, // hashed password from DB
    deleteAccountDto.password,
  )

  if (!doesInputPwMatchEncryptedPw) {
    throw new AppError('Password incorrect', HTTP_STATUS.UNAUTHORIZED)
  }

  // Cancel the Stripe subscription BEFORE deleting the user row. If we
  // delete first and the Stripe cancel fails, we've orphaned a paid sub
  // with no way to find it (the user row that held the stripeSubscriptionId
  // is gone). Order matters here.
  let stripeSubscriptionCanceled = false
  if (currentUser.stripeSubscriptionId) {
    try {
      await stripe().subscriptions.cancel(currentUser.stripeSubscriptionId)
      stripeSubscriptionCanceled = true
    } catch (err) {
      // If Stripe says the subscription is already canceled or doesn't
      // exist, that's fine — proceed with the deletion. Anything else
      // (network, 5xx) we want to fail loudly so the user sees the error
      // and we don't silently leave a billing zombie.
      const message = err instanceof Error ? err.message : String(err)
      const benign = /resource_missing|No such subscription|already canceled/i
      if (!benign.test(message)) {
        console.error(
          JSON.stringify({
            scope: 'account-deletion',
            event: 'stripe.cancel.failed',
            userId: currentUser.id,
            subscriptionId: currentUser.stripeSubscriptionId,
            error: message,
          }),
        )
        throw new AppError(
          'Could not cancel your subscription. Try again, or use Manage subscription to cancel first.',
          HTTP_STATUS.BAD_GATEWAY,
        )
      }
    }
  }

  // Delete related records
  const deletedSessions = await prisma.userSession.deleteMany({
    where: { userId: deleteAccountDto.userId },
  })

  // Select only public fields — the response is echoed to the client and must
  // never include the password hash or Stripe identifiers.
  const deletedUser = await prisma.user.delete({
    where: { id: deleteAccountDto.userId },
    select: { id: true, username: true, email: true },
  })

  const allDeletedData: DeleteAccountResponseDto = {
    deletedSessionsCount: deletedSessions.count,
    deletedUser,
    stripeSubscriptionCanceled,
  }

  return allDeletedData
}
