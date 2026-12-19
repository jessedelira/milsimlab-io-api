import { Hono } from 'hono'

import { APP_VERSION } from '../../config/version.config.js'
import type { AppEnv } from '../../types/app-env.js'

export const healthRoute = new Hono<AppEnv>().basePath('health')

/**
 * Simple health check endpoint
 */
healthRoute.get('/', (c) =>
  c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: APP_VERSION,
  }),
)
