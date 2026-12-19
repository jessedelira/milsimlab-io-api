import { env } from 'node:process'

import type { Context } from 'hono'
import { defineMiddleware } from 'hono/handler'

import type { AppEnv } from '../types/app-env.js'
import { HTTP_STATUS } from '../util/http-status.enum.js'

interface RateLimitBucket {
  count: number
  resetAt: number
}

// In-memory sliding-window counters. Good enough for a single API instance;
// move to Redis/Postgres if the API is ever horizontally scaled.
const buckets = new Map<string, RateLimitBucket>()
const MAX_TRACKED_CLIENTS = 10_000

function clientIp(c: Context): string {
  // Behind Railway's proxy the socket address is the proxy, so prefer the
  // forwarded headers. The left-most entry is the original client.
  const forwarded = c.req.header('x-forwarded-for')
  return (
    forwarded?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    c.req.header('cf-connecting-ip') ||
    'unknown'
  )
}

function pruneExpiredBuckets(now: number): void {
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) {
      buckets.delete(key)
    }
  }
}

export const rateLimiterMiddleware = defineMiddleware<AppEnv>(
  async (c, next) => {
    const windowMs = Number(env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000
    const maxRequests = Number(env.RATE_LIMIT_MAX_REQUESTS) || 2000
    const now = Date.now()
    const key = clientIp(c)

    let bucket = buckets.get(key)
    if (!bucket || now >= bucket.resetAt) {
      // Bound memory if a flood of unique IPs arrives between prunes.
      if (buckets.size >= MAX_TRACKED_CLIENTS) {
        pruneExpiredBuckets(now)
      }
      bucket = { count: 0, resetAt: now + windowMs }
      buckets.set(key, bucket)
    }

    bucket.count += 1

    c.header('X-RateLimit-Limit', String(maxRequests))
    c.header(
      'X-RateLimit-Remaining',
      String(Math.max(0, maxRequests - bucket.count)),
    )
    c.header('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)))

    if (bucket.count > maxRequests) {
      c.header(
        'Retry-After',
        String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))),
      )
      return c.json(
        { error: 'Too many requests, please try again later.' },
        HTTP_STATUS.TOO_MANY_REQUESTS,
      )
    }

    await next()
  },
)
