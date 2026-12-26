import { applyChangeSet, ChangeSetError, stableJsonStringify } from './changeSet.js'
import type { ChangeSet } from './changeSet.js'
import { sha256Hex } from './sha256.js'
import type { ElecanvsDocument } from './types.js'
import { validateDocument } from './validate.js'

export const BRANCH_REPOSITORY_SCHEMA_VERSION = '1.0.0' as const

export type BranchEntityType =
  'document' | 'device' | 'wire' | 'net' | 'sheet' | 'group' | 'reference' | 'power_bus' | 'harness'

export type BranchingErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'DUPLICATE_ID'
  | 'DUPLICATE_NAME'
  | 'DOCUMENT_MISMATCH'
  | 'DOCUMENT_INVALID'
  | 'REPOSITORY_INVALID'
  | 'BASE_CHANGED'
  | 'CHANGE_SET_INVALID'
  | 'MERGE_CONFLICT'
  | 'MERGE_INVALID'
  | 'MERGE_INPUT_CHANGED'
  | 'INVALID_RESOLUTION'

/** Structured, caller-safe error raised by every branching command. */
export class BranchingError extends Error {
  readonly code: BranchingErrorCode
  readonly expected?: string
  readonly actual?: string
  readonly details?: Record<string, unknown>

  constructor(
    code: BranchingErrorCode,
    message: string,
    options: { expected?: string; actual?: string; details?: Record<string, unknown> } = {},
  ) {
    super(`[${code}] ${message}`)
    this.name = 'BranchingError'
    this.code = code
    this.expected = options.expected
    this.actual = options.actual
    this.details = options.details
  }
}

export interface Baseline {
  id: string
  documentId: string
  name: string
  sha256: string
  createdAt: string
  author: string
  document: ElecanvsDocument
}

export interface BranchBase {
  type: 'baseline' | 'branch'
  id: string
  /** Semantic content hash at the branch point. */
  hash: string
  /** Exact source commit when branching from a branch head. */
  commitId?: string
}

export interface Branch {
  id: string
  name: string
  base: BranchBase
  headHash: string
  headCommitId?: string
  createdAt: string
  author: string
}

export interface BranchCommit {
  id: string
  branchId: string
  parentCommitId?: string
  /** Hash of the branch document immediately before this commit. */
  baseHash: string
  documentHash: string
  title: string
  author: string
  createdAt: string
  changeSetId?: string
  document: ElecanvsDocument
}

export interface BranchRepository {
  schemaVersion: typeof BRANCH_REPOSITORY_SCHEMA_VERSION
  id: string
  documentId: string
  baselines: Baseline[]
  branches: Branch[]
  commits: BranchCommit[]
  activeBranchId: string
}

export interface BranchContext {
  author: string
  at?: string
}

export interface CreateBranchRepositoryOptions extends BranchContext {
  id?: string
  name?: string
  branchId?: string
  baselineId?: string
  baselineName?: string
}

export interface CreateBaselineOptions extends BranchContext {
  id?: string
  name: string
}

export interface CreateBranchOptions extends BranchContext {
  id?: string
  name: string
  from: { type: 'baseline' | 'branch'; id: string }
}

export interface CommitBranchOptions extends BranchContext {
  id?: string
  title: string
  changeSetId?: string
}

export interface AppendChangeSetOptions extends BranchContext {
  id?: string
  title?: string
}

export interface MergeConflict {
  id: string
  entityType: BranchEntityType
  entityId: string
  /** Dot-separated path relative to the entity, or $entity for deletion conflicts. */
  field: string
  /** Repository-independent path, including collection names and entity ids. */
  path: string
  /** Exact traversal segments; safe even when an id contains punctuation. */
  fieldPath: string[]
  base?: unknown
  ours?: unknown
  theirs?: unknown
}

export interface MergeApplied {
  entityType: BranchEntityType
  entityId: string
  field: string
  path: string
  value: unknown
  source: 'ours' | 'theirs' | 'both'
}

export interface MergeReport {
  baseHash: string
  oursHash: string
  theirsHash: string
  applied: MergeApplied[]
  conflicts: MergeConflict[]
  /** Present only when the tentative or resolved document validates. */
  document?: ElecanvsDocument
  complete: boolean
  validationIssues: string[]
}

export type MergeResolution = 'ours' | 'theirs' | Record<string, 'ours' | 'theirs'>

export interface SemanticDiffEntity {
  entityType: BranchEntityType
  id: string
}

export interface SemanticDiffChange extends SemanticDiffEntity {
  /** Field path relative to the entity; nested id-based arrays use dot notation. */
  field: string
  /** Repository-independent path, for example devices/QF1/ports/1/label. */
  path: string
  before?: unknown
  after?: unknown
}

export interface SemanticDocumentDiff {
  documentId: string
  fromHash: string
  toHash: string
  added: SemanticDiffEntity[]
  removed: SemanticDiffEntity[]
  modified: SemanticDiffEntity[]
  changes: SemanticDiffChange[]
}

const COLLECTION_ENTITY_TYPES = {
  devices: 'device',
  wires: 'wire',
  nets: 'net',
  sheets: 'sheet',
  groups: 'group',
  references: 'reference',
  powerBuses: 'power_bus',
  harnesses: 'harness',
} as const

type CollectionKey = keyof typeof COLLECTION_ENTITY_TYPES

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasId(value: unknown): value is { id: string } & Record<string, unknown> {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0
}

function fail(
  code: BranchingErrorCode,
  message: string,
  options: { expected?: string; actual?: string; details?: Record<string, unknown> } = {},
): never {
  throw new BranchingError(code, message, options)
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

function timestamp(context: BranchContext): string {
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

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

/** Sort every object array with an id by id; primitive array order remains semantic. */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    const entries = value.map(canonicalize)
    return entries.every(hasId)
      ? entries.sort((a, b) => compareText((a as { id: string }).id, (b as { id: string }).id))
      : entries
  }
  if (isRecord(value)) {
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) result[key] = canonicalize(value[key])
    }
    return result
  }
  return value
}

/** Git-friendly canonical JSON: sorted keys and id-based arrays. */
export function stableBranchJsonStringify(value: unknown): string {
  return stableJsonStringify(canonicalize(value))
}

/** Semantic hash; reordering devices/wires/nets or object keys does not change it. */
export function hashBranchDocument(document: ElecanvsDocument): string {
  return sha256Hex(stableBranchJsonStringify(document))
}

function validatedDocument(input: ElecanvsDocument): ElecanvsDocument {
  const validation = validateDocument(input)
  if (!validation.valid) {
    fail(
      'DOCUMENT_INVALID',
      `文档未通过 validateDocument: ${validation.issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join('；')}`,
      {
        details: { issues: validation.issues },
      },
    )
  }
  return structuredClone(validation.document!)
}

function same(a: unknown, b: unknown): boolean {
  return stableBranchJsonStringify(a) === stableBranchJsonStringify(b)
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function branchDocumentAtBase(
  repository: BranchRepository,
  base: { type: 'baseline' | 'branch'; id: string },
): ElecanvsDocument {
  if (base.type === 'baseline') {
    const baseline = repository.baselines.find((entry) => entry.id === base.id)
    if (!baseline) fail('NOT_FOUND', `基线不存在: ${base.id}`, { actual: base.id })
    return baseline.document
  }
  const branch = repository.branches.find((entry) => entry.id === base.id)
  if (!branch) fail('NOT_FOUND', `分支不存在: ${base.id}`, { actual: base.id })
  if (branch.headCommitId) {
    const commit = repository.commits.find((entry) => entry.id === branch.headCommitId)
    if (!commit) fail('REPOSITORY_INVALID', `分支头提交不存在: ${branch.headCommitId}`)
    return commit.document
  }
  return branchDocumentAtBase(repository, branch.base)
}

/** Create a repository with an initial immutable baseline and active main branch. */
export function createBranchRepository(
  document: ElecanvsDocument,
  options: CreateBranchRepositoryOptions = { author: 'system' },
): BranchRepository {
  requireText(options.author, 'author')
  const at = timestamp(options)
  const snapshot = validatedDocument(document)
  const baselineId = options.baselineId ?? generatedId('baseline', at)
  const branchId = options.branchId ?? generatedId('branch', at)
  const baseline: Baseline = {
    id: requireText(baselineId, 'baselineId'),
    documentId: snapshot.id,
    name: requireText(options.baselineName ?? '初始基线', 'baselineName'),
    sha256: hashBranchDocument(snapshot),
    createdAt: at,
    author: options.author,
    document: snapshot,
  }
  const branch: Branch = {
    id: requireText(branchId, 'branchId'),
    name: requireText(options.name ?? 'main', 'name'),
    base: { type: 'baseline', id: baseline.id, hash: baseline.sha256 },
    headHash: baseline.sha256,
    createdAt: at,
    author: options.author,
  }
  return deepFreeze({
    schemaVersion: BRANCH_REPOSITORY_SCHEMA_VERSION,
    id: requireText(options.id ?? generatedId('repo', at), 'id'),
    documentId: snapshot.id,
    baselines: [baseline],
    branches: [branch],
    commits: [],
    activeBranchId: branch.id,
  })
}

export function listBaselines(repository: BranchRepository): Baseline[] {
  return [...repository.baselines].sort(
    (a, b) => compareText(a.createdAt, b.createdAt) || compareText(a.id, b.id),
  )
}

export function listBranches(repository: BranchRepository): Branch[] {
  return [...repository.branches].sort(
    (a, b) => compareText(a.name, b.name) || compareText(a.id, b.id),
  )
}

/** Return a mutable deep copy; callers never receive the repository's frozen snapshot. */
export function getBranchDocument(
  repository: BranchRepository,
  branchId = repository.activeBranchId,
): ElecanvsDocument {
  const branch = repository.branches.find((entry) => entry.id === branchId)
  if (!branch) fail('NOT_FOUND', `分支不存在: ${branchId}`, { actual: branchId })
  if (branch.headCommitId) {
    const commit = repository.commits.find((entry) => entry.id === branch.headCommitId)
    if (!commit) fail('REPOSITORY_INVALID', `分支头提交不存在: ${branch.headCommitId}`)
    return structuredClone(commit.document)
  }
  return structuredClone(branchDocumentAtBase(repository, branch.base))
}

export function getBranchCommit(repository: BranchRepository, commitId: string): BranchCommit {
  const commit = repository.commits.find((entry) => entry.id === commitId)
  if (!commit) fail('NOT_FOUND', `提交不存在: ${commitId}`, { actual: commitId })
  return structuredClone(commit)
}

function assertUnique(
  entries: Array<{ id: string; name?: string }>,
  id: string,
  name: string | undefined,
  label: string,
): void {
  if (entries.some((entry) => entry.id === id)) {
    fail('DUPLICATE_ID', `${label} id 重复: ${id}`, { actual: id })
  }
  if (name && entries.some((entry) => entry.name === name)) {
    fail('DUPLICATE_NAME', `${label} 名称重复: ${name}`, { actual: name })
  }
}

export function createBaseline(
  repository: BranchRepository,
  document: ElecanvsDocument,
  options: CreateBaselineOptions,
): BranchRepository {
  requireText(options.author, 'author')
  requireText(options.name, 'name')
  const at = timestamp(options)
  const snapshot = validatedDocument(document)
  if (snapshot.id !== repository.documentId) {
    fail('DOCUMENT_MISMATCH', '基线文档 id 与仓库 documentId 不符', {
      expected: repository.documentId,
      actual: snapshot.id,
    })
  }
  const id = requireText(options.id ?? generatedId('baseline', at), 'id')
  assertUnique(repository.baselines, id, options.name, '基线')
  const baseline: Baseline = {
    id,
    documentId: snapshot.id,
    name: options.name,
    sha256: hashBranchDocument(snapshot),
    createdAt: at,
    author: options.author,
    document: snapshot,
  }
  return deepFreeze({
    ...structuredClone(repository),
    baselines: [...repository.baselines, baseline],
  })
}

export function createBranch(
  repository: BranchRepository,
  options: CreateBranchOptions,
): BranchRepository {
  requireText(options.author, 'author')
  requireText(options.name, 'name')
  requireText(options.from?.id, 'from.id')
  const at = timestamp(options)
  const id = requireText(options.id ?? generatedId('branch', at), 'id')
  assertUnique(repository.branches, id, options.name, '分支')
  const sourceDocument = branchDocumentAtBase(repository, options.from)
  const hash = hashBranchDocument(sourceDocument)
  const sourceBranch = repository.branches.find((entry) => entry.id === options.from.id)
  const branch: Branch = {
    id,
    name: options.name,
    base: {
      type: options.from.type,
      id: options.from.id,
      hash,
      ...(options.from.type === 'branch' && sourceBranch?.headCommitId
        ? { commitId: sourceBranch.headCommitId }
        : {}),
    },
    headHash: hash,
    createdAt: at,
    author: options.author,
  }
  return deepFreeze({
    ...structuredClone(repository),
    branches: [...repository.branches, branch],
    activeBranchId: id,
  })
}

export function switchBranch(repository: BranchRepository, branchId: string): BranchRepository {
  requireText(branchId, 'branchId')
  if (!repository.branches.some((branch) => branch.id === branchId)) {
    fail('NOT_FOUND', `分支不存在: ${branchId}`, { actual: branchId })
  }
  return deepFreeze({ ...structuredClone(repository), activeBranchId: branchId })
}

export function commitBranch(
  repository: BranchRepository,
  branchId: string,
  document: ElecanvsDocument,
  options: CommitBranchOptions,
): { repository: BranchRepository; commit: BranchCommit } {
  requireText(options.author, 'author')
  requireText(options.title, 'title')
  const at = timestamp(options)
  const snapshot = validatedDocument(document)
  if (snapshot.id !== repository.documentId) {
    fail('DOCUMENT_MISMATCH', '提交文档 id 与仓库 documentId 不符', {
      expected: repository.documentId,
      actual: snapshot.id,
    })
  }
  const branch = repository.branches.find((entry) => entry.id === branchId)
  if (!branch) fail('NOT_FOUND', `分支不存在: ${branchId}`, { actual: branchId })
  const id = requireText(options.id ?? generatedId('commit', at), 'id')
  assertUnique(repository.commits, id, undefined, '提交')
  const parent = branch.headCommitId
    ? repository.commits.find((entry) => entry.id === branch.headCommitId)
    : undefined
  if (branch.headCommitId && !parent) {
    fail('REPOSITORY_INVALID', `分支头提交不存在: ${branch.headCommitId}`)
  }
  const commit: BranchCommit = {
    id,
    branchId,
    ...(parent ? { parentCommitId: parent.id } : {}),
    baseHash: branch.headHash,
    documentHash: hashBranchDocument(snapshot),
    title: options.title,
    author: options.author,
    createdAt: at,
    ...(options.changeSetId !== undefined
      ? { changeSetId: requireText(options.changeSetId, 'changeSetId') }
      : {}),
    document: snapshot,
  }
  const next = structuredClone(repository)
  next.commits.push(commit)
  const target = next.branches.find((entry) => entry.id === branchId)!
  target.headCommitId = id
  target.headHash = commit.documentHash
  return { repository: deepFreeze(next), commit: structuredClone(commit) }
}

function flattenChanges(
  entityType: BranchEntityType,
  entityId: string,
  path: string,
  before: unknown,
  after: unknown,
  changes: SemanticDiffChange[],
  field = '',
): void {
  if (same(before, after)) return
  if (isRecord(before) && isRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    for (const key of keys) {
      flattenChanges(
        entityType,
        entityId,
        path ? `${path}/${key}` : key,
        before[key],
        after[key],
        changes,
        field ? `${field}.${key}` : key,
      )
    }
    return
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const beforeById = new Map(before.filter(hasId).map((entry) => [entry.id, entry]))
    const afterById = new Map(after.filter(hasId).map((entry) => [entry.id, entry]))
    if (beforeById.size === before.length && afterById.size === after.length) {
      for (const id of [...new Set([...beforeById.keys(), ...afterById.keys()])].sort()) {
        flattenChanges(
          entityType,
          entityId,
          path ? `${path}/${id}` : id,
          beforeById.get(id),
          afterById.get(id),
          changes,
          field ? `${field}.${id}` : id,
        )
      }
      return
    }
  }
  changes.push({
    entityType,
    id: entityId,
    field,
    path,
    ...(before !== undefined ? { before: structuredClone(before) } : {}),
    ...(after !== undefined ? { after: structuredClone(after) } : {}),
  })
}

/** Field-level, id-keyed semantic diff with deterministic ordering. */
export function diffBranchDocuments(
  before: ElecanvsDocument,
  after: ElecanvsDocument,
): SemanticDocumentDiff {
  if (before.id !== after.id) {
    fail('DOCUMENT_MISMATCH', '语义 diff 的两个文档 id 必须一致', {
      expected: before.id,
      actual: after.id,
    })
  }
  const added: SemanticDiffEntity[] = []
  const removed: SemanticDiffEntity[] = []
  const modified: SemanticDiffEntity[] = []
  const changes: SemanticDiffChange[] = []
  for (const key of Object.keys(COLLECTION_ENTITY_TYPES).sort() as CollectionKey[]) {
    const entityType = COLLECTION_ENTITY_TYPES[key]
    const beforeMap = new Map((before[key] ?? []).map((entry) => [entry.id, entry]))
    const afterMap = new Map((after[key] ?? []).map((entry) => [entry.id, entry]))
    for (const id of [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort()) {
      const oldEntity = beforeMap.get(id)
      const newEntity = afterMap.get(id)
      if (!oldEntity) added.push({ entityType, id })
      else if (!newEntity) removed.push({ entityType, id })
      else if (!same(oldEntity, newEntity)) {
        modified.push({ entityType, id })
        flattenChanges(entityType, id, `${key}/${id}`, oldEntity, newEntity, changes)
      }
    }
  }
  flattenChanges('document', before.id, '', before, after, changes)
  // Collection changes are represented by their entity entries, not duplicated at root.
  const entityChanges = changes.filter(
    (change) =>
      change.entityType !== 'document' || !(change.field.split('.')[0] in COLLECTION_ENTITY_TYPES),
  )
  entityChanges.sort(
    (a, b) => compareText(a.path, b.path) || compareText(a.entityType, b.entityType),
  )
  const entityKey = (entry: SemanticDiffEntity) => `${entry.entityType}:${entry.id}`
  added.sort((a, b) => compareText(entityKey(a), entityKey(b)))
  removed.sort((a, b) => compareText(entityKey(a), entityKey(b)))
  modified.sort((a, b) => compareText(entityKey(a), entityKey(b)))
  return {
    documentId: before.id,
    fromHash: hashBranchDocument(before),
    toHash: hashBranchDocument(after),
    added,
    removed,
    modified,
    changes: entityChanges,
  }
}

export function compareBaselines(
  repository: BranchRepository,
  fromBaselineId: string,
  toBaselineId: string,
): SemanticDocumentDiff {
  const from = repository.baselines.find((entry) => entry.id === fromBaselineId)
  const to = repository.baselines.find((entry) => entry.id === toBaselineId)
  if (!from) fail('NOT_FOUND', `基线不存在: ${fromBaselineId}`, { actual: fromBaselineId })
  if (!to) fail('NOT_FOUND', `基线不存在: ${toBaselineId}`, { actual: toBaselineId })
  if (from.documentId !== to.documentId) {
    fail('DOCUMENT_MISMATCH', '不同文档的基线不能比较', {
      expected: from.documentId,
      actual: to.documentId,
    })
  }
  return diffBranchDocuments(from.document, to.document)
}

/** Apply an approved change set to the branch head and retain one linked commit. */
export function appendChangeSetToBranch(
  repository: BranchRepository,
  branchId: string,
  changeSet: ChangeSet,
  options: AppendChangeSetOptions,
): { repository: BranchRepository; commit: BranchCommit; changeSet: ChangeSet } {
  requireText(options.author, 'author')
  const at = timestamp(options)
  const current = getBranchDocument(repository, branchId)
  let applied: ReturnType<typeof applyChangeSet>
  try {
    applied = applyChangeSet(changeSet, current, { actor: options.author, at })
  } catch (error) {
    if (error instanceof ChangeSetError) {
      fail('CHANGE_SET_INVALID', error.message, {
        details: { changeSetErrorCode: error.code, issues: error.details },
      })
    }
    throw error
  }
  if (!applied.document || !applied.changeSet) {
    fail('CHANGE_SET_INVALID', '变更集应用结果缺少 document / changeSet')
  }
  const committed = commitBranch(repository, branchId, applied.document, {
    id: options.id,
    title: options.title ?? changeSet.title,
    author: options.author,
    at,
    changeSetId: changeSet.id,
  })
  return {
    repository: committed.repository,
    commit: committed.commit,
    changeSet: structuredClone(applied.changeSet),
  }
}

const ABSENT = Symbol('absent')

interface MergeContext {
  entityType: BranchEntityType
  entityId: string
  field: string[]
  fieldPath: string[]
  applied: MergeApplied[]
  conflicts: MergeConflict[]
}

function sameNode(a: unknown, b: unknown): boolean {
  if (a === ABSENT || b === ABSENT) return a === b
  return same(a, b)
}

function recordMergeChoice(
  base: unknown,
  ours: unknown,
  theirs: unknown,
  selected: unknown,
  context: MergeContext,
): unknown {
  if (!sameNode(base, selected)) {
    context.applied.push({
      entityType: context.entityType,
      entityId: context.entityId,
      field: context.field.join('.') || '$entity',
      path: context.fieldPath.join('/'),
      value: selected === ABSENT ? undefined : structuredClone(selected),
      source: sameNode(ours, theirs) ? 'both' : sameNode(base, ours) ? 'theirs' : 'ours',
    })
  }
  return selected === ABSENT ? ABSENT : structuredClone(selected)
}

function recordMergeConflict(
  base: unknown,
  ours: unknown,
  theirs: unknown,
  context: MergeContext,
): unknown {
  const path = context.fieldPath.join('/')
  context.conflicts.push({
    id: `${context.entityType}:${context.entityId}:${path}`,
    entityType: context.entityType,
    entityId: context.entityId,
    field: context.field.join('.') || '$entity',
    path,
    fieldPath: [...context.fieldPath],
    ...(base === ABSENT ? {} : { base: structuredClone(base) }),
    ...(ours === ABSENT ? {} : { ours: structuredClone(ours) }),
    ...(theirs === ABSENT ? {} : { theirs: structuredClone(theirs) }),
  })
  // Keep ours as the tentative value; resolution remains explicit and auditable.
  return ours === ABSENT ? ABSENT : structuredClone(ours)
}

function childContext(context: MergeContext, key: string): MergeContext {
  return {
    ...context,
    field: [...context.field, key],
    fieldPath: [...context.fieldPath, key],
  }
}

function idArray(value: unknown): value is Array<{ id: string } & Record<string, unknown>> {
  return Array.isArray(value) && value.every(hasId)
}

function mergeIdArray(
  base: unknown,
  ours: Array<{ id: string } & Record<string, unknown>>,
  theirs: Array<{ id: string } & Record<string, unknown>>,
  context: MergeContext,
): unknown[] {
  const baseArray = idArray(base) ? base : []
  const baseById = new Map(baseArray.map((entry) => [entry.id, entry]))
  const oursById = new Map(ours.map((entry) => [entry.id, entry]))
  const theirsById = new Map(theirs.map((entry) => [entry.id, entry]))
  const ids = [...new Set([...baseById.keys(), ...oursById.keys(), ...theirsById.keys()])].sort()
  const merged: unknown[] = []
  for (const id of ids) {
    const value = mergeNode(
      baseById.get(id) ?? ABSENT,
      oursById.get(id) ?? ABSENT,
      theirsById.get(id) ?? ABSENT,
      childContext(context, id),
    )
    if (value !== ABSENT) merged.push(value)
  }
  return merged
}

function mergeNode(base: unknown, ours: unknown, theirs: unknown, context: MergeContext): unknown {
  if (sameNode(ours, theirs)) return recordMergeChoice(base, ours, theirs, ours, context)
  if (sameNode(base, ours)) return recordMergeChoice(base, ours, theirs, theirs, context)
  if (sameNode(base, theirs)) return recordMergeChoice(base, ours, theirs, ours, context)
  if (ours === ABSENT || theirs === ABSENT) {
    return recordMergeConflict(base, ours, theirs, context)
  }
  if (idArray(ours) && idArray(theirs) && (base === ABSENT || idArray(base))) {
    return mergeIdArray(base, ours, theirs, context)
  }
  if (isRecord(ours) && isRecord(theirs)) {
    const baseObject = isRecord(base) ? base : {}
    const keys = [
      ...new Set([...Object.keys(baseObject), ...Object.keys(ours), ...Object.keys(theirs)]),
    ].sort()
    const result: Record<string, unknown> = {}
    for (const key of keys) {
      const value = mergeNode(
        baseObject[key] ?? ABSENT,
        ours[key] ?? ABSENT,
        theirs[key] ?? ABSENT,
        childContext(context, key),
      )
      if (value !== ABSENT) result[key] = value
    }
    return result
  }
  return recordMergeConflict(base, ours, theirs, context)
}

function mergeEntityCollection(
  base: unknown,
  ours: unknown,
  theirs: unknown,
  collection: CollectionKey,
  entityType: BranchEntityType,
  context: MergeContext,
): unknown[] {
  const baseArray = idArray(base) ? base : []
  const oursArray = idArray(ours) ? ours : []
  const theirsArray = idArray(theirs) ? theirs : []
  const baseById = new Map(baseArray.map((entry) => [entry.id, entry]))
  const oursById = new Map(oursArray.map((entry) => [entry.id, entry]))
  const theirsById = new Map(theirsArray.map((entry) => [entry.id, entry]))
  const ids = [...new Set([...baseById.keys(), ...oursById.keys(), ...theirsById.keys()])].sort()
  const merged: unknown[] = []
  for (const id of ids) {
    const value = mergeNode(
      baseById.get(id) ?? ABSENT,
      oursById.get(id) ?? ABSENT,
      theirsById.get(id) ?? ABSENT,
      {
        entityType,
        entityId: id,
        field: [],
        fieldPath: [collection, id],
        applied: context.applied,
        conflicts: context.conflicts,
      },
    )
    if (value !== ABSENT) merged.push(value)
  }
  return merged
}

function buildMergeReport(
  base: ElecanvsDocument,
  ours: ElecanvsDocument,
  theirs: ElecanvsDocument,
): MergeReport {
  const applied: MergeApplied[] = []
  const conflicts: MergeConflict[] = []
  const merged: Record<string, unknown> = {}
  const baseRecord = base as unknown as Record<string, unknown>
  const oursRecord = ours as unknown as Record<string, unknown>
  const theirsRecord = theirs as unknown as Record<string, unknown>
  const keys = [
    ...new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)]),
  ].sort()
  for (const key of keys) {
    const context: MergeContext = {
      entityType: 'document',
      entityId: base.id,
      field: [key],
      fieldPath: [key],
      applied,
      conflicts,
    }
    const value =
      key in COLLECTION_ENTITY_TYPES
        ? mergeEntityCollection(
            baseRecord[key],
            oursRecord[key],
            theirsRecord[key],
            key as CollectionKey,
            COLLECTION_ENTITY_TYPES[key as CollectionKey],
            context,
          )
        : mergeNode(
            baseRecord[key] ?? ABSENT,
            oursRecord[key] ?? ABSENT,
            theirsRecord[key] ?? ABSENT,
            context,
          )
    if (value !== ABSENT) merged[key] = value
  }
  applied.sort((a, b) => compareText(a.path, b.path))
  conflicts.sort((a, b) => compareText(a.id, b.id))
  const validation = validateDocument(merged)
  const validationIssues = validation.issues.map((issue) => `${issue.path}: ${issue.message}`)
  if (!conflicts.length && !validation.valid) {
    fail('MERGE_INVALID', `合并结果未通过 validateDocument: ${validationIssues.join('；')}`, {
      details: { issues: validation.issues },
    })
  }
  const report: MergeReport = {
    baseHash: hashBranchDocument(base),
    oursHash: hashBranchDocument(ours),
    theirsHash: hashBranchDocument(theirs),
    applied,
    conflicts,
    ...(validation.valid ? { document: structuredClone(validation.document!) } : {}),
    complete: conflicts.length === 0,
    validationIssues,
  }
  return deepFreeze(report)
}

/** Three-way, field-level merge keyed by entity id; never mutates any input. */
export function mergeDocuments(
  base: ElecanvsDocument,
  ours: ElecanvsDocument,
  theirs: ElecanvsDocument,
): MergeReport {
  for (const [label, document] of Object.entries({ base, ours, theirs })) {
    const validation = validateDocument(document)
    if (!validation.valid) {
      fail(
        'MERGE_INVALID',
        `${label} 文档未通过 validateDocument: ${validation.issues
          .map((issue) => `${issue.path}: ${issue.message}`)
          .join('；')}`,
        { details: { issues: validation.issues } },
      )
    }
  }
  if (base.id !== ours.id || base.id !== theirs.id) {
    fail('DOCUMENT_MISMATCH', 'base / ours / theirs 必须属于同一个文档', {
      expected: base.id,
      actual: `${ours.id} / ${theirs.id}`,
    })
  }
  return buildMergeReport(base, ours, theirs)
}

function setResolutionValue(
  document: ElecanvsDocument,
  conflict: MergeConflict,
  value: unknown,
): void {
  const target = document as unknown as Record<string, unknown>
  let parent: unknown = target
  for (const segment of conflict.fieldPath.slice(0, -1)) {
    if (Array.isArray(parent)) {
      parent = parent.find((entry) => isRecord(entry) && entry.id === segment)
    } else if (isRecord(parent)) {
      parent = parent[segment]
    } else {
      fail('INVALID_RESOLUTION', `冲突路径无法解析: ${conflict.path}`)
    }
  }
  const key = conflict.fieldPath[conflict.fieldPath.length - 1]
  if (Array.isArray(parent)) {
    const index = parent.findIndex((entry) => isRecord(entry) && entry.id === key)
    if (value === ABSENT && index >= 0) parent.splice(index, 1)
    if (value !== ABSENT) {
      if (index >= 0) parent[index] = structuredClone(value)
      else parent.push(structuredClone(value))
      parent.sort((a, b) =>
        compareText(
          String((a as { id?: unknown }).id ?? ''),
          String((b as { id?: unknown }).id ?? ''),
        ),
      )
    }
  } else if (isRecord(parent)) {
    if (value === ABSENT) delete parent[key]
    else parent[key] = structuredClone(value)
  } else {
    fail('INVALID_RESOLUTION', `冲突路径无法解析: ${conflict.path}`)
  }
}

/** Resolve every conflict from a report and revalidate the completed document. */
export function resolveMergeConflicts(
  base: ElecanvsDocument,
  ours: ElecanvsDocument,
  theirs: ElecanvsDocument,
  report: MergeReport,
  resolution: MergeResolution,
): MergeReport {
  if (
    report.baseHash !== hashBranchDocument(base) ||
    report.oursHash !== hashBranchDocument(ours) ||
    report.theirsHash !== hashBranchDocument(theirs)
  ) {
    fail('MERGE_INPUT_CHANGED', '合并来源已变化，请基于最新文档重新计算冲突')
  }
  const fresh = mergeDocuments(base, ours, theirs)
  if (stableBranchJsonStringify(fresh.conflicts) !== stableBranchJsonStringify(report.conflicts)) {
    fail('MERGE_INPUT_CHANGED', '冲突报告与当前来源不一致，请重新计算合并')
  }
  if (!fresh.conflicts.length) {
    fail('INVALID_RESOLUTION', '该报告没有待解决冲突')
  }
  const choices: Record<string, 'ours' | 'theirs'> = {}
  for (const conflict of fresh.conflicts) {
    const choice = typeof resolution === 'string' ? resolution : resolution[conflict.id]
    if (choice !== 'ours' && choice !== 'theirs') {
      fail('INVALID_RESOLUTION', `必须为冲突 ${conflict.id} 选择 ours 或 theirs`, {
        expected: 'ours / theirs',
        actual: String(choice),
      })
    }
    choices[conflict.id] = choice
  }
  const document = structuredClone(fresh.document ?? structuredClone(base))
  for (const conflict of fresh.conflicts) {
    const selected = choices[conflict.id] === 'ours' ? conflict.ours : conflict.theirs
    setResolutionValue(document, conflict, selected === undefined ? ABSENT : selected)
  }
  const validation = validateDocument(document)
  if (!validation.valid) {
    fail(
      'MERGE_INVALID',
      `冲突解决后的文档未通过 validateDocument: ${validation.issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join('；')}`,
      { details: { issues: validation.issues } },
    )
  }
  const resolved: MergeReport = {
    baseHash: fresh.baseHash,
    oursHash: fresh.oursHash,
    theirsHash: fresh.theirsHash,
    applied: [
      ...fresh.applied,
      ...fresh.conflicts.map((conflict) => ({
        entityType: conflict.entityType,
        entityId: conflict.entityId,
        field: conflict.field,
        path: conflict.path,
        value: structuredClone(choices[conflict.id] === 'ours' ? conflict.ours : conflict.theirs),
        source: choices[conflict.id],
      })),
    ].sort((a, b) => compareText(a.path, b.path)),
    conflicts: [],
    document: structuredClone(validation.document!),
    complete: true,
    validationIssues: [],
  }
  return deepFreeze(resolved)
}

/** Validate persisted repository data without trusting hashes or parent pointers. */
export function validateBranchRepository(input: unknown): { valid: boolean; issues: string[] } {
  const issues: string[] = []
  if (!isRecord(input)) return { valid: false, issues: ['分支仓库必须是 JSON 对象'] }
  if (input.schemaVersion !== BRANCH_REPOSITORY_SCHEMA_VERSION) {
    issues.push('schemaVersion 不受支持')
  }
  for (const key of ['id', 'documentId', 'activeBranchId']) {
    if (typeof input[key] !== 'string' || !input[key].trim()) issues.push(`${key} 必须是非空字符串`)
  }
  if (
    !Array.isArray(input.baselines) ||
    !Array.isArray(input.branches) ||
    !Array.isArray(input.commits)
  ) {
    return { valid: false, issues: [...issues, 'baselines / branches / commits 必须是数组'] }
  }

  const baselines = input.baselines
  const branches = input.branches
  const commits = input.commits
  const baselineIds = new Set<string>()
  const baselineNames = new Set<string>()
  for (const baseline of baselines) {
    if (!isRecord(baseline) || typeof baseline.id !== 'string' || !baseline.id) {
      issues.push('基线包含无效 id')
      continue
    }
    if (baselineIds.has(baseline.id)) issues.push(`基线 id 重复: ${baseline.id}`)
    baselineIds.add(baseline.id)
    if (typeof baseline.name === 'string') {
      if (baselineNames.has(baseline.name)) issues.push(`基线名称重复: ${baseline.name}`)
      baselineNames.add(baseline.name)
    } else issues.push(`基线 ${baseline.id} 缺少名称`)
    const validation = validateDocument(baseline.document)
    if (!validation.valid) {
      issues.push(`基线 ${baseline.id} 文档无效: ${validation.issues[0]?.message ?? '未知错误'}`)
    } else {
      if (validation.document!.id !== input.documentId) {
        issues.push(`基线 ${baseline.id} 文档 id 与仓库不符`)
      }
      if (hashBranchDocument(validation.document!) !== baseline.sha256) {
        issues.push(`基线 ${baseline.id} sha256 与文档不符`)
      }
    }
  }

  const branchIds = new Set<string>()
  const branchNames = new Set<string>()
  for (const branch of branches) {
    if (!isRecord(branch) || typeof branch.id !== 'string' || !branch.id) {
      issues.push('分支包含无效 id')
      continue
    }
    if (branchIds.has(branch.id)) issues.push(`分支 id 重复: ${branch.id}`)
    branchIds.add(branch.id)
    if (typeof branch.name === 'string') {
      if (branchNames.has(branch.name)) issues.push(`分支名称重复: ${branch.name}`)
      branchNames.add(branch.name)
    } else issues.push(`分支 ${branch.id} 缺少名称`)
  }
  for (const branch of branches) {
    if (!isRecord(branch) || typeof branch.id !== 'string') continue
    if (!isRecord(branch.base) || !['baseline', 'branch'].includes(String(branch.base.type))) {
      issues.push(`分支 ${branch.id} base 无效`)
    } else if (branch.base.type === 'baseline' && !baselineIds.has(String(branch.base.id))) {
      issues.push(`分支 ${branch.id} 引用了不存在的基线`)
    } else if (branch.base.type === 'branch' && !branchIds.has(String(branch.base.id))) {
      issues.push(`分支 ${branch.id} 引用了不存在的分支`)
    }
  }
  if (!branchIds.has(String(input.activeBranchId))) issues.push('activeBranchId 引用了不存在的分支')

  const commitIds = new Set<string>()
  for (const commit of commits) {
    if (!isRecord(commit) || typeof commit.id !== 'string' || !commit.id) {
      issues.push('提交包含无效 id')
      continue
    }
    if (commitIds.has(commit.id)) issues.push(`提交 id 重复: ${commit.id}`)
    commitIds.add(commit.id)
    if (typeof commit.branchId !== 'string' || !branchIds.has(commit.branchId)) {
      issues.push(`提交 ${commit.id} 引用了不存在的分支`)
      continue
    }
    const validation = validateDocument(commit.document)
    if (!validation.valid) {
      issues.push(`提交 ${commit.id} 文档无效: ${validation.issues[0]?.message ?? '未知错误'}`)
    } else {
      if (validation.document!.id !== input.documentId) {
        issues.push(`提交 ${commit.id} 文档 id 与仓库不符`)
      }
      if (hashBranchDocument(validation.document!) !== commit.documentHash) {
        issues.push(`提交 ${commit.id} documentHash 与文档不符`)
      }
    }
  }
  for (const branch of branches) {
    if (!isRecord(branch) || typeof branch.id !== 'string') continue
    // Stable JSON sorts commits by id, so reconstruct each linear chain from parent links.
    let expectedHash = String(isRecord(branch.base) ? branch.base.hash : '')
    let expectedParent: string | undefined
    const visited = new Set<string>()
    while (true) {
      const children = commits.filter(
        (entry) =>
          isRecord(entry) &&
          entry.branchId === branch.id &&
          (entry.parentCommitId ?? undefined) === expectedParent,
      )
      if (!children.length) break
      if (children.length > 1) issues.push(`分支 ${branch.id} 在同一个父提交后出现分叉`)
      const commit = children[0]
      if (!isRecord(commit) || typeof commit.id !== 'string' || visited.has(commit.id)) break
      if (commit.baseHash !== expectedHash) {
        issues.push(`提交 ${commit.id} baseHash 与父提交不符`)
      }
      visited.add(commit.id)
      expectedHash = String(commit.documentHash)
      expectedParent = commit.id
    }
    for (const commit of commits) {
      if (isRecord(commit) && commit.branchId === branch.id && !visited.has(String(commit.id))) {
        issues.push(`提交 ${String(commit.id)} 不属于 ${branch.id} 的有效父链`)
      }
    }
    if (branch.headHash !== expectedHash) issues.push(`分支 ${branch.id} headHash 与提交链不符`)
    if ((branch.headCommitId ?? undefined) !== expectedParent) {
      issues.push(`分支 ${branch.id} headCommitId 与提交链不符`)
    }
    if (isRecord(branch.base) && branch.base.type === 'branch') {
      const base = branch.base
      const source = branches.find((entry) => isRecord(entry) && entry.id === base.id)
      const sourceCommit = isRecord(source)
        ? commits.find(
            (entry) =>
              isRecord(entry) &&
              (entry.id === base.commitId ||
                (base.commitId === undefined && entry.id === source.headCommitId)),
          )
        : undefined
      const sourceHash = sourceCommit
        ? sourceCommit.documentHash
        : isRecord(source) && isRecord(source.base)
          ? source.base.hash
          : undefined
      if (base.hash !== sourceHash) {
        issues.push(`分支 ${branch.id} base.hash 与分支点内容不符`)
      }
    }
  }
  return { valid: issues.length === 0, issues }
}

/** Serialize the complete repository with canonical key/id ordering. */
export function serializeBranchRepository(repository: BranchRepository): string {
  const validation = validateBranchRepository(repository)
  if (!validation.valid) {
    fail('REPOSITORY_INVALID', `分支仓库数据无效: ${validation.issues.join('；')}`, {
      details: { issues: validation.issues },
    })
  }
  return stableBranchJsonStringify(repository)
}
