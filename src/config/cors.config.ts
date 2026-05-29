import { cors } from 'hono/cors'

type CORSOptions = Parameters<typeof cors>[0]

// CORS_ORIGIN lets us point the API at whatever domain is hosting the web app
// (e.g. a Railway-generated *.up.railway.app URL before DNS is live). Falls
// back to localhost in dev and the production domain otherwise.
const corsOrigin =
  process.env.CORS_ORIGIN ||
  (process.env.NODE_ENV === 'development'
    ? 'http://localhost:3000'
    : 'https://milsimlab.io')

export const corsConfig: CORSOptions = {
  origin: corsOrigin,
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowHeaders: ['Content-Type', 'Authorization', 'Cookie'],
  exposeHeaders: ['Content-Length', 'X-Kuma-Revision'],
  maxAge: 600,
  credentials: true,
}
