import Zen from '@aikidosec/firewall'
import { getCookie } from 'hono/cookie'
import { defineMiddleware } from 'hono/handler'

import { SESSION_COOKIE_NAME } from '../config/auth.config.js'
import { prisma } from '../db/prisma.js'
import type { AppEnv } from '../types/app-env.js'
import { AppError } from '../util/error-handler.js'
import { HTTP_STATUS } from '../util/http-status.enum.js'

export const requireUserSession = defineMiddleware<AppEnv>(async (c, next) => {
  const sessionId = getCookie(c, SESSION_COOKIE_NAME)

  if (!sessionId) {
    throw new AppError('Unauthorized', HTTP_STATUS.UNAUTHORIZED)
  }

  const userSession = await prisma.userSession.findUnique({
    where: { id: sessionId },
    include: { user: true },
  })

  if (!userSession || new Date() > userSession.expiresAt) {
    throw new AppError('Session expired or invalid', HTTP_STATUS.UNAUTHORIZED)
  }

  c.set('user', userSession.user)
  c.set('userSessionId', userSession.id)
  Zen.setUser({ id: userSession.user.id })
  await next()
})
