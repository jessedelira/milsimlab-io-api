import type { User } from '../../../generated/prisma/client.js'
import { SESSION_MAX_AGE } from '../../config/auth.config.js'
import {
  CODE_EXPIRY_MINUTES,
  RESEND_COOLDOWN_SECONDS,
} from '../../config/email.config.js'
import { prisma } from '../../db/prisma.js'
import { sendVerificationCode } from '../../util/email.js'
import { AppError } from '../../util/error-handler.js'
import { hashPassword, verifyPassword } from '../../util/hashing.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { TRIAL_DAYS } from '../../util/plan.js'
import type { LoginUserDto } from './dto/login-user.dto.js'
import type { RegisterUserDto } from './dto/register-user.dto.js'

export async function registerUser(registerUserDto: RegisterUserDto) {
  const existingUser = await prisma.user.findFirst({
    where: {
      OR: [
        { username: registerUserDto.username },
        { email: registerUserDto.email },
      ],
    },
  })

  if (existingUser) {
    const message =
      existingUser.username === registerUserDto.username
        ? 'Username already taken'
        : 'Email already registered'
    throw new AppError(message, HTTP_STATUS.CONFLICT)
  }

  const hashed = await hashPassword(registerUserDto.password)
  // Every new account starts a 14-day, no-card full-access trial. When it
  // lapses (and they haven't subscribed) the account drops to read-only.
  const trialEndsAt = new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000)
  const createdUser = await prisma.user.create({
    data: {
      username: registerUserDto.username,
      email: registerUserDto.email,
      password: hashed,
      trialEndsAt,
    },
  })

  // Generate + send first verification code. If sending fails, log but don't
  // roll back the account — the user can resend from /verify-email.
  try {
    const code = await createVerificationCode(createdUser.id)
    await sendVerificationCode(
      createdUser.email,
      code,
      createdUser.username,
    )
  } catch (err) {
    console.error('[register] verification email failed', err)
  }

  return createdUser
}

/**
 * Invalidate any active codes for this user and issue a fresh 6-digit one.
 * Returns the plaintext code (caller is responsible for sending it).
 */
export async function createVerificationCode(userId: string): Promise<string> {
  // Mark prior unused codes as used so they can't be reused.
  await prisma.emailVerificationCode.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  })

  const code = generateNumericCode(6)
  const expiresAt = new Date(Date.now() + CODE_EXPIRY_MINUTES * 60 * 1000)
  await prisma.emailVerificationCode.create({
    data: { userId, code, expiresAt },
  })

  return code
}

export async function canResendVerification(userId: string): Promise<boolean> {
  const lastCode = await prisma.emailVerificationCode.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  })
  if (!lastCode) return true
  const ageMs = Date.now() - lastCode.createdAt.getTime()
  return ageMs >= RESEND_COOLDOWN_SECONDS * 1000
}

export async function verifyEmailCode(
  userId: string,
  code: string,
): Promise<User> {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw new AppError('User not found', HTTP_STATUS.NOT_FOUND)
  if (user.emailVerifiedAt) {
    return user // already verified — idempotent
  }

  const match = await prisma.emailVerificationCode.findFirst({
    where: { userId, code, usedAt: null },
  })
  if (!match) {
    throw new AppError('Invalid code.', HTTP_STATUS.BAD_REQUEST)
  }
  if (match.expiresAt.getTime() < Date.now()) {
    throw new AppError(
      'Code expired. Request a new one.',
      HTTP_STATUS.BAD_REQUEST,
    )
  }

  const now = new Date()
  await prisma.emailVerificationCode.update({
    where: { id: match.id },
    data: { usedAt: now },
  })
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { emailVerifiedAt: now },
  })
  return updated
}

function generateNumericCode(length: number): string {
  let s = ''
  for (let i = 0; i < length; i++) {
    s += Math.floor(Math.random() * 10).toString()
  }
  return s
}

export async function login(
  loginUserDto: LoginUserDto,
  userAgent: string = '',
) {
  // A real argon2 hash, verified against when the username does not exist so
  // that login response time does not reveal whether a username is registered.
  const dummyHash =
    '$argon2id$v=19$m=65536,t=3,p=4$9TP5Plt1rBpLiAJtG39Peg$9VARloNyLojIqdW5R/htEYpySVuvgBJ5+srYLV0Ys7U'

  const user = await prisma.user.findUnique({
    where: { username: loginUserDto.username },
  })

  // Always run a verification (against the dummy hash when the user is
  // missing) so timing is constant whether or not the username exists.
  const valid = await verifyPassword(
    user?.password ?? dummyHash,
    loginUserDto.password,
  )

  // Check if user exists AND password is valid
  if (!user || !valid) {
    throw new AppError('Invalid credentials', HTTP_STATUS.UNAUTHORIZED)
  }

  // Create session
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000)
  const createdSession = await prisma.userSession.create({
    data: { userId: user.id, userAgent: userAgent || '', expiresAt: expiresAt },
  })

  const sessionInformation = { user: user, userSession: createdSession }

  return sessionInformation
}

export async function getEnrichedUser(currentUser: User) {
  const user = await prisma.user.findUnique({ where: { id: currentUser.id } })

  if (!user) {
    throw new AppError()
  }

  return user
}

export async function deleteUserSession(sessionId: string) {
  await prisma.userSession.delete({ where: { id: sessionId } })
}
