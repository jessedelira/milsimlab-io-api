import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'

import { requireFullAccess } from '../../middleware/require-full-access.middleware.js'
import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import {
  type LookupModDto,
  LookupModSchema,
} from './dto/lookup.dto.js'
import {
  type SearchModsDto,
  SearchModsSchema,
} from './dto/search.dto.js'
import { lookupMod, searchMods } from './workshop.service.js'

export const workshopRoute = new Hono().basePath('workshop')

workshopRoute.post(
  '/lookup',
  requireUserSession,
  requireVerifiedEmail,
  // Workshop lookup is a full-access feature: available during the trial and
  // to active subscribers, blocked (402) once the account is read-only.
  requireFullAccess,
  zValidator('json', LookupModSchema),
  async (c) => {
    const user = c.get('user')
    const { modIdOrUrl }: LookupModDto = c.req.valid('json')
    const mod = await lookupMod(user, modIdOrUrl)
    return c.json({ mod })
  },
)

workshopRoute.post(
  '/search',
  requireUserSession,
  requireVerifiedEmail,
  requireFullAccess,
  zValidator('json', SearchModsSchema),
  async (c) => {
    const { query }: SearchModsDto = c.req.valid('json')
    const hits = await searchMods(query)
    return c.json({ hits })
  },
)
