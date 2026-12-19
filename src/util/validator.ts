import { zValidator } from '@hono/zod-validator'
import type { ValidationTargets } from 'hono'
import { z } from 'zod'

/**
 * `zValidator` with a default hook so every validation failure produces the
 * same JSON shape the web client already expects:
 *
 *   { "error": "Validation failed", "details": { ... } }
 *
 * Without a hook `@hono/zod-validator` responds 400 with a raw ZodError,
 * which bypasses `app.onError` and leaks internal schema details.
 */
export function validator<
  T extends z.ZodType,
  Target extends keyof ValidationTargets,
>(target: Target, schema: T) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json(
        { error: 'Validation failed', details: z.flattenError(result.error) },
        400,
      )
    }
  })
}
