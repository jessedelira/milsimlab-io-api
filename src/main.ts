import { env } from 'node:process'

import Zen from '@aikidosec/firewall'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { secureHeaders } from 'hono/secure-headers'

import { corsConfig } from './config/cors.config.js'
import { prisma } from './db/prisma.js'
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
import type { AppEnv } from './types/app-env.js'
import { errorHandler } from './util/error-handler.js'
import { logRoutesOnStartUp } from './util/route-logger.js'

const app = new Hono<AppEnv>()

// Global error + 404 handlers. Both return JSON so the client's
// `{ error }` interceptor works for every response, not just handler ones.
app.onError(errorHandler)
app.notFound((c) => c.json({ error: 'Not found', path: c.req.path }, 404))

// Middleware order matters:
//   1. CORS first, so even rate-limit / body-limit rejections carry CORS
//      headers (otherwise browsers report an opaque network error).
//   2. Security headers and request logging.
//   3. Rate limiting before any body is read.
//   4. Body size cap — uploads go straight to object storage via presigned
//      URLs, so JSON bodies are small and a 1 MB ceiling is generous.
app.use('*', cors(corsConfig))
app.use('*', secureHeaders())
app.use('*', logger(customLoggerMiddleware))
app.use('*', rateLimiterMiddleware)
app.use(
  '*',
  bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ error: 'Request body too large' }, 413),
  }),
)

// Zen rate limiting and user blocking. Must come after the middleware above
// and before the routes are registered.
Zen.addHonoMiddleware(app)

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

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log('🚀 Server started successfully', {
    port: info.port,
    environment: env.NODE_ENV || 'development',
    nodeVersion: process.version,
    pid: process.pid,
  })
})

// Railway sends SIGTERM on deploy. Stop accepting connections, let in-flight
// requests finish, then close the Prisma pool so Postgres doesn't hold idle
// sessions for a process that no longer exists.
function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down…`)
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0))
  })
  // Never hang a deploy if a connection refuses to drain.
  setTimeout(() => process.exit(0), 10_000).unref()
}

process.once('SIGINT', () => shutdown('SIGINT'))
process.once('SIGTERM', () => shutdown('SIGTERM'))
