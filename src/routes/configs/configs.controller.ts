import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'

import { requireFullAccess } from '../../middleware/require-full-access.middleware.js'
import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import {
  createConfig,
  deleteConfig,
  disableShareLink,
  duplicateConfig,
  enableShareLink,
  getConfig,
  listConfigs,
  listRevisions,
  updateConfig,
} from './configs.service.js'
import {
  type CreateConfigDto,
  CreateConfigSchema,
} from './dto/create-config.dto.js'
import {
  type UpdateConfigDto,
  UpdateConfigSchema,
} from './dto/update-config.dto.js'

const idParam = z.object({ id: z.string().min(1) })

export const configsRoute = new Hono().basePath('configs')

configsRoute.get('/', requireUserSession, requireVerifiedEmail, async (c) => {
  const user = c.get('user')
  const rows = await listConfigs(user)
  return c.json({ configs: rows })
})

configsRoute.get(
  '/:id',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const config = await getConfig(user, id)
    return c.json({ config })
  },
)

configsRoute.post(
  '/',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('json', CreateConfigSchema),
  async (c) => {
    const user = c.get('user')
    const dto: CreateConfigDto = c.req.valid('json')
    const config = await createConfig(user, dto)
    return c.json({ config }, HTTP_STATUS.CREATED)
  },
)

configsRoute.put(
  '/:id',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  zValidator('json', UpdateConfigSchema),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const dto: UpdateConfigDto = c.req.valid('json')
    const config = await updateConfig(user, id, dto)
    return c.json({ config })
  },
)

configsRoute.delete(
  '/:id',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    await deleteConfig(user, id)
    return c.body(null, 204)
  },
)

configsRoute.post(
  '/:id/duplicate',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const config = await duplicateConfig(user, id)
    return c.json({ config }, HTTP_STATUS.CREATED)
  },
)

// Newest-first change log ("revision history") for a config.
configsRoute.get(
  '/:id/revisions',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const revisions = await listRevisions(user, id)
    return c.json({ revisions })
  },
)

// Enable (or fetch) the public, read-only share link for this config's
// operation guide. Owner-only, full access required. Viewing the link is
// public — see routes/share.
configsRoute.post(
  '/:id/share',
  requireUserSession,
  requireVerifiedEmail,
  requireFullAccess,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const shareToken = await enableShareLink(user, id)
    return c.json({ shareToken })
  },
)

// Revoke the public share link.
configsRoute.delete(
  '/:id/share',
  requireUserSession,
  requireVerifiedEmail,
  requireFullAccess,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    await disableShareLink(user, id)
    return c.body(null, 204)
  },
)
