import { Hono } from 'hono'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import type { AppEnv } from '../../types/app-env.js'
import { HTTP_STATUS } from '../../util/http-status.enum.js'
import { validator } from '../../util/validator.js'
import { deleteAllUserAccountInformation } from './account-deletion.service.js'
import { DeleteAccountRequestSchema } from './dto/delete-account-request.dto.js'

export const accountDeletionRoute = new Hono<AppEnv>().basePath(
  'account/deletion',
)

accountDeletionRoute.post(
  '/',
  requireUserSession,
  validator('json', DeleteAccountRequestSchema),
  async (c) => {
    const currentUser = c.get('user')
    const deleteAccountDto = c.req.valid('json')
    const deletedInformation = await deleteAllUserAccountInformation(
      currentUser,
      deleteAccountDto,
    )

    return c.json(deletedInformation, HTTP_STATUS.OK)
  },
)
