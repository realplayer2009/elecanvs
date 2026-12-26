import type {
  CrossSheetReference,
  DiagramStandard,
  ElecanvsDocument,
  Sheet,
  SheetPaperSize,
} from './types.js'

export const SHEET_PAPER_SIZES: readonly SheetPaperSize[] = ['A4', 'A3', 'A2', 'A1', 'A0']
export const SHEET_SCALES: readonly string[] = [
  '1:1',
  '1:2',
  '1:5',
  '1:10',
  '1:20',
  '1:50',
  '1:100',
  '2:1',
  '5:1',
]
export const SHEET_STANDARDS: readonly DiagramStandard[] = ['GB/T 4728', 'IEC 60617', 'CUSTOM']
const SCALE_PATTERN = /^\d+(\.\d+)?:\d+(\.\d+)?$/

export type SheetPatch = Partial<
  Pick<Sheet, 'name' | 'folioNumber' | 'description' | 'paperSize' | 'scale' | 'standard'>
>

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

export interface FilterSheetOptions {
  /**
   * Keep cross-sheet wires on their owner sheet and include the remote
   * endpoint as a boundary node. Defaults to true so filtering preserves
   * connectivity for exports and downstream tools. Canvas/PDF views can set
   * this to false to draw only items that belong to the page.
   */
  includeCrossSheetBoundary?: boolean
}

export function filterDocumentBySheet(
  doc: ElecanvsDocument,
  sheetId: string,
  options: FilterSheetOptions = {},
): ElecanvsDocument {
  const defaultSheetId = getDefaultSheetId(doc)
  const sheetIds = new Set(getDocumentSheets(doc).map((sheet) => sheet.id))
  const includeBoundary = options.includeCrossSheetBoundary !== false
  const cloned = structuredClone(doc)
  const allDevices = cloned.devices
  const allPowerBuses = cloned.powerBuses ?? []
  const allReferences = cloned.references

  const nodeSheetIds = new Map<string, string>()
  const nodeExists = new Set<string>()
  for (const device of allDevices) {
    nodeExists.add(device.id)
    nodeSheetIds.set(device.id, resolveItemSheetId(device.sheetId, defaultSheetId))
  }
  for (const bus of allPowerBuses) {
    nodeExists.add(bus.id)
    nodeSheetIds.set(bus.id, resolveItemSheetId(bus.sheetId, defaultSheetId))
  }

  const ownerSheetOfWire = (wire: ElecanvsDocument['wires'][number]): string => {
    const explicit = typeof wire.sheetId === 'string' ? wire.sheetId.trim() : ''
    if (explicit && sheetIds.has(explicit)) return explicit
    return (
      nodeSheetIds.get(wire.source.deviceId) ??
      nodeSheetIds.get(wire.target.deviceId) ??
      defaultSheetId
    )
  }

  const devices = allDevices.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  )
  const groups = cloned.groups?.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  )
  const references = allReferences?.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  )
  const powerBuses = allPowerBuses.filter(
    (item) => resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId,
  )

  const visibleNodeIds = new Set<string>([
    ...devices.map((device) => device.id),
    ...powerBuses.map((bus) => bus.id),
  ])

  const boundaryNodeIds = new Set<string>()
  const wires = cloned.wires.filter((wire) => {
    if (ownerSheetOfWire(wire) !== sheetId) return false
    if (!nodeExists.has(wire.source.deviceId) || !nodeExists.has(wire.target.deviceId)) {
      return false
    }
    const sourceVisible = visibleNodeIds.has(wire.source.deviceId)
    const targetVisible = visibleNodeIds.has(wire.target.deviceId)
    if (!includeBoundary) return sourceVisible && targetVisible
    if (!sourceVisible) boundaryNodeIds.add(wire.source.deviceId)
    if (!targetVisible) boundaryNodeIds.add(wire.target.deviceId)
    return true
  })

  if (includeBoundary && boundaryNodeIds.size > 0) {
    const selectedDeviceIds = new Set(devices.map((device) => device.id))
    for (const device of allDevices) {
      if (boundaryNodeIds.has(device.id) && !selectedDeviceIds.has(device.id)) {
        devices.push(device)
        selectedDeviceIds.add(device.id)
      }
    }
    const selectedBusIds = new Set(powerBuses.map((bus) => bus.id))
    for (const bus of allPowerBuses) {
      if (boundaryNodeIds.has(bus.id) && !selectedBusIds.has(bus.id)) {
        powerBuses.push(bus)
        selectedBusIds.add(bus.id)
      }
    }
  }

  const keptWireIds = new Set(wires.map((wire) => wire.id))
  const keptNetIds = new Set<string>()
  for (const wire of wires) {
    if (typeof wire.netId === 'string' && wire.netId.length > 0) keptNetIds.add(wire.netId)
  }
  const nets = cloned.nets.filter((net) => keptNetIds.has(net.id))
  const keptNetIdSet = new Set(nets.map((net) => net.id))
  for (const wire of wires) {
    if (typeof wire.netId === 'string' && !keptNetIdSet.has(wire.netId)) delete wire.netId
  }

  const referencedHarnessIds = new Set<string>()
  for (const wire of wires) {
    if (typeof wire.harnessId === 'string' && wire.harnessId.length > 0) {
      referencedHarnessIds.add(wire.harnessId)
    }
  }
  const harnesses = cloned.harnesses
    .filter(
      (harness) =>
        referencedHarnessIds.has(harness.id) ||
        harness.wireIds.some((wireId) => keptWireIds.has(wireId)),
    )
    .map((harness) => ({
      ...harness,
      wireIds: harness.wireIds.filter((wireId) => keptWireIds.has(wireId)),
    }))
  const keptHarnessIds = new Set(harnesses.map((harness) => harness.id))
  for (const wire of wires) {
    if (typeof wire.harnessId === 'string' && !keptHarnessIds.has(wire.harnessId)) {
      delete wire.harnessId
    }
  }

  if (references) {
    const linkCounts = new Map<string, number>()
    for (const reference of references) {
      if (typeof reference.linkId === 'string' && reference.linkId.length > 0) {
        linkCounts.set(reference.linkId, (linkCounts.get(reference.linkId) ?? 0) + 1)
      }
    }
    for (const reference of references) {
      if (typeof reference.linkId === 'string' && (linkCounts.get(reference.linkId) ?? 0) < 2) {
        delete reference.linkId
      }
      if (typeof reference.interfacePortId === 'string' && reference.interfacePortId.length > 0) {
        const hasParentPort = devices.some(
          (device) =>
            device.childSheetId === reference.targetSheetId &&
            device.ports.some((port) => port.id === reference.interfacePortId),
        )
        if (!hasParentPort) delete reference.interfacePortId
      }
    }
  }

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
  cloned.nets = nets
  cloned.harnesses = harnesses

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
  input?: SheetPatch,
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
    ...normalizeSheetExtras(input ?? {}),
  }

  document.sheets = [...sheets, sheet]
  return { document, sheet }
}

/** Keep only valid paperSize / scale / standard values from a partial sheet patch. */
function normalizeSheetExtras(patch: SheetPatch): Pick<Sheet, 'paperSize' | 'scale' | 'standard'> {
  const extras: Pick<Sheet, 'paperSize' | 'scale' | 'standard'> = {}
  if (patch.paperSize !== undefined && SHEET_PAPER_SIZES.includes(patch.paperSize)) {
    extras.paperSize = patch.paperSize
  }
  if (patch.scale !== undefined && SCALE_PATTERN.test(patch.scale.trim())) {
    extras.scale = patch.scale.trim()
  }
  if (patch.standard !== undefined && SHEET_STANDARDS.includes(patch.standard)) {
    extras.standard = patch.standard
  }
  return extras
}

export function updateSheet(
  doc: ElecanvsDocument,
  sheetId: string,
  patch: SheetPatch,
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
      next.folioNumber = patch.folioNumber.trim()
    }
    if (patch.description !== undefined) {
      next.description = patch.description
    }
    const extras = normalizeSheetExtras(patch)
    if (extras.paperSize !== undefined) next.paperSize = extras.paperSize
    if (extras.scale !== undefined) next.scale = extras.scale
    if (extras.standard !== undefined) next.standard = extras.standard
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

export interface SheetCascadeRemovalResult {
  ok: boolean
  document: ElecanvsDocument
  message: string
  removed?: {
    devices: number
    groups: number
    references: number
    powerBuses: number
    wires: number
    incomingReferences: number
  }
}

/**
 * Remove a sheet together with everything it owns: devices (including text
 * annotations), groups, power buses, every wire touching those items, and
 * cross-sheet references that either live on the sheet or point at it.
 * `removeSheet` stays strict for callers that require an empty sheet first.
 */
export function removeSheetCascade(
  doc: ElecanvsDocument,
  sheetId: string,
): SheetCascadeRemovalResult {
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
    return { ok: false, document: doc, message: `未找到图纸页：${sheetId}。` }
  }

  const defaultSheetId = getDefaultSheetId(doc)
  const onSheet = (item: { sheetId?: string }) =>
    resolveItemSheetId(item.sheetId, defaultSheetId) === sheetId

  const removedDevices = doc.devices.filter(onSheet)
  const removedGroups = (doc.groups ?? []).filter(onSheet)
  const removedRefs = (doc.references ?? []).filter(onSheet)
  const incomingRefs = (doc.references ?? []).filter(
    (ref) => !onSheet(ref) && ref.targetSheetId === sheetId,
  )
  const removedPowerBuses = (doc.powerBuses ?? []).filter(onSheet)

  const removedDeviceIds = new Set(removedDevices.map((item) => item.id))
  const removedBusIds = new Set(removedPowerBuses.map((item) => item.id))
  const touchesRemoved = (deviceId: string) =>
    removedDeviceIds.has(deviceId) || removedBusIds.has(deviceId)
  const removedWires = doc.wires.filter(
    (wire) => touchesRemoved(wire.source.deviceId) || touchesRemoved(wire.target.deviceId),
  )
  const removedWireIds = new Set(removedWires.map((item) => item.id))
  const removedGroupIds = new Set(removedGroups.map((item) => item.id))
  const removedRefIds = new Set([...removedRefs, ...incomingRefs].map((item) => item.id))

  const document = structuredClone(doc)
  document.sheets = currentSheets.filter((item) => item.id !== sheetId)
  document.devices = document.devices.filter((item) => !removedDeviceIds.has(item.id))
  document.wires = document.wires.filter((item) => !removedWireIds.has(item.id))
  if (document.groups !== undefined) {
    document.groups = document.groups.filter((item) => !removedGroupIds.has(item.id))
  }
  if (document.references !== undefined) {
    document.references = document.references.filter((item) => !removedRefIds.has(item.id))
  }
  if (document.powerBuses !== undefined) {
    document.powerBuses = document.powerBuses.filter((item) => !removedBusIds.has(item.id))
  }

  return {
    ok: true,
    document,
    message: `已删除图纸页：${target.name} (${target.id})，并移除 ${removedDevices.length} 个设备/注释、${removedGroups.length} 个分组、${removedPowerBuses.length} 条母线与 ${removedWires.length} 条导线。`,
    removed: {
      devices: removedDevices.length,
      groups: removedGroups.length,
      references: removedRefs.length,
      powerBuses: removedPowerBuses.length,
      wires: removedWires.length,
      incomingReferences: incomingRefs.length,
    },
  }
}

export interface SheetOperationResult {
  ok: boolean
  document: ElecanvsDocument
  sheet?: Sheet
  message: string
}

/** Pick the first free `S<n>` id starting from `start`. */
function nextSheetId(sheets: readonly Sheet[], start: number): string {
  const used = new Set(sheets.map((sheet) => sheet.id))
  let n = Math.max(1, start)
  while (used.has(`S${n}`)) n += 1
  return `S${n}`
}

/** Pick a folio number that does not collide with existing numeric folios. */
function nextFolioNumber(sheets: readonly Sheet[]): string {
  const used = new Set(sheets.map((sheet) => sheet.folioNumber ?? ''))
  let max = 0
  for (const sheet of sheets) {
    const value = Number.parseInt(sheet.folioNumber ?? '', 10)
    if (Number.isFinite(value) && value > max) max = value
  }
  let n = max + 1
  while (used.has(String(n).padStart(2, '0'))) n += 1
  return String(n).padStart(2, '0')
}

function uniqueCopyId(base: string, used: Set<string>): string {
  let candidate = `${base}_copy`
  let i = 2
  while (used.has(candidate)) {
    candidate = `${base}_copy${i}`
    i += 1
  }
  used.add(candidate)
  return candidate
}

/**
 * Duplicate a sheet with all of its devices, groups, references, power buses and
 * the wires that connect them. Every copied item gets a fresh id and wires are
 * re-pointed at the copied devices/buses. The copy is appended after the source.
 */
export function duplicateSheet(doc: ElecanvsDocument, sheetId: string): SheetOperationResult {
  const sheets = getDocumentSheets(doc)
  const source = sheets.find((item) => item.id === sheetId)
  if (!source) {
    return { ok: false, document: doc, message: `未找到图纸页：${sheetId}。` }
  }

  const document = structuredClone(doc)
  const defaultSheetId = getDefaultSheetId(doc)
  const onSheet = (itemSheetId: string | undefined) =>
    resolveItemSheetId(itemSheetId, defaultSheetId) === sheetId

  const newSheetId = nextSheetId(sheets, sheets.length + 1)
  const copy: Sheet = {
    ...source,
    id: newSheetId,
    name: `${source.name} 副本`,
    folioNumber: nextFolioNumber(sheets),
  }

  const usedDeviceIds = new Set(document.devices.map((d) => d.id))
  const usedGroupIds = new Set((document.groups ?? []).map((g) => g.id))
  const usedReferenceIds = new Set((document.references ?? []).map((r) => r.id))
  const usedBusIds = new Set((document.powerBuses ?? []).map((b) => b.id))
  const usedWireIds = new Set(document.wires.map((w) => w.id))
  const nodeIdMap = new Map<string, string>()
  const wireIdMap = new Map<string, string>()

  const copiedDevices = document.devices
    .filter((device) => onSheet(device.sheetId))
    .map((device) => {
      const id = uniqueCopyId(device.id, usedDeviceIds)
      nodeIdMap.set(device.id, id)
      return { ...structuredClone(device), id, sheetId: newSheetId }
    })

  const copiedGroups = (document.groups ?? [])
    .filter((group) => onSheet(group.sheetId))
    .map((group) => {
      const cloned = structuredClone(group)
      if (cloned.memberIds) {
        const mapped = cloned.memberIds
          .map((id) => nodeIdMap.get(id) ?? wireIdMap.get(id))
          .filter((id): id is string => Boolean(id))
        if (mapped.length >= 2) cloned.memberIds = mapped
        else delete cloned.memberIds
      }
      return {
        ...cloned,
        id: uniqueCopyId(group.id, usedGroupIds),
        sheetId: newSheetId,
      }
    })

  const copiedReferences = (document.references ?? [])
    .filter((reference) => onSheet(reference.sheetId))
    .map((reference) => ({
      ...structuredClone(reference),
      id: uniqueCopyId(reference.id, usedReferenceIds),
      sheetId: newSheetId,
      targetSheetId: reference.targetSheetId === sheetId ? newSheetId : reference.targetSheetId,
    }))

  const copiedBuses = (document.powerBuses ?? [])
    .filter((bus) => onSheet(bus.sheetId))
    .map((bus) => {
      const id = uniqueCopyId(bus.id, usedBusIds)
      nodeIdMap.set(bus.id, id)
      return { ...structuredClone(bus), id, sheetId: newSheetId }
    })

  const copiedWires = document.wires
    .filter((wire) => nodeIdMap.has(wire.source.deviceId) && nodeIdMap.has(wire.target.deviceId))
    .map((wire) => {
      const copyWire = structuredClone(wire)
      const id = uniqueCopyId(wire.id, usedWireIds)
      wireIdMap.set(wire.id, id)
      return {
        ...copyWire,
        id,
        source: { ...copyWire.source, deviceId: nodeIdMap.get(wire.source.deviceId)! },
        target: { ...copyWire.target, deviceId: nodeIdMap.get(wire.target.deviceId)! },
      }
    })

  document.sheets = [...sheets, copy]
  document.devices = [...document.devices, ...copiedDevices]
  if (document.groups !== undefined || copiedGroups.length > 0) {
    document.groups = [...(document.groups ?? []), ...copiedGroups]
  }
  if (document.references !== undefined || copiedReferences.length > 0) {
    document.references = [...(document.references ?? []), ...copiedReferences]
  }
  if (document.powerBuses !== undefined || copiedBuses.length > 0) {
    document.powerBuses = [...(document.powerBuses ?? []), ...copiedBuses]
  }
  document.wires = [...document.wires, ...copiedWires]

  return {
    ok: true,
    document,
    sheet: copy,
    message: `已复制图纸页：${source.name} → ${copy.name} (${copy.id})。`,
  }
}

/**
 * Move a sheet to a new zero-based position in the tab order.
 * Returns ok=false when the sheet is unknown or already at that position.
 */
export function reorderSheet(
  doc: ElecanvsDocument,
  sheetId: string,
  toIndex: number,
): SheetOperationResult {
  const sheets = getDocumentSheets(doc)
  const fromIndex = sheets.findIndex((item) => item.id === sheetId)
  if (fromIndex < 0) {
    return { ok: false, document: doc, message: `未找到图纸页：${sheetId}。` }
  }
  const targetIndex = Math.max(0, Math.min(sheets.length - 1, Math.trunc(toIndex)))
  if (targetIndex === fromIndex) {
    return { ok: true, document: doc, sheet: sheets[fromIndex], message: '图纸页顺序未变化。' }
  }
  const reordered = [...sheets]
  const [moved] = reordered.splice(fromIndex, 1)
  reordered.splice(targetIndex, 0, moved)
  const document = structuredClone(doc)
  // Items without an explicit sheetId belong to the *current* default sheet.
  // Pin that ownership before the first sheet changes, otherwise reordering
  // would silently move every legacy item to the new first sheet.
  const legacyDefaultSheetId = getDefaultSheetId(doc)
  const pinOwner = <T extends { sheetId?: string }>(item: T): T =>
    item.sheetId?.trim() ? item : { ...item, sheetId: legacyDefaultSheetId }
  document.devices = document.devices.map(pinOwner)
  if (document.groups !== undefined) document.groups = document.groups.map(pinOwner)
  if (document.references !== undefined) document.references = document.references.map(pinOwner)
  if (document.powerBuses !== undefined) document.powerBuses = document.powerBuses.map(pinOwner)
  document.sheets = reordered
  return {
    ok: true,
    document,
    sheet: moved,
    message: `已将图纸页「${moved.name}」移动到第 ${targetIndex + 1} 页。`,
  }
}

/** Move a sheet one position left (delta -1) or right (delta +1). */
export function moveSheet(
  doc: ElecanvsDocument,
  sheetId: string,
  delta: number,
): SheetOperationResult {
  const sheets = getDocumentSheets(doc)
  const index = sheets.findIndex((item) => item.id === sheetId)
  if (index < 0) {
    return { ok: false, document: doc, message: `未找到图纸页：${sheetId}。` }
  }
  return reorderSheet(doc, sheetId, index + Math.trunc(delta))
}

export interface BrokenReference {
  reference: CrossSheetReference
  sourceSheetId: string
}

/** Cross-sheet references whose target sheet does not exist in the document. */
export function findBrokenReferences(doc: ElecanvsDocument): BrokenReference[] {
  const sheets = getDocumentSheets(doc)
  const known = new Set(sheets.map((sheet) => sheet.id))
  const defaultSheetId = sheets[0].id
  return (doc.references ?? [])
    .filter((reference) => !known.has(reference.targetSheetId))
    .map((reference) => ({
      reference: structuredClone(reference),
      sourceSheetId: resolveItemSheetId(reference.sheetId, defaultSheetId),
    }))
}

/** Count references leaving/entering a sheet (used for the sheet properties panel). */
export function countSheetReferences(
  doc: ElecanvsDocument,
  sheetId: string,
): { outgoing: number; incoming: number; broken: number } {
  const defaultSheetId = getDefaultSheetId(doc)
  const outgoing = (doc.references ?? []).filter(
    (reference) => resolveItemSheetId(reference.sheetId, defaultSheetId) === sheetId,
  )
  const incoming = (doc.references ?? []).filter((reference) => reference.targetSheetId === sheetId)
  return {
    outgoing: outgoing.length,
    incoming: incoming.length,
    broken: outgoing.filter(
      (reference) => !getDocumentSheets(doc).some((s) => s.id === reference.targetSheetId),
    ).length,
  }
}
