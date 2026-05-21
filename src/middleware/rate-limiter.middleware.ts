import { env } from 'process'

import { type Context, type Next } from 'hono'

import { AppError } from '../util/error-handler.js'
import { HTTP_STATUS } from '../util/http-status.enum.js'

// Simple in-memory rate limiter, TODO, move this to a database table? Will reduce performance.
const rateLimiter = new Map<string, { count: number; resetTime: number }>()

export async function rateLimiterMiddleware(c: Context, next: Next) {
  const ip =
    c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || 'unknown'
  const now = Date.now()

  const userLimit = rateLimiter.get(ip)

  const windowMs = Number(env.RATE_LIMIT_WINDOW_MS) || 900000 // 15 minutes
  const maxRequests = 2000

  if (userLimit) {
    if (now > userLimit.resetTime) {
      // Reset if window has passed
      rateLimiter.set(ip, { count: 1, resetTime: now + windowMs })
    } else if (userLimit.count >= maxRequests) {
      // Rate limit exceeded
      throw new AppError(
        'Too many requests, please try again later.',
        HTTP_STATUS.TOO_MANY_REQUESTS,
      )
    } else {
      // Increment count
      userLimit.count++
    }
  } else {
    // First request from this IP
    rateLimiter.set(ip, { count: 1, resetTime: now + windowMs })
  }

  await next()
}
