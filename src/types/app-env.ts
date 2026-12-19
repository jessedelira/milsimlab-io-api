import type { User } from '../../generated/prisma/client.js'

/**
 * Variables set on the Hono context by middleware and read by handlers.
 * Declaring them once lets every router and middleware share the same
 * typings (`new Hono<AppEnv>()`, `createMiddleware<AppEnv>()`) instead of
 * repeating `{ Variables: ... }` at each call site.
 */
export interface AppVariables {
  user: User
  userSessionId: string
}

export type AppEnv = { Variables: AppVariables }
