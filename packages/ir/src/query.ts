import type { Device, DocumentSummary, ElecanvsDocument, TraceHop, TraceResult, Wire } from './types.js'
import { findDiagramEntity, listDiagramEntities } from './entities.js'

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
    devices: doc.devices.map((d) => {
      const connectedPortCount = d.ports.filter((p) => (connMap.get(`${d.id}:${p.id}`)?.length ?? 0) > 0).length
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
      const src = findDiagramEntity(doc, w.source.deviceId)
      const dst = findDiagramEntity(doc, w.target.deviceId)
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

export function explainDevice(doc: ElecanvsDocument, deviceId: string): string {
  const device = doc.devices.find((d) => d.id === deviceId || d.tag === deviceId)
  if (!device) return `未找到设备: ${deviceId}`
  const deviceMap = new Map<string, Device>(doc.devices.map((d) => [d.id, d]))
  const connMap = buildPortConnectionMap(doc)
  const lines = [
    `设备 ${device.tag}（${device.name}）`,
    `符号: ${device.symbolId}${device.spec ? ` | 规格: ${device.spec}` : ''}${device.location ? ` | 位置: ${device.location}` : ''}`,
    `引脚连接:`,
  ]
  for (const p of device.ports) {
    const wires = connMap.get(`${device.id}:${p.id}`) ?? []
    if (wires.length === 0) {
      lines.push(`  - ${p.id} (${p.label}, ${p.electricalType}): [未连接]`)
      continue
    }
    const targets = wires.map((w) => {
      const other =
        w.source.deviceId === device.id && w.source.portId === p.id ? w.target : w.source
      const otherDev = findDiagramEntity(doc, other.deviceId)
      return `线[${w.label || w.id}] → ${otherDev?.tag ?? other.deviceId}.${other.portId}${w.gauge ? ` (${w.gauge})` : ''}`
    })
    lines.push(`  - ${p.id} (${p.label}, ${p.electricalType}): ${targets.join(' ; ')}`)
  }
  return lines.join('\n')
}

/**
 * Trace an electrical loop starting from a device (or a specific port).
 * Walks across wires AND through two-port/multi-port devices (stopping traversal
 * across bus rails if desired, while recording every visited node/wire/net).
 */
export function traceConnectedComponent(
  doc: ElecanvsDocument,
  startDeviceId: string,
  startPortId?: string,
  maxHops = 64,
): TraceResult {
  const entityMap = new Map(listDiagramEntities(doc).map((entity) => [entity.id, entity]))
  const startEntity = findDiagramEntity(doc, startDeviceId)
  if (!startEntity) {
    return {
      startDeviceId,
      startPortId,
      deviceIds: [],
      wireIds: [],
      netIds: [],
      hops: [],
      summary: `未找到起始设备 ${startDeviceId}`,
    }
  }

  const visitedDevices = new Set<string>([startEntity.id])
  const visitedWires = new Set<string>()
  const visitedNets = new Set<string>()
  const hops: TraceHop[] = []
  const queue: Array<{ deviceId: string; portId?: string; depth: number }> = [
    { deviceId: startEntity.id, portId: startPortId, depth: 0 },
  ]

  // Build adjacency by deviceId
  const wiresByDevice = new Map<string, Wire[]>()
  for (const w of doc.wires) {
    const a = wiresByDevice.get(w.source.deviceId)
    if (a) a.push(w)
    else wiresByDevice.set(w.source.deviceId, [w])
    const b = wiresByDevice.get(w.target.deviceId)
    if (b) b.push(w)
    else wiresByDevice.set(w.target.deviceId, [w])
  }

  hops.push({
    deviceId: startEntity.id,
    deviceTag: startEntity.tag,
    portId: startPortId ?? '*',
  })

  while (queue.length > 0 && hops.length < maxHops) {
    const curr = queue.shift()!
    const incident = wiresByDevice.get(curr.deviceId) ?? []
    for (const w of incident) {
      if (curr.depth === 0 && curr.portId) {
        const matchesStart =
          (w.source.deviceId === curr.deviceId && w.source.portId === curr.portId) ||
          (w.target.deviceId === curr.deviceId && w.target.portId === curr.portId)
        if (!matchesStart) continue
      }
      if (visitedWires.has(w.id)) continue
      visitedWires.add(w.id)
      if (w.netId) visitedNets.add(w.netId)

      const other = w.source.deviceId === curr.deviceId ? w.target : w.source
      const otherEntity = entityMap.get(other.deviceId)
      hops.push({
        deviceId: other.deviceId,
        deviceTag: otherEntity?.tag ?? other.deviceId,
        portId: other.portId,
        wireId: w.id,
        wireLabel: w.label,
      })

      if (!visitedDevices.has(other.deviceId)) {
        visitedDevices.add(other.deviceId)
        // Avoid exploding across main power buses or GND symbols unless started from them
        const stopAtBus =
          otherEntity?.kind === 'powerBus' ||
          (otherEntity?.kind === 'device' &&
            'symbolId' in otherEntity.source &&
            (otherEntity.source.symbolId === 'dc_bus_pos' ||
              otherEntity.source.symbolId === 'dc_bus_neg' ||
              otherEntity.source.symbolId === 'power_bus' ||
              otherEntity.source.symbolId === 'ground_symbol'))
        if (!stopAtBus) {
          queue.push({ deviceId: other.deviceId, depth: curr.depth + 1 })
        }
      }
    }
  }

  const tags = Array.from(visitedDevices).map((id) => entityMap.get(id)?.tag ?? id)
  return {
    startDeviceId: startEntity.id,
    startPortId,
    deviceIds: Array.from(visitedDevices),
    wireIds: Array.from(visitedWires),
    netIds: Array.from(visitedNets),
    hops,
    summary: `从 ${startEntity.tag}${startPortId ? `.${startPortId}` : ''} 出发，追踪到 ${visitedDevices.size} 个设备/母线（${tags.join(' → ')}）、${visitedWires.size} 根导线、${visitedNets.size} 个网络。`,
  }
}

export function tracePath(doc: ElecanvsDocument, fromId: string, toId: string): TraceResult | null {
  const entityMap = new Map(listDiagramEntities(doc).map((entity) => [entity.id, entity]))
  const start = findDiagramEntity(doc, fromId)
  const end = findDiagramEntity(doc, toId)
  if (!start || !end) return null

  const adj = new Map<string, Array<{ nextId: string; wire: Wire; nextPort: string }>>()
  for (const w of doc.wires) {
    const push = (a: string, b: string, nextPort: string) => {
      const list = adj.get(a)
      if (list) list.push({ nextId: b, wire: w, nextPort })
      else adj.set(a, [{ nextId: b, wire: w, nextPort }])
    }
    push(w.source.deviceId, w.target.deviceId, w.target.portId)
    push(w.target.deviceId, w.source.deviceId, w.source.portId)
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
  const deviceIds: string[] = []
  const wireIds: string[] = []
  const netIds = new Set<string>()
  const hops: TraceHop[] = []

  let cursor = end.id
  while (cursor !== start.id) {
    const step = parent.get(cursor)!
    deviceIds.unshift(cursor)
    wireIds.unshift(step.wire.id)
    if (step.wire.netId) netIds.add(step.wire.netId)
    hops.unshift({
      deviceId: cursor,
      deviceTag: entityMap.get(cursor)?.tag ?? cursor,
      portId: step.nextPort,
      wireId: step.wire.id,
      wireLabel: step.wire.label,
    })
    cursor = step.prevId
  }
  deviceIds.unshift(start.id)
  hops.unshift({ deviceId: start.id, deviceTag: start.tag, portId: '*' })

  return {
    startDeviceId: start.id,
    deviceIds,
    wireIds,
    netIds: Array.from(netIds),
    hops,
    summary: `${start.tag} 到 ${end.tag} 最短路径：${hops.map((h) => (h.wireLabel ? `-[${h.wireLabel}]-> ${h.deviceTag}` : h.deviceTag)).join(' ')}`,
  }
}
