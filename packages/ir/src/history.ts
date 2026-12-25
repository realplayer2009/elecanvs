import { buildPatch } from './patchBuilder.js'
import { diffDocuments } from './patch.js'
import type { PatchIssue } from './patch.js'
import { getDocumentSheets } from './sheets.js'
import { validateDocumentIntegrity } from './validate.js'
import { validateDocumentSchema } from './schema.js'
import type { DocumentDiff, ElecanvsDocument, PatchOperation } from './types.js'

export type VersionSnapshotReason =
  'manual' | 'auto' | 'restore' | 'import' | 'initial' | 'template' | 'before-replace'

export interface VersionSnapshotStats {
  devices: number
  wires: number
  sheets: number
}

export interface VersionSnapshot {
  id: string
  documentId: string
  title: string
  label: string
  reason: VersionSnapshotReason
  createdAt: number
  stats: VersionSnapshotStats
  doc: ElecanvsDocument
}

export interface VersionSnapshotOptions {
  label?: string
  reason?: VersionSnapshotReason
  createdAt?: number
  id?: string
}

export function createVersionSnapshot(
  doc: ElecanvsDocument,
  options: VersionSnapshotOptions = {},
): VersionSnapshot {
  const createdAt = options.createdAt ?? Date.now()
  const random = Math.random().toString(36).slice(2, 10)
  return {
    id: options.id ?? `vs-${createdAt.toString(36)}-${random}`,
    documentId: doc.id,
    title: doc.title,
    label:
      options.label ?? `版本 ${new Date(createdAt).toLocaleString('zh-CN', { hour12: false })}`,
    reason: options.reason ?? 'manual',
    createdAt,
    stats: {
      devices: doc.devices.length,
      wires: doc.wires.length,
      sheets: getDocumentSheets(doc).length,
    },
    doc: structuredClone(doc),
  }
}

/**
 * Keep the newest `max` snapshots and return them oldest-first. Equal timestamps
 * retain input order; when trimming a tie, the later input entry is considered newer.
 */
export function pruneVersionHistory(snapshots: VersionSnapshot[], max = 30): VersionSnapshot[] {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 30
  const indexed = snapshots.map((snapshot, index) => ({ snapshot, index }))
  indexed.sort((a, b) => a.snapshot.createdAt - b.snapshot.createdAt || a.index - b.index)
  if (indexed.length <= limit) return indexed.map(({ snapshot }) => snapshot)
  const retained = indexed.slice(indexed.length - limit)
  return retained.map(({ snapshot }) => snapshot)
}

export function restoreVersionSnapshot(
  currentDoc: ElecanvsDocument,
  snapshot: VersionSnapshot,
): {
  ok: boolean
  document: ElecanvsDocument
  ops: PatchOperation[]
  applied: number
  issues: PatchIssue[]
  diff: DocumentDiff
} {
  const ops = buildPatch(currentDoc, snapshot.doc)
  const schemaValidation = validateDocumentSchema(snapshot.doc)
  const integrityValidation = schemaValidation.valid
    ? validateDocumentIntegrity(snapshot.doc)
    : { valid: true, issues: [] }
  if (!schemaValidation.valid || !integrityValidation.valid) {
    const issues: PatchIssue[] = schemaValidation.valid
      ? integrityValidation.issues.map((issue) => ({
          code: 'INTEGRITY_INVALID' as const,
          opIndex: -1,
          op: 'document',
          message: issue.message,
          path: issue.path,
          suggestion: '修复快照文档引用后重试',
        }))
      : schemaValidation.issues.map((issue) => ({
          code: 'SCHEMA_INVALID' as const,
          opIndex: -1,
          op: 'document',
          message: issue.message,
          path: issue.path,
          suggestion: '修复快照文档结构后重试',
        }))
    return {
      ok: false,
      document: structuredClone(currentDoc),
      ops,
      applied: 0,
      issues,
      diff: diffDocuments(currentDoc, currentDoc),
    }
  }
  // A snapshot is the source of truth. Do not replay a lossy patch when the
  // snapshot differs only in fields that buildPatch cannot represent (nets,
  // array order, absent-vs-empty optional arrays).
  const changed = JSON.stringify(currentDoc) !== JSON.stringify(snapshot.doc)
  return {
    ok: true,
    document: structuredClone(snapshot.doc),
    ops,
    applied: ops.length > 0 ? ops.length : changed ? 1 : 0,
    issues: [],
    diff: diffDocuments(currentDoc, snapshot.doc),
  }
}

export function diffVersionSnapshots(
  fromDoc: ElecanvsDocument,
  toDoc: ElecanvsDocument,
): DocumentDiff {
  return diffDocuments(fromDoc, toDoc)
}

export function summarizeVersionDiff(diff: DocumentDiff): string {
  const parts: string[] = []
  const add = (
    label: string,
    unit: string,
    added: number,
    modified: number,
    removed: number,
  ): void => {
    const counts: string[] = []
    if (added > 0) counts.push(`新增 ${added} ${unit}`)
    if (modified > 0) counts.push(`修改 ${modified} ${unit}`)
    if (removed > 0) counts.push(`删除 ${removed} ${unit}`)
    if (counts.length > 0) parts.push(`${label}：${counts.join('、')}`)
  }
  add(
    '设备',
    '台',
    diff.addedDeviceIds.length,
    diff.modifiedDeviceIds.length,
    diff.removedDeviceIds.length,
  )
  add(
    '导线',
    '条',
    diff.addedWireIds.length,
    diff.modifiedWireIds.length,
    diff.removedWireIds.length,
  )
  add(
    '分组',
    '个',
    diff.addedGroupIds.length,
    diff.modifiedGroupIds.length,
    diff.removedGroupIds.length,
  )
  add(
    '跨图引用',
    '个',
    diff.addedReferenceIds.length,
    diff.modifiedReferenceIds.length,
    diff.removedReferenceIds.length,
  )
  add(
    '母线',
    '条',
    diff.addedPowerBusIds.length,
    diff.modifiedPowerBusIds.length,
    diff.removedPowerBusIds.length,
  )
  add(
    '图纸',
    '页',
    diff.addedSheetIds.length,
    diff.modifiedSheetIds.length,
    diff.removedSheetIds.length,
  )
  add(
    '线束',
    '个',
    diff.addedHarnessIds.length,
    diff.modifiedHarnessIds.length,
    diff.removedHarnessIds.length,
  )
  return parts.length > 0 ? parts.join('；') : '无变化'
}
