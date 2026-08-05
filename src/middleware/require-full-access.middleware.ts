import { createMiddleware } from 'hono/factory'

import type { User } from '../../generated/prisma/client.js'
import { AppError } from '../util/error-handler.js'
import { HTTP_STATUS } from '../util/http-status.enum.js'
import { hasFullAccess } from '../util/plan.js'

/**
 * Must be used AFTER requireUserSession. Rejects read-only users (trial
 * lapsed and Pro never bought) with 402 so the client can route them to
 * checkout. Users in their trial window or who own Pro pass through.
 */
export const requireFullAccess = createMiddleware<{
  Variables: { user: User }
}>(async (c, next) => {
  const user = c.get('user')
  if (!hasFullAccess(user)) {
    throw new AppError(
      'Your access has ended. Get Pro to keep creating and editing.',
      HTTP_STATUS.PAYMENT_REQUIRED,
    )
  }
  await next()
})
