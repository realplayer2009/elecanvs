import type { DocumentSummary, ElecanvsDocument, TraceHop, TraceResult, Wire } from './types.js'
import {
  findDiagramEntity,
  listDiagramEntities,
  resolveWireEndpoint,
  type DiagramEntity,
} from './entities.js'
import {
  buildConnectivityGraph,
  isPortConnected,
  otherPortOfEdge,
  type ConnectivityGraph,
} from './connectivity.js'
import { buildNetlist } from './netlist.js'
import { getDefaultSheetId, resolveItemSheetId } from './sheets.js'

export interface PortConnectionTarget {
  edgeId: string
  kind: 'wire' | 'terminal_unit' | 'bridge' | 'hierarchy'
  wireId?: string
  wireLabel?: string
  signalType?: string
  gauge?: string
  color?: string
  bridgeLabel?: string
  targetEntityId?: string
  targetKind?: DiagramEntity['kind']
  targetTag: string
  targetName: string
  targetPortId: string
  targetPortLabel?: string
  targetSheetId?: string
}

export interface PortConnectionEntry {
  portId: string
  portLabel: string
  electricalType: string
  connections: PortConnectionTarget[]
}

export interface EntityPortConnections {
  entityId: string
  entityKind: DiagramEntity['kind']
  tag: string
  name: string
  ports: PortConnectionEntry[]
}

/**
 * Return structured per-port connections for a device or power bus, resolving
 * wire, terminal-unit, bridge and hierarchy edges into clickable next hops.
 */
export function getEntityPortConnections(
  doc: ElecanvsDocument,
  idOrTag: string,
  graph: ConnectivityGraph = buildConnectivityGraph(doc),
): EntityPortConnections | null {
  const entity = findDiagramEntity(doc, idOrTag)
  if (!entity) return null
  const defaultSheetId = getDefaultSheetId(doc)
  const ports: PortConnectionEntry[] = entity.ports.map((port) => {
    const key = `${entity.id}:${port.id}`
    const edges = graph.edgesByPort.get(key) ?? []
    const connections: PortConnectionTarget[] = edges.map((edge) => {
      const otherKey = otherPortOfEdge(edge, key)
      const otherPort = otherKey ? graph.ports[otherKey] : undefined
      if (edge.kind === 'terminal_unit' || edge.kind === 'bridge' || edge.kind === 'hierarchy') {
        const targetEntity = otherPort?.entityId
          ? findDiagramEntity(doc, otherPort.entityId)
          : undefined
        const targetPortLabel = targetEntity?.ports.find((p) => p.id === otherPort?.portId)?.label
        return {
          edgeId: edge.id,
          kind: edge.kind,
          ...(edge.kind === 'bridge' && edge.label ? { bridgeLabel: edge.label } : {}),
          ...(targetEntity
            ? {
                targetEntityId: targetEntity.id,
                targetKind: targetEntity.kind,
                targetSheetId: resolveItemSheetId(targetEntity.source.sheetId, defaultSheetId),
              }
            : otherPort?.entityId
              ? {
                  targetEntityId: otherPort.entityId,
                  ...(otherPort.sheetId ? { targetSheetId: otherPort.sheetId } : {}),
                }
              : {}),
          targetTag: otherPort?.tag ?? targetEntity?.tag ?? '?',
          targetName: targetEntity?.name ?? '',
          targetPortId: otherPort?.portId ?? '?',
          ...(targetPortLabel ? { targetPortLabel } : {}),
        }
      }
      const wire = edge.wireId ? graph.wireById.get(edge.wireId) : undefined
      if (!wire) {
        return {
          edgeId: edge.id,
          kind: 'wire',
          targetTag: '?',
          targetName: '',
          targetPortId: '?',
        }
      }
      const other =
        wire.source.deviceId === entity.id && wire.source.portId === port.id
          ? wire.target
          : wire.source
      const resolvedOther = resolveWireEndpoint(doc, other)
      const targetEntity = resolvedOther
        ? findDiagramEntity(doc, resolvedOther.id)
        : findDiagramEntity(doc, other.deviceId)
      return {
        edgeId: edge.id,
        kind: 'wire',
        wireId: wire.id,
        ...(wire.label ? { wireLabel: wire.label } : {}),
        signalType: wire.signalType,
        ...(wire.gauge ? { gauge: wire.gauge } : {}),
        ...(wire.color ? { color: wire.color } : {}),
        ...(targetEntity
          ? {
              targetEntityId: targetEntity.id,
              targetKind: targetEntity.kind,
              targetSheetId: resolveItemSheetId(targetEntity.source.sheetId, defaultSheetId),
            }
          : { targetEntityId: other.deviceId }),
        targetTag: resolvedOther?.tag ?? targetEntity?.tag ?? other.deviceId,
        targetName: resolvedOther?.name ?? targetEntity?.name ?? '',
        targetPortId: other.portId,
        ...(resolvedOther?.port.label ? { targetPortLabel: resolvedOther.port.label } : {}),
      }
    })
    return {
      portId: port.id,
      portLabel: port.label,
      electricalType: port.electricalType,
      connections,
    }
  })
  return {
    entityId: entity.id,
    entityKind: entity.kind,
    tag: entity.tag,
    name: entity.name,
    ports,
  }
}

/**
 * Follow unambiguous pass-through hops beyond a direct connection target
 * (for example a 2-port breaker/contact or a single terminal unit pair).
 * Stops on cycles, missing entities, multi-branch hubs, or `maxHops`.
 */
export function tracePortNextHops(
  doc: ElecanvsDocument,
  startEntityId: string,
  startPortId: string,
  incomingEdgeId?: string,
  options: {
    maxHops?: number
    graph?: ConnectivityGraph
    excludeEntityIds?: readonly string[]
  } = {},
): PortConnectionTarget[] {
  const maxHops = Math.max(0, options.maxHops ?? 2)
  if (maxHops === 0) return []
  const graph = options.graph ?? buildConnectivityGraph(doc)
  const visited = new Set<string>(options.excludeEntityIds ?? [])
  const hops: PortConnectionTarget[] = []
  let currentEntityId = startEntityId
  let currentPortId = startPortId
  let currentIncomingEdgeId = incomingEdgeId

  while (hops.length < maxHops) {
    if (visited.has(currentEntityId)) break
    const entity = findDiagramEntity(doc, currentEntityId)
    if (!entity) break
    visited.add(currentEntityId)

    // Candidate internal exit:
    // 1) A single non-wire internal link (terminal_unit / bridge) on the entry port, or
    // 2) The opposite port of a classic 2-port pass-through component.
    const entryKey = `${entity.id}:${currentPortId}`
    const internalEdges = (graph.edgesByPort.get(entryKey) ?? []).filter(
      (edge) =>
        edge.id !== currentIncomingEdgeId &&
        (edge.kind === 'terminal_unit' || edge.kind === 'bridge'),
    )
    let exitPortId: string | undefined
    let exitSkipEdgeId: string | undefined
    if (internalEdges.length === 1) {
      const otherKey = otherPortOfEdge(internalEdges[0], entryKey)
      const otherPort = otherKey ? graph.ports[otherKey] : undefined
      if (otherPort && otherPort.entityId === entity.id) {
        exitPortId = otherPort.portId
        exitSkipEdgeId = internalEdges[0].id
      }
    } else if (entity.ports.length === 2) {
      exitPortId = entity.ports.find((p) => p.id !== currentPortId)?.id
    }
    if (!exitPortId) break

    const exitConns = getEntityPortConnections(doc, entity.id, graph)?.ports.find(
      (p) => p.portId === exitPortId,
    )?.connections
    const outgoing = (exitConns ?? []).filter(
      (conn) =>
        conn.edgeId !== exitSkipEdgeId &&
        conn.edgeId !== currentIncomingEdgeId &&
        conn.targetEntityId !== undefined &&
        !visited.has(conn.targetEntityId),
    )
    if (outgoing.length !== 1) break
    const next = outgoing[0]
    hops.push(next)
    if (!next.targetEntityId) break
    currentEntityId = next.targetEntityId
    currentPortId = next.targetPortId
    currentIncomingEdgeId = next.edgeId
  }

  return hops
}

export function buildPortConnectionMap(
  doc: ElecanvsDocument,
  graph: ConnectivityGraph = buildConnectivityGraph(doc),
): Map<string, Wire[]> {
  const map = new Map<string, Wire[]>()
  for (const [key, edges] of graph.edgesByPort) {
    const wires: Wire[] = []
    for (const edge of edges) {
      if (edge.kind !== 'wire' || !edge.wireId) continue
      const wire = graph.wireById.get(edge.wireId)
      if (wire) wires.push(wire)
    }
    if (wires.length > 0) map.set(key, wires)
  }
  return map
}

export function summarizeDocument(doc: ElecanvsDocument): DocumentSummary {
  const graph = buildConnectivityGraph(doc)
  return {
    id: doc.id,
    title: doc.title,
    domain: doc.domain,
    standard: doc.standard,
    deviceCount: doc.devices.length,
    wireCount: doc.wires.length,
    netCount: doc.nets.length,
    harnessCount: doc.harnesses.length,
    groupCount: doc.groups?.length ?? 0,
    referenceCount: doc.references?.length ?? 0,
    powerBusCount: doc.powerBuses?.length ?? 0,
    powerBuses: (doc.powerBuses ?? []).map((bus) => ({
      id: bus.id,
      tag: bus.tag,
      name: bus.name,
      signalType: bus.signalType,
      voltage: bus.voltage,
      portCount: bus.ports?.length ?? 0,
      connectedPortCount: (bus.ports ?? []).filter((port) =>
        isPortConnected(graph, `${bus.id}:${port.id}`),
      ).length,
    })),
    devices: doc.devices.map((d) => {
      const connectedPortCount = d.ports.filter((p) =>
        isPortConnected(graph, `${d.id}:${p.id}`),
      ).length
      return {
        id: d.id,
        tag: d.tag,
        name: d.name,
        symbolId: d.symbolId,
        location: d.location,
        portCount: d.ports.length,
        connectedPortCount,
      }
    }),
    nets: doc.nets.map((n) => ({
      id: n.id,
      name: n.name,
      signalType: n.signalType,
      voltage: n.voltage,
    })),
    wireSample: doc.wires.slice(0, 30).map((w) => {
      const src = resolveWireEndpoint(doc, w.source)
      const dst = resolveWireEndpoint(doc, w.target)
      return {
        id: w.id,
        label: w.label,
        from: `${src?.tag ?? w.source.deviceId}.${w.source.portId}`,
        to: `${dst?.tag ?? w.target.deviceId}.${w.target.portId}`,
        signalType: w.signalType,
        gauge: w.gauge,
      }
    }),
  }
}

export function explainDevice(doc: ElecanvsDocument, idOrTag: string): string {
  const entity = findDiagramEntity(doc, idOrTag)
  if (!entity) return `未找到设备或母线: ${idOrTag}`
  const graph = buildConnectivityGraph(doc)
  const lines: string[] = []
  if (entity.kind === 'powerBus' && 'conductors' in entity.source) {
    lines.push(`母线 ${entity.tag}（${entity.name}）`)
    lines.push(
      `导体: ${entity.source.conductors.join(', ')}${entity.source.voltage ? ` | 电压: ${entity.source.voltage}` : ''}`,
    )
  } else if ('symbolId' in entity.source) {
    lines.push(`设备 ${entity.tag}（${entity.name}）`)
    lines.push(
      `符号: ${entity.source.symbolId}${entity.source.spec ? ` | 规格: ${entity.source.spec}` : ''}${entity.source.location ? ` | 位置: ${entity.source.location}` : ''}`,
    )
  } else {
    lines.push(`设备 ${entity.tag}（${entity.name}）`)
  }
  lines.push('引脚连接:')

  const portConnections = getEntityPortConnections(doc, entity.id, graph)
  for (const port of portConnections?.ports ?? []) {
    if (port.connections.length === 0) {
      lines.push(`  - ${port.portId} (${port.portLabel}, ${port.electricalType}): [未连接]`)
      continue
    }
    const targets = port.connections.map((conn) => {
      if (conn.kind === 'terminal_unit') {
        return `端子同片 ↔ ${conn.targetTag}.${conn.targetPortId}`
      }
      if (conn.kind === 'bridge') {
        return `短接[${conn.bridgeLabel ?? '短接'}] ↔ ${conn.targetTag}.${conn.targetPortId}`
      }
      if (conn.kind === 'hierarchy') {
        return `跨页 → ${conn.targetTag}.${conn.targetPortId}`
      }
      if (!conn.wireId) return `线[${conn.edgeId}] → ?`
      return `线[${conn.wireLabel || conn.wireId}] → ${conn.targetTag}.${conn.targetPortId}${conn.gauge ? ` (${conn.gauge})` : ''}`
    })
    lines.push(
      `  - ${port.portId} (${port.portLabel}, ${port.electricalType}): ${targets.join(' ; ')}`,
    )
  }
  return lines.join('\n')
}

function makeTraceHop(
  entity: DiagramEntity,
  portId: string,
  wire?: Wire,
  overrideWireLabel?: string,
): TraceHop {
  const hop: TraceHop = {
    kind: entity.kind,
    id: entity.id,
    tag: entity.tag,
    portId,
    deviceId: entity.id,
    deviceTag: entity.tag,
  }
  if (wire) {
    hop.wireId = wire.id
    hop.wireLabel = wire.label
  } else if (overrideWireLabel) {
    hop.wireLabel = overrideWireLabel
  }
  return hop
}

interface CrossLevelEdge {
  key: string
  fromId: string
  fromPortId: string
  toId: string
  toPortId: string
  label: string
}

function buildCrossLevelAdjacency(graph: ConnectivityGraph): {
  edgesByPort: Map<string, CrossLevelEdge[]>
  edgesByEntity: Map<string, CrossLevelEdge[]>
  boundParentIds: Set<string>
} {
  const edgesByPort = new Map<string, CrossLevelEdge[]>()
  const edgesByEntity = new Map<string, CrossLevelEdge[]>()
  const boundParentIds = new Set<string>()

  const push = (map: Map<string, CrossLevelEdge[]>, key: string, edge: CrossLevelEdge) => {
    const list = map.get(key)
    if (list) list.push(edge)
    else map.set(key, [edge])
  }

  for (const edge of graph.edges) {
    if (!edge.valid || edge.kind !== 'hierarchy') continue
    const parent = graph.ports[edge.from]
    const iface = graph.ports[edge.to]
    if (!parent || !iface) continue
    const key = `bind_${edge.id}`
    const label = `跨层级:${edge.childSheetId ?? ''}.${parent.portId}`
    boundParentIds.add(parent.entityId)

    const down: CrossLevelEdge = {
      key,
      fromId: parent.entityId,
      fromPortId: parent.portId,
      toId: iface.entityId,
      toPortId: iface.portId,
      label,
    }
    const up: CrossLevelEdge = {
      key,
      fromId: iface.entityId,
      fromPortId: iface.portId,
      toId: parent.entityId,
      toPortId: parent.portId,
      label,
    }

    push(edgesByPort, `${down.fromId}:${down.fromPortId}`, down)
    push(edgesByPort, `${up.fromId}:${up.fromPortId}`, up)
    push(edgesByEntity, down.fromId, down)
    push(edgesByEntity, up.fromId, up)
  }

  return { edgesByPort, edgesByEntity, boundParentIds }
}

function isTraversalBoundary(entity: DiagramEntity): boolean {
  return (
    entity.kind === 'powerBus' ||
    (entity.kind === 'device' &&
      'symbolId' in entity.source &&
      (entity.source.symbolId === 'dc_bus_pos' ||
        entity.source.symbolId === 'dc_bus_neg' ||
        entity.source.symbolId === 'power_bus' ||
        entity.source.symbolId === 'bus_ln_vertical' ||
        entity.source.symbolId === 'ground_symbol'))
  )
}

/**
 * Trace an electrical loop starting from a device or power bus (or a specific port).
 * Walks across wires and through devices, while recording every visited
 * device, power bus, wire and net. Power buses are traversal boundaries unless
 * the trace starts from the bus itself.
 */
export function traceConnectedComponent(
  doc: ElecanvsDocument,
  startIdOrTag: string,
  startPortId?: string,
  maxHops = 64,
): TraceResult {
  const entityMap = new Map(listDiagramEntities(doc).map((entity) => [entity.id, entity]))
  const startEntity = findDiagramEntity(doc, startIdOrTag)
  if (!startEntity) {
    return {
      startKind: 'unknown',
      startId: startIdOrTag,
      startTag: startIdOrTag,
      startDeviceId: startIdOrTag,
      startPortId,
      deviceIds: [],
      powerBusIds: [],
      endpointIds: [],
      wireIds: [],
      netIds: [],
      hops: [],
      summary: `未找到起始设备或母线 ${startIdOrTag}`,
    }
  }

  const visitedEndpoints = new Set<string>()
  const visitedDevices = new Set<string>()
  const visitedPowerBuses = new Set<string>()
  const visit = (entity: DiagramEntity) => {
    visitedEndpoints.add(entity.id)
    if (entity.kind === 'device') visitedDevices.add(entity.id)
    else visitedPowerBuses.add(entity.id)
  }
  visit(startEntity)

  const visitedWires = new Set<string>()
  const visitedBindings = new Set<string>()
  const visitedBridges = new Set<string>()
  const visitedExpandedEntities = new Set<string>()
  const visitedPortStates = new Set<string>()
  const visitedNets = new Set<string>()
  const hops: TraceHop[] = []
  const queue: Array<{ id: string; portId?: string; restrictToPort: boolean; depth: number }> = [
    { id: startEntity.id, portId: startPortId, restrictToPort: Boolean(startPortId), depth: 0 },
  ]
  if (startPortId) {
    visitedPortStates.add(`${startEntity.id}:${startPortId}`)
  } else {
    visitedExpandedEntities.add(startEntity.id)
  }

  const graph = buildConnectivityGraph(doc)
  const netlist = buildNetlist(doc)
  const wiresByEntity = new Map<string, Wire[]>()
  for (const edge of graph.edges) {
    if (!edge.valid || edge.kind !== 'wire' || !edge.wireId) continue
    const wire = graph.wireById.get(edge.wireId)
    const sourceEntity = graph.ports[edge.from]
    const targetEntity = graph.ports[edge.to]
    if (!wire || !sourceEntity || !targetEntity) continue
    const sourceWires = wiresByEntity.get(sourceEntity.entityId)
    if (sourceWires) sourceWires.push(wire)
    else wiresByEntity.set(sourceEntity.entityId, [wire])
    const targetWires = wiresByEntity.get(targetEntity.entityId)
    if (targetWires) targetWires.push(wire)
    else wiresByEntity.set(targetEntity.entityId, [wire])
  }

  const { edgesByPort, edgesByEntity, boundParentIds } = buildCrossLevelAdjacency(graph)

  const enqueueNext = (entity: DiagramEntity, portId: string, depth: number) => {
    if (isTraversalBoundary(entity)) return
    if (boundParentIds.has(entity.id)) {
      // Bound parent blocks propagate port-by-port through their subdiagram interface
      // instead of short-circuiting across unrelated block ports.
      const portStateKey = `${entity.id}:${portId}`
      if (!visitedPortStates.has(portStateKey)) {
        visitedPortStates.add(portStateKey)
        queue.push({ id: entity.id, portId, restrictToPort: true, depth })
      }
      return
    }
    if (!visitedExpandedEntities.has(entity.id)) {
      visitedExpandedEntities.add(entity.id)
      queue.push({ id: entity.id, restrictToPort: false, depth })
    }
  }

  hops.push(makeTraceHop(startEntity, startPortId ?? '*'))

  while (queue.length > 0 && hops.length < maxHops) {
    const curr = queue.shift()!
    const incident = wiresByEntity.get(curr.id) ?? []
    for (const wire of incident) {
      if (curr.restrictToPort && curr.portId) {
        const matchesPort =
          (wire.source.deviceId === curr.id && wire.source.portId === curr.portId) ||
          (wire.target.deviceId === curr.id && wire.target.portId === curr.portId)
        if (!matchesPort) continue
      }
      if (visitedWires.has(wire.id)) continue
      visitedWires.add(wire.id)
      const canonicalNetId = netlist.wireToNetId[wire.id]
      if (canonicalNetId) visitedNets.add(canonicalNetId)

      const other = wire.source.deviceId === curr.id ? wire.target : wire.source
      const otherEntity = entityMap.get(other.deviceId)
      if (!otherEntity) continue
      hops.push(makeTraceHop(otherEntity, other.portId, wire))

      visit(otherEntity)
      enqueueNext(otherEntity, other.portId, curr.depth + 1)
    }

    // When tracing from a specific port, a terminal unit (same terminal number,
    // internal/external sides) or a bridge/shorting bar is the only way to
    // reach another port of the same device. Unrestricted entity expansion
    // already reaches every incident wire, so these hops are omitted there to
    // keep hop lists concise.
    if (curr.restrictToPort && curr.portId) {
      const portEdges = graph.edgesByPort.get(`${curr.id}:${curr.portId}`) ?? []
      for (const connection of portEdges) {
        if (
          (connection.kind !== 'bridge' && connection.kind !== 'terminal_unit') ||
          visitedBridges.has(connection.id)
        ) {
          continue
        }
        visitedBridges.add(connection.id)
        const otherKey = otherPortOfEdge(connection, `${curr.id}:${curr.portId}`)
        const otherPort = otherKey ? graph.ports[otherKey] : undefined
        const otherEntity = otherPort ? entityMap.get(otherPort.entityId) : undefined
        if (!otherPort || !otherEntity) continue
        const hopLabel =
          connection.kind === 'terminal_unit' ? '端子同片' : (connection.label ?? '短接')
        hops.push(makeTraceHop(otherEntity, otherPort.portId, undefined, hopLabel))
        const stateKey = `${otherEntity.id}:${otherPort.portId}`
        if (!visitedPortStates.has(stateKey)) {
          visitedPortStates.add(stateKey)
          queue.push({
            id: otherEntity.id,
            portId: otherPort.portId,
            restrictToPort: true,
            depth: curr.depth + 1,
          })
        }
      }
    }

    // Follow zero-length cross-level subdiagram interface jumps
    const crossEdges =
      curr.restrictToPort && curr.portId
        ? (edgesByPort.get(`${curr.id}:${curr.portId}`) ?? [])
        : (edgesByEntity.get(curr.id) ?? [])
    for (const edge of crossEdges) {
      if (visitedBindings.has(edge.key)) continue
      visitedBindings.add(edge.key)
      const otherEntity = entityMap.get(edge.toId)
      if (!otherEntity) continue
      hops.push(makeTraceHop(otherEntity, edge.toPortId, undefined, edge.label))

      visit(otherEntity)
      enqueueNext(otherEntity, edge.toPortId, curr.depth + 1)
    }
  }

  const tags = Array.from(visitedEndpoints).map((id) => entityMap.get(id)?.tag ?? id)
  return {
    startKind: startEntity.kind,
    startId: startEntity.id,
    startTag: startEntity.tag,
    startDeviceId: startEntity.id,
    startPortId,
    deviceIds: Array.from(visitedDevices),
    powerBusIds: Array.from(visitedPowerBuses),
    endpointIds: Array.from(visitedEndpoints),
    wireIds: Array.from(visitedWires),
    netIds: Array.from(visitedNets),
    hops,
    summary: `从 ${startEntity.tag}${startPortId ? `.${startPortId}` : ''} 出发，追踪到 ${visitedDevices.size} 个设备、${visitedPowerBuses.size} 根母线（${tags.join(' → ')}）、${visitedWires.size} 根导线、${visitedNets.size} 个网络。`,
  }
}

export function tracePath(
  doc: ElecanvsDocument,
  fromIdOrTag: string,
  toIdOrTag: string,
): TraceResult | null {
  const entityMap = new Map(listDiagramEntities(doc).map((entity) => [entity.id, entity]))
  const start = findDiagramEntity(doc, fromIdOrTag)
  const end = findDiagramEntity(doc, toIdOrTag)
  if (!start || !end) return null

  const graph = buildConnectivityGraph(doc)
  const netlist = buildNetlist(doc)
  type TraceAdjacency = { nextId: string; wire?: Wire; wireLabel?: string; nextPort: string }
  const adjByEntity = new Map<string, TraceAdjacency[]>()
  const adjByPort = new Map<string, TraceAdjacency[]>()
  const pushAdj = (map: Map<string, TraceAdjacency[]>, key: string, edge: TraceAdjacency) => {
    const list = map.get(key)
    if (list) list.push(edge)
    else map.set(key, [edge])
  }

  const boundParentIds = new Set<string>()
  for (const edge of graph.edges) {
    if (!edge.valid) continue
    const fromPort = graph.ports[edge.from]
    const toPort = graph.ports[edge.to]
    if (!fromPort || !toPort) continue
    if (!entityMap.has(fromPort.entityId) || !entityMap.has(toPort.entityId)) continue

    if (edge.kind === 'wire') {
      const wire = edge.wireId ? graph.wireById.get(edge.wireId) : undefined
      if (!wire) continue
      const fwd: TraceAdjacency = { nextId: toPort.entityId, wire, nextPort: toPort.portId }
      const rev: TraceAdjacency = { nextId: fromPort.entityId, wire, nextPort: fromPort.portId }
      pushAdj(adjByEntity, fromPort.entityId, fwd)
      pushAdj(adjByEntity, toPort.entityId, rev)
      pushAdj(adjByPort, edge.from, fwd)
      pushAdj(adjByPort, edge.to, rev)
    } else if (edge.kind === 'hierarchy') {
      boundParentIds.add(fromPort.entityId)
      const label = `跨层级:${edge.childSheetId ?? ''}.${fromPort.portId}`
      const down: TraceAdjacency = {
        nextId: toPort.entityId,
        wireLabel: label,
        nextPort: toPort.portId,
      }
      const up: TraceAdjacency = {
        nextId: fromPort.entityId,
        wireLabel: label,
        nextPort: fromPort.portId,
      }
      pushAdj(adjByEntity, fromPort.entityId, down)
      pushAdj(adjByEntity, toPort.entityId, up)
      pushAdj(adjByPort, edge.from, down)
      pushAdj(adjByPort, edge.to, up)
    }
  }

  // Bound parent blocks are traversed port-by-port so paths enter the subdiagram
  // instead of short-circuiting across unrelated ports on the black-box block.
  interface SearchState {
    key: string
    entityId: string
    portId?: string
    restrictToPort: boolean
  }

  const startState: SearchState = {
    key: `${start.id}:*`,
    entityId: start.id,
    restrictToPort: false,
  }
  const visited = new Set<string>([startState.key])
  const parent = new Map<
    string,
    { prevKey: string; entityId: string; wire?: Wire; wireLabel?: string; nextPort: string }
  >()
  const queue: SearchState[] = [startState]
  let foundKey: string | undefined

  while (queue.length > 0) {
    const curr = queue.shift()!
    if (curr.entityId === end.id) {
      foundKey = curr.key
      break
    }
    const edges =
      curr.restrictToPort && curr.portId
        ? (adjByPort.get(`${curr.entityId}:${curr.portId}`) ?? [])
        : (adjByEntity.get(curr.entityId) ?? [])
    for (const edge of edges) {
      const restrictNext = boundParentIds.has(edge.nextId) && edge.nextId !== end.id
      const nextKey = restrictNext ? `${edge.nextId}:${edge.nextPort}` : `${edge.nextId}:*`
      if (visited.has(nextKey)) continue
      visited.add(nextKey)
      parent.set(nextKey, {
        prevKey: curr.key,
        entityId: edge.nextId,
        wire: edge.wire,
        wireLabel: edge.wireLabel,
        nextPort: edge.nextPort,
      })
      queue.push({
        key: nextKey,
        entityId: edge.nextId,
        portId: restrictNext ? edge.nextPort : undefined,
        restrictToPort: restrictNext,
      })
    }
  }

  if (!foundKey) return null
  const endpointIds: string[] = []
  const wireIds: string[] = []
  const netIds = new Set<string>()
  const hops: TraceHop[] = []

  let cursor = foundKey
  while (cursor !== startState.key) {
    const step = parent.get(cursor)!
    const entity = entityMap.get(step.entityId)!
    endpointIds.unshift(step.entityId)
    if (step.wire) {
      wireIds.unshift(step.wire.id)
      const canonicalNetId = netlist.wireToNetId[step.wire.id]
      if (canonicalNetId) netIds.add(canonicalNetId)
    }
    hops.unshift(makeTraceHop(entity, step.nextPort, step.wire, step.wireLabel))
    cursor = step.prevKey
  }
  endpointIds.unshift(start.id)
  hops.unshift(makeTraceHop(start, '*'))

  const deviceIds = endpointIds.filter((id) => entityMap.get(id)?.kind === 'device')
  const powerBusIds = endpointIds.filter((id) => entityMap.get(id)?.kind === 'powerBus')

  return {
    startKind: start.kind,
    startId: start.id,
    startTag: start.tag,
    startDeviceId: start.id,
    deviceIds,
    powerBusIds,
    endpointIds,
    wireIds,
    netIds: Array.from(netIds),
    hops,
    summary: `${start.tag} 到 ${end.tag} 最短路径：${hops.map((hop) => (hop.wireLabel ? `-[${hop.wireLabel}]-> ${hop.tag}` : hop.tag)).join(' ')}`,
  }
}
