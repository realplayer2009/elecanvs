import type { ElecanvsDocument, ElectricalType, SignalType, Wire } from './types.js'
import { buildConnectivityGraph, type ConnectivityGraph } from './connectivity.js'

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
  /** Canonical equipotential net for every valid wire. */
  wireToNetId: Record<string, string>
  /** Diagnostics for declared `Wire.netId` hints that disagree with connectivity. */
  netIdConflicts: NetIdConflict[]
  summary: {
    netCount: number
    crossSheetNetCount: number
    danglingPortCount: number
    busNetCount: number
  }
}

export interface NetIdConflict {
  kind: 'component-multiple-declared-ids' | 'declared-id-spans-components'
  message: string
  componentIds: string[]
  netIds: string[]
  wireIds: string[]
}

const BUS_DEVICE_SYMBOLS = new Set(['power_bus', 'dc_bus_pos', 'dc_bus_neg', 'bus_ln_vertical'])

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
export function buildNetlist(
  doc: ElecanvsDocument,
  graph: ConnectivityGraph = buildConnectivityGraph(doc),
): NetlistDocument {
  const busDeviceIds = new Set<string>()
  for (const device of doc.devices) {
    if (BUS_DEVICE_SYMBOLS.has(device.symbolId)) {
      busDeviceIds.add(device.id)
    }
  }

  const groupWires = new Map<string, Wire[]>()
  for (const edge of graph.edges) {
    if (!edge.valid || edge.kind !== 'wire' || !edge.wireId) continue
    const wire = graph.wireById.get(edge.wireId)
    if (!wire) continue
    const root = graph.portToComponentId[edge.from]
    if (root === undefined) continue
    const list = groupWires.get(root)
    if (list) list.push(wire)
    else groupWires.set(root, [wire])
  }

  const netDefMap = new Map(doc.nets.map((n) => [n.id, n]))
  const definedNetIds = new Set(netDefMap.keys())
  const usedNetIds = new Set<string>()
  const portToNetId: Record<string, string> = {}
  const wireToNetId: Record<string, string> = {}
  const nets: NetlistNet[] = []

  for (const component of graph.components) {
    const root = component.id
    const ports = component.portKeys
      .map((key) => graph.ports[key])
      .filter((port): port is NonNullable<typeof port> => Boolean(port))
      .map((port): NetlistPortRef => ({
        entityKind: port.entityKind,
        entityId: port.entityId,
        tag: port.tag,
        portId: port.portId,
        electricalType: port.electricalType,
        sheetId: port.sheetId,
      }))
      .sort((a, b) => {
        const entCmp = a.entityId.localeCompare(b.entityId)
        if (entCmp !== 0) return entCmp
        return a.portId.localeCompare(b.portId)
      })
    if (ports.length === 0) continue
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
    for (const wire of wires) {
      wireToNetId[wire.id] = netId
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
    wireToNetId,
    netIdConflicts: findNetIdConflicts(doc, graph),
    summary: {
      netCount: nets.length,
      crossSheetNetCount: nets.filter((n) => n.isCrossSheet).length,
      danglingPortCount: danglingPorts.length,
      busNetCount: nets.filter((n) => n.hasBus).length,
    },
  }
}

/**
 * Find declared `Wire.netId` hints that disagree with the physical connectivity
 * graph. Declared ids are display/preferred names, so these are diagnostics
 * rather than validation errors; callers may surface them as warnings.
 */
export function findNetIdConflicts(
  doc: ElecanvsDocument,
  graph: ConnectivityGraph = buildConnectivityGraph(doc),
): NetIdConflict[] {
  const conflicts: NetIdConflict[] = []
  const declaredByComponent = new Map<string, Map<string, string[]>>()
  const componentsByDeclared = new Map<string, Map<string, string[]>>()

  for (const edge of graph.edges) {
    if (!edge.valid || edge.kind !== 'wire' || !edge.wireId) continue
    const wire = graph.wireById.get(edge.wireId)
    const declared = wire?.netId?.trim()
    if (!wire || !declared) continue
    const componentId = graph.portToComponentId[edge.from]
    if (componentId === undefined) continue

    const perComponent = declaredByComponent.get(componentId) ?? new Map<string, string[]>()
    const wireIds = perComponent.get(declared) ?? []
    wireIds.push(wire.id)
    perComponent.set(declared, wireIds)
    declaredByComponent.set(componentId, perComponent)

    const perDeclared = componentsByDeclared.get(declared) ?? new Map<string, string[]>()
    const componentWireIds = perDeclared.get(componentId) ?? []
    componentWireIds.push(wire.id)
    perDeclared.set(componentId, componentWireIds)
    componentsByDeclared.set(declared, perDeclared)
  }

  for (const component of graph.components) {
    const perComponent = declaredByComponent.get(component.id)
    if (!perComponent || perComponent.size < 2) continue
    const netIds = Array.from(perComponent.keys()).sort((a, b) => a.localeCompare(b))
    const wireIds = Array.from(new Set(Array.from(perComponent.values()).flat())).sort((a, b) =>
      a.localeCompare(b),
    )
    conflicts.push({
      kind: 'component-multiple-declared-ids',
      message: `同一等电位网络被声明为多个 netId：${netIds.join('、')}`,
      componentIds: [component.id],
      netIds,
      wireIds,
    })
  }

  for (const [declared, perDeclared] of Array.from(componentsByDeclared.entries()).sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    if (perDeclared.size < 2) continue
    const componentIds = Array.from(perDeclared.keys()).sort((a, b) => a.localeCompare(b))
    const wireIds = Array.from(new Set(Array.from(perDeclared.values()).flat())).sort((a, b) =>
      a.localeCompare(b),
    )
    conflicts.push({
      kind: 'declared-id-spans-components',
      message: `同一 netId「${declared}」被用于 ${componentIds.length} 个不连通的等电位网络`,
      componentIds,
      netIds: [declared],
      wireIds,
    })
  }

  return conflicts
}
