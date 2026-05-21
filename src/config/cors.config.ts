import { cors } from 'hono/cors'

type CORSOptions = Parameters<typeof cors>[0]

export const corsConfig: CORSOptions = {
  origin:
    process.env.NODE_ENV === 'development'
      ? 'http://localhost:3000'
      : 'https://milsimlab.io',
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowHeaders: ['Content-Type', 'Authorization', 'Cookie'],
  exposeHeaders: ['Content-Length', 'X-Kuma-Revision'],
  maxAge: 600,
  credentials: true,
}
