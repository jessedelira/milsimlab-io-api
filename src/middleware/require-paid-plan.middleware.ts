import { createMiddleware } from 'hono/factory'

import type { User } from '../../generated/prisma/client.js'
import { AppError } from '../util/error-handler.js'
import { HTTP_STATUS } from '../util/http-status.enum.js'
import { isPaidTier } from '../util/plan.js'

/**
 * Must be used AFTER requireUserSession. Rejects free-tier users with 402
 * so the client can route them to the checkout page.
 */
export const requirePaidPlan = createMiddleware<{
  Variables: { user: User }
}>(async (c, next) => {
  const user = c.get('user')
  if (!isPaidTier(user)) {
    throw new AppError(
      'This feature is part of the Pro plan.',
      HTTP_STATUS.PAYMENT_REQUIRED,
    )
  }
  await next()
})
