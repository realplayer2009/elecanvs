/**
 * @elecanvs/dsh-utils — Shared Node.js helpers for elecanvs DeepSeek Harness (dsh) plugins.
 */

export {
  DshToolError,
  formatDshToolError,
  isDshToolError,
  normalizeToolError,
  toModelErrorMessage,
} from './errors.js'
export type { DshErrorCode, DshToolErrorOptions } from './errors.js'

export { assertSafePath, resolveSafePath } from './paths.js'
export type { SafePathResult } from './paths.js'

export { compileParameterSchema, createRootDirConfig } from './schema.js'
export type { RootDirPluginConfig, StandardSchemaResult, StandardSchemaV1 } from './schema.js'

export { computeDocumentHash, writeDocumentAtomic, writeTextAtomic } from './atomic.js'
export type { WriteDocumentOptions, WriteDocumentResult } from './atomic.js'

export { loadDoc } from './document.js'
export type { LoadedDocument } from './document.js'
