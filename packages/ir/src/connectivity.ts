import type { DevicePort, ElecanvsDocument, ElectricalType, Wire } from './types.js'
import { resolveSubdiagramPortBindings } from './hierarchy.js'
import { RAIL_BUSBAR_SYMBOL_ID, railBusbarLinks } from './railBusbar.js'
import { getDefaultSheetId, resolveItemSheetId } from './sheets.js'

/**
 * One port in the canonical electrical connectivity graph. Port keys use the
 * existing public `entityId:portId` convention so callers can map results back
 * to wires and devices without a second lookup table.
 */
export interface ConnectivityPort {
  key: string
  entityKind: 'device' | 'power_bus'
  entityId: string
  tag: string
  portId: string
  electricalType: ElectricalType
  sheetId: string
}

export type ConnectivityEdgeKind = 'wire' | 'bridge' | 'terminal_unit' | 'hierarchy'

export interface ConnectivityEdge {
  /** Stable per-document id; also usable as a visited-edge key in traversals. */
  id: string
  kind: ConnectivityEdgeKind
  from: string
  to: string
  /** False when an endpoint is unknown. Invalid edges never merge components. */
  valid: boolean
  /** Set for kind === 'wire'. */
  wireId?: string
  /** Set for kind === 'bridge'; all bridges are within this device. */
  deviceId?: string
  /** Set for kind === 'terminal_unit'; the terminal number shared by both sides. */
  unitNumber?: string
  /** Set for kind === 'hierarchy'. */
  childSheetId?: string
  /** Bridge label or hierarchy context, when available. */
  label?: string
}

export interface ConnectivityComponent {
  /** Canonical component id (the lexicographically smallest port key). */
  id: string
  /** Sorted port keys in this equipotential component. */
  portKeys: string[]
  /** Ids of valid edges whose two endpoints are in this component. */
  edgeIds: string[]
}

export interface ConnectivityGraph {
  /** Every declared device/bus port, including isolated ports. */
  ports: Record<string, ConnectivityPort>
  /** All wire, bridge and hierarchy edges in deterministic document order. */
  edges: ConnectivityEdge[]
  invalidEdges: ConnectivityEdge[]
  components: ConnectivityComponent[]
  portToComponentId: Record<string, string>
  /** Valid wires keyed by wire id. */
  wireById: Map<string, Wire>
  /** Valid incident edges keyed by port key. */
  edgesByPort: Map<string, ConnectivityEdge[]>
  /** Valid incident edges keyed by entity id (one entry per edge, even if self-looping). */
  edgesByEntity: Map<string, ConnectivityEdge[]>
}

function portKey(entityId: string, portId: string): string {
  return `${entityId}:${portId}`
}

class UnionFind {
  private readonly parent = new Map<string, string>()

  add(key: string): void {
    if (!this.parent.has(key)) this.parent.set(key, key)
  }

  find(key: string): string {
    let root = key
    while (this.parent.get(root) !== root) {
      const next = this.parent.get(root)
      if (next === undefined) break
      root = next
    }
    let node = key
    while (this.parent.get(node) !== root) {
      const next = this.parent.get(node)
      if (next === undefined) break
      this.parent.set(node, root)
      node = next
    }
    return root
  }

  union(a: string, b: string): void {
    const rootA = this.find(a)
    const rootB = this.find(b)
    if (rootA === rootB) return
    if (rootA.localeCompare(rootB) <= 0) this.parent.set(rootB, rootA)
    else this.parent.set(rootA, rootB)
  }
}

function pushEdge(map: Map<string, ConnectivityEdge[]>, key: string, edge: ConnectivityEdge): void {
  const list = map.get(key)
  if (list) list.push(edge)
  else map.set(key, [edge])
}

/**
 * Mirrors the terminal-plugin unit grouping: explicit pinNumber, then the
 * `1L`/`1R` port-id/label suffix, then declaration order. A terminal unit is
 * one conductive piece, so its internal and external ports are equipotential.
 */
function terminalUnitNumber(port: DevicePort, fallbackIndex: number): string {
  if (port.pinNumber && port.pinNumber.trim()) return port.pinNumber.trim()
  const idMatch = port.id.match(/^(.+?)[LR]\d*$/i)
  if (idMatch) return idMatch[1]
  const labelMatch = port.label.match(/^(.+?)[LR]\d*$/i)
  if (labelMatch) return labelMatch[1]
  return String(fallbackIndex)
}

/**
 * Build the single equipotential connectivity model for a document.
 *
 * Electrical connectivity is defined ONLY by:
 *  - valid wires (both endpoints exist),
 *  - a terminal block unit's internal/external ports (same terminal number),
 *  - same-device terminal bridges / shorting bars (both endpoints exist),
 *  - the continuous L and N rails of a vertical L/N busbar (its ac_phase /
 *    ac_neutral ports share one conductor per rail),
 *  - resolved parent/child sheet port bindings (both endpoints exist).
 *
 * `Wire.netId` and `doc.nets` are preferred naming metadata, never edges.
 * `Wire.netId` is not unioned here: two wires may share a display netId while
 * being physically disconnected, and one physical net may carry conflicting
 * display ids. Consumers should use `portToComponentId` for identity and treat
 * declared net ids as hints (see `findNetIdConflicts` in netlist).
 */
export function buildConnectivityGraph(doc: ElecanvsDocument): ConnectivityGraph {
  const defaultSheetId = getDefaultSheetId(doc)
  const ports: Record<string, ConnectivityPort> = {}
  const portOrder: string[] = []
  const uf = new UnionFind()

  const addPort = (port: ConnectivityPort): void => {
    if (Object.prototype.hasOwnProperty.call(ports, port.key)) return
    ports[port.key] = port
    portOrder.push(port.key)
    uf.add(port.key)
  }

  for (const device of doc.devices) {
    const sheetId = resolveItemSheetId(device.sheetId, defaultSheetId)
    for (const port of device.ports) {
      addPort({
        key: portKey(device.id, port.id),
        entityKind: 'device',
        entityId: device.id,
        tag: device.tag,
        portId: port.id,
        electricalType: port.electricalType,
        sheetId,
      })
    }
  }

  for (const bus of doc.powerBuses ?? []) {
    const sheetId = resolveItemSheetId(bus.sheetId, defaultSheetId)
    for (const port of bus.ports ?? []) {
      addPort({
        key: portKey(bus.id, port.id),
        entityKind: 'power_bus',
        entityId: bus.id,
        tag: bus.tag,
        portId: port.id,
        electricalType: port.electricalType,
        sheetId,
      })
    }
  }

  const edges: ConnectivityEdge[] = []
  const invalidEdges: ConnectivityEdge[] = []

  const addEdge = (edge: ConnectivityEdge): void => {
    edges.push(edge)
    if (edge.valid) uf.union(edge.from, edge.to)
    else invalidEdges.push(edge)
  }

  for (const wire of doc.wires) {
    const from = portKey(wire.source.deviceId, wire.source.portId)
    const to = portKey(wire.target.deviceId, wire.target.portId)
    const valid = Boolean(ports[from] && ports[to])
    addEdge({
      id: `wire:${wire.id}`,
      kind: 'wire',
      from,
      to,
      valid,
      wireId: wire.id,
    })
  }

  for (const device of doc.devices) {
    if (device.symbolId !== 'terminal_block' && device.symbolId !== 'terminal_strip') continue
    const units = new Map<string, string[]>()
    let fallbackIndex = 1
    for (const port of device.ports) {
      const number = terminalUnitNumber(port, fallbackIndex++)
      const key = portKey(device.id, port.id)
      if (!ports[key]) continue
      const list = units.get(number)
      if (list) list.push(key)
      else units.set(number, [key])
    }
    for (const [number, keys] of units) {
      if (keys.length < 2) continue
      for (let index = 1; index < keys.length; index++) {
        addEdge({
          id: `terminal-unit:${device.id}:${number}:${index}`,
          kind: 'terminal_unit',
          from: keys[0],
          to: keys[index],
          valid: true,
          deviceId: device.id,
          unitNumber: number,
          label: '端子同片',
        })
      }
    }
  }

  for (const device of doc.devices) {
    for (let index = 0; index < (device.bridges ?? []).length; index++) {
      const bridge = device.bridges![index]
      const from = portKey(device.id, bridge.fromPortId)
      const to = portKey(device.id, bridge.toPortId)
      addEdge({
        id: `bridge:${device.id}:${index}`,
        kind: 'bridge',
        from,
        to,
        valid: Boolean(ports[from] && ports[to]),
        deviceId: device.id,
        ...(bridge.label ? { label: bridge.label } : {}),
      })
    }
  }

  for (const device of doc.devices) {
    if (device.symbolId !== RAIL_BUSBAR_SYMBOL_ID) continue
    const links = railBusbarLinks(device)
    for (let index = 0; index < links.length; index++) {
      const link = links[index]
      const from = portKey(device.id, link.fromPortId)
      const to = portKey(device.id, link.toPortId)
      addEdge({
        id: `rail-busbar:${device.id}:${link.rail}:${index}`,
        kind: 'bridge',
        from,
        to,
        valid: Boolean(ports[from] && ports[to]),
        deviceId: device.id,
        label: link.rail === 'phase' ? 'L 母线' : 'N 母线',
      })
    }
  }

  const { bindings } = resolveSubdiagramPortBindings(doc)
  for (let index = 0; index < bindings.length; index++) {
    const binding = bindings[index]
    const from = portKey(binding.parentDeviceId, binding.parentPortId)
    const to = portKey(binding.interfaceDeviceId, binding.interfacePortId)
    addEdge({
      id: `hierarchy:${index}:${from}<->${to}`,
      kind: 'hierarchy',
      from,
      to,
      valid: Boolean(ports[from] && ports[to]),
      ...(binding.childSheetId ? { childSheetId: binding.childSheetId } : {}),
      label: '跨层级',
    })
  }

  const componentPorts = new Map<string, string[]>()
  for (const key of portOrder) {
    const root = uf.find(key)
    const list = componentPorts.get(root)
    if (list) list.push(key)
    else componentPorts.set(root, [key])
  }

  const componentEdges = new Map<string, string[]>()
  for (const edge of edges) {
    if (!edge.valid) continue
    const root = uf.find(edge.from)
    const list = componentEdges.get(root)
    if (list) list.push(edge.id)
    else componentEdges.set(root, [edge.id])
  }

  const components: ConnectivityComponent[] = []
  const portToComponentId: Record<string, string> = {}
  for (const root of Array.from(componentPorts.keys()).sort((a, b) => a.localeCompare(b))) {
    const portKeys = componentPorts.get(root)!.sort((a, b) => a.localeCompare(b))
    const component: ConnectivityComponent = {
      id: root,
      portKeys,
      edgeIds: componentEdges.get(root) ?? [],
    }
    components.push(component)
    for (const key of portKeys) portToComponentId[key] = root
  }

  const wireById = new Map<string, Wire>()
  const declaredWireById = new Map(doc.wires.map((wire) => [wire.id, wire]))
  const edgesByPort = new Map<string, ConnectivityEdge[]>()
  const edgesByEntity = new Map<string, ConnectivityEdge[]>()

  for (const edge of edges) {
    if (!edge.valid) continue
    const fromPort = ports[edge.from]
    const toPort = ports[edge.to]
    pushEdge(edgesByPort, edge.from, edge)
    if (edge.to !== edge.from) pushEdge(edgesByPort, edge.to, edge)
    pushEdge(edgesByEntity, fromPort.entityId, edge)
    if (toPort.entityId !== fromPort.entityId) pushEdge(edgesByEntity, toPort.entityId, edge)
    if (edge.kind === 'wire' && edge.wireId) {
      const wire = declaredWireById.get(edge.wireId)
      if (wire) wireById.set(wire.id, wire)
    }
  }

  return {
    ports,
    edges,
    invalidEdges,
    components,
    portToComponentId,
    wireById,
    edgesByPort,
    edgesByEntity,
  }
}

/** The other port key of an edge, or undefined when `key` is not an endpoint. */
export function otherPortOfEdge(edge: ConnectivityEdge, key: string): string | undefined {
  if (edge.from === key) return edge.to
  if (edge.to === key) return edge.from
  return undefined
}

/** True when the port has at least one valid wire, terminal-unit, bridge or hierarchy edge. */
export function isPortConnected(graph: ConnectivityGraph, key: string): boolean {
  return (graph.edgesByPort.get(key)?.length ?? 0) > 0
}

/** True when two ports are in the same equipotential component. */
export function arePortsEquipotential(graph: ConnectivityGraph, a: string, b: string): boolean {
  const ca = graph.portToComponentId[a]
  return ca !== undefined && ca === graph.portToComponentId[b]
}
