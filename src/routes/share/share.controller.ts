import { Hono } from 'hono'
import { z } from 'zod'

import type { AppEnv } from '../../types/app-env.js'
import { validator } from '../../util/validator.js'
import { getPublicGuide } from './share.service.js'

// PUBLIC routes — intentionally NO requireUserSession. Anyone with the
// unguessable token can read the operation guide.
export const shareRoute = new Hono<AppEnv>().basePath('share')

const tokenParam = z.object({ token: z.string().min(1).max(255) })

shareRoute.get('/:token', validator('param', tokenParam), async (c) => {
  const { token } = c.req.valid('param')
  const guide = await getPublicGuide(token)
  return c.json({ guide })
})
