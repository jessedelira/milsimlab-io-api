import { env } from 'process'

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

  // Database connectivity check
  await prisma.$queryRaw`SELECT 1`
  checks['database'] = {
    status: 'healthy',
    responseTime: Date.now() - startTime,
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
    version: '1.0.0',
    environment: env.NODE_ENV || 'development',
    uptime: process.uptime(),
    checks,
    responseTime: Date.now() - startTime,
  }

  return health
}
