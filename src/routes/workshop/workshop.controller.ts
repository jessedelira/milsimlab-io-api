import { Hono } from 'hono'

import { requireFullAccess } from '../../middleware/require-full-access.middleware.js'
import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import type { AppEnv } from '../../types/app-env.js'
import { validator } from '../../util/validator.js'
import { LookupModSchema } from './dto/lookup.dto.js'
import { SearchModsSchema } from './dto/search.dto.js'
import { lookupMod, searchMods } from './workshop.service.js'

export const workshopRoute = new Hono<AppEnv>().basePath('workshop')

workshopRoute.post(
  '/lookup',
  requireUserSession,
  requireVerifiedEmail,
  // Workshop lookup is a full-access feature: available during the trial and
  // to active subscribers, blocked (402) once the account is read-only.
  requireFullAccess,
  validator('json', LookupModSchema),
  async (c) => {
    const user = c.get('user')
    const { modIdOrUrl } = c.req.valid('json')
    const mod = await lookupMod(user, modIdOrUrl)
    return c.json({ mod })
  },
)

workshopRoute.post(
  '/search',
  requireUserSession,
  requireVerifiedEmail,
  requireFullAccess,
  validator('json', SearchModsSchema),
  async (c) => {
    const { query } = c.req.valid('json')
    const hits = await searchMods(query)
    return c.json({ hits })
  },
)
