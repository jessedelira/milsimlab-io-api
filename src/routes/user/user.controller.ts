import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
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

export const userRoute = new Hono().basePath('user')

userRoute.get(
  '/:userId',
  requireUserSession,
  zValidator('param', z.object({ userId: z.string() })),
  async (c) => {
    const currentUser = c.get('user')
    const { userId } = c.req.valid('param')

    const user = await getUserById(currentUser, userId)

    return c.json({
      id: user.id,
      username: user.username,
      email: user.email,
    })
  },
)

/* ===========================================================
 * Email change (two-step)
 * =========================================================== */

userRoute.post(
  '/email/request-change',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('json', RequestEmailChangeSchema),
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
  zValidator('json', ConfirmEmailChangeSchema),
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
  zValidator('json', ChangePasswordSchema),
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
  zValidator('json', ChangeUsernameSchema),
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
