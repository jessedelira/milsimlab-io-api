import { Hono } from 'hono'
import { z } from 'zod'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import type { AppEnv } from '../../types/app-env.js'
import { validator } from '../../util/validator.js'
import { ChangePasswordSchema } from './dto/change-password.dto.js'
import { ChangeUsernameSchema } from './dto/change-username.dto.js'
import { ConfirmEmailChangeSchema } from './dto/confirm-email-change.dto.js'
import { RequestEmailChangeSchema } from './dto/request-email-change.dto.js'
import {
  changePassword,
  changeUsername,
  confirmEmailChange,
  getUserById,
  requestEmailChange,
} from './user.service.js'

export const userRoute = new Hono<AppEnv>().basePath('user')

userRoute.get(
  '/:userId',
  requireUserSession,
  validator('param', z.object({ userId: z.string().min(1) })),
  async (c) => {
    const currentUser = c.get('user')
    const { userId } = c.req.valid('param')

    // Service enforces userId === current user, so this always returns self.
    const user = await getUserById(currentUser, userId)

    return c.json({ id: user.id, username: user.username, email: user.email })
  },
)

/* ===========================================================
 * Email change (two-step)
 * =========================================================== */

userRoute.post(
  '/email/request-change',
  requireUserSession,
  requireVerifiedEmail,
  validator('json', RequestEmailChangeSchema),
  async (c) => {
    const currentUser = c.get('user')
    const dto = c.req.valid('json')
    await requestEmailChange(currentUser, dto)
    return c.json({ success: true })
  },
)

userRoute.post(
  '/email/confirm-change',
  requireUserSession,
  requireVerifiedEmail,
  validator('json', ConfirmEmailChangeSchema),
  async (c) => {
    const currentUser = c.get('user')
    const dto = c.req.valid('json')
    const updated = await confirmEmailChange(currentUser, dto)
    return c.json({
      user: {
        id: updated.id,
        username: updated.username,
        email: updated.email,
        emailVerifiedAt: updated.emailVerifiedAt,
        dateCreated: updated.dateCreated,
        subscriptionTier: updated.subscriptionTier,
        subscriptionStatus: updated.subscriptionStatus,
        subscriptionPeriodEnd: updated.subscriptionPeriodEnd,
      },
    })
  },
)

/* ===========================================================
 * Password change
 * =========================================================== */

userRoute.post(
  '/password',
  requireUserSession,
  requireVerifiedEmail,
  validator('json', ChangePasswordSchema),
  async (c) => {
    const currentUser = c.get('user')
    const sessionId = c.get('userSessionId')
    const dto = c.req.valid('json')
    await changePassword(currentUser, sessionId, dto)
    return c.json({ success: true })
  },
)

/* ===========================================================
 * Username change
 * =========================================================== */

userRoute.put(
  '/username',
  requireUserSession,
  requireVerifiedEmail,
  validator('json', ChangeUsernameSchema),
  async (c) => {
    const currentUser = c.get('user')
    const dto = c.req.valid('json')
    const updated = await changeUsername(currentUser, dto)
    return c.json({
      user: {
        id: updated.id,
        username: updated.username,
        email: updated.email,
      },
    })
  },
)
