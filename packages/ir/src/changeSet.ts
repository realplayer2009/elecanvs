import { applyPatchAtomic } from './patch.js'
import { sha256Hex } from './sha256.js'
import type { ElecanvsDocument, PatchOperation } from './types.js'
import { validateDocument } from './validate.js'

export const CHANGE_SET_SCHEMA_VERSION = '1.0.0' as const

export type ChangeSetStatus = 'draft' | 'in_review' | 'approved' | 'rejected' | 'merged'
export type ChangeSetDecision = 'approved' | 'rejected'
export type ChangeSetEventType =
  | 'created'
  | 'comment_added'
  | 'submitted'
  | 'approval_recorded'
  | 'status_changed'
  | 'rejected'
  | 'merged'
  | 'rolled_back'

export type ChangeSetErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_TRANSITION'
  | 'FORBIDDEN'
  | 'DUPLICATE_APPROVAL'
  | 'BASE_CHANGED'
  | 'DOCUMENT_MISMATCH'
  | 'PATCH_INVALID'
  | 'DOCUMENT_INVALID'
  | 'CHANGE_SET_INVALID'
  | 'ROLLBACK_ALREADY_APPLIED'

/** Structured, caller-safe error raised by every ChangeSet command. */
export class ChangeSetError extends Error {
  readonly code: ChangeSetErrorCode
  readonly expected?: string
  readonly actual?: string
  readonly details?: Record<string, unknown>

  constructor(
    code: ChangeSetErrorCode,
    message: string,
    options: { expected?: string; actual?: string; details?: Record<string, unknown> } = {},
  ) {
    super(`[${code}] ${message}`)
    this.name = 'ChangeSetError'
    this.code = code
    this.expected = options.expected
    this.actual = options.actual
    this.details = options.details
  }
}

export type ChangeSetEntityType =
  'device' | 'wire' | 'net' | 'sheet' | 'group' | 'reference' | 'power_bus' | 'harness'

export interface ChangeSetCommentAnchor {
  /** Zero-based index in ChangeSet.ops. */
  opIndex?: number
  entityType?: ChangeSetEntityType
  entityId?: string
}

export interface ChangeSetComment {
  id: string
  author: string
  body: string
  anchor?: ChangeSetCommentAnchor
  createdAt: string
}

export interface ChangeSetApproval {
  approver: string
  decision: ChangeSetDecision
  comment?: string
  at: string
}

export interface ChangeSetEvent {
  id: string
  sequence: number
  type: ChangeSetEventType
  actor: string
  at: string
  from?: ChangeSetStatus
  to?: ChangeSetStatus
}

export interface ChangeSetMergeRecord {
  appliedAt: string
  appliedBy: string
  beforeHash: string
  afterHash: string
  afterRevision?: string | number
  /** Complete merged document, retained so rollback does not depend on replaying a lossy patch. */
  document: ElecanvsDocument
}

export interface ChangeSetRollbackRecord {
  rolledBackAt: string
  rolledBackBy: string
  fromHash: string
  toHash: string
}

export interface ChangeSet {
  schemaVersion: typeof CHANGE_SET_SCHEMA_VERSION
  id: string
  title: string
  description?: string
  documentId: string
  author: string
  /** Empty means any reviewer other than the author may decide. */
  requiredApprovers: string[]
  baseRevision?: string | number
  base: ElecanvsDocument
  baseHash: string
  ops: PatchOperation[]
  status: ChangeSetStatus
  comments: ChangeSetComment[]
  approvals: ChangeSetApproval[]
  events: ChangeSetEvent[]
  createdAt: string
  updatedAt: string
  merge?: ChangeSetMergeRecord
  rollback?: ChangeSetRollbackRecord
}

export interface ChangeSetContext {
  /** Identity used for authorization and audit records. */
  actor: string
  /** ISO-8601 timestamp; injectable for reproducible tests and imports. */
  at?: string
  /** Optional stable id for generated comments/events. */
  id?: string
}

export interface CreateChangeSetOptions extends ChangeSetContext {
  title: string
  description?: string
  ops?: PatchOperation[]
  approvers?: string[]
  id?: string
  baseRevision?: string | number
}

export interface AddChangeSetCommentOptions extends ChangeSetContext {
  body: string
  anchor?: ChangeSetCommentAnchor
}

export interface DecideChangeSetOptions extends ChangeSetContext {
  comment?: string
}

export interface ChangeSetCommandResult {
  changeSet: ChangeSet
  document?: ElecanvsDocument
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** JSON canonicalization: object keys sorted, array order preserved, undefined omitted. */
export function stableJsonStringify(value: unknown): string {
  const canonical = (item: unknown): string | undefined => {
    if (item === null || typeof item !== 'object') return JSON.stringify(item) ?? 'null'
    if (Array.isArray(item)) {
      return `[${item.map((entry) => canonical(entry) ?? 'null').join(',')}]`
    }
    const record = item as Record<string, unknown>
    const entries = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
    return `{${entries.join(',')}}`
  }
  return canonical(value) ?? 'null'
}

/** Content hash of the complete IR document; independent of object key insertion order. */
export function hashDocument(document: ElecanvsDocument): string {
  return sha256Hex(stableJsonStringify(document))
}

function fail(
  code: ChangeSetErrorCode,
  message: string,
  options: { expected?: string; actual?: string; details?: Record<string, unknown> } = {},
): never {
  throw new ChangeSetError(code, message, options)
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

function timestamp(context: ChangeSetContext): string {
  const at = context.at ?? new Date().toISOString()
  if (typeof at !== 'string' || !at.trim() || !Number.isFinite(Date.parse(at))) {
    fail('INVALID_INPUT', 'at 必须是有效的 ISO-8601 时间', {
      expected: 'ISO-8601 时间字符串',
      actual: String(at),
    })
  }
  return at
}

function generatedId(prefix: string, at: string): string {
  return `${prefix}-${at}-${Math.random().toString(36).slice(2, 10)}`
}

function nextEvent(
  changeSet: ChangeSet,
  context: ChangeSetContext,
  type: ChangeSetEventType,
  at: string,
  transition: { from?: ChangeSetStatus; to?: ChangeSetStatus } = {},
): ChangeSetEvent {
  return {
    id: context.id ?? generatedId(`cse-${type}`, at),
    sequence: changeSet.events.length + 1,
    type,
    actor: context.actor,
    at,
    ...transition,
  }
}

function appendEvent(
  changeSet: ChangeSet,
  context: ChangeSetContext,
  type: ChangeSetEventType,
  at: string,
  transition: { from?: ChangeSetStatus; to?: ChangeSetStatus } = {},
): ChangeSet {
  changeSet.events.push(nextEvent(changeSet, context, type, at, transition))
  changeSet.updatedAt = at
  return changeSet
}

function clone(changeSet: ChangeSet): ChangeSet {
  return structuredClone(changeSet)
}

function validateAnchor(anchor: ChangeSetCommentAnchor | undefined, opCount: number): void {
  if (anchor === undefined) return
  if (!isRecord(anchor)) fail('INVALID_INPUT', 'anchor 必须是对象')
  const candidate = anchor as ChangeSetCommentAnchor
  const keys = Object.keys(candidate)
  if (keys.some((key) => !['opIndex', 'entityType', 'entityId'].includes(key))) {
    fail('INVALID_INPUT', 'anchor 包含不支持的字段')
  }
  if (
    candidate.opIndex !== undefined &&
    (!Number.isInteger(candidate.opIndex) || candidate.opIndex < 0 || candidate.opIndex >= opCount)
  ) {
    fail('INVALID_INPUT', `anchor.opIndex 超出 ops 范围 (${opCount})`, {
      expected: `0..${Math.max(0, opCount - 1)} 的整数`,
      actual: String(candidate.opIndex),
    })
  }
  if ((candidate.entityType === undefined) !== (candidate.entityId === undefined)) {
    fail('INVALID_INPUT', 'anchor.entityType 与 anchor.entityId 必须同时提供')
  }
  if (candidate.entityId !== undefined) requireText(candidate.entityId, 'anchor.entityId')
  if (
    candidate.entityType !== undefined &&
    !['device', 'wire', 'net', 'sheet', 'group', 'reference', 'power_bus', 'harness'].includes(
      candidate.entityType,
    )
  ) {
    fail('INVALID_INPUT', `不支持的 anchor.entityType (${String(anchor.entityType)})`)
  }
}

/** Validate the serialized model, including hashes, unique ids and decision consistency. */
export function validateChangeSet(input: unknown): { valid: boolean; issues: string[] } {
  const issues: string[] = []
  if (!isRecord(input)) return { valid: false, issues: ['变更集必须是 JSON 对象'] }
  if (input.schemaVersion !== CHANGE_SET_SCHEMA_VERSION) issues.push('schemaVersion 不受支持')
  for (const key of ['id', 'title', 'documentId', 'author', 'baseHash', 'createdAt', 'updatedAt']) {
    const value = input[key]
    if (typeof value !== 'string' || !value.trim()) {
      issues.push(`${key} 必须是非空字符串`)
    }
  }
  if (!['draft', 'in_review', 'approved', 'rejected', 'merged'].includes(String(input.status))) {
    issues.push('status 非法')
  }
  if (!Array.isArray(input.ops) || input.ops.length === 0) issues.push('ops 必须是非空数组')
  for (const key of ['requiredApprovers', 'comments', 'approvals', 'events']) {
    if (!Array.isArray(input[key])) issues.push(`${key} 必须是数组`)
  }
  if (input.requiredApprovers instanceof Array) {
    const approvers = input.requiredApprovers.filter(
      (item): item is string => typeof item === 'string',
    )
    if (approvers.length !== input.requiredApprovers.length)
      issues.push('requiredApprovers 必须全是字符串')
    if (new Set(approvers).size !== approvers.length) issues.push('requiredApprovers 不允许重复')
    if (approvers.includes(String(input.author)))
      issues.push('author 不能出现在 requiredApprovers 中')
  }
  if (input.comments instanceof Array) {
    const ids = new Set<string>()
    for (const comment of input.comments) {
      if (!isRecord(comment) || typeof comment.id !== 'string' || !comment.id.trim()) {
        issues.push('comments 包含无效 id')
      } else if (ids.has(comment.id)) {
        issues.push(`批注 id 重复: ${comment.id}`)
      } else ids.add(comment.id)
    }
  }
  if (input.approvals instanceof Array) {
    const approvers = new Set<string>()
    for (const approval of input.approvals) {
      if (
        !isRecord(approval) ||
        typeof approval.approver !== 'string' ||
        !approval.approver.trim()
      ) {
        issues.push('approvals 包含无效审批记录')
      } else {
        if (approvers.has(approval.approver)) issues.push(`审批人重复: ${approval.approver}`)
        approvers.add(approval.approver)
        if (approval.approver === input.author)
          issues.push(`author 不能审批自己的变更集: ${approval.approver}`)
        if (!['approved', 'rejected'].includes(String(approval.decision))) {
          issues.push(`审批决定非法: ${String(approval.decision)}`)
        }
      }
    }
  }
  if (input.events instanceof Array) {
    const eventIds = new Set<string>()
    input.events.forEach((event, index) => {
      if (!isRecord(event) || typeof event.id !== 'string' || !event.id.trim()) {
        issues.push(`events[${index}] 缺少有效 id`)
      } else {
        if (eventIds.has(event.id)) issues.push(`事件 id 重复: ${event.id}`)
        eventIds.add(event.id)
      }
      if (!isRecord(event) || event.sequence !== index + 1) {
        issues.push(`events[${index}].sequence 必须为 ${index + 1}`)
      }
    })
  }
  const documentValidation = validateDocument(input.base)
  if (!documentValidation.valid) {
    issues.push(...documentValidation.issues.map((issue) => `base.${issue.path}: ${issue.message}`))
  } else if (hashDocument(documentValidation.document!) !== input.baseHash) {
    issues.push('baseHash 与 base 内容不符')
  }
  if (isRecord(input.merge)) {
    const mergeValidation = validateDocument(input.merge.document)
    if (!mergeValidation.valid) issues.push('merge.document 未通过 validateDocument')
    else if (hashDocument(mergeValidation.document!) !== input.merge.afterHash) {
      issues.push('merge.afterHash 与 merge.document 内容不符')
    }
  } else if (input.status === 'merged') {
    issues.push('merged 变更集缺少 merge 记录')
  } else if (input.merge !== undefined) {
    issues.push('非 merged 变更集不能包含 merge 记录')
  }
  if (input.rollback !== undefined && input.status !== 'merged') {
    issues.push('只有 merged 变更集可以包含 rollback 记录')
  }
  return { valid: issues.length === 0, issues }
}

function assertChangeSet(changeSet: ChangeSet): void {
  const result = validateChangeSet(changeSet)
  if (!result.valid) {
    fail('CHANGE_SET_INVALID', `变更集数据无效: ${result.issues.join('；')}`, {
      details: { issues: result.issues },
    })
  }
}

function assertMutable(changeSet: ChangeSet, expected: ChangeSetStatus[]): void {
  if (!expected.includes(changeSet.status)) {
    fail('INVALID_TRANSITION', `状态 ${changeSet.status} 不允许执行该操作`, {
      expected: expected.join(' / '),
      actual: changeSet.status,
    })
  }
}

function assertAuthor(changeSet: ChangeSet, context: ChangeSetContext): void {
  if (context.actor !== changeSet.author) {
    fail('FORBIDDEN', '只有变更集作者可以执行该操作', {
      expected: changeSet.author,
      actual: context.actor,
    })
  }
}

function assertReviewer(changeSet: ChangeSet, context: ChangeSetContext): void {
  if (context.actor === changeSet.author) {
    fail('FORBIDDEN', '作者不能审批自己的变更集', {
      expected: '其他审阅人',
      actual: context.actor,
    })
  }
  if (
    changeSet.requiredApprovers.length > 0 &&
    !changeSet.requiredApprovers.includes(context.actor)
  ) {
    fail('FORBIDDEN', '审批人不在 requiredApprovers 中', {
      expected: changeSet.requiredApprovers.join(' / '),
      actual: context.actor,
    })
  }
}

function assertBaseCurrent(
  changeSet: ChangeSet,
  document: ElecanvsDocument,
): { beforeHash: string; baseRevision?: string | number } {
  if (document.id !== changeSet.documentId) {
    fail('DOCUMENT_MISMATCH', '目标文档 id 与变更集 documentId 不符', {
      expected: changeSet.documentId,
      actual: document.id,
    })
  }
  const revision = document.metadata.revisionNumber
  if (
    changeSet.baseRevision !== undefined &&
    String(revision ?? 0) !== String(changeSet.baseRevision)
  ) {
    fail('BASE_CHANGED', '文档 baseRevision 已被外部修改', {
      expected: String(changeSet.baseRevision),
      actual: String(revision ?? 0),
    })
  }
  const beforeHash = hashDocument(document)
  if (beforeHash !== changeSet.baseHash) {
    fail('BASE_CHANGED', '文档内容哈希与变更集 baseHash 不符（base 已被外部修改）', {
      expected: changeSet.baseHash,
      actual: beforeHash,
    })
  }
  return { beforeHash, baseRevision: revision }
}

/** Create a validated draft from a complete base snapshot and dependency-safe patch. */
export function createChangeSet(
  document: ElecanvsDocument,
  options: CreateChangeSetOptions,
): ChangeSet {
  requireText(options.actor, 'actor')
  requireText(options.title, 'title')
  const at = timestamp(options)
  const validation = validateDocument(document)
  if (!validation.valid) {
    fail('DOCUMENT_INVALID', 'base 文档未通过 validateDocument', {
      details: { issues: validation.issues },
    })
  }
  if (!Array.isArray(options.ops) || options.ops.length === 0) {
    fail('INVALID_INPUT', 'ops 必须至少包含一个 PatchOperation', {
      expected: '非空 PatchOperation[]',
      actual: String(options.ops),
    })
  }
  const requiredApprovers = [...new Set(options.approvers ?? [])]
  for (const approver of requiredApprovers) requireText(approver, 'approvers[]')
  if (requiredApprovers.includes(options.actor)) {
    fail('FORBIDDEN', '作者不能审批自己的变更集', {
      expected: 'requiredApprovers 不包含 author',
      actual: options.actor,
    })
  }
  const id = options.id ?? generatedId('cs', at)
  requireText(id, 'id')
  const changeSet: ChangeSet = {
    schemaVersion: CHANGE_SET_SCHEMA_VERSION,
    id,
    title: options.title,
    ...(options.description !== undefined ? { description: options.description } : {}),
    documentId: document.id,
    author: options.actor,
    requiredApprovers,
    ...(options.baseRevision !== undefined ? { baseRevision: options.baseRevision } : {}),
    base: structuredClone(document),
    baseHash: hashDocument(document),
    ops: structuredClone(options.ops),
    status: 'draft',
    comments: [],
    approvals: [],
    events: [],
    createdAt: at,
    updatedAt: at,
  }
  appendEvent(changeSet, options, 'created', at, { to: 'draft' })
  return changeSet
}

/** Add an immutable, auditable review comment while the change set is mutable. */
export function addChangeSetComment(
  changeSet: ChangeSet,
  options: AddChangeSetCommentOptions,
): ChangeSet {
  assertChangeSet(changeSet)
  assertMutable(changeSet, ['draft', 'in_review'])
  requireText(options.actor, 'actor')
  const body = requireText(options.body, 'body')
  const at = timestamp(options)
  validateAnchor(options.anchor, changeSet.ops.length)
  if (changeSet.comments.some((comment) => comment.id === options.id)) {
    fail('INVALID_INPUT', `批注 id 重复: ${options.id}`)
  }
  const next = clone(changeSet)
  next.comments.push({
    id: options.id ?? generatedId('comment', at),
    author: options.actor,
    body,
    ...(options.anchor !== undefined ? { anchor: structuredClone(options.anchor) } : {}),
    createdAt: at,
  })
  return appendEvent(next, options, 'comment_added', at)
}

/** Author submits the draft; also verifies that the base has not drifted. */
export function submitChangeSetForReview(
  changeSet: ChangeSet,
  currentDocument: ElecanvsDocument,
  context: ChangeSetContext,
): ChangeSet {
  assertChangeSet(changeSet)
  assertMutable(changeSet, ['draft'])
  assertAuthor(changeSet, context)
  assertBaseCurrent(changeSet, currentDocument)
  const at = timestamp(context)
  const next = clone(changeSet)
  next.status = 'in_review'
  return appendEvent(next, context, 'submitted', at, { from: 'draft', to: 'in_review' })
}

function decide(
  changeSet: ChangeSet,
  decision: ChangeSetDecision,
  context: DecideChangeSetOptions,
): ChangeSet {
  assertChangeSet(changeSet)
  assertMutable(changeSet, ['in_review'])
  assertReviewer(changeSet, context)
  requireText(context.actor, 'actor')
  if (changeSet.approvals.some((approval) => approval.approver === context.actor)) {
    fail('DUPLICATE_APPROVAL', `审批人已提交过决定: ${context.actor}`, {
      expected: '每位审批人最多一次决定',
      actual: context.actor,
    })
  }
  const at = timestamp(context)
  const next = clone(changeSet)
  next.approvals.push({
    approver: context.actor,
    decision,
    ...(context.comment !== undefined ? { comment: context.comment } : {}),
    at,
  })
  const from = next.status
  if (decision === 'rejected') {
    next.status = 'rejected'
  } else if (
    next.requiredApprovers.length > 0 &&
    next.requiredApprovers.every((approver) =>
      next.approvals.some(
        (approval) => approval.approver === approver && approval.decision === 'approved',
      ),
    )
  ) {
    next.status = 'approved'
  } else if (next.requiredApprovers.length === 0) {
    next.status = 'approved'
  }
  appendEvent(next, context, 'approval_recorded', at)
  if (next.status !== from) {
    appendEvent(
      next,
      { ...context, id: context.id ? `${context.id}-status` : undefined },
      next.status === 'rejected' ? 'rejected' : 'status_changed',
      at,
      { from, to: next.status },
    )
  }
  return next
}

/** Record an approval. A configured quorum must all approve before status becomes approved. */
export function approveChangeSet(changeSet: ChangeSet, context: DecideChangeSetOptions): ChangeSet {
  return decide(changeSet, 'approved', context)
}

/** Record a rejection; rejection is terminal and immediately changes status. */
export function rejectChangeSet(changeSet: ChangeSet, context: DecideChangeSetOptions): ChangeSet {
  return decide(changeSet, 'rejected', context)
}

/** Atomically apply an approved change set to its unchanged base and retain before/after evidence. */
export function applyChangeSet(
  changeSet: ChangeSet,
  currentDocument: ElecanvsDocument,
  context: ChangeSetContext,
): ChangeSetCommandResult {
  assertChangeSet(changeSet)
  assertMutable(changeSet, ['approved'])
  assertAuthor(changeSet, context)
  const { beforeHash } = assertBaseCurrent(changeSet, currentDocument)
  const at = timestamp(context)
  const result = applyPatchAtomic(currentDocument, changeSet.ops)
  if (result.errors.length > 0) {
    fail('PATCH_INVALID', `变更集补丁应用失败: ${result.errors.join('；')}`, {
      details: { issues: result.issues },
    })
  }
  const validation = validateDocument(result.document)
  if (!validation.valid) {
    fail('DOCUMENT_INVALID', '应用后的文档未通过 validateDocument', {
      details: { issues: validation.issues },
    })
  }
  const next = clone(changeSet)
  next.status = 'merged'
  next.merge = {
    appliedAt: at,
    appliedBy: context.actor,
    beforeHash,
    afterHash: hashDocument(result.document),
    document: structuredClone(result.document),
    ...(result.document.metadata.revisionNumber !== undefined
      ? { afterRevision: result.document.metadata.revisionNumber }
      : {}),
  }
  appendEvent(next, context, 'merged', at, { from: 'approved', to: 'merged' })
  return { changeSet: next, document: structuredClone(result.document) }
}

/**
 * Restore the exact pre-merge snapshot. The merged document must still match
 * merge.afterHash; external edits are never silently overwritten.
 */
export function rollbackChangeSet(
  changeSet: ChangeSet,
  currentDocument: ElecanvsDocument,
  context: ChangeSetContext,
): ChangeSetCommandResult {
  assertChangeSet(changeSet)
  assertMutable(changeSet, ['merged'])
  assertAuthor(changeSet, context)
  requireText(context.actor, 'actor')
  if (changeSet.rollback !== undefined) {
    fail('ROLLBACK_ALREADY_APPLIED', '该变更集已经回滚，不能重复回滚')
  }
  if (currentDocument.id !== changeSet.documentId) {
    fail('DOCUMENT_MISMATCH', '目标文档 id 与变更集 documentId 不符', {
      expected: changeSet.documentId,
      actual: currentDocument.id,
    })
  }
  if (!changeSet.merge) fail('CHANGE_SET_INVALID', 'merged 变更集缺少 merge 记录')
  const fromHash = hashDocument(currentDocument)
  if (fromHash !== changeSet.merge.afterHash) {
    fail('BASE_CHANGED', '合并后的文档已被外部修改，拒绝覆盖回滚', {
      expected: changeSet.merge.afterHash,
      actual: fromHash,
    })
  }
  const at = timestamp(context)
  const document = structuredClone(changeSet.base)
  const next = clone(changeSet)
  next.rollback = {
    rolledBackAt: at,
    rolledBackBy: context.actor,
    fromHash,
    toHash: hashDocument(document),
  }
  appendEvent(next, context, 'rolled_back', at, { from: 'merged', to: 'merged' })
  return { changeSet: next, document }
}
