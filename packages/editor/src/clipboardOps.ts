import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
  Wire,
} from '@elecanvs/ir'
import { getDeviceVisualBounds, isComboGroup } from './deviceCombo.js'

export interface ClipboardPayload {
  devices: Device[]
  wires: Wire[]
  groups: GroupBox[]
  references: CrossSheetReference[]
  powerBuses: PowerBus[]
}

export interface PasteOptions {
  sheetId: string
  offsetX?: number
  offsetY?: number
}

export interface PasteResult {
  document: ElecanvsDocument
  /** All newly created IDs (devices, groups, references, powerBuses, and internal wires). */
  pastedIds: string[]
  pastedDeviceIds: string[]
  pastedWireIds: string[]
}

export interface ClipboardBounds {
  x: number
  y: number
  width: number
  height: number
}

const DEFAULT_OFFSET_X = 36
const DEFAULT_OFFSET_Y = 36
const DEVICE_LABEL_ID_RE = /__label_(tag|name)$/
const GROUP_LABEL_ID_RE = /__label$/
const COPY_SUFFIX_RE = /^(.*)_copy(?:_\d+)?$/
const TRAILING_NUMBER_RE = /^(.*?)(\d+)$/

function cloneDeep<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function isDeviceLabelId(id: string): boolean {
  return DEVICE_LABEL_ID_RE.test(id) || GROUP_LABEL_ID_RE.test(id)
}

function isAnnotationDevice(device: Device): boolean {
  return device.itemKind === 'annotation' || device.symbolId === 'text_annotation'
}

function collectUsedIds(doc: ElecanvsDocument): Set<string> {
  const used = new Set<string>()
  for (const device of doc.devices) used.add(device.id)
  for (const wire of doc.wires) used.add(wire.id)
  for (const group of doc.groups ?? []) used.add(group.id)
  for (const ref of doc.references ?? []) used.add(ref.id)
  for (const bus of doc.powerBuses ?? []) used.add(bus.id)
  return used
}

function allocateCopyId(originalId: string, usedIds: Set<string>): string {
  const match = COPY_SUFFIX_RE.exec(originalId)
  const base = match ? match[1] || originalId : originalId

  let candidate = `${base}_copy`
  if (!usedIds.has(candidate)) {
    usedIds.add(candidate)
    return candidate
  }

  let index = 2
  while (usedIds.has(`${base}_copy_${index}`)) {
    index += 1
  }
  candidate = `${base}_copy_${index}`
  usedIds.add(candidate)
  return candidate
}

function allocateNextTag(originalTag: string, usedTags: Set<string>): string {
  if (!originalTag) return ''

  const match = TRAILING_NUMBER_RE.exec(originalTag)
  if (match) {
    const prefix = match[1] ?? ''
    const digits = match[2] ?? '1'
    const padWidth = digits.length > 1 && digits.startsWith('0') ? digits.length : 0
    let nextNum = Number.parseInt(digits, 10) + 1
    let candidate = `${prefix}${padWidth > 0 ? String(nextNum).padStart(padWidth, '0') : String(nextNum)}`
    while (usedTags.has(candidate)) {
      nextNum += 1
      candidate = `${prefix}${padWidth > 0 ? String(nextNum).padStart(padWidth, '0') : String(nextNum)}`
    }
    usedTags.add(candidate)
    return candidate
  }

  let index = 2
  let candidate = `${originalTag}_${index}`
  while (usedTags.has(candidate)) {
    index += 1
    candidate = `${originalTag}_${index}`
  }
  usedTags.add(candidate)
  return candidate
}

/**
 * Strip `childSheetId` from a pasted device (both runtime top-level property if
 * present and `meta.childSheetId`) so duplicated blocks never accidentally bind
 * to the same subdiagram sheet and create ambiguous port mappings.
 */
function clearChildSheetBinding(device: Device): Device {
  const next = { ...device } as Device & { childSheetId?: unknown }
  delete next.childSheetId
  if (next.meta && 'childSheetId' in next.meta) {
    const restMeta = { ...next.meta }
    delete restMeta.childSheetId
    next.meta = restMeta
  }
  return next
}

/**
 * Capture the selected entities and any internal wires whose source and target
 * both belong to the selection. Ignores unknown IDs and synthetic `device_label`
 * node IDs. Returns `null` when nothing copyable is selected.
 */
export function copySelectionToClipboard(
  doc: ElecanvsDocument,
  selectedIds: string[],
): ClipboardPayload | null {
  const idSet = new Set<string>()
  for (const id of selectedIds) {
    if (id && !isDeviceLabelId(id)) {
      idSet.add(id)
    }
  }
  // A combo is an atomic unit: touching any member (or the frame) copies every
  // member device / internal wire together with the combo frame itself.
  for (const group of doc.groups ?? []) {
    if (!isComboGroup(group)) continue
    if (idSet.has(group.id) || group.memberIds.some((id) => idSet.has(id))) {
      idSet.add(group.id)
      for (const id of group.memberIds) idSet.add(id)
    }
  }
  if (idSet.size === 0) return null

  const devices = doc.devices.filter((d) => idSet.has(d.id)).map(cloneDeep)
  const groups = (doc.groups ?? []).filter((g) => idSet.has(g.id)).map(cloneDeep)
  const references = (doc.references ?? []).filter((r) => idSet.has(r.id)).map(cloneDeep)
  const powerBuses = (doc.powerBuses ?? []).filter((b) => idSet.has(b.id)).map(cloneDeep)

  if (
    devices.length === 0 &&
    groups.length === 0 &&
    references.length === 0 &&
    powerBuses.length === 0
  ) {
    return null
  }

  const selectedNodeIds = new Set<string>()
  for (const device of devices) selectedNodeIds.add(device.id)
  for (const bus of powerBuses) selectedNodeIds.add(bus.id)
  const explicitWireIds = new Set<string>()
  for (const wire of doc.wires) {
    if (idSet.has(wire.id)) explicitWireIds.add(wire.id)
  }

  const wires = doc.wires
    .filter(
      (w) =>
        explicitWireIds.has(w.id) ||
        (selectedNodeIds.has(w.source.deviceId) && selectedNodeIds.has(w.target.deviceId)),
    )
    .map(cloneDeep)

  return {
    devices,
    wires,
    groups,
    references,
    powerBuses,
  }
}

/**
 * Bounding box of everything a clipboard payload will paste (device bodies with
 * rotation applied, group frames, cross-sheet references, power buses and wire
 * bend points) in the source document's coordinates.
 */
export function getClipboardPayloadBounds(payload: ClipboardPayload): ClipboardBounds | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const include = (x: number, y: number, width: number, height: number) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + width)
    maxY = Math.max(maxY, y + height)
  }
  for (const device of payload.devices) {
    const bounds = getDeviceVisualBounds(device)
    include(bounds.x, bounds.y, bounds.width, bounds.height)
  }
  for (const group of payload.groups) include(group.x, group.y, group.width, group.height)
  for (const reference of payload.references) {
    include(reference.x, reference.y, reference.width, reference.height)
  }
  for (const bus of payload.powerBuses) include(bus.x, bus.y, bus.width, bus.height)
  for (const wire of payload.wires) {
    for (const point of wire.vertices ?? []) include(point.x, point.y, 0, 0)
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * Whole-pixel offset that moves the payload so its bounding-box centre lands on
 * `center` (sheet-local coordinates). Used by paste to place the copied
 * selection under the mouse cursor instead of near the diagram centre.
 */
export function getCenteredPasteOffset(
  payload: ClipboardPayload,
  center: { x: number; y: number },
): { offsetX: number; offsetY: number } | null {
  const bounds = getClipboardPayloadBounds(payload)
  if (!bounds) return null
  return {
    offsetX: Math.round(center.x - (bounds.x + bounds.width / 2)),
    offsetY: Math.round(center.y - (bounds.y + bounds.height / 2)),
  }
}

/**
 * Immutably paste a clipboard payload into `doc` on `options.sheetId`.
 *
 * - Allocates collision-free IDs across all 5 entity collections.
 * - Increments engineering tags for electrical devices (e.g. `KM1` -> `KM2`,
 *   `FOO` -> `FOO_2`) while leaving annotation tags uncluttered.
 * - Translates coordinates and manual wire `vertices` by `(offsetX, offsetY)`
 *   (defaulting to `+36, +36`).
 * - Clears `childSheetId` on pasted devices to avoid ambiguous subdiagram bindings.
 * - Re-points internal wire endpoints to the newly created device/bus IDs.
 */
export function pasteClipboardIntoDocument(
  doc: ElecanvsDocument,
  payload: ClipboardPayload,
  options: PasteOptions,
): PasteResult {
  const dx = options.offsetX ?? DEFAULT_OFFSET_X
  const dy = options.offsetY ?? DEFAULT_OFFSET_Y
  const { sheetId } = options

  const usedIds = collectUsedIds(doc)
  const usedDeviceTags = new Set(doc.devices.map((d) => d.tag).filter(Boolean))
  const usedBusTags = new Set((doc.powerBuses ?? []).map((b) => b.tag).filter(Boolean))
  const nodeIdMap = new Map<string, string>()

  const newDevices: Device[] = payload.devices.map((device) => {
    const newId = allocateCopyId(device.id, usedIds)
    nodeIdMap.set(device.id, newId)
    const cloned = clearChildSheetBinding(cloneDeep(device))
    const nextTag = isAnnotationDevice(cloned)
      ? cloned.tag
      : allocateNextTag(cloned.tag, usedDeviceTags)
    return {
      ...cloned,
      id: newId,
      tag: nextTag,
      sheetId,
      x: cloned.x + dx,
      y: cloned.y + dy,
    }
  })

  const newPowerBuses: PowerBus[] = payload.powerBuses.map((bus) => {
    const newId = allocateCopyId(bus.id, usedIds)
    nodeIdMap.set(bus.id, newId)
    const cloned = cloneDeep(bus)
    const nextTag =
      cloned.tag && !usedBusTags.has(cloned.tag)
        ? (usedBusTags.add(cloned.tag), cloned.tag)
        : allocateNextTag(cloned.tag, usedBusTags)
    return {
      ...cloned,
      id: newId,
      tag: nextTag,
      sheetId,
      x: cloned.x + dx,
      y: cloned.y + dy,
    }
  })

  const newWires: Wire[] = []
  const comboMemberIds = new Set<string>()
  for (const group of payload.groups) {
    if (Array.isArray(group.memberIds) && group.memberIds.length >= 2) {
      for (const id of group.memberIds) comboMemberIds.add(id)
    }
  }
  for (const wire of payload.wires) {
    const fromCombo = comboMemberIds.has(wire.id)
    const mappedSourceId =
      nodeIdMap.get(wire.source.deviceId) ??
      (fromCombo && doc.devices.some((device) => device.id === wire.source.deviceId)
        ? wire.source.deviceId
        : undefined)
    const mappedTargetId =
      nodeIdMap.get(wire.target.deviceId) ??
      (fromCombo && doc.devices.some((device) => device.id === wire.target.deviceId)
        ? wire.target.deviceId
        : undefined)
    if (!mappedSourceId || !mappedTargetId) continue

    const newId = allocateCopyId(wire.id, usedIds)
    nodeIdMap.set(wire.id, newId)
    const cloned = cloneDeep(wire)
    newWires.push({
      ...cloned,
      id: newId,
      source: { ...cloned.source, deviceId: mappedSourceId },
      target: { ...cloned.target, deviceId: mappedTargetId },
      vertices: cloned.vertices?.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
    })
  }

  let comboNumber = 0
  for (const group of doc.groups ?? []) {
    const match = /^组合\s*(\d+)$/.exec(group.label)
    if (match) comboNumber = Math.max(comboNumber, Number(match[1]))
  }
  const newGroups: GroupBox[] = []
  for (const group of payload.groups) {
    const cloned = cloneDeep(group)
    let memberIds = cloned.memberIds
    if (Array.isArray(memberIds) && memberIds.length >= 2) {
      memberIds = memberIds.map((id) => nodeIdMap.get(id)).filter((id): id is string => Boolean(id))
      if (memberIds.length < 2) continue
      comboNumber += 1
      cloned.label = `组合 ${comboNumber}`
    }
    const newId = allocateCopyId(group.id, usedIds)
    newGroups.push({
      ...cloned,
      id: newId,
      sheetId,
      x: cloned.x + dx,
      y: cloned.y + dy,
      ...(memberIds ? { memberIds } : {}),
    })
  }

  const newReferences: CrossSheetReference[] = payload.references.map((ref) => {
    const newId = allocateCopyId(ref.id, usedIds)
    const cloned = cloneDeep(ref)
    return {
      ...cloned,
      id: newId,
      sheetId,
      x: cloned.x + dx,
      y: cloned.y + dy,
    }
  })

  const pastedDeviceIds = newDevices.map((d) => d.id)
  const pastedWireIds = newWires.map((w) => w.id)
  const pastedIds = [
    ...pastedDeviceIds,
    ...newGroups.map((g) => g.id),
    ...newReferences.map((r) => r.id),
    ...newPowerBuses.map((b) => b.id),
    ...pastedWireIds,
  ]

  const document: ElecanvsDocument = {
    ...doc,
    devices: [...doc.devices, ...newDevices],
    wires: [...doc.wires, ...newWires],
    groups:
      newGroups.length > 0 || doc.groups !== undefined
        ? [...(doc.groups ?? []), ...newGroups]
        : undefined,
    references:
      newReferences.length > 0 || doc.references !== undefined
        ? [...(doc.references ?? []), ...newReferences]
        : undefined,
    powerBuses:
      newPowerBuses.length > 0 || doc.powerBuses !== undefined
        ? [...(doc.powerBuses ?? []), ...newPowerBuses]
        : undefined,
  }

  return {
    document,
    pastedIds,
    pastedDeviceIds,
    pastedWireIds,
  }
}

/**
 * Convenience wrapper that copies the selected entities and immediately pastes
 * them into the document. Returns `null` when nothing copyable is selected.
 */
export function duplicateSelectionInDocument(
  doc: ElecanvsDocument,
  selectedIds: string[],
  options: PasteOptions,
): PasteResult | null {
  const payload = copySelectionToClipboard(doc, selectedIds)
  if (!payload) return null
  return pasteClipboardIntoDocument(doc, payload, options)
}
