import type { ElecanvsDocument, ElectricalType, SignalType, Wire } from './types.js'
import { resolveSubdiagramPortBindings } from './hierarchy.js'
import { getDefaultSheetId, resolveItemSheetId } from './sheets.js'

export interface NetlistPortRef {
  entityKind: 'device' | 'power_bus'
  entityId: string
  tag: string
  portId: string
  electricalType: ElectricalType
  sheetId: string
}

export interface NetlistNet {
  id: string
  name: string
  signalType: SignalType
  voltage?: string
  ports: NetlistPortRef[]
  wireIds: string[]
  harnessIds: string[]
  sheetIds: string[]
  hasBus: boolean
  isDangling: boolean
  isCrossSheet: boolean
}

export interface NetlistDocument {
  nets: NetlistNet[]
  danglingPorts: NetlistPortRef[]
  portToNetId: Record<string, string>
  summary: {
    netCount: number
    crossSheetNetCount: number
    danglingPortCount: number
    busNetCount: number
  }
}

const BUS_DEVICE_SYMBOLS = new Set(['power_bus', 'dc_bus_pos', 'dc_bus_neg'])

function portKey(entityId: string, portId: string): string {
  return `${entityId}:${portId}`
}

function sanitizeIdPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'node'
}

function inferSignalTypeFromPort(electricalType: ElectricalType): SignalType {
  switch (electricalType) {
    case 'can_h':
    case 'can_l':
      return 'can_bus'
    case 'ethercat':
      return 'ethercat'
    case 'rs485':
      return 'rs485'
    case 'power_pos':
    case 'power_neg':
      return 'dc_control'
    case 'ac_phase':
    case 'ac_neutral':
      return 'ac_power'
    case 'ct_s1':
    case 'ct_s2':
      return 'ct_current'
    case 'vt_sec':
      return 'vt_voltage'
    case 'ground':
      return 'ground'
    case 'shield':
      return 'shield'
    case 'signal_io':
      return 'io_signal'
    default:
      return 'generic'
  }
}

function pickPreferredNetId(wires: Wire[], definedNetIds: Set<string>): string | undefined {
  const counts = new Map<string, number>()
  for (const w of wires) {
    const id = w.netId?.trim()
    if (!id) continue
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  if (counts.size === 0) return undefined
  const candidates = Array.from(counts.keys()).sort((a, b) => {
    const aDef = definedNetIds.has(a) ? 0 : 1
    const bDef = definedNetIds.has(b) ? 0 : 1
    if (aDef !== bDef) return aDef - bDef
    const countDiff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0)
    if (countDiff !== 0) return countDiff
    return a.localeCompare(b)
  })
  return candidates[0]
}

class UnionFind {
  private readonly parent = new Map<string, string>()

  add(key: string): void {
    if (!this.parent.has(key)) {
      this.parent.set(key, key)
    }
  }

  find(key: string): string {
    let curr = key
    while (this.parent.get(curr) !== curr) {
      const next = this.parent.get(curr)
      if (next === undefined) break
      curr = next
    }
    let node = key
    while (this.parent.get(node) !== curr) {
      const next = this.parent.get(node)
      if (next === undefined) break
      this.parent.set(node, curr)
      node = next
    }
    return curr
  }

  union(a: string, b: string): void {
    const rootA = this.find(a)
    const rootB = this.find(b)
    if (rootA === rootB) return
    if (rootA.localeCompare(rootB) <= 0) {
      this.parent.set(rootB, rootA)
    } else {
      this.parent.set(rootA, rootB)
    }
  }
}

function resolveNetVoltage(
  doc: ElecanvsDocument,
  netVoltage: string | undefined,
  wires: Wire[],
  ports: NetlistPortRef[],
): string | undefined {
  if (netVoltage !== undefined) return netVoltage
  const wireVoltage = wires.find((w) => w.voltage)?.voltage
  if (wireVoltage !== undefined) return wireVoltage
  for (const port of ports) {
    if (port.entityKind === 'power_bus') {
      const busVoltage = (doc.powerBuses ?? []).find((b) => b.id === port.entityId)?.voltage
      if (busVoltage !== undefined) return busVoltage
    } else {
      const portVoltage = doc.devices
        .find((d) => d.id === port.entityId)
        ?.ports.find((dp) => dp.id === port.portId)?.voltage
      if (portVoltage !== undefined) return portVoltage
    }
  }
  return undefined
}

/**
 * Build a deterministic, equipotential Netlist semantic model from an `ElecanvsDocument`.
 * Merges ports connected by wires AND same-device terminal `bridges` (jumpers / shorting bars).
 */
export function buildNetlist(doc: ElecanvsDocument): NetlistDocument {
  const defaultSheetId = getDefaultSheetId(doc)
  const portMap = new Map<string, NetlistPortRef>()
  const busDeviceIds = new Set<string>()
  const uf = new UnionFind()

  for (const device of doc.devices) {
    if (BUS_DEVICE_SYMBOLS.has(device.symbolId)) {
      busDeviceIds.add(device.id)
    }
    const sheetId = resolveItemSheetId(device.sheetId, defaultSheetId)
    for (const port of device.ports) {
      const key = portKey(device.id, port.id)
      portMap.set(key, {
        entityKind: 'device',
        entityId: device.id,
        tag: device.tag,
        portId: port.id,
        electricalType: port.electricalType,
        sheetId,
      })
      uf.add(key)
    }
  }

  for (const bus of doc.powerBuses ?? []) {
    const sheetId = resolveItemSheetId(bus.sheetId, defaultSheetId)
    for (const port of bus.ports ?? []) {
      const key = portKey(bus.id, port.id)
      portMap.set(key, {
        entityKind: 'power_bus',
        entityId: bus.id,
        tag: bus.tag,
        portId: port.id,
        electricalType: port.electricalType,
        sheetId,
      })
      uf.add(key)
    }
  }

  // Merge equipotential endpoints connected by valid wires
  const validWires: Wire[] = []
  for (const wire of doc.wires) {
    const srcKey = portKey(wire.source.deviceId, wire.source.portId)
    const dstKey = portKey(wire.target.deviceId, wire.target.portId)
    if (!portMap.has(srcKey) || !portMap.has(dstKey)) continue
    validWires.push(wire)
    uf.union(srcKey, dstKey)
  }

  // Merge equipotential ports connected by same-device terminal bridges / shorting bars
  for (const device of doc.devices) {
    for (const bridge of device.bridges ?? []) {
      const fromKey = portKey(device.id, bridge.fromPortId)
      const toKey = portKey(device.id, bridge.toPortId)
      if (!portMap.has(fromKey) || !portMap.has(toKey)) continue
      uf.union(fromKey, toKey)
    }
  }

  // Merge equipotential ports linked across hierarchical subdiagram boundaries
  const { bindings } = resolveSubdiagramPortBindings(doc)
  for (const binding of bindings) {
    const parentKey = portKey(binding.parentDeviceId, binding.parentPortId)
    const ifaceKey = portKey(binding.interfaceDeviceId, binding.interfacePortId)
    if (!portMap.has(parentKey) || !portMap.has(ifaceKey)) continue
    uf.union(parentKey, ifaceKey)
  }

  const groupPorts = new Map<string, NetlistPortRef[]>()
  for (const [key, ref] of portMap.entries()) {
    const root = uf.find(key)
    const list = groupPorts.get(root)
    if (list) list.push(ref)
    else groupPorts.set(root, [ref])
  }

  const groupWires = new Map<string, Wire[]>()
  for (const wire of validWires) {
    const root = uf.find(portKey(wire.source.deviceId, wire.source.portId))
    const list = groupWires.get(root)
    if (list) list.push(wire)
    else groupWires.set(root, [wire])
  }

  const netDefMap = new Map(doc.nets.map((n) => [n.id, n]))
  const definedNetIds = new Set(netDefMap.keys())
  const usedNetIds = new Set<string>()
  const portToNetId: Record<string, string> = {}
  const nets: NetlistNet[] = []

  // Sort component roots deterministically by their first sorted port key
  const sortedRoots = Array.from(groupPorts.keys()).sort((a, b) => a.localeCompare(b))

  for (const root of sortedRoots) {
    const ports = groupPorts.get(root)!.sort((a, b) => {
      const entCmp = a.entityId.localeCompare(b.entityId)
      if (entCmp !== 0) return entCmp
      return a.portId.localeCompare(b.portId)
    })
    const wires = (groupWires.get(root) ?? []).sort((a, b) => a.id.localeCompare(b.id))

    const preferredId = pickPreferredNetId(wires, definedNetIds)
    const baseId =
      preferredId ?? `auto_${sanitizeIdPart(ports[0].entityId)}_${sanitizeIdPart(ports[0].portId)}`
    let netId = baseId
    let suffix = 2
    while (usedNetIds.has(netId)) {
      netId = `${baseId}__${suffix++}`
    }
    usedNetIds.add(netId)

    const netDef = preferredId ? netDefMap.get(preferredId) : undefined
    const firstWire = wires[0]
    const nonGenericWire = wires.find((w) => w.signalType !== 'generic')
    const signalType: SignalType =
      netDef?.signalType ??
      nonGenericWire?.signalType ??
      inferSignalTypeFromPort(ports[0].electricalType)

    const wireIds = wires.map((w) => w.id)
    const harnessIds = Array.from(
      new Set(wires.map((w) => w.harnessId).filter((id): id is string => Boolean(id))),
    ).sort((a, b) => a.localeCompare(b))
    const sheetIds = Array.from(new Set(ports.map((p) => p.sheetId))).sort((a, b) =>
      a.localeCompare(b),
    )
    const hasBus = ports.some((p) => p.entityKind === 'power_bus' || busDeviceIds.has(p.entityId))
    const isDangling = ports.length === 1 && wireIds.length === 0
    const isCrossSheet = sheetIds.length > 1

    const resolvedVoltage = resolveNetVoltage(doc, netDef?.voltage, wires, ports)

    const name = netDef?.name ?? firstWire?.label?.trim() ?? `${ports[0].tag}.${ports[0].portId}`

    const net: NetlistNet = {
      id: netId,
      name,
      signalType,
      ...(resolvedVoltage !== undefined ? { voltage: resolvedVoltage } : {}),
      ports,
      wireIds,
      harnessIds,
      sheetIds,
      hasBus,
      isDangling,
      isCrossSheet,
    }
    nets.push(net)

    for (const port of ports) {
      portToNetId[portKey(port.entityId, port.portId)] = netId
    }
  }

  nets.sort((a, b) => a.id.localeCompare(b.id))

  const danglingPorts = nets
    .filter((n) => n.isDangling)
    .flatMap((n) => n.ports)
    .sort((a, b) => {
      const entCmp = a.entityId.localeCompare(b.entityId)
      if (entCmp !== 0) return entCmp
      return a.portId.localeCompare(b.portId)
    })

  return {
    nets,
    danglingPorts,
    portToNetId,
    summary: {
      netCount: nets.length,
      crossSheetNetCount: nets.filter((n) => n.isCrossSheet).length,
      danglingPortCount: danglingPorts.length,
      busNetCount: nets.filter((n) => n.hasBus).length,
    },
  }
}
