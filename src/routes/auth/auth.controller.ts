import { Hono } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'

import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE,
} from '../../config/auth.config.js'
import { RESEND_COOLDOWN_SECONDS } from '../../config/email.config.js'
import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import type { AppEnv } from '../../types/app-env.js'
import { sendVerificationCode } from '../../util/email.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { validator } from '../../util/validator.js'
import {
  canResendVerification,
  createVerificationCode,
  deleteUserSession,
  getEnrichedUser,
  login,
  registerUser,
  verifyEmailCode,
} from './auth.service.js'
import { LoginUserSchema } from './dto/login-user.dto.js'
import { RegisterUserSchema } from './dto/register-user.dto.js'
import { VerifyEmailSchema } from './dto/verify-email.dto.js'

export const authRoute = new Hono<AppEnv>().basePath('auth')

const sessionCookieOptions = {
  httpOnly: true,
  path: '/',
  maxAge: SESSION_MAX_AGE,
  sameSite: 'Strict',
  secure: true,
} as const

authRoute.post(
  '/register',
  validator('json', RegisterUserSchema),
  async (c) => {
    const registerUserDto = c.req.valid('json')
    const createdUser = await registerUser(registerUserDto)
    const { password: _password, ...userWithoutPassword } = createdUser

    return c.json(
      { success: true, user: userWithoutPassword },
      HTTP_STATUS.CREATED,
    )
  },
)

authRoute.post('/login', validator('json', LoginUserSchema), async (c) => {
  const loginUserDto = c.req.valid('json')
  const userAgent = c.req.header('user-agent')
  const loginResult = await login(loginUserDto, userAgent)

  const { password: _password, ...userWithoutPassword } = loginResult.user

  setCookie(
    c,
    SESSION_COOKIE_NAME,
    loginResult.userSession.id,
    sessionCookieOptions,
  )

  return c.json({ user: userWithoutPassword })
})

authRoute.get('/session', requireUserSession, async (c) => {
  const user = c.get('user')

  const enrichedUser = await getEnrichedUser(user)

  const { password: _password, ...enrichedUserWithoutPassword } = enrichedUser

  return c.json({ authenticated: true, user: enrichedUserWithoutPassword })
})

authRoute.post(
  '/verify-email',
  requireUserSession,
  validator('json', VerifyEmailSchema),
  async (c) => {
    const user = c.get('user')
    const { code } = c.req.valid('json')
    const verified = await verifyEmailCode(user.id, code)
    const { password: _password, ...userWithoutPassword } = verified
    return c.json({ user: userWithoutPassword })
  },
)

authRoute.post('/resend-verification', requireUserSession, async (c) => {
  const user = c.get('user')
  if (user.emailVerifiedAt) {
    throw new AppError('Email already verified.', HTTP_STATUS.BAD_REQUEST)
  }
  const allowed = await canResendVerification(user.id)
  if (!allowed) {
    throw new AppError(
      `Wait ${RESEND_COOLDOWN_SECONDS}s between resends.`,
      HTTP_STATUS.TOO_MANY_REQUESTS,
    )
  }
  const code = await createVerificationCode(user.id)
  await sendVerificationCode(user.email, code, user.username)
  return c.json({ success: true })
})

authRoute.post('/logout', requireUserSession, async (c) => {
  const userSessionId = c.get('userSessionId')

  await deleteUserSession(userSessionId)

  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: '/',
    secure: true,
    sameSite: 'Strict',
  })

  return c.json({ success: true })
})
