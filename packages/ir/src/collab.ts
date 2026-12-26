import {
  diffBranchDocuments,
  hashBranchDocument,
  mergeDocuments,
  type MergeConflict,
  type MergeReport,
  type SemanticDiffEntity,
} from './branching.js'
import { stableJsonStringify } from './changeSet.js'
import type { ElecanvsDocument } from './types.js'
import { validateDocument } from './validate.js'

export const COLLABORATION_SCHEMA_VERSION = '1.0.0' as const
export const DEFAULT_DOCUMENT_LOCK_TTL_MS = 60_000

export type CollaborationErrorCode =
  | 'INVALID_INPUT'
  | 'DOCUMENT_INVALID'
  | 'DOCUMENT_MISMATCH'
  | 'SNAPSHOT_INVALID'
  | 'REVISION_CONFLICT'
  | 'HASH_CONFLICT'
  | 'REVISION_AND_HASH_CONFLICT'

/** Structured caller-safe error for invalid collaboration input or stale edits. */
export class CollaborationError extends Error {
  readonly code: CollaborationErrorCode
  readonly expected?: string
  readonly actual?: string
  readonly details?: Record<string, unknown>

  constructor(
    code: CollaborationErrorCode,
    message: string,
    options: { expected?: string; actual?: string; details?: Record<string, unknown> } = {},
  ) {
    super(`[${code}] ${message}`)
    this.name = 'CollaborationError'
    this.code = code
    this.expected = options.expected
    this.actual = options.actual
    this.details = options.details
  }
}

export interface DocumentLock {
  documentId: string
  owner: string
  lockId: string
  acquiredAt: string
  expiresAt: string
  renewalCount: number
}

export interface LockSnapshot {
  schemaVersion: typeof COLLABORATION_SCHEMA_VERSION
  locks: DocumentLock[]
}

export interface LockContext {
  /** ISO-8601 timestamp; injectable for deterministic tests and replay. */
  at?: string
}

export interface AcquireDocumentLockOptions extends LockContext {
  owner: string
  ttlMs?: number
  lockId?: string
}

export interface RenewDocumentLockOptions extends LockContext {
  ttlMs?: number
}

export type DocumentLockFailureCode = 'LOCK_HELD' | 'LOCK_NOT_FOUND' | 'LOCK_OWNER_MISMATCH'

export type DocumentLockResult =
  | { ok: true; snapshot: LockSnapshot; lock: DocumentLock }
  | {
      ok: false
      snapshot: LockSnapshot
      code: DocumentLockFailureCode
      message: string
      lock?: DocumentLock
      expected?: string
      actual?: string
    }

function fail(
  code: CollaborationErrorCode,
  message: string,
  options: { expected?: string; actual?: string; details?: Record<string, unknown> } = {},
): never {
  throw new CollaborationError(code, message, options)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    fail('INVALID_INPUT', `${label} 必须是非空字符串`, {
      expected: '非空字符串',
      actual: String(value),
    })
  }
  return value
}

function timestamp(context: LockContext): string {
  const at = context.at ?? new Date().toISOString()
  if (typeof at !== 'string' || !at.trim() || !Number.isFinite(Date.parse(at))) {
    fail('INVALID_INPUT', 'at 必须是有效的 ISO-8601 时间', {
      expected: 'ISO-8601 时间字符串',
      actual: String(at),
    })
  }
  return at
}

function ttl(value: number | undefined): number {
  const resolved = value ?? DEFAULT_DOCUMENT_LOCK_TTL_MS
  if (!Number.isSafeInteger(resolved) || resolved <= 0) {
    fail('INVALID_INPUT', 'ttlMs 必须是正整数毫秒', {
      expected: '正整数毫秒',
      actual: String(resolved),
    })
  }
  return resolved
}

function expiryTimestamp(at: string, leaseMs: number): string {
  const expires = new Date(Date.parse(at) + leaseMs)
  if (!Number.isFinite(expires.getTime())) {
    fail('INVALID_INPUT', 'ttlMs 超出可表示的日期范围', {
      expected: '可表示的到期时间',
      actual: String(leaseMs),
    })
  }
  return expires.toISOString()
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function cloneSnapshot(snapshot: LockSnapshot): LockSnapshot {
  return {
    schemaVersion: COLLABORATION_SCHEMA_VERSION,
    locks: snapshot.locks
      .map((lock) => ({ ...lock }))
      .sort((a, b) => compareText(a.documentId, b.documentId)),
  }
}

function activeSnapshot(snapshot: LockSnapshot, at: string): LockSnapshot {
  const now = Date.parse(at)
  return cloneSnapshot({
    schemaVersion: COLLABORATION_SCHEMA_VERSION,
    locks: snapshot.locks.filter((lock) => Date.parse(lock.expiresAt) > now),
  })
}

/** Validate persisted lease data without trusting document ids, owners or timestamps. */
export function validateLockSnapshot(input: unknown): { valid: boolean; issues: string[] } {
  const issues: string[] = []
  if (!isRecord(input)) return { valid: false, issues: ['锁快照必须是 JSON 对象'] }
  if (input.schemaVersion !== COLLABORATION_SCHEMA_VERSION) {
    issues.push('schemaVersion 不受支持')
  }
  if (!Array.isArray(input.locks)) return { valid: false, issues: [...issues, 'locks 必须是数组'] }
  const documentIds = new Set<string>()
  const lockIds = new Set<string>()
  for (const [index, entry] of input.locks.entries()) {
    const label = `locks[${index}]`
    if (!isRecord(entry)) {
      issues.push(`${label} 必须是对象`)
      continue
    }
    for (const key of ['documentId', 'owner', 'lockId', 'acquiredAt', 'expiresAt']) {
      if (typeof entry[key] !== 'string' || !(entry[key] as string).trim()) {
        issues.push(`${label}.${key} 必须是非空字符串`)
      }
    }
    if (typeof entry.documentId === 'string') {
      if (documentIds.has(entry.documentId)) issues.push(`文档锁重复: ${entry.documentId}`)
      documentIds.add(entry.documentId)
    }
    if (typeof entry.lockId === 'string') {
      if (lockIds.has(entry.lockId)) issues.push(`lockId 重复: ${entry.lockId}`)
      lockIds.add(entry.lockId)
    }
    if (
      typeof entry.acquiredAt !== 'string' ||
      typeof entry.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(entry.acquiredAt)) ||
      !Number.isFinite(Date.parse(entry.expiresAt)) ||
      Date.parse(entry.expiresAt) <= Date.parse(entry.acquiredAt)
    ) {
      issues.push(`${label} 的 acquiredAt / expiresAt 必须是有效且递增的时间`)
    }
    if (!Number.isSafeInteger(entry.renewalCount) || (entry.renewalCount as number) < 0) {
      issues.push(`${label}.renewalCount 必须是非负整数`)
    }
  }
  return { valid: issues.length === 0, issues }
}

function validatedSnapshot(input: LockSnapshot): LockSnapshot {
  const validation = validateLockSnapshot(input)
  if (!validation.valid) {
    fail('SNAPSHOT_INVALID', `锁快照无效: ${validation.issues.join('；')}`, {
      details: { issues: validation.issues },
    })
  }
  return cloneSnapshot(input)
}

export function createLockSnapshot(): LockSnapshot {
  return { schemaVersion: COLLABORATION_SCHEMA_VERSION, locks: [] }
}

/** Remove expired leases without mutating the supplied snapshot. */
export function pruneExpiredLocks(snapshot: LockSnapshot, context: LockContext = {}): LockSnapshot {
  return activeSnapshot(validatedSnapshot(snapshot), timestamp(context))
}

/** Acquire a document lease. Re-acquisition by the same owner is idempotent. */
export function acquireDocumentLock(
  snapshot: LockSnapshot,
  documentId: string,
  options: AcquireDocumentLockOptions,
): DocumentLockResult {
  const id = requireText(documentId, 'documentId')
  const owner = requireText(options.owner, 'owner')
  const leaseMs = ttl(options.ttlMs)
  const at = timestamp(options)
  const next = activeSnapshot(validatedSnapshot(snapshot), at)
  const holder = next.locks.find((lock) => lock.documentId === id)
  if (holder) {
    if (holder.owner === owner) return { ok: true, snapshot: next, lock: { ...holder } }
    return {
      ok: false,
      snapshot: next,
      code: 'LOCK_HELD',
      message: `文档 ${id} 正由 ${holder.owner} 锁定，至 ${holder.expiresAt}`,
      lock: { ...holder },
      expected: '无其他持有者',
      actual: holder.owner,
    }
  }
  const lock: DocumentLock = {
    documentId: id,
    owner,
    lockId: requireText(options.lockId ?? `lock-${id}-${Date.parse(at).toString(36)}`, 'lockId'),
    acquiredAt: at,
    expiresAt: expiryTimestamp(at, leaseMs),
    renewalCount: 0,
  }
  if (next.locks.some((entry) => entry.lockId === lock.lockId)) {
    fail('INVALID_INPUT', `lockId 已被其他文档使用: ${lock.lockId}`)
  }
  next.locks.push(lock)
  next.locks.sort((a, b) => compareText(a.documentId, b.documentId))
  return { ok: true, snapshot: next, lock: { ...lock } }
}

/** Renew from now (not from the old expiry); only the current owner may renew. */
export function renewDocumentLock(
  snapshot: LockSnapshot,
  documentId: string,
  owner: string,
  options: RenewDocumentLockOptions = {},
): DocumentLockResult {
  const id = requireText(documentId, 'documentId')
  const expectedOwner = requireText(owner, 'owner')
  const leaseMs = ttl(options.ttlMs)
  const at = timestamp(options)
  const next = activeSnapshot(validatedSnapshot(snapshot), at)
  const index = next.locks.findIndex((lock) => lock.documentId === id)
  if (index < 0) {
    return {
      ok: false,
      snapshot: next,
      code: 'LOCK_NOT_FOUND',
      message: `文档 ${id} 没有有效租约（不存在、已释放或已过期）`,
      expected: '有效租约',
      actual: id,
    }
  }
  const holder = next.locks[index]
  if (holder.owner !== expectedOwner) {
    return {
      ok: false,
      snapshot: next,
      code: 'LOCK_OWNER_MISMATCH',
      message: `只有 ${holder.owner} 可以续租文档 ${id}`,
      lock: { ...holder },
      expected: holder.owner,
      actual: expectedOwner,
    }
  }
  const renewed: DocumentLock = {
    ...holder,
    expiresAt: expiryTimestamp(at, leaseMs),
    renewalCount: holder.renewalCount + 1,
  }
  next.locks[index] = renewed
  return { ok: true, snapshot: next, lock: { ...renewed } }
}

/** Release a lease; an expired lease can no longer be released by its old owner. */
export function releaseDocumentLock(
  snapshot: LockSnapshot,
  documentId: string,
  owner: string,
  context: LockContext = {},
): DocumentLockResult {
  const id = requireText(documentId, 'documentId')
  const expectedOwner = requireText(owner, 'owner')
  const at = timestamp(context)
  const next = activeSnapshot(validatedSnapshot(snapshot), at)
  const index = next.locks.findIndex((lock) => lock.documentId === id)
  if (index < 0) {
    return {
      ok: false,
      snapshot: next,
      code: 'LOCK_NOT_FOUND',
      message: `文档 ${id} 没有有效租约（不存在、已释放或已过期）`,
      expected: '有效租约',
      actual: id,
    }
  }
  const holder = next.locks[index]
  if (holder.owner !== expectedOwner) {
    return {
      ok: false,
      snapshot: next,
      code: 'LOCK_OWNER_MISMATCH',
      message: `只有 ${holder.owner} 可以释放文档 ${id}`,
      lock: { ...holder },
      expected: holder.owner,
      actual: expectedOwner,
    }
  }
  next.locks.splice(index, 1)
  return { ok: true, snapshot: next, lock: { ...holder } }
}

export function getDocumentLock(
  snapshot: LockSnapshot,
  documentId: string,
  context: LockContext = {},
): DocumentLock | undefined {
  const id = requireText(documentId, 'documentId')
  return activeSnapshot(validatedSnapshot(snapshot), timestamp(context)).locks.find(
    (lock) => lock.documentId === id,
  )
}

export function listDocumentLocks(
  snapshot: LockSnapshot,
  context: LockContext = {},
): DocumentLock[] {
  return activeSnapshot(validatedSnapshot(snapshot), timestamp(context)).locks
}

export function serializeLockSnapshot(snapshot: LockSnapshot): string {
  return stableJsonStringify(validatedSnapshot(snapshot))
}

export function deserializeLockSnapshot(json: string): LockSnapshot {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch (error) {
    fail('SNAPSHOT_INVALID', '锁快照不是合法 JSON', {
      details: { message: error instanceof Error ? error.message : String(error) },
    })
  }
  const validation = validateLockSnapshot(parsed)
  if (!validation.valid) {
    fail('SNAPSHOT_INVALID', `锁快照无效: ${validation.issues.join('；')}`, {
      details: { issues: validation.issues },
    })
  }
  return cloneSnapshot(parsed as LockSnapshot)
}

/**
 * In-process shared-service facade. Every mutation atomically replaces the whole
 * snapshot; callers can persist it between requests. It is not cross-process coordination.
 */
export class DocumentLockService {
  private state: LockSnapshot

  constructor(snapshot: LockSnapshot | string = createLockSnapshot()) {
    this.state =
      typeof snapshot === 'string' ? deserializeLockSnapshot(snapshot) : validatedSnapshot(snapshot)
  }

  acquire(documentId: string, options: AcquireDocumentLockOptions): DocumentLockResult {
    return this.apply((snapshot) => acquireDocumentLock(snapshot, documentId, options))
  }

  renew(
    documentId: string,
    owner: string,
    options: RenewDocumentLockOptions = {},
  ): DocumentLockResult {
    return this.apply((snapshot) => renewDocumentLock(snapshot, documentId, owner, options))
  }

  release(documentId: string, owner: string, context: LockContext = {}): DocumentLockResult {
    return this.apply((snapshot) => releaseDocumentLock(snapshot, documentId, owner, context))
  }

  get(documentId: string, context: LockContext = {}): DocumentLock | undefined {
    return getDocumentLock(this.state, documentId, context)
  }

  list(context: LockContext = {}): DocumentLock[] {
    return listDocumentLocks(this.state, context)
  }

  snapshot(): LockSnapshot {
    return cloneSnapshot(this.state)
  }

  private apply(command: (snapshot: LockSnapshot) => DocumentLockResult): DocumentLockResult {
    const result = command(this.state)
    this.state = cloneSnapshot(result.snapshot)
    return result
  }
}

export type DocumentRevision = string | number

export interface ChangeAttribution {
  /** Trusted identity supplied by the host; IR itself does not authenticate it. */
  author?: string
  at?: string
}

export interface DocumentVersion {
  revision?: DocumentRevision
  hash: string
}

export interface ConcurrentEditExpectation {
  expectedRevision?: DocumentRevision
  /** Semantic hash by default; pass currentHash for an external/file hash. */
  expectedHash?: string
}

export interface CheckDocumentConcurrencyOptions extends ConcurrentEditExpectation {
  /** Override host-managed revision when it is not stored in document.metadata. */
  currentRevision?: DocumentRevision
  /** Override semantic hash when the caller compares a serialized file hash. */
  currentHash?: string
  baseAttribution?: ChangeAttribution
  currentAttribution?: ChangeAttribution
}

export type ConcurrentEditCode =
  'REVISION_CONFLICT' | 'HASH_CONFLICT' | 'REVISION_AND_HASH_CONFLICT'

export interface ConcurrentEditConflict {
  code: ConcurrentEditCode
  message: string
  documentId: string
  expected: ConcurrentEditExpectation
  actual: DocumentVersion
  baseChange?: ChangeAttribution
  currentChange?: ChangeAttribution
  /** Field-level changes from the caller's base to the current shared document. */
  diff: ReturnType<typeof diffBranchDocuments>
  changedEntities: SemanticDiffEntity[]
}

export interface ConcurrencyCheckResult {
  ok: boolean
  conflict?: ConcurrentEditConflict
}

function validatedCollabDocument(document: ElecanvsDocument, label: string): ElecanvsDocument {
  const validation = validateDocument(document)
  if (!validation.valid || !validation.document) {
    fail('DOCUMENT_INVALID', `${label} 文档未通过 validateDocument`, {
      details: { issues: validation.issues },
    })
  }
  return validation.document
}

function revisionOf(document: ElecanvsDocument): DocumentRevision | undefined {
  return document.metadata.revision ?? document.metadata.revisionNumber
}

function attributionOf(
  document: ElecanvsDocument,
  override: ChangeAttribution | undefined,
): ChangeAttribution | undefined {
  const attribution = {
    ...(document.metadata.author ? { author: document.metadata.author } : {}),
    ...(document.metadata.updatedAt ? { at: document.metadata.updatedAt } : {}),
    ...override,
  }
  return Object.keys(attribution).length > 0 ? attribution : undefined
}

/**
 * Optimistic concurrency check. A missing expectation disables that dimension;
 * with no expectations the result is always ok. Mismatches return a structured
 * hint and never modify either document.
 */
export function checkDocumentConcurrency(
  base: ElecanvsDocument,
  current: ElecanvsDocument,
  options: CheckDocumentConcurrencyOptions = {},
): ConcurrencyCheckResult {
  const baseDocument = validatedCollabDocument(base, 'base')
  const currentDocument = validatedCollabDocument(current, 'current')
  if (baseDocument.id !== currentDocument.id) {
    fail('DOCUMENT_MISMATCH', 'base 与 current 必须属于同一个文档', {
      expected: baseDocument.id,
      actual: currentDocument.id,
    })
  }
  if (options.expectedRevision !== undefined) {
    const expected = options.expectedRevision
    if (typeof expected !== 'string' && typeof expected !== 'number') {
      fail('INVALID_INPUT', 'expectedRevision 必须是字符串或数字', { actual: String(expected) })
    }
  }
  if (options.expectedHash !== undefined) requireText(options.expectedHash, 'expectedHash')
  const actual: DocumentVersion = {
    revision: options.currentRevision ?? revisionOf(currentDocument),
    hash: options.currentHash ?? hashBranchDocument(currentDocument),
  }
  const revisionConflict =
    options.expectedRevision !== undefined && options.expectedRevision !== actual.revision
  const hashConflict = options.expectedHash !== undefined && options.expectedHash !== actual.hash
  if (!revisionConflict && !hashConflict) return { ok: true }
  const code: ConcurrentEditCode =
    revisionConflict && hashConflict
      ? 'REVISION_AND_HASH_CONFLICT'
      : revisionConflict
        ? 'REVISION_CONFLICT'
        : 'HASH_CONFLICT'
  const diff = diffBranchDocuments(baseDocument, currentDocument)
  const entityKeys = new Set<string>()
  const changedEntities = [...diff.added, ...diff.removed, ...diff.modified]
    .filter((entity) => {
      const key = `${entity.entityType}:${entity.id}`
      if (entityKeys.has(key)) return false
      entityKeys.add(key)
      return true
    })
    .sort(
      (a, b) =>
        compareText(`${a.entityType}:${a.id}`, `${b.entityType}:${b.id}`) ||
        compareText(a.entityType, b.entityType),
    )
  const baseChange = attributionOf(baseDocument, options.baseAttribution)
  const currentChange = attributionOf(currentDocument, options.currentAttribution)
  const actor = currentChange?.author ?? '未知作者'
  const at = currentChange?.at ?? '未知时间'
  return {
    ok: false,
    conflict: {
      code,
      message: `文档 ${baseDocument.id} 已被 ${actor} 在 ${at} 修改，请刷新后重新应用变更`,
      documentId: baseDocument.id,
      expected: {
        ...(options.expectedRevision !== undefined
          ? { expectedRevision: options.expectedRevision }
          : {}),
        ...(options.expectedHash !== undefined ? { expectedHash: options.expectedHash } : {}),
      },
      actual,
      ...(baseChange ? { baseChange } : {}),
      ...(currentChange ? { currentChange } : {}),
      diff,
      changedEntities,
    },
  }
}

/** Throwing variant for write pipelines that use exceptions for control flow. */
export function assertDocumentUnchanged(
  base: ElecanvsDocument,
  current: ElecanvsDocument,
  options: CheckDocumentConcurrencyOptions = {},
): void {
  const result = checkDocumentConcurrency(base, current, options)
  if (!result.ok && result.conflict) {
    fail(result.conflict.code, result.conflict.message, {
      expected: JSON.stringify(result.conflict.expected),
      actual: JSON.stringify(result.conflict.actual),
      details: { conflict: result.conflict },
    })
  }
}

export type MergeConflictKind = 'both_modified' | 'delete_modify' | 'added_differently'

export interface MergeRecommendation {
  conflictId: string
  kind: MergeConflictKind
  suggestion: 'review_then_choose_ours_or_theirs'
  message: string
}

export interface DocumentMergePlan {
  strategy: 'auto_merge' | 'manual_resolution'
  report: MergeReport
  recommendations: MergeRecommendation[]
}

function classifyConflict(conflict: MergeConflict): MergeConflictKind {
  if (conflict.base === undefined) return 'added_differently'
  if (conflict.ours === undefined || conflict.theirs === undefined) return 'delete_modify'
  return 'both_modified'
}

/** Bridge stale-edit recovery to M13 three-way merge without choosing for the user. */
export function planDocumentMerge(
  base: ElecanvsDocument,
  ours: ElecanvsDocument,
  theirs: ElecanvsDocument,
): DocumentMergePlan {
  const report = mergeDocuments(base, ours, theirs)
  const recommendations = report.conflicts.map((conflict) => {
    const kind = classifyConflict(conflict)
    return {
      conflictId: conflict.id,
      kind,
      suggestion: 'review_then_choose_ours_or_theirs' as const,
      message:
        kind === 'delete_modify'
          ? '一方删除、另一方修改；请确认删除是否仍成立，再选择保留修改或接受删除'
          : kind === 'added_differently'
            ? '双方新增了不同内容；请核对工程意图后逐项选择'
            : '双方修改了同一字段；请核对电气意图后逐项选择，不要静默覆盖',
    }
  })
  return {
    strategy: report.complete ? 'auto_merge' : 'manual_resolution',
    report,
    recommendations,
  }
}
