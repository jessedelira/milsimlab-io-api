import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import {
  confirmAsset,
  deleteAsset,
  listAssets,
  requestUploadUrl,
} from './assets.service.js'
import {
  ConfirmAssetSchema,
  UploadUrlSchema,
  type ConfirmAssetDto,
  type UploadUrlDto,
} from './dto/upload-url.dto.js'

// Mounted under /configs/:configId/assets so the asset routes live next to
// their parent config — but kept in their own module file for clarity.
export const assetsRoute = new Hono().basePath('configs/:configId/assets')

const configParam = z.object({ configId: z.string().min(1) })
const assetParam = z.object({
  configId: z.string().min(1),
  assetId: z.string().min(1),
})

assetsRoute.get(
  '/',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', configParam),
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
  zValidator('param', configParam),
  zValidator('json', UploadUrlSchema),
  async (c) => {
    const user = c.get('user')
    const { configId } = c.req.valid('param')
    const dto: UploadUrlDto = c.req.valid('json')
    const result = await requestUploadUrl(user, configId, dto)
    return c.json(result)
  },
)

assetsRoute.post(
  '/',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', configParam),
  zValidator('json', ConfirmAssetSchema),
  async (c) => {
    const user = c.get('user')
    const { configId } = c.req.valid('param')
    const dto: ConfirmAssetDto = c.req.valid('json')
    const asset = await confirmAsset(user, configId, dto)
    return c.json({ asset }, HTTP_STATUS.CREATED)
  },
)

assetsRoute.delete(
  '/:assetId',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', assetParam),
  async (c) => {
    const user = c.get('user')
    const { configId, assetId } = c.req.valid('param')
    await deleteAsset(user, configId, assetId)
    return c.body(null, 204)
  },
)
