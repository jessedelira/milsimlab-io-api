import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'

// requirePaidPlan is still applied to /search below — lookup is free-tier-gated
// via the in-service daily quota instead.
import { requirePaidPlan } from '../../middleware/require-paid-plan.middleware.js'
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
  // NOTE: intentionally NOT requirePaidPlan. Free users get a small daily
  // quota (see FREE_DAILY_LOOKUP_LIMIT) enforced inside lookupMod() —
  // pricing intent is "taste the moat" via direct mod-ID paste, while
  // name-based /search stays Pro-only because each search burns ~5 lookups.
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
  requirePaidPlan,
  zValidator('json', SearchModsSchema),
  async (c) => {
    const { query }: SearchModsDto = c.req.valid('json')
    const hits = await searchMods(query)
    return c.json({ hits })
  },
)
