import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'

import { getPublicGuide } from './share.service.js'

// PUBLIC routes — intentionally NO requireUserSession. Anyone with the
// unguessable token can read the operation guide.
export const shareRoute = new Hono().basePath('share')

const tokenParam = z.object({ token: z.string().min(1) })

shareRoute.get('/:token', zValidator('param', tokenParam), async (c) => {
  const { token } = c.req.valid('param')
  const guide = await getPublicGuide(token)
  return c.json({ guide })
})
