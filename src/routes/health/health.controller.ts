import { Hono } from 'hono'

import { APP_VERSION } from '../../config/version.config.js'
import { getDetailedHealthReport } from './health.service.js'

export const healthRoute = new Hono().basePath('health')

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

/**
 * Detailed health check with system monitoring
 */
healthRoute.get('/detailed', async (c) => {
  const healthReport = await getDetailedHealthReport()
  const statusCode = healthReport.status === 'healthy' ? 200 : 503

  return c.json(healthReport, statusCode)
})
