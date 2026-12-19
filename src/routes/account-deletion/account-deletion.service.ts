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

  // Pro is a one-time purchase — there is no subscription to cancel. Delete
  // the Stripe Customer BEFORE the user row so we don't strand their PII in
  // Stripe with no way to find it (the row holding stripeCustomerId is
  // gone). A missing/already-deleted customer is fine; anything else
  // (network, 5xx) fails loudly so we don't silently leave data behind.
  if (currentUser.stripeCustomerId) {
    try {
      await stripe().customers.del(currentUser.stripeCustomerId)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const benign = /resource_missing|No such customer/i
      if (!benign.test(message)) {
        console.error(
          JSON.stringify({
            scope: 'account-deletion',
            event: 'stripe.customer.delete.failed',
            userId: currentUser.id,
            customerId: currentUser.stripeCustomerId,
            error: message,
          }),
        )
        throw new AppError(
          'Could not remove your billing record. Please try again.',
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
  }

  return allDeletedData
}
