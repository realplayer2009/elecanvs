import type { Device, DevicePort, ElecanvsDocument, GroupBox, Wire } from '@elecanvs/ir'
import { clampGenericOffset, isGenericComponent } from './genericComponent.js'
import { getAlignedPortOffset } from './portLabelLayout.js'

/** Accent color used by auto-fitted 「组合」 frames. */
export const COMBO_COLOR = '#7c3aed'
/** Extra breathing room between the member geometry and the combo frame. */
export const COMBO_PADDING = 16

export interface ComboBounds {
  x: number
  y: number
  width: number
  height: number
}

export type ComboGroup = GroupBox & { memberIds: string[] }

/** A group box is a combo when it carries at least two member ids. */
export function isComboGroup(group: GroupBox | undefined | null): group is ComboGroup {
  return Boolean(group && Array.isArray(group.memberIds) && group.memberIds.length >= 2)
}

/** Find the combo that owns a device or wire id. */
export function findComboForCell(doc: ElecanvsDocument, cellId: string): ComboGroup | undefined {
  return (doc.groups ?? []).find(
    (group): group is ComboGroup => isComboGroup(group) && group.memberIds.includes(cellId),
  )
}

/** Resolve a combo's existing member devices (wires are resolved separately). */
export function getComboMemberDevices(doc: ElecanvsDocument, combo: ComboGroup): Device[] {
  const ids = new Set(combo.memberIds)
  return doc.devices.filter((device) => ids.has(device.id))
}

/** Resolve a combo's existing member wires. */
export function getComboMemberWires(doc: ElecanvsDocument, combo: ComboGroup): Wire[] {
  const ids = new Set(combo.memberIds)
  return doc.wires.filter((wire) => ids.has(wire.id))
}

function rotatePoint(
  x: number,
  y: number,
  cx: number,
  cy: number,
  degrees: number,
): { x: number; y: number } {
  if (!degrees) return { x, y }
  const rad = (degrees * Math.PI) / 180
  const dx = x - cx
  const dy = y - cy
  return {
    x: cx + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: cy + dx * Math.sin(rad) + dy * Math.cos(rad),
  }
}

/** Bounding box of a device after its X6 rotation around the center. */
export function getDeviceVisualBounds(device: Device): ComboBounds {
  const rotation = (((device.rotation ?? 0) % 360) + 360) % 360
  if (!rotation) {
    return { x: device.x, y: device.y, width: device.width, height: device.height }
  }
  const cx = device.x + device.width / 2
  const cy = device.y + device.height / 2
  const corners = [
    [device.x, device.y],
    [device.x + device.width, device.y],
    [device.x + device.width, device.y + device.height],
    [device.x, device.y + device.height],
  ].map(([x, y]) => rotatePoint(x, y, cx, cy, rotation))
  const xs = corners.map((point) => point.x)
  const ys = corners.map((point) => point.y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  }
}

/** Canvas-space anchor of one device port (mirrors `buildDevicePortItems`). */
export function getDevicePortPoint(device: Device, port: DevicePort): { x: number; y: number } {
  const offset = isGenericComponent(device)
    ? clampGenericOffset(port.offset)
    : getAlignedPortOffset(device, port)
  const localX =
    port.side === 'left'
      ? 0
      : port.side === 'right'
        ? device.width
        : Math.round(device.width * offset)
  const localY =
    port.side === 'top'
      ? 0
      : port.side === 'bottom'
        ? device.height
        : Math.round(device.height * offset)
  const cx = device.x + device.width / 2
  const cy = device.y + device.height / 2
  return rotatePoint(device.x + localX, device.y + localY, cx, cy, device.rotation ?? 0)
}

/** Resolve a wire endpoint (device port or power bus tap) to canvas coordinates. */
export function getWireEndpointPoint(
  doc: ElecanvsDocument,
  entityId: string,
  portId: string,
): { x: number; y: number } | null {
  const device = doc.devices.find((item) => item.id === entityId)
  if (device) {
    const port = device.ports.find((item) => item.id === portId)
    return port ? getDevicePortPoint(device, port) : null
  }
  const bus = doc.powerBuses?.find((item) => item.id === entityId)
  if (bus) {
    const port = bus.ports?.find((item) => item.id === portId)
    if (!port) return null
    const x =
      port.side === 'left'
        ? 0
        : port.side === 'right'
          ? bus.width
          : Math.round(bus.width * port.offset)
    const y =
      port.side === 'top'
        ? 0
        : port.side === 'bottom'
          ? bus.height
          : Math.round(bus.height * port.offset)
    return { x: bus.x + x, y: bus.y + y }
  }
  return null
}

/** All defining points of a wire: source anchor, user vertices, target anchor. */
export function getWireVisualPoints(
  doc: ElecanvsDocument,
  wire: Wire,
): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = []
  const source = getWireEndpointPoint(doc, wire.source.deviceId, wire.source.portId)
  if (source) points.push(source)
  for (const vertex of wire.vertices ?? []) points.push({ x: vertex.x, y: vertex.y })
  const target = getWireEndpointPoint(doc, wire.target.deviceId, wire.target.portId)
  if (target) points.push(target)
  return points
}

/** Union bounds of the given devices/wires plus the combo padding, rounded outward. */
export function computeComboBounds(doc: ElecanvsDocument, memberIds: string[]): ComboBounds | null {
  const deviceById = new Map(doc.devices.map((device) => [device.id, device]))
  const wireById = new Map(doc.wires.map((wire) => [wire.id, wire]))
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const include = (x: number, y: number) => {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  for (const id of memberIds) {
    const device = deviceById.get(id)
    if (device) {
      const bounds = getDeviceVisualBounds(device)
      include(bounds.x, bounds.y)
      include(bounds.x + bounds.width, bounds.y + bounds.height)
      continue
    }
    const wire = wireById.get(id)
    if (wire) {
      for (const point of getWireVisualPoints(doc, wire)) include(point.x, point.y)
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
  const x = Math.floor(minX - COMBO_PADDING)
  const y = Math.floor(minY - COMBO_PADDING)
  const right = Math.ceil(maxX + COMBO_PADDING)
  const bottom = Math.ceil(maxY + COMBO_PADDING)
  return {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
  }
}

/**
 * Recompute every combo frame from its members and drop frames that lost their
 * members (fewer than two existing devices/wires left). Standalone group boxes
 * are never touched. Returns the same document reference when nothing changed.
 */
export function syncComboGeometry(doc: ElecanvsDocument): ElecanvsDocument {
  const groups = doc.groups
  if (!groups || !groups.some((group) => isComboGroup(group))) return doc
  const deviceIds = new Set(doc.devices.map((device) => device.id))
  const wireIds = new Set(doc.wires.map((wire) => wire.id))
  const claimed = new Set<string>()
  const nextGroups: GroupBox[] = []
  let changed = false
  for (const group of groups) {
    if (!isComboGroup(group)) {
      nextGroups.push(group)
      continue
    }
    const members: string[] = []
    const seen = new Set<string>()
    for (const id of group.memberIds) {
      if (seen.has(id) || claimed.has(id)) {
        changed = true
        continue
      }
      if (!deviceIds.has(id) && !wireIds.has(id)) {
        changed = true
        continue
      }
      seen.add(id)
      members.push(id)
    }
    if (members.length < 2) {
      changed = true
      continue
    }
    const bounds = computeComboBounds(doc, members)
    if (!bounds) {
      changed = true
      continue
    }
    for (const id of members) claimed.add(id)
    const next: ComboGroup = {
      ...group,
      memberIds: members,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    }
    if (
      members.length !== group.memberIds.length ||
      group.x !== next.x ||
      group.y !== next.y ||
      group.width !== next.width ||
      group.height !== next.height
    ) {
      changed = true
    }
    nextGroups.push(next)
  }
  return changed ? { ...doc, groups: nextGroups } : doc
}

function nextComboNumber(doc: ElecanvsDocument): number {
  let max = 0
  for (const group of doc.groups ?? []) {
    const match = /^组合\s*(\d+)$/.exec(group.label)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return max + 1
}

function nextComboId(doc: ElecanvsDocument, start: number): string {
  const used = new Set<string>([
    ...(doc.groups ?? []).map((group) => group.id),
    ...doc.devices.map((device) => device.id),
    ...doc.wires.map((wire) => wire.id),
  ])
  let n = start
  while (used.has(`combo_${n}`)) n += 1
  return `combo_${n}`
}

function inferComboSheetId(doc: ElecanvsDocument, memberIds: string[]): string | undefined {
  for (const id of memberIds) {
    const device = doc.devices.find((item) => item.id === id)
    if (device?.sheetId) return device.sheetId
  }
  return undefined
}

export interface CreateComboResult {
  doc: ElecanvsDocument
  group?: ComboGroup
  reason?: 'not-enough' | 'already-grouped' | 'no-geometry'
}

/**
 * Create an auto-fitted combo from selected device/wire ids. Existing combo
 * members cannot be grouped again (ungroup first) to keep membership disjoint.
 */
export function createComboGroup(
  doc: ElecanvsDocument,
  memberIds: string[],
  label?: string,
): CreateComboResult {
  const deviceIds = new Set(doc.devices.map((device) => device.id))
  const wireIds = new Set(doc.wires.map((wire) => wire.id))
  const unique: string[] = []
  const seen = new Set<string>()
  for (const id of memberIds) {
    if (seen.has(id)) continue
    if (!deviceIds.has(id) && !wireIds.has(id)) continue
    seen.add(id)
    unique.push(id)
  }
  if (unique.length < 2) return { doc, reason: 'not-enough' }
  const grouped = new Set<string>()
  for (const group of doc.groups ?? []) {
    if (isComboGroup(group)) for (const id of group.memberIds) grouped.add(id)
  }
  if (unique.some((id) => grouped.has(id))) return { doc, reason: 'already-grouped' }
  const bounds = computeComboBounds(doc, unique)
  if (!bounds) return { doc, reason: 'no-geometry' }
  const number = nextComboNumber(doc)
  const id = nextComboId(doc, number)
  const group: ComboGroup = {
    id,
    label: label?.trim() || `组合 ${number}`,
    sheetId: inferComboSheetId(doc, unique),
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    color: COMBO_COLOR,
    zIndex: -1,
    memberIds: unique,
  }
  const nextDoc = syncComboGeometry({ ...doc, groups: [...(doc.groups ?? []), group] })
  return {
    doc: nextDoc,
    group: (nextDoc.groups ?? []).find(
      (item): item is ComboGroup => item.id === id && isComboGroup(item),
    ),
  }
}

/** Remove a combo frame while keeping all of its member devices/wires. */
export function removeComboGroup(doc: ElecanvsDocument, groupId: string): ElecanvsDocument {
  const group = (doc.groups ?? []).find((item) => item.id === groupId)
  if (!group || !isComboGroup(group)) return doc
  return { ...doc, groups: (doc.groups ?? []).filter((item) => item.id !== groupId) }
}

/**
 * Expand a selection so that touching any member (or the combo frame itself)
 * selects every member of that combo. Returns the original array reference when
 * no expansion is necessary.
 */
export function expandComboSelectionIds(doc: ElecanvsDocument, ids: string[]): string[] {
  const groups = doc.groups ?? []
  if (!groups.some((group) => isComboGroup(group))) return ids
  const selected = new Set(ids)
  const removed = new Set<string>()
  const extra: string[] = []
  for (const group of groups) {
    if (!isComboGroup(group)) continue
    const touched = selected.has(group.id) || group.memberIds.some((id) => selected.has(id))
    if (!touched) continue
    removed.add(group.id)
    for (const id of group.memberIds) {
      if (!selected.has(id)) extra.push(id)
    }
  }
  if (removed.size === 0) return ids
  const next = ids.filter((id) => !removed.has(id))
  const seen = new Set(next)
  for (const id of extra) {
    if (seen.has(id)) continue
    seen.add(id)
    next.push(id)
  }
  if (next.length === ids.length && next.every((id, index) => id === ids[index])) return ids
  return next
}
