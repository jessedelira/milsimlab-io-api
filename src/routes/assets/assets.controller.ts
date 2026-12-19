import { Hono } from 'hono'
import { z } from 'zod'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import type { AppEnv } from '../../types/app-env.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { validator } from '../../util/validator.js'
import {
  confirmAsset,
  deleteAsset,
  listAssets,
  requestUploadUrl,
} from './assets.service.js'
import { ConfirmAssetSchema, UploadUrlSchema } from './dto/upload-url.dto.js'

// Mounted under /configs/:configId/assets so the asset routes live next to
// their parent config — but kept in their own module file for clarity.
export const assetsRoute = new Hono<AppEnv>().basePath(
  'configs/:configId/assets',
)

const configParam = z.object({ configId: z.string().min(1) })
const assetParam = z.object({
  configId: z.string().min(1),
  assetId: z.string().min(1),
})

assetsRoute.get(
  '/',
  requireUserSession,
  requireVerifiedEmail,
  validator('param', configParam),
  async (c) => {
    const user = c.get('user')
    const { configId } = c.req.valid('param')
    const assets = await listAssets(user, configId)
    return c.json({ assets })
  },
)

assetsRoute.post(
  '/upload-url',
  requireUserSession,
  requireVerifiedEmail,
  validator('param', configParam),
  validator('json', UploadUrlSchema),
  async (c) => {
    const user = c.get('user')
    const { configId } = c.req.valid('param')
    const dto = c.req.valid('json')
    const result = await requestUploadUrl(user, configId, dto)
    return c.json(result)
  },
)

assetsRoute.post(
  '/',
  requireUserSession,
  requireVerifiedEmail,
  validator('param', configParam),
  validator('json', ConfirmAssetSchema),
  async (c) => {
    const user = c.get('user')
    const { configId } = c.req.valid('param')
    const dto = c.req.valid('json')
    const asset = await confirmAsset(user, configId, dto)
    return c.json({ asset }, HTTP_STATUS.CREATED)
  },
)

assetsRoute.delete(
  '/:assetId',
  requireUserSession,
  requireVerifiedEmail,
  validator('param', assetParam),
  async (c) => {
    const user = c.get('user')
    const { configId, assetId } = c.req.valid('param')
    await deleteAsset(user, configId, assetId)
    return c.body(null, 204)
  },
)
