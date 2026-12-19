import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z, ZodError } from 'zod'

import { Prisma } from '../../generated/prisma/client.js'
import { HTTP_STATUS } from './http-status.enum.js'

export class AppError extends Error {
  public statusCode: HTTP_STATUS

  constructor(
    message?: string,
    statusCode: HTTP_STATUS = HTTP_STATUS.INTERNAL_SERVER_ERROR,
    cause?: unknown,
  ) {
    super(message)
    this.statusCode = statusCode
    this.cause = cause
  }
}

interface ErrorResponse {
  error: string
  details?: unknown
}

function mapHTTPExceptionStatus(status: number): HTTP_STATUS {
  if (Object.values(HTTP_STATUS).includes(status as HTTP_STATUS)) {
    return status as HTTP_STATUS
  }

  return HTTP_STATUS.INTERNAL_SERVER_ERROR
}

// Error handlers - separated by type
function handleZodError(error: ZodError, c: Context) {
  return c.json<ErrorResponse>(
    { error: 'Validation failed', details: z.flattenError(error) },
    HTTP_STATUS.BAD_REQUEST,
  )
}

function handleHTTPException(error: HTTPException, c: Context) {
  return c.json<ErrorResponse>(
    { error: error.message },
    mapHTTPExceptionStatus(error.status),
  )
}

function handleAppError(error: AppError, c: Context) {
  return c.json<ErrorResponse>({ error: error.message }, error.statusCode)
}

function handleUnknownError(_error: Error, c: Context) {
  return c.json<ErrorResponse>(
    { error: 'Internal server error' },
    HTTP_STATUS.INTERNAL_SERVER_ERROR,
  )
}

// Human-readable logging: one header line, then the (possibly multi-line)
// message, an actionable hint, and a stack only for real server errors.
function statusOf(error: Error): HTTP_STATUS {
  if (error instanceof AppError) return error.statusCode
  if (error instanceof HTTPException) {
    return mapHTTPExceptionStatus(error.status)
  }
  if (error instanceof ZodError) return HTTP_STATUS.BAD_REQUEST
  return HTTP_STATUS.INTERNAL_SERVER_ERROR
}

function firstAppFrame(stack?: string): string | undefined {
  return stack
    ?.split('\n')
    .map((line) => line.trim())
    .find((line) => line.includes('/src/') && !line.includes('node_modules'))
}

// `error.stack` starts with "Name: message" (which may be multi-line for
// Prisma). Drop that prefix and keep only the `at ...` frames.
function stackFrames(error: Error): string | undefined {
  const lines = error.stack?.split('\n')
  if (!lines) return
  const firstFrame = lines.findIndex((line) => /^\s+at /.test(line))
  return firstFrame === -1 ? undefined : lines.slice(firstFrame).join('\n')
}

function formatCause(cause: unknown): string {
  if (cause instanceof Error) return cause.message
  if (typeof cause === 'string') return cause
  return JSON.stringify(cause)
}

function hintFor(error: Error): string | undefined {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return
  switch (error.code) {
    case 'P2022':
      return 'Database schema is out of date. Run `npm run migrate:dev`.'
    case 'P1001':
      return 'Cannot reach the database. Is Postgres running (`docker compose up -d`)?'
    case 'P2002':
      return 'Unique constraint violated. The value is already in use.'
    default:
      return `Prisma error code ${error.code}. See https://pris.ly/d/error-reference.`
  }
}

function logError(error: Error, c: Context) {
  const status = statusOf(error)
  const time = new Date().toISOString().slice(11, 19)

  console.error(
    `\n[${time}] ${c.req.method} ${c.req.path} -> ${status} ${error.constructor.name}`,
  )

  // Prisma puts a multi-line code snippet in `message`; keep the newlines
  // readable instead of escaping them into one giant JSON line.
  const message = error.message.trim()
  if (message) {
    console.error(
      message
        .split('\n')
        .map((line) => (line ? `  ${line}` : ''))
        .join('\n'),
    )
  }

  if (error.cause !== undefined) {
    console.error(`  cause: ${formatCause(error.cause)}`)
  }

  const hint = hintFor(error)
  if (hint) console.error(`  hint: ${hint}`)

  if (status >= 500) {
    const stack = stackFrames(error)
    if (stack) console.error(stack)
  } else {
    const frame = firstAppFrame(error.stack)
    if (frame) console.error(`  ${frame}`)
  }
}

// Main error handler
export function errorHandler(error: Error, c: Context) {
  logError(error, c)

  if (error instanceof ZodError) {
    return handleZodError(error, c)
  }

  if (error instanceof HTTPException) {
    return handleHTTPException(error, c)
  }

  if (error instanceof AppError) {
    return handleAppError(error, c)
  }

  return handleUnknownError(error, c)
}
