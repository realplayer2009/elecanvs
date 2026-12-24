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

export function listDiagramEntities(doc: ElecanvsDocument): DiagramEntity[] {
  return [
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
  const entity = listDiagramEntities(doc).find((item) => item.id === endpoint.deviceId)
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
