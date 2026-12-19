import { env } from 'node:process'

import { APP_VERSION } from '../../config/version.config.js'
import { prisma } from '../../db/prisma.js'

interface HealthCheck {
  status: 'healthy' | 'unhealthy' | 'warning'
  responseTime?: number
  error?: string
  heapUsed?: string
  heapTotal?: string
  rss?: string
  missingVariables?: string[]
}

export async function getDetailedHealthReport() {
  const startTime = Date.now()

  const checks: Record<string, HealthCheck> = {}

  // Database connectivity check. A dead database should produce a structured
  // 503 report, not an unhandled 500 from the global error handler.
  const dbStart = Date.now()
  try {
    await prisma.$queryRaw`SELECT 1`
    checks['database'] = {
      status: 'healthy',
      responseTime: Date.now() - dbStart,
    }
  } catch {
    checks['database'] = {
      status: 'unhealthy',
      responseTime: Date.now() - dbStart,
      error: 'Database unreachable',
    }
  }

  // Memory usage check
  const memoryUsage = process.memoryUsage()

  checks['memory'] = {
    status: memoryUsage.heapUsed < 500 * 1024 * 1024 ? 'healthy' : 'warning', // 500MB threshold
    heapUsed: `${Math.round(memoryUsage.heapUsed / 1024 / 1024)}MB`,
    heapTotal: `${Math.round(memoryUsage.heapTotal / 1024 / 1024)}MB`,
    rss: `${Math.round(memoryUsage.rss / 1024 / 1024)}MB`,
  }

  // Environment variables check
  const requiredEnvVars = ['DATABASE_URL']

  const missingEnvVars = requiredEnvVars.filter((envVar) => !env[envVar])

  checks['environment'] = {
    status: missingEnvVars.length === 0 ? 'healthy' : 'unhealthy',
    missingVariables: missingEnvVars,
  }

  // Overall status
  const overallStatus = Object.values(checks).every(
    (check) => check.status === 'healthy' || check.status === 'warning',
  )
    ? 'healthy'
    : 'unhealthy'

  const health = {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    version: APP_VERSION,
    environment: env.NODE_ENV || 'development',
    uptime: process.uptime(),
    checks,
    responseTime: Date.now() - startTime,
  }

  return health
}
