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

export {
  computeDocumentHash,
  writeDocumentAtomic,
  writeTextAtomic,
  writeValidatedDocumentAtomic,
} from './atomic.js'
export type { WriteDocumentOptions, WriteDocumentResult } from './atomic.js'

export { loadDoc } from './document.js'
export type { LoadDocOptions, LoadedDocument } from './document.js'

export { WriteGateway, extensionOf, hasAllowedExtension } from './gateway.js'
export {
  DEFAULT_MAX_DOCUMENT_BYTES,
  DEFAULT_MAX_READ_BYTES,
  DEFAULT_MAX_TEXT_BYTES,
} from './limits.js'
export type {
  DocumentWriteRequest,
  TextWriteRequest,
  WriteGatewayFailure,
  WriteGatewayMode,
  WriteGatewayOptions,
  WriteGatewayResult,
  WriteGatewaySuccess,
} from './gateway.js'

export { classifyElecanvsWrite, createWriteApprovalListener } from './writeApproval.js'
export type {
  WriteApprovalDecision,
  WriteApprovalRequest,
  WriteApprovalClassifier,
  PreToolExecutionLike,
  PreToolDecisionLike,
} from './writeApproval.js'

export { resolveSessionRoot, ToolRootScope } from './runtime.js'
export type {
  DshToolExecutionContextLike,
  DshWorkingDirectoryContextLike,
  DshWorkingDirectoryLike,
  ResolveSessionRootOptions,
} from './runtime.js'

export {
  createEvidenceSet,
  extractEvidence,
  formatEvidenceViolation,
  validateEvidenceReferences,
  validatePlanEvidenceReferences,
  validateToolEvidenceReferences,
} from './evidenceGuard.js'
export type {
  EvidenceKind,
  EvidenceSet,
  EvidenceSets,
  EvidenceValidationOptions,
  EvidenceValidationResult,
  EvidenceViolation,
} from './evidenceGuard.js'
