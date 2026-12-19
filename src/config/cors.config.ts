import { cors } from 'hono/cors'

type CORSOptions = Parameters<typeof cors>[0]

// CORS_ORIGIN lets us point the API at whatever domain is hosting the web app
// (e.g. a Railway-generated *.up.railway.app URL before DNS is live). Falls
// back to localhost in dev and the production domain otherwise. Comma-separated
// values are supported so staging + production can share one deployment.
const defaultOrigin =
  process.env.NODE_ENV === 'development'
    ? 'http://localhost:3000'
    : 'https://milsimlab.io'

const allowedOrigins = (process.env.CORS_ORIGIN || defaultOrigin)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

export const corsConfig: CORSOptions = {
  origin: allowedOrigins,
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'Cookie'],
  maxAge: 600,
  credentials: true,
}
