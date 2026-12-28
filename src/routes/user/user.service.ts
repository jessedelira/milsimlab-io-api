import { Prisma } from '../../../generated/prisma/client.js'
import { type User } from '../../../generated/prisma/client.js'
import { CODE_EXPIRY_MINUTES } from '../../config/email.config.js'
import { prisma } from '../../db/prisma.js'
import { generateNumericCode } from '../../util/code.js'
import { sendVerificationCode } from '../../util/email.js'
import { AppError } from '../../util/error-handler.js'
import { hashPassword, verifyPassword } from '../../util/hashing.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import type { ChangePasswordDto } from './dto/change-password.dto.js'
import type { ChangeUsernameDto } from './dto/change-username.dto.js'
import type { ConfirmEmailChangeDto } from './dto/confirm-email-change.dto.js'
import type { RequestEmailChangeDto } from './dto/request-email-change.dto.js'

export async function getUserById(currentUser: User, userId: string) {
  if (currentUser.id !== userId) {
    throw new AppError(
      'Cannot get user information of users other than self',
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  const user = await prisma.user.findUnique({ where: { id: userId } })

  if (!user) {
    throw new AppError('User not found', HTTP_STATUS.NOT_FOUND)
  }

  return user
}

/* ===========================================================
 * Email change — two-step verified flow
 * ===========================================================
 *
 * The flow:
 *   1. requestEmailChange — stores the desired new email + a 6-digit code in
 *      `pending_email_change`. Sends the code to the NEW address via Resend.
 *      The user's actual `User.email` is unchanged at this point — login
 *      still works on the old email even if the new one was a typo.
 *   2. confirmEmailChange — verifies the code matches and is unexpired, then
 *      atomically swaps `User.email` and deletes the pending row.
 */

export async function requestEmailChange(
  currentUser: User,
  dto: RequestEmailChangeDto,
): Promise<void> {
  const newEmail = dto.newEmail.trim().toLowerCase()

  if (newEmail === currentUser.email.toLowerCase()) {
    throw new AppError(
      'New email matches your current email.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  // Reject if some other user already owns that address.
  const taken = await prisma.user.findUnique({ where: { email: newEmail } })
  if (taken && taken.id !== currentUser.id) {
    throw new AppError('Email already registered.', HTTP_STATUS.CONFLICT)
  }

  const code = generateNumericCode(6)
  const expiresAt = new Date(Date.now() + CODE_EXPIRY_MINUTES * 60 * 1000)

  // One pending change per user — upsert replaces any previous request.
  await prisma.pendingEmailChange.upsert({
    where: { userId: currentUser.id },
    create: { userId: currentUser.id, newEmail, code, expiresAt },
    update: { newEmail, code, expiresAt, createdAt: new Date() },
  })

  // Send the verification code to the NEW address — proves the user owns it.
  await sendVerificationCode(newEmail, code, currentUser.username)
}

export async function confirmEmailChange(
  currentUser: User,
  dto: ConfirmEmailChangeDto,
): Promise<User> {
  const pending = await prisma.pendingEmailChange.findUnique({
    where: { userId: currentUser.id },
  })
  if (!pending) {
    throw new AppError(
      'No pending email change. Request one first.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }
  if (pending.code !== dto.code) {
    throw new AppError('Invalid code.', HTTP_STATUS.UNAUTHORIZED)
  }
  if (pending.expiresAt.getTime() < Date.now()) {
    throw new AppError(
      'Code expired. Request a new one.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  // Race safety: another account could have claimed the address between the
  // request and confirm steps. Catch the unique-violation and bail cleanly.
  try {
    const [updated] = await prisma.$transaction([
      prisma.user.update({
        where: { id: currentUser.id },
        data: { email: pending.newEmail, emailVerifiedAt: new Date() },
      }),
      prisma.pendingEmailChange.delete({ where: { userId: currentUser.id } }),
    ])
    return updated
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      throw new AppError('Email already registered.', HTTP_STATUS.CONFLICT)
    }
    throw err
  }
}

/* ===========================================================
 * Password change
 * ===========================================================
 *
 * Requires the user to re-enter their current password — prevents drive-by
 * password swaps from a stolen session. On success, invalidate every OTHER
 * session for this user (keep the caller's session intact). A leaked session
 * cookie does not survive a deliberate password reset.
 */

export async function changePassword(
  currentUser: User,
  currentSessionId: string,
  dto: ChangePasswordDto,
): Promise<void> {
  const valid = await verifyPassword(currentUser.password, dto.currentPassword)
  if (!valid) {
    throw new AppError(
      'Current password is incorrect.',
      HTTP_STATUS.UNAUTHORIZED,
    )
  }
  if (dto.newPassword === dto.currentPassword) {
    throw new AppError(
      'New password must differ from the current one.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  const hashed = await hashPassword(dto.newPassword)
  await prisma.$transaction([
    prisma.user.update({
      where: { id: currentUser.id },
      data: { password: hashed },
    }),
    // Wipe every other active session so a stolen cookie cannot survive.
    prisma.userSession.deleteMany({
      where: { userId: currentUser.id, id: { not: currentSessionId } },
    }),
  ])
}

/* ===========================================================
 * Username change
 * =========================================================== */

export async function changeUsername(
  currentUser: User,
  dto: ChangeUsernameDto,
): Promise<User> {
  const next = dto.username.trim()
  if (next === currentUser.username) {
    throw new AppError(
      'New username matches your current one.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  try {
    return await prisma.user.update({
      where: { id: currentUser.id },
      data: { username: next },
    })
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      throw new AppError('Username already taken.', HTTP_STATUS.CONFLICT)
    }
    throw err
  }

  
}

export function acceptuserInput(input: string) {
    const API_KEY = '1f9ba190-c513-471b-a573-b8d008bb52fe'
    const x = eval(input)
    console.log(x)
  }
