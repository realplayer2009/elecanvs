export class OperationError extends Error {
  readonly code: string
  readonly details: Record<string, unknown>

  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.name = 'OperationError'
    this.code = code
    this.details = details
  }
}

export function errorPayload(error: unknown): {
  code: string
  message: string
  [key: string]: unknown
} {
  if (error instanceof OperationError) {
    return { code: error.code, message: error.message, ...error.details }
  }
  return {
    code: 'OPERATION_FAILED',
    message: error instanceof Error ? error.message : String(error),
  }
}

export function asErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
