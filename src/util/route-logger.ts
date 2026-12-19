import type { Hono } from 'hono'

import type { AppEnv } from '../types/app-env.js'

export function logRoutesOnStartUp(app: Hono<AppEnv>) {
  // Hono's `app.routes` lists every handler in the chain, so middleware-wrapped
  // routes appear multiple times. Dedupe by method+path for a clean startup log.
  const seen = new Set<string>()
  console.log('Registered routes:')
  for (const route of app.routes) {
    const key = `${route.method} ${route.path}`
    if (seen.has(key)) continue
    seen.add(key)
    console.log(`${route.method.padEnd(6)} ${route.path}`)
  }
}
