import type { CrossSheetReference, ElecanvsDocument, Sheet } from './types.js'

const DEFAULT_SHEET: Sheet = {
  id: 'S1',
  name: '主图纸',
  folioNumber: '01',
}

export interface SheetItemCounts {
  devices: number
  groups: number
  references: number
  powerBuses: number
  total: number
}

export function getDocumentSheets(doc: ElecanvsDocument): Sheet[] {
  if (doc.sheets && doc.sheets.length > 0) {
    return doc.sheets.map((sheet) => ({ ...sheet }))
  }
  return [{ ...DEFAULT_SHEET }]
}

export function getDefaultSheetId(doc: ElecanvsDocument): string {
  return getDocumentSheets(doc)[0].id
}

export function resolveItemSheetId(
  itemSheetId: string | undefined,
  defaultSheetId: string,
): string {
  return itemSheetId?.trim() || defaultSheetId
}

export function filterDocumentBySheet(doc: ElecanvsDocument, sheetId: string): ElecanvsDocument {
  const defaultSheetId = getDefaultSheetId(doc)
  const cloned = structuredClone(doc)

  const devices = cloned.devices.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  )
  const groups = cloned.groups?.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  )
  const references = cloned.references?.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  )
  const powerBuses = cloned.powerBuses?.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  )

  const visibleNodeIds = new Set<string>([
    ...devices.map((device) => device.id),
    ...(powerBuses ?? []).map((bus) => bus.id),
  ])

  const wires = cloned.wires.filter(
    (wire) => visibleNodeIds.has(wire.source.deviceId) && visibleNodeIds.has(wire.target.deviceId),
  )

  cloned.devices = devices
  if (cloned.groups !== undefined) {
    cloned.groups = groups
  }
  if (cloned.references !== undefined) {
    cloned.references = references
  }
  if (cloned.powerBuses !== undefined) {
    cloned.powerBuses = powerBuses
  }
  cloned.wires = wires

  return cloned
}

export function countSheetItems(doc: ElecanvsDocument, sheetId: string): SheetItemCounts {
  const defaultSheetId = getDefaultSheetId(doc)
  const devices = doc.devices.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  ).length
  const groups = (doc.groups ?? []).filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  ).length
  const references = (doc.references ?? []).filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  ).length
  const powerBuses = (doc.powerBuses ?? []).filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  ).length

  return {
    devices,
    groups,
    references,
    powerBuses,
    total: devices + groups + references + powerBuses,
  }
}

export function findIncomingReferences(
  doc: ElecanvsDocument,
  targetSheetId: string,
): Array<CrossSheetReference & { sourceSheetId: string }> {
  const defaultSheetId = getDefaultSheetId(doc)
  return (doc.references ?? [])
    .filter((ref) => ref.targetSheetId === targetSheetId)
    .map((ref) => ({
      ...structuredClone(ref),
      sourceSheetId: resolveItemSheetId(ref.sheetId, defaultSheetId),
    }))
}

export function addSheet(
  doc: ElecanvsDocument,
  input?: { name?: string; folioNumber?: string; description?: string },
): { document: ElecanvsDocument; sheet: Sheet } {
  const document = structuredClone(doc)
  const sheets =
    document.sheets && document.sheets.length > 0 ? document.sheets : getDocumentSheets(doc)
  const existingIds = new Set(sheets.map((item) => item.id))

  let n = sheets.length + 1
  while (existingIds.has(`S${n}`)) {
    n += 1
  }

  const sheet: Sheet = {
    id: `S${n}`,
    name: input?.name?.trim() || `图纸 ${n}`,
    folioNumber: input?.folioNumber?.trim() || String(n).padStart(2, '0'),
    ...(input?.description !== undefined ? { description: input.description } : {}),
  }

  document.sheets = [...sheets, sheet]
  return { document, sheet }
}

export function updateSheet(
  doc: ElecanvsDocument,
  sheetId: string,
  patch: Partial<Pick<Sheet, 'name' | 'folioNumber' | 'description'>>,
): ElecanvsDocument {
  const document = structuredClone(doc)
  const sheets =
    document.sheets && document.sheets.length > 0 ? document.sheets : getDocumentSheets(doc)
  const targetIndex = sheets.findIndex((item) => item.id === sheetId)

  if (targetIndex >= 0) {
    const next: Sheet = { ...sheets[targetIndex] }
    if (patch.name !== undefined && patch.name.trim().length > 0) {
      next.name = patch.name.trim()
    }
    if (patch.folioNumber !== undefined) {
      next.folioNumber = patch.folioNumber
    }
    if (patch.description !== undefined) {
      next.description = patch.description
    }
    sheets[targetIndex] = next
  }

  document.sheets = sheets
  return document
}

export function removeSheet(
  doc: ElecanvsDocument,
  sheetId: string,
): { ok: boolean; document: ElecanvsDocument; message: string } {
  const currentSheets = getDocumentSheets(doc)
  if (currentSheets.length <= 1) {
    return {
      ok: false,
      document: doc,
      message: '至少需要保留 1 页图纸，无法删除最后一页。',
    }
  }

  const target = currentSheets.find((item) => item.id === sheetId)
  if (!target) {
    return {
      ok: false,
      document: doc,
      message: `未找到图纸页：${sheetId}。`,
    }
  }

  const counts = countSheetItems(doc, sheetId)
  if (counts.total > 0) {
    return {
      ok: false,
      document: doc,
      message: `无法删除：该图纸页仍包含 ${counts.total} 个图元，请先清空或移走。`,
    }
  }

  const document = structuredClone(doc)
  document.sheets = currentSheets.filter((item) => item.id !== sheetId)
  return {
    ok: true,
    document,
    message: `已删除图纸页：${target.name} (${target.id})。`,
  }
}
