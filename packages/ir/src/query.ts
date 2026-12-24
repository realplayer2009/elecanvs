import type { DocumentSummary, ElecanvsDocument, TraceHop, TraceResult, Wire } from './types.js'
import {
  findDiagramEntity,
  listDiagramEntities,
  resolveWireEndpoint,
  type DiagramEntity,
} from './entities.js'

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

function makeTraceHop(entity: DiagramEntity, portId: string, wire?: Wire): TraceHop {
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
  }
  return hop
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
  const visitedNets = new Set<string>()
  const hops: TraceHop[] = []
  const queue: Array<{ id: string; portId?: string; depth: number }> = [
    { id: startEntity.id, portId: startPortId, depth: 0 },
  ]

  const wiresByEntity = new Map<string, Wire[]>()
  for (const wire of doc.wires) {
    const sourceWires = wiresByEntity.get(wire.source.deviceId)
    if (sourceWires) sourceWires.push(wire)
    else wiresByEntity.set(wire.source.deviceId, [wire])
    const targetWires = wiresByEntity.get(wire.target.deviceId)
    if (targetWires) targetWires.push(wire)
    else wiresByEntity.set(wire.target.deviceId, [wire])
  }

  hops.push(makeTraceHop(startEntity, startPortId ?? '*'))

  while (queue.length > 0 && hops.length < maxHops) {
    const curr = queue.shift()!
    const incident = wiresByEntity.get(curr.id) ?? []
    for (const wire of incident) {
      if (curr.depth === 0 && curr.portId) {
        const matchesStart =
          (wire.source.deviceId === curr.id && wire.source.portId === curr.portId) ||
          (wire.target.deviceId === curr.id && wire.target.portId === curr.portId)
        if (!matchesStart) continue
      }
      if (visitedWires.has(wire.id)) continue
      visitedWires.add(wire.id)
      if (wire.netId) visitedNets.add(wire.netId)

      const other = wire.source.deviceId === curr.id ? wire.target : wire.source
      const otherEntity = entityMap.get(other.deviceId)
      if (!otherEntity) continue
      hops.push(makeTraceHop(otherEntity, other.portId, wire))

      if (!visitedEndpoints.has(otherEntity.id)) {
        visit(otherEntity)
        if (!isTraversalBoundary(otherEntity)) {
          queue.push({ id: otherEntity.id, depth: curr.depth + 1 })
        }
      }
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

  const adj = new Map<string, Array<{ nextId: string; wire: Wire; nextPort: string }>>()
  for (const wire of doc.wires) {
    if (!entityMap.has(wire.source.deviceId) || !entityMap.has(wire.target.deviceId)) continue
    const push = (from: string, to: string, nextPort: string) => {
      const list = adj.get(from)
      if (list) list.push({ nextId: to, wire, nextPort })
      else adj.set(from, [{ nextId: to, wire, nextPort }])
    }
    push(wire.source.deviceId, wire.target.deviceId, wire.target.portId)
    push(wire.target.deviceId, wire.source.deviceId, wire.source.portId)
  }

  const visited = new Set<string>([start.id])
  const parent = new Map<string, { prevId: string; wire: Wire; nextPort: string }>()
  const queue: string[] = [start.id]

  while (queue.length > 0) {
    const curr = queue.shift()!
    if (curr === end.id) break
    for (const edge of adj.get(curr) ?? []) {
      if (visited.has(edge.nextId)) continue
      visited.add(edge.nextId)
      parent.set(edge.nextId, { prevId: curr, wire: edge.wire, nextPort: edge.nextPort })
      queue.push(edge.nextId)
    }
  }

  if (!visited.has(end.id)) return null
  const endpointIds: string[] = []
  const wireIds: string[] = []
  const netIds = new Set<string>()
  const hops: TraceHop[] = []

  let cursor = end.id
  while (cursor !== start.id) {
    const step = parent.get(cursor)!
    const entity = entityMap.get(cursor)!
    endpointIds.unshift(cursor)
    wireIds.unshift(step.wire.id)
    if (step.wire.netId) netIds.add(step.wire.netId)
    hops.unshift(makeTraceHop(entity, step.nextPort, step.wire))
    cursor = step.prevId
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
