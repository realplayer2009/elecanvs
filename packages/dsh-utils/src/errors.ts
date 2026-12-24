/**
 * Structured error types and standard error codes shared by elecanvs dsh plugins.
 */

export type DshErrorCode =
  | 'PATH_OUTSIDE_ROOT'
  | 'INVALID_PATH'
  | 'DOCUMENT_INVALID'
  | 'REVISION_CONFLICT'
  | 'HASH_CONFLICT'
  | 'WRITE_FAILED'

export interface DshToolErrorOptions {
  code: DshErrorCode
  message: string
  path?: string
  expected?: string
  actual?: string
  suggestion?: string
  cause?: unknown
}

export class DshToolError extends Error {
  readonly code: DshErrorCode
  readonly path?: string
  readonly expected?: string
  readonly actual?: string
  readonly suggestion?: string

  constructor(options: DshToolErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'DshToolError'
    this.code = options.code
    this.path = options.path
    this.expected = options.expected
    this.actual = options.actual
    this.suggestion = options.suggestion
  }
}
