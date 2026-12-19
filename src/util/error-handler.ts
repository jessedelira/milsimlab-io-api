import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z, ZodError } from 'zod'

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

// Structured logging
function logError(error: Error, c: Context) {
  const logData = {
    timestamp: new Date().toISOString(),
    path: c.req.path,
    method: c.req.method,
    errorType: error.constructor.name,
    message: error.message,
    cause: error.cause,
    stack: error.stack,
  }

  console.error('[Error Handler]:', JSON.stringify(logData, null, 2))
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
