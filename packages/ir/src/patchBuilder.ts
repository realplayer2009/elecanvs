import { getDocumentSheets } from './sheets.js'
import type { ElecanvsDocument, PatchOperation, Sheet } from './types.js'

interface EntityDiff<T extends { id: string }> {
  added: T[]
  modified: Array<{ before: T; after: T; changes: Partial<Omit<T, 'id'>> }>
  removed: T[]
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== typeof b || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((value, index) => deepEqual(value, b[index]))
  }
  if (typeof a !== 'object') return false
  const aRecord = a as Record<string, unknown>
  const bRecord = b as Record<string, unknown>
  const aKeys = Object.keys(aRecord)
  const bKeys = Object.keys(bRecord)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(bRecord, key) && deepEqual(aRecord[key], bRecord[key]),
  )
}

function topLevelChanges<T extends { id: string }>(before: T, after: T): Partial<Omit<T, 'id'>> {
  const changes: Record<string, unknown> = {}
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  for (const key of keys) {
    if (key === 'id') continue
    const beforeValue = (before as Record<string, unknown>)[key]
    const afterValue = (after as Record<string, unknown>)[key]
    if (!deepEqual(beforeValue, afterValue)) changes[key] = structuredClone(afterValue)
  }
  return changes as Partial<Omit<T, 'id'>>
}

function diffEntities<T extends { id: string }>(
  before: readonly T[] | undefined,
  after: readonly T[] | undefined,
): EntityDiff<T> {
  const beforeMap = new Map((before ?? []).map((item) => [item.id, item]))
  const afterMap = new Map((after ?? []).map((item) => [item.id, item]))
  const added: T[] = []
  const modified: EntityDiff<T>['modified'] = []
  const removed: T[] = []
  for (const item of after ?? []) {
    const previous = beforeMap.get(item.id)
    if (!previous) added.push(item)
    else if (!deepEqual(previous, item)) {
      modified.push({ before: previous, after: item, changes: topLevelChanges(previous, item) })
    }
  }
  for (const item of before ?? []) {
    if (!afterMap.has(item.id)) removed.push(item)
  }
  return { added, modified, removed }
}

/** Stable parent-before-child ordering; malformed cycles retain their input order. */
function orderSheetsForAdd(sheets: readonly Sheet[]): Sheet[] {
  const byId = new Map(sheets.map((sheet) => [sheet.id, sheet]))
  const visited = new Set<string>()
  const visiting = new Set<string>()
  const result: Sheet[] = []
  const visit = (sheet: Sheet): void => {
    if (visited.has(sheet.id) || visiting.has(sheet.id)) return
    visiting.add(sheet.id)
    if (sheet.parentSheetId) {
      const parent = byId.get(sheet.parentSheetId)
      if (parent) visit(parent)
    }
    visiting.delete(sheet.id)
    visited.add(sheet.id)
    result.push(sheet)
  }
  for (const sheet of sheets) visit(sheet)
  return result
}

function documentChanges(from: ElecanvsDocument, to: ElecanvsDocument): PatchOperation | undefined {
  const changes: Extract<PatchOperation, { op: 'update_document' }>['changes'] = {}
  if (from.title !== to.title) changes.title = to.title
  if (from.domain !== to.domain) changes.domain = to.domain
  if (from.standard !== to.standard) changes.standard = to.standard
  const metadataChanges: Record<string, unknown> = {}
  const metadataKeys = new Set([...Object.keys(from.metadata), ...Object.keys(to.metadata)])
  for (const key of metadataKeys) {
    const beforeValue = (from.metadata as Record<string, unknown>)[key]
    const afterValue = (to.metadata as Record<string, unknown>)[key]
    if (!deepEqual(beforeValue, afterValue)) metadataChanges[key] = structuredClone(afterValue)
  }
  if (Object.keys(metadataChanges).length > 0) {
    changes.metadata = metadataChanges as Partial<ElecanvsDocument['metadata']>
  }
  if (Object.keys(changes).length === 0) return undefined
  return { op: 'update_document', changes }
}

/**
 * Build a deterministic, dependency-safe patch from one document to another.
 *
 * Collections are compared by id and nested values are replaced wholesale, matching
 * the existing shallow update_* operations. Nets are deliberately ignored: the IR
 * has upsert_net but no remove_net, so a general diff cannot reproduce target nets
 * exactly. Array ordering and absent-vs-empty optional collections are likewise not
 * entity content and are not synthesized through destructive remove/add cycles.
 */
export function buildPatch(from: ElecanvsDocument, to: ElecanvsDocument): PatchOperation[] {
  const sheetDiff = diffEntities(getDocumentSheets(from), getDocumentSheets(to))
  const deviceDiff = diffEntities(from.devices, to.devices)
  const groupDiff = diffEntities(from.groups, to.groups)
  const referenceDiff = diffEntities(from.references, to.references)
  const powerBusDiff = diffEntities(from.powerBuses, to.powerBuses)
  const wireDiff = diffEntities(from.wires, to.wires)
  const harnessDiff = diffEntities(from.harnesses, to.harnesses)
  const ops: PatchOperation[] = []

  // Materialize an implicit default sheet when the target makes it explicit.
  if (!from.sheets?.length && to.sheets?.length) {
    const defaultSheet = getDocumentSheets(from)[0]
    const targetDefault = to.sheets.find((sheet) => sheet.id === defaultSheet.id)
    if (targetDefault && deepEqual(defaultSheet, targetDefault)) {
      ops.push({ op: 'update_sheet', id: defaultSheet.id, changes: {} })
    }
  }

  for (const sheet of orderSheetsForAdd(sheetDiff.added)) {
    ops.push({ op: 'add_sheet', sheet: structuredClone(sheet) })
  }
  for (const device of deviceDiff.added)
    ops.push({ op: 'add_device', device: structuredClone(device) })
  for (const group of groupDiff.added) ops.push({ op: 'add_group', group: structuredClone(group) })
  for (const reference of referenceDiff.added) {
    ops.push({ op: 'add_reference', reference: structuredClone(reference) })
  }
  for (const powerBus of powerBusDiff.added) {
    ops.push({ op: 'add_power_bus', powerBus: structuredClone(powerBus) })
  }
  for (const harness of harnessDiff.added) {
    ops.push({ op: 'add_harness', harness: structuredClone(harness) })
  }
  for (const wire of wireDiff.added) ops.push({ op: 'add_wire', wire: structuredClone(wire) })

  for (const item of sheetDiff.modified) {
    ops.push({ op: 'update_sheet', id: item.after.id, changes: structuredClone(item.changes) })
  }
  for (const item of deviceDiff.modified) {
    ops.push({ op: 'update_device', id: item.after.id, changes: structuredClone(item.changes) })
  }
  for (const item of groupDiff.modified) {
    ops.push({ op: 'update_group', id: item.after.id, changes: structuredClone(item.changes) })
  }
  for (const item of referenceDiff.modified) {
    ops.push({ op: 'update_reference', id: item.after.id, changes: structuredClone(item.changes) })
  }
  for (const item of powerBusDiff.modified) {
    ops.push({ op: 'update_power_bus', id: item.after.id, changes: structuredClone(item.changes) })
  }
  for (const item of harnessDiff.modified) {
    ops.push({ op: 'update_harness', id: item.after.id, changes: structuredClone(item.changes) })
  }
  for (const item of wireDiff.modified) {
    ops.push({ op: 'update_wire', id: item.after.id, changes: structuredClone(item.changes) })
  }

  // Legacy items without sheetId belong to the first sheet. Pin surviving items to
  // the target default before deleting that sheet, then restore their optional shape.
  const removedSheetIds = new Set(sheetDiff.removed.map((sheet) => sheet.id))
  const oldDefaultSheetId = getDocumentSheets(from)[0].id
  const targetDefaultSheetId = getDocumentSheets(to)[0].id
  const cleanup: PatchOperation[] = []
  if (removedSheetIds.has(oldDefaultSheetId) && oldDefaultSheetId !== targetDefaultSheetId) {
    const pin = <T extends { id: string; sheetId?: string }>(
      items: readonly T[] | undefined,
      removed: ReadonlySet<string>,
      update: (id: string, changes: { sheetId?: string }) => PatchOperation,
    ): void => {
      for (const item of items ?? []) {
        if (item.sheetId === undefined && !removed.has(item.id)) {
          ops.push(update(item.id, { sheetId: targetDefaultSheetId }))
          cleanup.push(update(item.id, { sheetId: undefined }))
        }
      }
    }
    pin(from.devices, new Set(deviceDiff.removed.map((item) => item.id)), (id, changes) => ({
      op: 'update_device',
      id,
      changes,
    }))
    pin(from.groups, new Set(groupDiff.removed.map((item) => item.id)), (id, changes) => ({
      op: 'update_group',
      id,
      changes,
    }))
    pin(from.references, new Set(referenceDiff.removed.map((item) => item.id)), (id, changes) => ({
      op: 'update_reference',
      id,
      changes,
    }))
    pin(from.powerBuses, new Set(powerBusDiff.removed.map((item) => item.id)), (id, changes) => ({
      op: 'update_power_bus',
      id,
      changes,
    }))
  }

  for (const wire of wireDiff.removed) ops.push({ op: 'remove_wire', id: wire.id })
  for (const harness of harnessDiff.removed) ops.push({ op: 'remove_harness', id: harness.id })
  for (const reference of referenceDiff.removed)
    ops.push({ op: 'remove_reference', id: reference.id })
  for (const group of groupDiff.removed) ops.push({ op: 'remove_group', id: group.id })
  for (const powerBus of powerBusDiff.removed) ops.push({ op: 'remove_power_bus', id: powerBus.id })
  for (const device of deviceDiff.removed) ops.push({ op: 'remove_device', id: device.id })
  for (const sheet of orderSheetsForRemoval(sheetDiff.removed)) {
    ops.push({ op: 'remove_sheet', id: sheet.id })
  }
  ops.push(...cleanup)

  // A successful explicit document update suppresses applyPatch's implicit revision
  // bookkeeping, allowing the result to match the caller's target metadata exactly.
  const updateDocument = documentChanges(from, to)
  if (updateDocument) ops.push(updateDocument)
  else if (ops.length > 0) ops.push({ op: 'update_document', changes: {} })
  return ops
}

function orderSheetsForRemoval(sheets: readonly Sheet[]): Sheet[] {
  return orderSheetsForAdd(sheets).reverse()
}
