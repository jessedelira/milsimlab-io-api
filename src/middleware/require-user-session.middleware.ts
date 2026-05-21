import { createMiddleware } from 'hono/factory'

import type { User } from '../../generated/prisma/client.js'
import { prisma } from '../db/prisma.js'
import { AppError } from '../util/error-handler.js'
import { HTTP_STATUS } from '../util/http-status.enum.js'

export const requireUserSession = createMiddleware<{
  Variables: { user: User; userSessionId: string }
}>(async (c, next) => {
  const sessionId = c.req.header('cookie')?.match(/session_id=([^;]+)/)?.[1]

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
  await next()
})
