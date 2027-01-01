import { buildConnectivityGraph } from './connectivity.js'
import { buildNetlist } from './netlist.js'
import { getSheetContentBounds, resolveSheetZone, type SheetZoneOptions } from './sheetFrame.js'
import { getDefaultSheetId, resolveItemSheetId } from './sheets.js'
import type { ElecanvsDocument, SignalType, Wire } from './types.js'

export type WireNumberScheme = 'signal-prefix' | 'sheet-seq' | 'potential'

export interface WireAutoNumberOptions {
  scheme?: WireNumberScheme
  /** Keep existing non-empty wire labels (default: true). */
  preserveExisting?: boolean
  /** Limit numbering to wires attached to devices on this sheet. */
  sheetId?: string
  /** Optional starting index for sequence counters (default: 1). */
  startIndex?: number
  /** Zero-padding width for sequence numbers (1–6; default: 2, or 3 for potential). */
  digits?: number
  /** Custom prefixes overriding defaults when `scheme === 'signal-prefix'`. */
  prefixOverrides?: Partial<Record<SignalType, string>>
}

export interface WireRenumberChange {
  wireId: string
  oldLabel: string
  newLabel: string
  netId: string
  signalType: SignalType
}

export interface WireAutoNumberResult {
  document: ElecanvsDocument
  changes: WireRenumberChange[]
  unchangedCount: number
  netCount: number
}

export const DEFAULT_SIGNAL_PREFIXES: Readonly<Record<SignalType, string>> = {
  power_24v: 'P24',
  power_gnd: 'GND',
  dc_control: 'DC',
  ac_power: 'L',
  ct_current: 'CT',
  vt_voltage: 'VT',
  ground: 'PE',
  safety: 'ES',
  can_bus: 'CAN',
  ethercat: 'ECAT',
  rs485: 'RS485',
  pwm: 'PWM',
  io_signal: 'IO',
  shield: 'SH',
  generic: 'W',
}

function isPlaceholderLabel(label: string | undefined): boolean {
  const trimmed = (label ?? '').trim()
  return trimmed === '' || /^W\d+$/i.test(trimmed)
}

function formatSeq(prefix: string, index: number, width = 2): string {
  return `${prefix}-${String(index).padStart(width, '0')}`
}

/**
 * Deterministically plan wire labels across a document using canonical
 * equipotential nets so every wire on the same electrical potential receives
 * the same number. Pure and non-mutating — callers decide when to commit.
 */
export function planWireAutoNumbering(
  doc: ElecanvsDocument,
  options: WireAutoNumberOptions = {},
): WireAutoNumberResult {
  const scheme: WireNumberScheme = options.scheme ?? 'signal-prefix'
  const preserveExisting = options.preserveExisting ?? true
  const startIndex = Math.max(1, Math.floor(options.startIndex ?? 1))
  const requestedDigits =
    typeof options.digits === 'number' && Number.isFinite(options.digits)
      ? Math.min(6, Math.max(1, Math.floor(options.digits)))
      : undefined
  const prefixOverrides = options.prefixOverrides ?? {}
  const defaultSheetId = getDefaultSheetId(doc)
  const targetSheetId = options.sheetId?.trim() || undefined

  const deviceSheetById = new Map<string, string>()
  for (const device of doc.devices) {
    deviceSheetById.set(device.id, resolveItemSheetId(device.sheetId, defaultSheetId))
  }
  for (const bus of doc.powerBuses ?? []) {
    deviceSheetById.set(bus.id, resolveItemSheetId(bus.sheetId, defaultSheetId))
  }

  const graph = buildConnectivityGraph(doc)
  const netlist = buildNetlist(doc, graph)

  const usedLabels = new Set<string>()
  if (preserveExisting) {
    for (const wire of doc.wires) {
      const label = (wire.label ?? '').trim()
      if (label && !isPlaceholderLabel(label)) usedLabels.add(label)
    }
  }

  const netToLabel = new Map<string, string>()
  const counters = new Map<string, number>()
  const allocateLabel = (key: string, wire: Wire): string => {
    const existing = netToLabel.get(key)
    if (existing) return existing
    let prefix: string
    let pad = requestedDigits ?? 2
    if (scheme === 'potential') {
      prefix = 'N'
      pad = requestedDigits ?? 3
    } else if (scheme === 'sheet-seq') {
      prefix =
        deviceSheetById.get(wire.source.deviceId) ??
        deviceSheetById.get(wire.target.deviceId) ??
        defaultSheetId
    } else {
      const override = prefixOverrides[wire.signalType]?.trim()
      prefix = override || DEFAULT_SIGNAL_PREFIXES[wire.signalType] || 'W'
    }
    let counter = counters.get(prefix) ?? startIndex
    let candidate =
      scheme === 'potential'
        ? `${prefix}${String(counter).padStart(pad, '0')}`
        : formatSeq(prefix, counter, pad)
    while (usedLabels.has(candidate)) {
      counter += 1
      candidate =
        scheme === 'potential'
          ? `${prefix}${String(counter).padStart(pad, '0')}`
          : formatSeq(prefix, counter, pad)
    }
    counters.set(prefix, counter + 1)
    usedLabels.add(candidate)
    netToLabel.set(key, candidate)
    return candidate
  }

  // If a net already carries a preserved non-placeholder label, reuse it for
  // any sibling wires on the same potential so the whole net stays consistent.
  if (preserveExisting) {
    for (const wire of doc.wires) {
      const netId = netlist.wireToNetId[wire.id] ?? wire.id
      const label = (wire.label ?? '').trim()
      if (label && !isPlaceholderLabel(label) && !netToLabel.has(netId)) {
        netToLabel.set(netId, label)
      }
    }
  }

  const changes: WireRenumberChange[] = []
  let unchangedCount = 0
  const nextWires = doc.wires.map((wire) => {
    const srcSheet = deviceSheetById.get(wire.source.deviceId)
    const dstSheet = deviceSheetById.get(wire.target.deviceId)
    if (targetSheetId && srcSheet !== targetSheetId && dstSheet !== targetSheetId) {
      unchangedCount += 1
      return wire
    }
    const oldLabel = (wire.label ?? '').trim()
    if (preserveExisting && oldLabel && !isPlaceholderLabel(oldLabel)) {
      unchangedCount += 1
      return wire
    }
    const netId = netlist.wireToNetId[wire.id] ?? wire.id
    const newLabel = allocateLabel(netId, wire)
    if (newLabel === oldLabel) {
      unchangedCount += 1
      return wire
    }
    changes.push({
      wireId: wire.id,
      oldLabel,
      newLabel,
      netId,
      signalType: wire.signalType,
    })
    return { ...wire, label: newLabel }
  })

  return {
    document: changes.length > 0 ? { ...doc, wires: nextWires } : doc,
    changes,
    unchangedCount,
    netCount: netlist.nets.length,
  }
}

export interface CrossReferenceMember {
  deviceId: string
  tag: string
  name: string
  symbolId: string
  sheetId: string
  zone: string
  location?: string
  /** Standard cross-reference coordinate, e.g. `/S2.B4`. */
  refText: string
}

export interface CrossReferenceGroup {
  key: string
  members: CrossReferenceMember[]
}

export interface CrossReferenceIndex {
  groups: CrossReferenceGroup[]
  /** Map from deviceId to every OTHER member in its cross-reference group. */
  byDeviceId: Map<string, CrossReferenceMember[]>
  /** Map from deviceId to its own `{ sheetId, zone, refText }`. */
  zoneByDeviceId: Map<string, { sheetId: string; zone: string; refText: string }>
}

/**
 * Build a deterministic coil/contact & multi-part cross-reference index with
 * IEC/GB sheet zone coordinates (`/S1.B4`). Groups devices sharing an explicit
 * `crossRefGroup` or an identical non-empty `tag`.
 */
export function buildCrossReferenceIndex(
  doc: ElecanvsDocument,
  options: SheetZoneOptions = {},
): CrossReferenceIndex {
  const defaultSheetId = getDefaultSheetId(doc)
  const boundsBySheet = new Map<string, ReturnType<typeof getSheetContentBounds>>()
  const getBounds = (sheetId: string) => {
    let bounds = boundsBySheet.get(sheetId)
    if (!bounds) {
      bounds = getSheetContentBounds(doc, sheetId)
      boundsBySheet.set(sheetId, bounds)
    }
    return bounds
  }

  const zoneByDeviceId = new Map<string, { sheetId: string; zone: string; refText: string }>()
  const buckets = new Map<string, CrossReferenceMember[]>()

  for (const device of doc.devices) {
    const sheetId = resolveItemSheetId(device.sheetId, defaultSheetId)
    const zone = resolveSheetZone(device, getBounds(sheetId), options).code
    const refText = `/${sheetId}.${zone}`
    zoneByDeviceId.set(device.id, { sheetId, zone, refText })

    const explicitGroup = device.crossRefGroup?.trim()
    const tagKey = device.tag.trim()
    const key = explicitGroup || tagKey
    if (!key) continue

    const member: CrossReferenceMember = {
      deviceId: device.id,
      tag: device.tag,
      name: device.name,
      symbolId: device.symbolId,
      sheetId,
      zone,
      ...(device.location ? { location: device.location } : {}),
      refText,
    }
    const list = buckets.get(key)
    if (list) list.push(member)
    else buckets.set(key, [member])
  }

  const groups: CrossReferenceGroup[] = []
  const byDeviceId = new Map<string, CrossReferenceMember[]>()

  for (const [key, members] of [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (members.length < 2) continue
    members.sort(
      (a, b) =>
        a.sheetId.localeCompare(b.sheetId) ||
        a.zone.localeCompare(b.zone) ||
        a.tag.localeCompare(b.tag) ||
        a.deviceId.localeCompare(b.deviceId),
    )
    groups.push({ key, members })
    for (const member of members) {
      byDeviceId.set(
        member.deviceId,
        members.filter((other) => other.deviceId !== member.deviceId),
      )
    }
  }

  return { groups, byDeviceId, zoneByDeviceId }
}
