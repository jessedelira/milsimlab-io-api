import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { z } from 'zod'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import {
  createConfigInCollection,
  importIntoCollection,
} from '../configs/configs.service.js'
import {
  CreateConfigSchema,
  type CreateConfigDto,
} from '../configs/dto/create-config.dto.js'
import {
  acceptInvitation,
  createCollection,
  declineInvitation,
  deleteCollection,
  getCollection,
  inviteMember,
  listCollections,
  listPendingInvitations,
  removeMember,
  updateCollection,
} from './collections.service.js'
import {
  CreateCollectionSchema,
  InviteMemberSchema,
  UpdateCollectionSchema,
  type CreateCollectionDto,
  type InviteMemberDto,
  type UpdateCollectionDto,
} from './dto/create-collection.dto.js'

const idParam = z.object({ id: z.string().min(1) })
const memberParam = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
})
const ImportConfigSchema = z.object({
  sourceConfigId: z.string().min(1),
})

export const collectionsRoute = new Hono().basePath('collections')

collectionsRoute.get(
  '/',
  requireUserSession,
  requireVerifiedEmail,
  async (c) => {
    const user = c.get('user')
    const rows = await listCollections(user)
    return c.json({ collections: rows })
  },
)

/**
 * Pending invitations for the current user (collections they've been invited
 * to but haven't accepted yet). Lives under /invitations rather than /:id so
 * it can be a single fetch on /collections page load.
 */
collectionsRoute.get(
  '/invitations',
  requireUserSession,
  requireVerifiedEmail,
  async (c) => {
    const user = c.get('user')
    const invitations = await listPendingInvitations(user)
    return c.json({ invitations })
  },
)

collectionsRoute.post(
  '/:id/accept',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    await acceptInvitation(user, id)
    return c.body(null, 204)
  },
)

collectionsRoute.post(
  '/:id/decline',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    await declineInvitation(user, id)
    return c.body(null, 204)
  },
)

collectionsRoute.get(
  '/:id',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const collection = await getCollection(user, id)
    return c.json({ collection })
  },
)

collectionsRoute.post(
  '/',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('json', CreateCollectionSchema),
  async (c) => {
    const user = c.get('user')
    const dto: CreateCollectionDto = c.req.valid('json')
    const collection = await createCollection(user, dto)
    return c.json({ collection }, HTTP_STATUS.CREATED)
  },
)

collectionsRoute.put(
  '/:id',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  zValidator('json', UpdateCollectionSchema),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const dto: UpdateCollectionDto = c.req.valid('json')
    const collection = await updateCollection(user, id, dto)
    return c.json({ collection })
  },
)

collectionsRoute.delete(
  '/:id',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    await deleteCollection(user, id)
    return c.body(null, 204)
  },
)

/**
 * Create a config directly in the collection. Pro + member required.
 * Distinct from POST /api/configs (which always creates a personal config).
 */
collectionsRoute.post(
  '/:id/configs',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  zValidator('json', CreateConfigSchema),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const dto: CreateConfigDto = c.req.valid('json')
    const config = await createConfigInCollection(user, id, dto)
    return c.json({ config }, HTTP_STATUS.CREATED)
  },
)

/**
 * Import an existing personal config into the collection as a *copy*.
 * The original personal config stays untouched and the collection copy
 * gets a new id — editing one never affects the other.
 */
collectionsRoute.post(
  '/:id/configs/import',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  zValidator('json', ImportConfigSchema),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const { sourceConfigId } = c.req.valid('json')
    const config = await importIntoCollection(user, id, sourceConfigId)
    return c.json({ config }, HTTP_STATUS.CREATED)
  },
)

collectionsRoute.post(
  '/:id/members',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', idParam),
  zValidator('json', InviteMemberSchema),
  async (c) => {
    const user = c.get('user')
    const { id } = c.req.valid('param')
    const dto: InviteMemberDto = c.req.valid('json')
    const member = await inviteMember(user, id, dto)
    return c.json({ member }, HTTP_STATUS.CREATED)
  },
)

collectionsRoute.delete(
  '/:id/members/:userId',
  requireUserSession,
  requireVerifiedEmail,
  zValidator('param', memberParam),
  async (c) => {
    const user = c.get('user')
    const { id, userId } = c.req.valid('param')
    await removeMember(user, id, userId)
    return c.body(null, 204)
  },
)
