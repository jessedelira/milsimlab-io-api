import { createMiddleware } from 'hono/factory'

import type { User } from '../../generated/prisma/client.js'
import { AppError } from '../util/error-handler.js'
import { HTTP_STATUS } from '../util/http-status.enum.js'

/**
 * Must be used AFTER requireUserSession — it expects `user` to be on the
 * context. Rejects with 403 if the user hasn't verified their email yet.
 */
export const requireVerifiedEmail = createMiddleware<{
  Variables: { user: User }
}>(async (c, next) => {
  const user = c.get('user')
  if (!user.emailVerifiedAt) {
    throw new AppError(
      'Verify your email address before continuing.',
      HTTP_STATUS.FORBIDDEN,
    )
  }
  await next()
})
