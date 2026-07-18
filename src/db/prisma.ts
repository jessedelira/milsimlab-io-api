import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'

import { PrismaClient } from '../../generated/prisma/client.js'

const connectionString = `${process.env.DATABASE_URL}`

// PrismaPg passes this straight to node-postgres' Pool. The pg defaults are
// dangerous in production: wait forever for a pool slot, no query timeouts,
// and no TCP keepalive — so when Postgres restarts, the stale half-open
// sockets make every request hang indefinitely until the API is redeployed
// (this took login down on 2026-07-18). These settings make dead connections
// fail fast and get evicted so the pool heals itself.
const adapter = new PrismaPg({
  connectionString,
  // Fail a checkout instead of queueing forever when the pool is starved.
  connectionTimeoutMillis: 10_000,
  // Abort queries stuck on a dead socket (client-side) …
  query_timeout: 30_000,
  // … and cap runaway queries server-side too.
  statement_timeout: 30_000,
  // Detect half-open peers after a DB restart instead of hanging on them.
  keepAlive: true,
})
const prisma = new PrismaClient({ adapter })

export { prisma }
