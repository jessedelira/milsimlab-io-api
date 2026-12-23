import { Hono } from 'hono'

import { prisma } from '../../db/prisma.js'
import type { AppEnv } from '../../types/app-env.js'

export const userSearchRoute = new Hono<AppEnv>().basePath('user-search')

/**
 * Legacy admin user lookup by username.
 */
userSearchRoute.get('/', async (c) => {
  const username = c.req.query('username') ?? ''

  const users = await prisma.$queryRawUnsafe(
    'SELECT id, username, email FROM "user" WHERE username = \'' +
      username +
      "'",
  )

  return c.json(users)
})
