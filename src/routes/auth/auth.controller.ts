import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'

import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE,
} from '../../config/auth.config.js'
import { RESEND_COOLDOWN_SECONDS } from '../../config/email.config.js'
import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { sendVerificationCode } from '../../util/email.js'
import { AppError } from '../../util/error-handler.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import {
  canResendVerification,
  createVerificationCode,
  deleteUserSession,
  getEnrichedUser,
  login,
  registerUser,
  verifyEmailCode,
} from './auth.service.js'
import { type LoginUserDto, LoginUserSchema } from './dto/login-user.dto.js'
import {
  type RegisterUserDto,
  RegisterUserSchema,
} from './dto/register-user.dto.js'
import {
  type VerifyEmailDto,
  VerifyEmailSchema,
} from './dto/verify-email.dto.js'

export const authRoute = new Hono().basePath('auth')

authRoute.post(
  '/register',
  zValidator('json', RegisterUserSchema),
  async (c) => {
    const registerUserDto: RegisterUserDto = c.req.valid('json')
    const createdUser = await registerUser(registerUserDto)
    const { password: _password, ...userWithoutPassword } = createdUser

    return c.json(
      { success: true, user: userWithoutPassword },
      HTTP_STATUS.CREATED,
    )
  },
)

authRoute.post('/login', zValidator('json', LoginUserSchema), async (c) => {
  const loginUserDto: LoginUserDto = c.req.valid('json')
  const userAgent = c.req.header('user-agent')
  const loginResult = await login(loginUserDto, userAgent)

  const { password: _password, ...userWithoutPassword } = loginResult.user

  c.header(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${loginResult.userSession.id}; HttpOnly; Path=/; Max-Age=${SESSION_MAX_AGE}; SameSite=Strict; Secure`,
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
  zValidator('json', VerifyEmailSchema),
  async (c) => {
    const user = c.get('user')
    const { code }: VerifyEmailDto = c.req.valid('json')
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

authRoute.post('logout', requireUserSession, async (c) => {
  const userSessionId = c.get('userSessionId')

  await deleteUserSession(userSessionId)

  c.header(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict; Secure`,
  )

  return c.json(HTTP_STATUS.OK)
})
