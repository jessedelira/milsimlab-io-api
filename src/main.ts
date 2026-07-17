import { env } from 'process'

import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'

import { corsConfig } from './config/cors.config.js'
import { customLoggerMiddleware } from './middleware/custom-logger.middleware.js'
import { rateLimiterMiddleware } from './middleware/rate-limiter.middleware.js'
import { accountDeletionRoute } from './routes/account-deletion/account-deletion.controller.js'
import { assetsRoute } from './routes/assets/assets.controller.js'
import { authRoute } from './routes/auth/auth.controller.js'
import { billingRoute } from './routes/billing/billing.controller.js'
import { collectionsRoute } from './routes/collections/collections.controller.js'
import { configsRoute } from './routes/configs/configs.controller.js'
import { healthRoute } from './routes/health/health.controller.js'
import { serversRoute } from './routes/servers/servers.controller.js'
import { shareRoute } from './routes/share/share.controller.js'
import { userRoute } from './routes/user/user.controller.js'
import { workshopRoute } from './routes/workshop/workshop.controller.js'
import { errorHandler } from './util/error-handler.js'
import { logRoutesOnStartUp } from './util/route-logger.js'

const app = new Hono()

// Global error handler
app.onError(errorHandler)

app.use('*', rateLimiterMiddleware)
app.use('*', logger(customLoggerMiddleware))
app.use('*', cors(corsConfig))

const apiRoutes = [
  userRoute,
  authRoute,
  billingRoute,
  configsRoute,
  collectionsRoute,
  assetsRoute,
  workshopRoute,
  serversRoute,
  healthRoute,
  shareRoute,
  accountDeletionRoute,
]

// Add all routes in apiRoutes to Hono app
for (const route of apiRoutes) {
  app.route('/api', route)
}

logRoutesOnStartUp(app)

// Start server
const port = Number(env.PORT) || 3001

serve({ fetch: app.fetch, port }, (info) => {
  console.log('🚀 Server started successfully', {
    port: info.port,
    environment: env.NODE_ENV || 'development',
    nodeVersion: process.version,
    pid: process.pid,
  })
})
