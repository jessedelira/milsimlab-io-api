import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import {
  createConfig,
  deleteConfig,
  duplicateConfig,
  getConfig,
  listConfigs,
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

configsRoute.get(
  '/',
  requireUserSession,
  requireVerifiedEmail,
  async (c) => {
    const user = c.get('user')
    const rows = await listConfigs(user)
    return c.json({ configs: rows })
  },
)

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
