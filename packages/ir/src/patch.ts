import type {
  DiagramDomain,
  DiagramStandard,
  DocumentDiff,
  DocumentMetadata,
  ElecanvsDocument,
  PatchOperation,
} from './types.js'
import { collectCellIds } from './entities.js'
import { isDeviceTagLocked, preserveDeviceTagLock } from './deviceTagLock.js'
import { getDocumentSheets, removeSheet, updateSheet } from './sheets.js'
import { validateDocumentIntegrity } from './validate.js'
import { validateDocumentSchema } from './schema.js'

export type PatchIssueCode =
  | 'ID_CONFLICT'
  | 'NOT_FOUND'
  | 'MISSING_FIELD'
  | 'TAG_LOCKED'
  | 'SHEET_DELETE_BLOCKED'
  | 'UNKNOWN_OPERATION'
  | 'SCHEMA_INVALID'
  | 'INTEGRITY_INVALID'

/** Structured description of one failed Patch operation (indexes refer to the input `ops` array). */
export interface PatchIssue {
  code: PatchIssueCode
  opIndex: number
  op?: string
  message: string
  path?: string
  expected?: string
  actual?: string
  suggestion?: string
}

export interface PatchResult {
  document: ElecanvsDocument
  applied: number
  /** Human-readable `ops[i] op: message` strings (kept for backward compatibility). */
  errors: string[]
  /** Machine-readable issues aligned 1:1 with `errors`. */
  issues: PatchIssue[]
  diff: DocumentDiff
}

const DIAGRAM_DOMAINS: readonly DiagramDomain[] = ['power-secondary', 'robotics-harness', 'hybrid']
const DIAGRAM_STANDARDS: readonly DiagramStandard[] = ['GB/T 4728', 'IEC 60617', 'CUSTOM']
const METADATA_STRING_KEYS = [
  'author',
  'project',
  'projectCode',
  'revision',
  'changeSummary',
  'standardProfile',
  'updatedAt',
  'description',
] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function mergeEntityChanges<T extends { id: string }>(
  current: T,
  changes: Partial<Omit<T, 'id'>>,
): T {
  const merged = { ...current, ...structuredClone(changes), id: current.id } as T
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) delete (merged as Record<string, unknown>)[key]
  }
  return merged
}

function validateDocumentMetadata(metadata: unknown): {
  value?: Partial<DocumentMetadata>
  path?: string
  message?: string
} {
  if (!isRecord(metadata)) {
    return { path: 'changes.metadata', message: 'metadata 必须是对象' }
  }
  const NUMBER_KEYS: Record<string, { min: number; max: number }> = {
    revisionNumber: { min: 0, max: Number.MAX_SAFE_INTEGER },
    wireClearance: { min: 0, max: 32 },
    wireSpacing: { min: 4, max: 48 },
    wireStrokeWidth: { min: 0.5, max: 12 },
  }
  const ELK_LAYOUT_NUMBER_KEYS: Record<string, { min: number; max: number }> = {
    nodeSpacing: { min: 24, max: 160 },
    layerSpacing: { min: 40, max: 240 },
    edgeNodeSpacing: { min: 16, max: 160 },
    edgeEdgeSpacing: { min: 8, max: 128 },
    aspectRatio: { min: 0.4, max: 4 },
    thoroughness: { min: 1, max: 50 },
    searchPasses: { min: 1, max: 3 },
  }
  const ELK_LAYOUT_ENUM_KEYS: Record<string, readonly string[]> = {
    preset: ['balanced', 'compact', 'clear', 'power-vertical', 'custom'],
    direction: ['auto', 'horizontal', 'vertical'],
  }
  const ELK_LAYOUT_BOOLEAN_KEYS = ['autoPick', 'tidyWires'] as const
  const allowedKeys = new Set<string>([
    ...METADATA_STRING_KEYS,
    ...Object.keys(NUMBER_KEYS),
    'elkLayout',
  ])
  for (const [key, value] of Object.entries(metadata)) {
    if (!allowedKeys.has(key)) {
      return { path: `changes.metadata.${key}`, message: `不支持的 metadata 字段 (${key})` }
    }
    const numeric = NUMBER_KEYS[key]
    if (numeric) {
      if (
        value !== undefined &&
        (typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < numeric.min ||
          value > numeric.max)
      ) {
        return {
          path: `changes.metadata.${key}`,
          message: `${key} 必须是 ${numeric.min}–${numeric.max} 的有限数字`,
        }
      }
    } else if (key === 'elkLayout' && value !== undefined) {
      if (!isRecord(value)) {
        return { path: 'changes.metadata.elkLayout', message: 'elkLayout 必须是对象' }
      }
      const elkAllowedKeys = new Set<string>([
        ...Object.keys(ELK_LAYOUT_NUMBER_KEYS),
        ...Object.keys(ELK_LAYOUT_ENUM_KEYS),
        ...ELK_LAYOUT_BOOLEAN_KEYS,
      ])
      for (const [elkKey, elkValue] of Object.entries(value)) {
        const path = `changes.metadata.elkLayout.${elkKey}`
        if (!elkAllowedKeys.has(elkKey)) {
          return { path, message: `不支持的 elkLayout 字段 (${elkKey})` }
        }
        if (elkValue === undefined) continue
        const numeric = ELK_LAYOUT_NUMBER_KEYS[elkKey]
        if (numeric) {
          if (
            typeof elkValue !== 'number' ||
            !Number.isFinite(elkValue) ||
            elkValue < numeric.min ||
            elkValue > numeric.max
          ) {
            return {
              path,
              message: `${elkKey} 必须是 ${numeric.min}–${numeric.max} 的有限数字`,
            }
          }
          continue
        }
        const enumValues = ELK_LAYOUT_ENUM_KEYS[elkKey]
        if (enumValues) {
          if (typeof elkValue !== 'string' || !enumValues.includes(elkValue)) {
            return { path, message: `${elkKey} 必须是 ${enumValues.join(' / ')}` }
          }
          continue
        }
        if (typeof elkValue !== 'boolean') {
          return { path, message: `${elkKey} 必须是布尔值` }
        }
      }
    } else if (value !== undefined && typeof value !== 'string') {
      return { path: `changes.metadata.${key}`, message: `${key} 必须是字符串` }
    }
  }
  return { value: metadata as Partial<DocumentMetadata> }
}

export function applyPatch(doc: ElecanvsDocument, ops: PatchOperation[]): PatchResult {
  let next: ElecanvsDocument = structuredClone(doc)
  const errors: string[] = []
  const issues: PatchIssue[] = []
  let applied = 0
  let documentUpdateApplied = false

  const fail = (
    i: number,
    code: PatchIssueCode,
    message: string,
    extra: Omit<PatchIssue, 'code' | 'opIndex' | 'message'> = {},
  ): void => {
    const opName = (ops[i] as { op?: unknown } | undefined)?.op
    const op = typeof opName === 'string' ? opName : undefined
    errors.push(`ops[${i}]${op ? ` ${op}` : ''}: ${message}`)
    issues.push({
      code,
      opIndex: i,
      ...(op !== undefined ? { op } : {}),
      message,
      ...extra,
    })
  }

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    switch (op.op) {
      case 'update_document': {
        const changes: unknown = op.changes
        if (!isRecord(changes)) {
          fail(i, 'MISSING_FIELD', 'update_document.changes 必须是对象', {
            path: 'changes',
            expected: '文档字段变更对象',
            suggestion: '提供 title、domain、standard 或 metadata 变更',
          })
          break
        }
        if (
          changes.title !== undefined &&
          (typeof changes.title !== 'string' || changes.title.trim().length === 0)
        ) {
          fail(i, 'MISSING_FIELD', 'title 必须是非空字符串', {
            path: 'changes.title',
            expected: '非空字符串',
            actual: String(changes.title),
          })
          break
        }
        if (
          changes.domain !== undefined &&
          !DIAGRAM_DOMAINS.includes(changes.domain as DiagramDomain)
        ) {
          fail(i, 'MISSING_FIELD', `非法 domain (${String(changes.domain)})`, {
            path: 'changes.domain',
            expected: DIAGRAM_DOMAINS.join(' / '),
            actual: String(changes.domain),
          })
          break
        }
        if (
          changes.standard !== undefined &&
          !DIAGRAM_STANDARDS.includes(changes.standard as DiagramStandard)
        ) {
          fail(i, 'MISSING_FIELD', `非法 standard (${String(changes.standard)})`, {
            path: 'changes.standard',
            expected: DIAGRAM_STANDARDS.join(' / '),
            actual: String(changes.standard),
          })
          break
        }
        const metadataResult =
          changes.metadata === undefined
            ? { value: undefined }
            : validateDocumentMetadata(changes.metadata)
        if (metadataResult.path !== undefined) {
          fail(i, 'MISSING_FIELD', metadataResult.message!, {
            path: metadataResult.path,
            expected: '符合 DocumentMetadata 的字段与值',
            suggestion: '检查 metadata 字段名和值类型',
          })
          break
        }
        if (changes.title !== undefined) next.title = changes.title as string
        if (changes.domain !== undefined) next.domain = changes.domain as DiagramDomain
        if (changes.standard !== undefined) next.standard = changes.standard as DiagramStandard
        if (metadataResult.value !== undefined) {
          next.metadata = { ...next.metadata, ...structuredClone(metadataResult.value) }
          // An explicitly supplied undefined removes that key; omitted keys are preserved.
          for (const [key, value] of Object.entries(metadataResult.value)) {
            if (value === undefined) delete (next.metadata as Record<string, unknown>)[key]
          }
        }
        documentUpdateApplied = true
        applied++
        break
      }
      case 'add_device': {
        if (collectCellIds(next).has(op.device.id)) {
          fail(i, 'ID_CONFLICT', `id 已存在 (${op.device.id})`, {
            path: 'device.id',
            expected: '全局唯一的设备 id',
            actual: op.device.id,
            suggestion: '改用未占用的 id，或改用 update_device 更新已有设备',
          })
        } else {
          next.devices.push(structuredClone(op.device))
          applied++
        }
        break
      }
      case 'update_device': {
        const idx = next.devices.findIndex((d) => d.id === op.id)
        if (idx === -1) {
          fail(i, 'NOT_FOUND', `未找到设备 (${op.id})`, {
            path: 'id',
            expected: '已存在的设备 id',
            actual: op.id,
            suggestion: '先用 elecanvs_summary 或 elecanvs_explain_device 确认设备 id',
          })
        } else if (
          isDeviceTagLocked(next.devices[idx]) &&
          op.changes.tag !== undefined &&
          op.changes.tag !== next.devices[idx].tag
        ) {
          const current = next.devices[idx]
          fail(i, 'TAG_LOCKED', `设备 ${current.tag} 的位号已锁定`, {
            path: 'changes.tag',
            expected: `保持原位号 ${current.tag}，或先解除位号锁定`,
            actual: String(op.changes.tag),
            suggestion: '将 meta.tagLocked 设为 false 后再修改位号',
          })
        } else {
          next.devices[idx] = mergeEntityChanges(
            next.devices[idx],
            preserveDeviceTagLock(next.devices[idx], op.changes),
          )
          applied++
        }
        break
      }
      case 'remove_device': {
        const idx = next.devices.findIndex((d) => d.id === op.id)
        if (idx === -1) {
          fail(i, 'NOT_FOUND', `未找到设备 (${op.id})`, {
            path: 'id',
            expected: '已存在的设备 id',
            actual: op.id,
            suggestion: '确认设备 id 存在；如已删除则无需重复操作',
          })
        } else {
          next.devices.splice(idx, 1)
          next.wires = next.wires.filter(
            (w) => w.source.deviceId !== op.id && w.target.deviceId !== op.id,
          )
          applied++
        }
        break
      }
      case 'add_group': {
        if (collectCellIds(next).has(op.group.id)) {
          fail(i, 'ID_CONFLICT', `id 已存在 (${op.group.id})`, {
            path: 'group.id',
            expected: '全局唯一的分组框 id',
            actual: op.group.id,
            suggestion: '改用未占用的 id，或改用 update_group 更新已有分组框',
          })
        } else {
          next.groups = [...(next.groups ?? []), structuredClone(op.group)]
          applied++
        }
        break
      }
      case 'update_group': {
        const idx = next.groups?.findIndex((g) => g.id === op.id) ?? -1
        if (idx === -1)
          fail(i, 'NOT_FOUND', `未找到分组框 (${op.id})`, {
            path: 'id',
            expected: '已存在的分组框 id',
            actual: op.id,
            suggestion: '先用 elecanvs_summary 确认分组框 id',
          })
        else {
          next.groups![idx] = mergeEntityChanges(next.groups![idx], op.changes)
          applied++
        }
        break
      }
      case 'remove_group': {
        const idx = next.groups?.findIndex((g) => g.id === op.id) ?? -1
        if (idx === -1)
          fail(i, 'NOT_FOUND', `未找到分组框 (${op.id})`, {
            path: 'id',
            expected: '已存在的分组框 id',
            actual: op.id,
            suggestion: '确认分组框 id 存在；如已删除则无需重复操作',
          })
        else {
          next.groups!.splice(idx, 1)
          applied++
        }
        break
      }
      case 'add_reference': {
        if (collectCellIds(next).has(op.reference.id)) {
          fail(i, 'ID_CONFLICT', `id 已存在 (${op.reference.id})`, {
            path: 'reference.id',
            expected: '全局唯一的跨图引用 id',
            actual: op.reference.id,
            suggestion: '改用未占用的 id，或改用 update_reference 更新已有引用',
          })
        } else {
          next.references = [...(next.references ?? []), structuredClone(op.reference)]
          applied++
        }
        break
      }
      case 'update_reference': {
        const idx = next.references?.findIndex((r) => r.id === op.id) ?? -1
        if (idx === -1)
          fail(i, 'NOT_FOUND', `未找到跨图引用 (${op.id})`, {
            path: 'id',
            expected: '已存在的跨图引用 id',
            actual: op.id,
            suggestion: '先用 elecanvs_summary 确认跨图引用 id',
          })
        else {
          next.references![idx] = mergeEntityChanges(next.references![idx], op.changes)
          applied++
        }
        break
      }
      case 'remove_reference': {
        const idx = next.references?.findIndex((r) => r.id === op.id) ?? -1
        if (idx === -1)
          fail(i, 'NOT_FOUND', `未找到跨图引用 (${op.id})`, {
            path: 'id',
            expected: '已存在的跨图引用 id',
            actual: op.id,
            suggestion: '确认跨图引用 id 存在；如已删除则无需重复操作',
          })
        else {
          next.references!.splice(idx, 1)
          applied++
        }
        break
      }
      case 'add_power_bus': {
        if (collectCellIds(next).has(op.powerBus.id)) {
          fail(i, 'ID_CONFLICT', `id 已存在 (${op.powerBus.id})`, {
            path: 'powerBus.id',
            expected: '全局唯一的电源母线 id',
            actual: op.powerBus.id,
            suggestion: '改用未占用的 id，或改用 update_power_bus 更新已有母线',
          })
        } else {
          next.powerBuses = [...(next.powerBuses ?? []), structuredClone(op.powerBus)]
          applied++
        }
        break
      }
      case 'update_power_bus': {
        const idx = next.powerBuses?.findIndex((b) => b.id === op.id) ?? -1
        if (idx === -1)
          fail(i, 'NOT_FOUND', `未找到电源母线 (${op.id})`, {
            path: 'id',
            expected: '已存在的电源母线 id',
            actual: op.id,
            suggestion: '先用 elecanvs_summary 确认电源母线 id',
          })
        else {
          next.powerBuses![idx] = mergeEntityChanges(next.powerBuses![idx], op.changes)
          applied++
        }
        break
      }
      case 'remove_power_bus': {
        const idx = next.powerBuses?.findIndex((b) => b.id === op.id) ?? -1
        if (idx === -1)
          fail(i, 'NOT_FOUND', `未找到电源母线 (${op.id})`, {
            path: 'id',
            expected: '已存在的电源母线 id',
            actual: op.id,
            suggestion: '确认电源母线 id 存在；如已删除则无需重复操作',
          })
        else {
          next.powerBuses!.splice(idx, 1)
          next.wires = next.wires.filter(
            (w) => w.source.deviceId !== op.id && w.target.deviceId !== op.id,
          )
          applied++
        }
        break
      }
      case 'add_wire': {
        if (collectCellIds(next).has(op.wire.id)) {
          fail(i, 'ID_CONFLICT', `id 已存在 (${op.wire.id})`, {
            path: 'wire.id',
            expected: '全局唯一的导线 id',
            actual: op.wire.id,
            suggestion: '改用未占用的 id，或改用 update_wire 更新已有导线',
          })
        } else {
          next.wires.push(structuredClone(op.wire))
          applied++
        }
        break
      }
      case 'update_wire': {
        const idx = next.wires.findIndex((w) => w.id === op.id)
        if (idx === -1) {
          fail(i, 'NOT_FOUND', `未找到导线 (${op.id})`, {
            path: 'id',
            expected: '已存在的导线 id',
            actual: op.id,
            suggestion: '先用 elecanvs_summary 或 elecanvs_trace 确认导线 id',
          })
        } else {
          next.wires[idx] = mergeEntityChanges(next.wires[idx], op.changes)
          applied++
        }
        break
      }
      case 'remove_wire': {
        const idx = next.wires.findIndex((w) => w.id === op.id)
        if (idx === -1) {
          fail(i, 'NOT_FOUND', `未找到导线 (${op.id})`, {
            path: 'id',
            expected: '已存在的导线 id',
            actual: op.id,
            suggestion: '确认导线 id 存在；如已删除则无需重复操作',
          })
        } else {
          next.wires.splice(idx, 1)
          applied++
        }
        break
      }
      case 'upsert_net': {
        const idx = next.nets.findIndex((n) => n.id === op.net.id)
        if (idx === -1) next.nets.push(structuredClone(op.net))
        else next.nets[idx] = structuredClone(op.net)
        applied++
        break
      }
      case 'rename_wire_label': {
        const idx = next.wires.findIndex((w) => w.id === op.id)
        if (idx === -1) {
          fail(i, 'NOT_FOUND', `未找到导线 (${op.id})`, {
            path: 'id',
            expected: '已存在的导线 id',
            actual: op.id,
            suggestion: '先用 elecanvs_trace 或 elecanvs_summary 确认导线 id',
          })
        } else {
          next.wires[idx].label = op.label
          applied++
        }
        break
      }
      case 'add_sheet': {
        const sheets = next.sheets && next.sheets.length > 0 ? next.sheets : getDocumentSheets(next)
        if (!op.sheet.id?.trim() || !op.sheet.name?.trim()) {
          fail(i, 'MISSING_FIELD', '图纸页缺少有效的 id 或 name', {
            path: 'sheet.id, sheet.name',
            expected: '非空的图纸页 id 与 name',
            suggestion: '为 add_sheet 提供 sheet.id 与 sheet.name',
          })
        } else if (sheets.some((s) => s.id === op.sheet.id)) {
          fail(i, 'ID_CONFLICT', `id 已存在 (${op.sheet.id})`, {
            path: 'sheet.id',
            expected: '未占用的图纸页 id',
            actual: op.sheet.id,
            suggestion: '改用新的图纸页 id，或改用 update_sheet 更新已有图纸页',
          })
        } else {
          next.sheets = [...sheets, structuredClone(op.sheet)]
          applied++
        }
        break
      }
      case 'update_sheet': {
        const sheets = next.sheets && next.sheets.length > 0 ? next.sheets : getDocumentSheets(next)
        if (!sheets.some((s) => s.id === op.id)) {
          fail(i, 'NOT_FOUND', `未找到图纸页 (${op.id})`, {
            path: 'id',
            expected: '已存在的图纸页 id',
            actual: op.id,
            suggestion: '先用 elecanvs_summary 查看图纸页列表',
          })
        } else {
          next = updateSheet(next, op.id, op.changes)
          // updateSheet's legacy SheetPatch omits parentSheetId; generic document
          // patches must still support reparenting and removing that optional link.
          if (op.changes.parentSheetId !== undefined || 'parentSheetId' in op.changes) {
            next.sheets = next.sheets?.map((sheet) =>
              sheet.id === op.id
                ? mergeEntityChanges(sheet, { parentSheetId: op.changes.parentSheetId })
                : sheet,
            )
          }
          applied++
        }
        break
      }
      case 'remove_sheet': {
        const res = removeSheet(next, op.id)
        if (!res.ok) {
          fail(i, 'SHEET_DELETE_BLOCKED', res.message, {
            path: 'id',
            expected: '存在、非最后一页且不含图元的图纸页',
            actual: op.id,
            suggestion: '先移除或迁移该页图元；若已是最后一页则保留至少 1 页图纸',
          })
        } else {
          next = res.document
          applied++
        }
        break
      }
      case 'add_harness': {
        if (!op.harness.id?.trim()) {
          fail(i, 'MISSING_FIELD', '线束缺少有效的 id', {
            path: 'harness.id',
            expected: '非空的线束 id',
            suggestion: '为 add_harness 提供 harness.id',
          })
        } else if (next.harnesses.some((h) => h.id === op.harness.id)) {
          fail(i, 'ID_CONFLICT', `id 已存在 (${op.harness.id})`, {
            path: 'harness.id',
            expected: '未占用的线束 id',
            actual: op.harness.id,
            suggestion: '改用新的线束 id，或改用 update_harness 更新已有线束',
          })
        } else {
          next.harnesses.push(structuredClone(op.harness))
          applied++
        }
        break
      }
      case 'update_harness': {
        const idx = next.harnesses.findIndex((h) => h.id === op.id)
        if (idx === -1) {
          fail(i, 'NOT_FOUND', `未找到线束 (${op.id})`, {
            path: 'id',
            expected: '已存在的线束 id',
            actual: op.id,
            suggestion: '先用 elecanvs_summary 确认线束 id',
          })
        } else {
          next.harnesses[idx] = mergeEntityChanges(next.harnesses[idx], op.changes)
          applied++
        }
        break
      }
      case 'remove_harness': {
        const idx = next.harnesses.findIndex((h) => h.id === op.id)
        if (idx === -1) {
          fail(i, 'NOT_FOUND', `未找到线束 (${op.id})`, {
            path: 'id',
            expected: '已存在的线束 id',
            actual: op.id,
            suggestion: '确认线束 id 存在；如已删除则无需重复操作',
          })
        } else {
          next.harnesses.splice(idx, 1)
          for (const w of next.wires) {
            if (w.harnessId === op.id) delete w.harnessId
          }
          applied++
        }
        break
      }
      default: {
        fail(i, 'UNKNOWN_OPERATION', '不支持的操作类型', {
          path: `ops[${i}].op`,
          expected: '受支持的 PatchOperation.op',
          actual: String((op as { op?: unknown }).op),
          suggestion:
            '检查 op 拼写；支持 update_document、add/update/remove_device、wire、group、reference、power_bus、sheet、harness，以及 upsert_net、rename_wire_label',
        })
      }
    }
  }

  const diff = diffDocuments(doc, next)
  // update_document is the authoritative document-level metadata boundary. In
  // particular, buildPatch uses it to preserve the target metadata verbatim.
  if (!documentUpdateApplied && applied > 0) {
    next.metadata = {
      ...next.metadata,
      revisionNumber: (doc.metadata.revisionNumber ?? 0) + 1,
      changeSummary: diff.summary,
      updatedAt: new Date().toISOString(),
    }
  }

  return {
    document: next,
    applied,
    errors,
    issues,
    diff,
  }
}

/**
 * Atomic variant of `applyPatch`: if any operation produces an error,
 * returns the original unmodified `doc` with `applied: 0` and an empty diff.
 */
export function applyPatchAtomic(doc: ElecanvsDocument, ops: PatchOperation[]): PatchResult {
  const result = applyPatch(doc, ops)
  if (result.errors.length > 0) {
    return {
      document: doc,
      applied: 0,
      errors: result.errors,
      issues: result.issues,
      diff: diffDocuments(doc, doc),
    }
  }

  const schemaValidation = validateDocumentSchema(result.document)
  const integrityValidation = schemaValidation.valid
    ? validateDocumentIntegrity(result.document)
    : { valid: true, issues: [] }
  if (!schemaValidation.valid || !integrityValidation.valid) {
    const issues: PatchIssue[] = schemaValidation.valid
      ? integrityValidation.issues.map((issue) => ({
          code: 'INTEGRITY_INVALID' as const,
          opIndex: -1,
          op: 'document',
          message: issue.message,
          path: issue.path,
          suggestion: '修复文档引用后重新应用补丁',
        }))
      : schemaValidation.issues.map((issue) => ({
          code: 'SCHEMA_INVALID' as const,
          opIndex: -1,
          op: 'document',
          message: issue.message,
          path: issue.path,
          suggestion: '修复文档结构后重新应用补丁',
        }))
    return {
      document: doc,
      applied: 0,
      errors: issues.map((issue) => `document: ${issue.path ?? '$'} ${issue.message}`),
      issues,
      diff: diffDocuments(doc, doc),
    }
  }
  return result
}

export function diffDocuments(before: ElecanvsDocument, after: ElecanvsDocument): DocumentDiff {
  const bDev = new Map(before.devices.map((d) => [d.id, JSON.stringify(d)]))
  const aDev = new Map(after.devices.map((d) => [d.id, JSON.stringify(d)]))
  const addedDeviceIds: string[] = []
  const modifiedDeviceIds: string[] = []
  const removedDeviceIds: string[] = []

  for (const [id, json] of aDev.entries()) {
    if (!bDev.has(id)) addedDeviceIds.push(id)
    else if (bDev.get(id) !== json) modifiedDeviceIds.push(id)
  }
  for (const id of bDev.keys()) {
    if (!aDev.has(id)) removedDeviceIds.push(id)
  }

  const bWire = new Map(before.wires.map((w) => [w.id, JSON.stringify(w)]))
  const aWire = new Map(after.wires.map((w) => [w.id, JSON.stringify(w)]))
  const addedWireIds: string[] = []
  const modifiedWireIds: string[] = []
  const removedWireIds: string[] = []

  for (const [id, json] of aWire.entries()) {
    if (!bWire.has(id)) addedWireIds.push(id)
    else if (bWire.get(id) !== json) modifiedWireIds.push(id)
  }
  for (const id of bWire.keys()) {
    if (!aWire.has(id)) removedWireIds.push(id)
  }

  const groupDiff = diffEntityIds(before.groups ?? [], after.groups ?? [])
  const referenceDiff = diffEntityIds(before.references ?? [], after.references ?? [])
  const powerBusDiff = diffEntityIds(before.powerBuses ?? [], after.powerBuses ?? [])
  const sheetDiff = diffEntityIds(before.sheets ?? [], after.sheets ?? [])
  const harnessDiff = diffEntityIds(before.harnesses ?? [], after.harnesses ?? [])

  const summaryParts = [
    `设备: +${addedDeviceIds.length} / ~${modifiedDeviceIds.length} / -${removedDeviceIds.length}`,
    `导线: +${addedWireIds.length} / ~${modifiedWireIds.length} / -${removedWireIds.length}`,
    `图元: +${groupDiff.added.length + referenceDiff.added.length + powerBusDiff.added.length} / ~${groupDiff.modified.length + referenceDiff.modified.length + powerBusDiff.modified.length} / -${groupDiff.removed.length + referenceDiff.removed.length + powerBusDiff.removed.length}`,
  ]
  if (sheetDiff.added.length + sheetDiff.modified.length + sheetDiff.removed.length > 0) {
    summaryParts.push(
      `图纸: +${sheetDiff.added.length} / ~${sheetDiff.modified.length} / -${sheetDiff.removed.length}`,
    )
  }
  if (harnessDiff.added.length + harnessDiff.modified.length + harnessDiff.removed.length > 0) {
    summaryParts.push(
      `线束: +${harnessDiff.added.length} / ~${harnessDiff.modified.length} / -${harnessDiff.removed.length}`,
    )
  }
  const summary = summaryParts.join('；')

  return {
    addedDeviceIds,
    modifiedDeviceIds,
    removedDeviceIds,
    addedWireIds,
    modifiedWireIds,
    removedWireIds,
    addedGroupIds: groupDiff.added,
    modifiedGroupIds: groupDiff.modified,
    removedGroupIds: groupDiff.removed,
    addedReferenceIds: referenceDiff.added,
    modifiedReferenceIds: referenceDiff.modified,
    removedReferenceIds: referenceDiff.removed,
    addedPowerBusIds: powerBusDiff.added,
    modifiedPowerBusIds: powerBusDiff.modified,
    removedPowerBusIds: powerBusDiff.removed,
    addedSheetIds: sheetDiff.added,
    modifiedSheetIds: sheetDiff.modified,
    removedSheetIds: sheetDiff.removed,
    addedHarnessIds: harnessDiff.added,
    modifiedHarnessIds: harnessDiff.modified,
    removedHarnessIds: harnessDiff.removed,
    summary,
  }
}

function diffEntityIds<T extends { id: string }>(
  before: T[],
  after: T[],
): { added: string[]; modified: string[]; removed: string[] } {
  const b = new Map(before.map((item) => [item.id, JSON.stringify(item)]))
  const a = new Map(after.map((item) => [item.id, JSON.stringify(item)]))
  return {
    added: Array.from(a.keys()).filter((id) => !b.has(id)),
    modified: Array.from(a.keys()).filter((id) => b.has(id) && b.get(id) !== a.get(id)),
    removed: Array.from(b.keys()).filter((id) => !a.has(id)),
  }
}
