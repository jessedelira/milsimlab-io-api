import { Hono } from 'hono'

import { requireUserSession } from '../../middleware/require-user-session.middleware.js'
import { requireVerifiedEmail } from '../../middleware/require-verified-email.middleware.js'
import type { AppEnv } from '../../types/app-env.js'
import { validator } from '../../util/validator.js'
import { LookupServerSchema } from './dto/lookup.dto.js'
import { SearchServersSchema } from './dto/search.dto.js'
import { lookupServer, searchServers } from './servers.service.js'

export const serversRoute = new Hono<AppEnv>().basePath('servers')

serversRoute.post(
  '/lookup',
  requireUserSession,
  requireVerifiedEmail,
  // Feeds "Copy from existing server" — the result is only useful for
  // creating a config, so gate it like config creation.
  validator('json', LookupServerSchema),
  async (c) => {
    const { ip, port } = c.req.valid('json')
    const server = await lookupServer(ip, port)
    return c.json({ server })
  },
)

serversRoute.get(
  '/search',
  requireUserSession,
  requireVerifiedEmail,
  validator('query', SearchServersSchema),
  async (c) => {
    const { q } = c.req.valid('query')
    const servers = await searchServers(q)
    return c.json({ servers })
  },
)
