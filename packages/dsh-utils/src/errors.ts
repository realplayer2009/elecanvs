/**
 * Structured error types and standard error codes shared by elecanvs dsh plugins.
 */

export type DshErrorCode =
  | 'PATH_OUTSIDE_ROOT'
  | 'INVALID_PATH'
  | 'INVALID_ARGUMENT'
  | 'FILE_NOT_FOUND'
  | 'FILE_READ_FAILED'
  | 'PERMISSION_DENIED'
  | 'DISK_FULL'
  | 'FILE_TOO_LARGE'
  | 'OUTPUT_TOO_LARGE'
  | 'DOCUMENT_INVALID'
  | 'IMPORT_FAILED'
  | 'PATCH_FAILED'
  | 'REVISION_CONFLICT'
  | 'HASH_CONFLICT'
  | 'WRITE_FAILED'
  | 'EXPECTED_HASH_REQUIRED'
  | 'OVERWRITE_REQUIRED'
  | 'TARGET_EXISTS'
  | 'TARGET_ABSENT'
  | 'WRITE_LOCKED'
  | 'ERC_BLOCKED'
  | 'INVALID_EXTENSION'
  | 'SAME_TARGET'
  | 'WORKING_DIRECTORY_UNAVAILABLE'
  | 'INTERNAL_ERROR'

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

/** True when `err` is one of our structured tool errors (duck-typed for cross-bundle safety). */
export function isDshToolError(err: unknown): err is DshToolError {
  return err instanceof DshToolError
}

/**
 * Render a structured error as a single model-facing line. The dsh ToolRuntime only
 * forwards `error.message` to the model, so every actionable field must live in the message.
 *
 * Example:
 *   [FILE_NOT_FOUND] 文件不存在: missing.elecanvs.json | path=missing.elecanvs.json |
 *   expected=工作区内可读的 .elecanvs.json | actual=ENOENT | suggestion=请确认路径...
 */
export function formatDshToolError(error: DshToolError): string {
  const details: string[] = []
  if (error.path !== undefined) details.push(`path=${error.path}`)
  if (error.expected !== undefined) details.push(`expected=${error.expected}`)
  if (error.actual !== undefined) details.push(`actual=${error.actual}`)
  if (error.suggestion !== undefined) details.push(`suggestion=${error.suggestion}`)
  const head = `[${error.code}] ${error.message}`
  return details.length > 0 ? `${head} | ${details.join(' | ')}` : head
}

/**
 * Coerce any thrown value into a DshToolError whose message is safe and actionable for the model.
 * Already-structured errors keep their code and details (message is formatted once).
 */
export function normalizeToolError(
  error: unknown,
  fallback: { code?: DshErrorCode; path?: string; suggestion?: string } = {},
): DshToolError {
  if (isDshToolError(error)) {
    return new DshToolError({
      code: error.code,
      message: formatDshToolError(error),
      ...(error.path !== undefined ? { path: error.path } : {}),
      ...(error.expected !== undefined ? { expected: error.expected } : {}),
      ...(error.actual !== undefined ? { actual: error.actual } : {}),
      ...(error.suggestion !== undefined ? { suggestion: error.suggestion } : {}),
      cause: error,
    })
  }
  const raw = error instanceof Error ? error.message : String(error)
  const code = fallback.code ?? 'INTERNAL_ERROR'
  const suggestion =
    fallback.suggestion ?? '请检查参数与工作区状态后重试；若问题持续，请报告工具名与输入参数'
  const wrapped = new DshToolError({
    code,
    message: raw,
    ...(fallback.path !== undefined ? { path: fallback.path } : {}),
    suggestion,
    cause: error,
  })
  // Format once so even unexpected errors reach the model with code/suggestion attached.
  return new DshToolError({
    code,
    message: formatDshToolError(wrapped),
    ...(fallback.path !== undefined ? { path: fallback.path } : {}),
    suggestion,
    cause: error,
  })
}

/** Convenience: normalize then format into the single-line model-facing message. */
export function toModelErrorMessage(
  error: unknown,
  fallback: { code?: DshErrorCode; path?: string; suggestion?: string } = {},
): string {
  return normalizeToolError(error, fallback).message
}
