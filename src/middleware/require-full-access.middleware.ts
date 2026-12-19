import { defineMiddleware } from 'hono/handler'

import type { AppEnv } from '../types/app-env.js'
import { AppError } from '../util/error-handler.js'
import { HTTP_STATUS } from '../util/http-status.enum.js'
import { hasFullAccess } from '../util/plan.js'

/**
 * Must be used AFTER requireUserSession. Rejects read-only users (trial
 * lapsed and no active subscription) with 402 so the client can route them
 * to checkout. Users in their trial window or with an active subscription
 * pass through.
 */
export const requireFullAccess = defineMiddleware<AppEnv>(async (c, next) => {
  const user = c.get('user')
  if (!hasFullAccess(user)) {
    throw new AppError(
      'Your trial has ended. Subscribe to keep creating and editing.',
      HTTP_STATUS.PAYMENT_REQUIRED,
    )
  }
  await next()
})
