import type { DocumentSummary, ElecanvsDocument, TraceHop, TraceResult, Wire } from './types.js'
import {
  findDiagramEntity,
  listDiagramEntities,
  resolveWireEndpoint,
  type DiagramEntity,
} from './entities.js'
import { resolveSubdiagramPortBindings } from './hierarchy.js'

export function buildPortConnectionMap(doc: ElecanvsDocument): Map<string, Wire[]> {
  const map = new Map<string, Wire[]>()
  const push = (key: string, wire: Wire) => {
    const list = map.get(key)
    if (list) list.push(wire)
    else map.set(key, [wire])
  }
  for (const w of doc.wires) {
    push(`${w.source.deviceId}:${w.source.portId}`, w)
    push(`${w.target.deviceId}:${w.target.portId}`, w)
  }
  return map
}

export function summarizeDocument(doc: ElecanvsDocument): DocumentSummary {
  const connMap = buildPortConnectionMap(doc)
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
      connectedPortCount: (bus.ports ?? []).filter(
        (port) => (connMap.get(`${bus.id}:${port.id}`)?.length ?? 0) > 0,
      ).length,
    })),
    devices: doc.devices.map((d) => {
      const connectedPortCount = d.ports.filter(
        (p) => (connMap.get(`${d.id}:${p.id}`)?.length ?? 0) > 0,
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
  const connMap = buildPortConnectionMap(doc)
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

  for (const port of entity.ports) {
    const wires = connMap.get(`${entity.id}:${port.id}`) ?? []
    if (wires.length === 0) {
      lines.push(`  - ${port.id} (${port.label}, ${port.electricalType}): [未连接]`)
      continue
    }
    const targets = wires.map((wire) => {
      const other =
        wire.source.deviceId === entity.id && wire.source.portId === port.id
          ? wire.target
          : wire.source
      const resolvedOther = resolveWireEndpoint(doc, other)
      const otherTag =
        resolvedOther?.tag ?? findDiagramEntity(doc, other.deviceId)?.tag ?? other.deviceId
      return `线[${wire.label || wire.id}] → ${otherTag}.${other.portId}${wire.gauge ? ` (${wire.gauge})` : ''}`
    })
    lines.push(`  - ${port.id} (${port.label}, ${port.electricalType}): ${targets.join(' ; ')}`)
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

function buildCrossLevelAdjacency(doc: ElecanvsDocument): {
  edgesByPort: Map<string, CrossLevelEdge[]>
  edgesByEntity: Map<string, CrossLevelEdge[]>
  boundParentIds: Set<string>
} {
  const { bindings } = resolveSubdiagramPortBindings(doc)
  const edgesByPort = new Map<string, CrossLevelEdge[]>()
  const edgesByEntity = new Map<string, CrossLevelEdge[]>()
  const boundParentIds = new Set<string>()

  const push = (map: Map<string, CrossLevelEdge[]>, key: string, edge: CrossLevelEdge) => {
    const list = map.get(key)
    if (list) list.push(edge)
    else map.set(key, [edge])
  }

  bindings.forEach((binding, idx) => {
    const key = `bind_${idx}_${binding.parentDeviceId}:${binding.parentPortId}<->${binding.interfaceDeviceId}:${binding.interfacePortId}`
    const label = `跨层级:${binding.childSheetId}.${binding.parentPortId}`
    boundParentIds.add(binding.parentDeviceId)

    const down: CrossLevelEdge = {
      key,
      fromId: binding.parentDeviceId,
      fromPortId: binding.parentPortId,
      toId: binding.interfaceDeviceId,
      toPortId: binding.interfacePortId,
      label,
    }
    const up: CrossLevelEdge = {
      key,
      fromId: binding.interfaceDeviceId,
      fromPortId: binding.interfacePortId,
      toId: binding.parentDeviceId,
      toPortId: binding.parentPortId,
      label,
    }

    push(edgesByPort, `${down.fromId}:${down.fromPortId}`, down)
    push(edgesByPort, `${up.fromId}:${up.fromPortId}`, up)
    push(edgesByEntity, down.fromId, down)
    push(edgesByEntity, up.fromId, up)
  })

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

  const wiresByEntity = new Map<string, Wire[]>()
  for (const wire of doc.wires) {
    const sourceWires = wiresByEntity.get(wire.source.deviceId)
    if (sourceWires) sourceWires.push(wire)
    else wiresByEntity.set(wire.source.deviceId, [wire])
    const targetWires = wiresByEntity.get(wire.target.deviceId)
    if (targetWires) targetWires.push(wire)
    else wiresByEntity.set(wire.target.deviceId, [wire])
  }

  const { edgesByPort, edgesByEntity, boundParentIds } = buildCrossLevelAdjacency(doc)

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
      if (wire.netId) visitedNets.add(wire.netId)

      const other = wire.source.deviceId === curr.id ? wire.target : wire.source
      const otherEntity = entityMap.get(other.deviceId)
      if (!otherEntity) continue
      hops.push(makeTraceHop(otherEntity, other.portId, wire))

      visit(otherEntity)
      enqueueNext(otherEntity, other.portId, curr.depth + 1)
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

  const adjByEntity = new Map<
    string,
    Array<{ nextId: string; wire?: Wire; wireLabel?: string; nextPort: string }>
  >()
  const adjByPort = new Map<
    string,
    Array<{ nextId: string; wire?: Wire; wireLabel?: string; nextPort: string }>
  >()
  const pushAdj = (
    map: Map<string, Array<{ nextId: string; wire?: Wire; wireLabel?: string; nextPort: string }>>,
    key: string,
    edge: { nextId: string; wire?: Wire; wireLabel?: string; nextPort: string },
  ) => {
    const list = map.get(key)
    if (list) list.push(edge)
    else map.set(key, [edge])
  }

  for (const wire of doc.wires) {
    if (!entityMap.has(wire.source.deviceId) || !entityMap.has(wire.target.deviceId)) continue
    const fwd = { nextId: wire.target.deviceId, wire, nextPort: wire.target.portId }
    const rev = { nextId: wire.source.deviceId, wire, nextPort: wire.source.portId }
    pushAdj(adjByEntity, wire.source.deviceId, fwd)
    pushAdj(adjByEntity, wire.target.deviceId, rev)
    pushAdj(adjByPort, `${wire.source.deviceId}:${wire.source.portId}`, fwd)
    pushAdj(adjByPort, `${wire.target.deviceId}:${wire.target.portId}`, rev)
  }

  const { bindings } = resolveSubdiagramPortBindings(doc)
  const boundParentIds = new Set<string>()
  for (const binding of bindings) {
    if (!entityMap.has(binding.parentDeviceId) || !entityMap.has(binding.interfaceDeviceId)) {
      continue
    }
    boundParentIds.add(binding.parentDeviceId)
    const label = `跨层级:${binding.childSheetId}.${binding.parentPortId}`
    const down = {
      nextId: binding.interfaceDeviceId,
      wireLabel: label,
      nextPort: binding.interfacePortId,
    }
    const up = {
      nextId: binding.parentDeviceId,
      wireLabel: label,
      nextPort: binding.parentPortId,
    }
    pushAdj(adjByEntity, binding.parentDeviceId, down)
    pushAdj(adjByEntity, binding.interfaceDeviceId, up)
    pushAdj(adjByPort, `${binding.parentDeviceId}:${binding.parentPortId}`, down)
    pushAdj(adjByPort, `${binding.interfaceDeviceId}:${binding.interfacePortId}`, up)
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
      if (step.wire.netId) netIds.add(step.wire.netId)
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
