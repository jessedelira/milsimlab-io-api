import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { deleteAllUserAccountInformation } from './account-deletion.service.js'
import {
  type DeleteAccountRequestDto,
  DeleteAccountRequestSchema,
} from './dto/delete-account-request.dto.js'

export const accountDeletionRoute = new Hono().basePath('account/deletion')

accountDeletionRoute.post(
  '/',
  requireUserSession,
  zValidator('json', DeleteAccountRequestSchema),
  async (c) => {
    const currentUser = c.get('user')
    const deleteAccountDto: DeleteAccountRequestDto = c.req.valid('json')
    const deletedInformation = await deleteAllUserAccountInformation(
      currentUser,
      deleteAccountDto,
    )

    return c.json(deletedInformation)
  },
)
