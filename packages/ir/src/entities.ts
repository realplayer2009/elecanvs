import type { Device, DevicePort, ElecanvsDocument, PowerBus, WireEndpoint } from './types.js'

export type DiagramEntityKind = 'device' | 'powerBus'

export interface DiagramEntity {
  kind: DiagramEntityKind
  id: string
  tag: string
  name: string
  ports: DevicePort[]
  source: Device | PowerBus
}

export interface ResolvedWireEndpoint {
  kind: DiagramEntityKind
  id: string
  tag: string
  name: string
  port: DevicePort
  source: Device | PowerBus
}

// Documents are treated as immutable values: every edit produces a new
// document object. Caching by object identity therefore stays correct while
// avoiding an O(devices + buses) rebuild on every endpoint lookup (ERC and
// terminal inspection resolve endpoints once per wire).
const entitiesCache = new WeakMap<ElecanvsDocument, DiagramEntity[]>()
const entitiesByIdCache = new WeakMap<ElecanvsDocument, Map<string, DiagramEntity>>()

export function listDiagramEntities(doc: ElecanvsDocument): DiagramEntity[] {
  const cached = entitiesCache.get(doc)
  if (cached) return cached
  const entities = [
    ...doc.devices.map((device) => ({
      kind: 'device' as const,
      id: device.id,
      tag: device.tag,
      name: device.name,
      ports: device.ports,
      source: device,
    })),
    ...(doc.powerBuses ?? []).map((bus) => ({
      kind: 'powerBus' as const,
      id: bus.id,
      tag: bus.tag,
      name: bus.name,
      ports: bus.ports ?? [],
      source: bus,
    })),
  ]
  entitiesCache.set(doc, entities)
  return entities
}

function diagramEntitiesById(doc: ElecanvsDocument): Map<string, DiagramEntity> {
  let map = entitiesByIdCache.get(doc)
  if (!map) {
    map = new Map(listDiagramEntities(doc).map((entity) => [entity.id, entity]))
    entitiesByIdCache.set(doc, map)
  }
  return map
}

export function findDiagramEntity(
  doc: ElecanvsDocument,
  idOrTag: string,
): DiagramEntity | undefined {
  const device = doc.devices.find((item) => item.id === idOrTag || item.tag === idOrTag)
  if (device) {
    return {
      kind: 'device',
      id: device.id,
      tag: device.tag,
      name: device.name,
      ports: device.ports,
      source: device,
    }
  }
  const bus = doc.powerBuses?.find((item) => item.id === idOrTag || item.tag === idOrTag)
  if (!bus) return undefined
  return {
    kind: 'powerBus',
    id: bus.id,
    tag: bus.tag,
    name: bus.name,
    ports: bus.ports ?? [],
    source: bus,
  }
}

export function resolveWireEndpoint(
  doc: ElecanvsDocument,
  endpoint: WireEndpoint,
): ResolvedWireEndpoint | undefined {
  const entity = diagramEntitiesById(doc).get(endpoint.deviceId)
  const port = entity?.ports.find((item) => item.id === endpoint.portId)
  if (!entity || !port) return undefined
  return {
    kind: entity.kind,
    id: entity.id,
    tag: entity.tag,
    name: entity.name,
    port,
    source: entity.source,
  }
}

/** X6 cell IDs share one namespace across nodes and edges. */
export function collectCellIds(doc: ElecanvsDocument): Set<string> {
  return new Set<string>([
    ...doc.devices.map((item) => item.id),
    ...doc.wires.map((item) => item.id),
    ...(doc.groups ?? []).map((item) => item.id),
    ...(doc.references ?? []).map((item) => item.id),
    ...(doc.powerBuses ?? []).map((item) => item.id),
  ])
}
