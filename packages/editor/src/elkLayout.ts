import ELK from 'elkjs/lib/elk.bundled.js'
import { listDiagramEntities, type DevicePort, type ElecanvsDocument, type PowerBus } from '@elecanvs/ir'

const elk = new ELK()

export async function runElkAutoLayout(doc: ElecanvsDocument): Promise<ElecanvsDocument> {
  const isVertical = doc.domain === 'power-secondary'
  const direction = isVertical ? 'DOWN' : 'RIGHT'
  const powerBusPorts = new Map<string, DevicePort[]>(
    (doc.powerBuses ?? []).map((bus) => [bus.id, powerBusLayoutPorts(bus)]),
  )

  const graph = {
    id: doc.id,
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '64',
      'elk.layered.spacing.nodeNodeBetweenLayers': '88',
      'elk.layered.spacing.edgeNodeBetweenLayers': '32',
      'elk.portConstraints': 'FIXED_SIDE',
    },
    children: listDiagramEntities(doc).map((entity) => ({
      id: entity.id,
      width: entity.source.width,
      height: entity.source.height,
      ports: (entity.kind === 'powerBus' ? powerBusPorts.get(entity.id) ?? [] : entity.ports).map((p) => ({
        id: `${entity.id}::${p.id}`,
        width: 8,
        height: 8,
        layoutOptions: {
          'elk.port.side': sideToElk(p.side),
        },
      })),
    })),
    edges: doc.wires.map((w) => ({
      id: w.id,
      sources: [`${w.source.deviceId}::${w.source.portId}`],
      targets: [`${w.target.deviceId}::${w.target.portId}`],
    })),
  }

  const laidOut = await elk.layout(graph)
  const posMap = new Map<string, { x: number; y: number }>()
  for (const child of laidOut.children ?? []) {
    posMap.set(child.id, {
      x: Math.round(((child.x ?? 0) + 60) / 10) * 10,
      y: Math.round(((child.y ?? 0) + 40) / 10) * 10,
    })
  }

  return {
    ...doc,
    devices: doc.devices.map((d) => {
      const pos = posMap.get(d.id)
      return pos ? { ...d, x: pos.x, y: pos.y } : d
    }),
    powerBuses: doc.powerBuses?.map((bus) => {
      const pos = posMap.get(bus.id)
      const ports = powerBusPorts.get(bus.id)
      return {
        ...bus,
        ...(pos ? { x: pos.x, y: pos.y } : {}),
        ...(ports ? { ports } : {}),
      }
    }),
    wires: doc.wires.map((w) => ({
      ...w,
      manualRoute: undefined,
      vertices: undefined,
      labelPosition: undefined,
    })),
  }
}

function powerBusLayoutPorts(bus: PowerBus): DevicePort[] {
  if (bus.ports && bus.ports.length > 0) return bus.ports
  const conductors = bus.conductors.map((conductor) => conductor.trim()).filter(Boolean)
  if (conductors.length === 0) return []

  // Keep conventional ids such as N, N2, L1 while avoiding collisions with
  // explicitly named conductors (for example ["N", "N", "N2"]).
  const reservedIds = new Set(conductors)
  const usedIds = new Set<string>()
  return conductors.map((label, index) => {
    let id = label
    let suffix = 2
    while (usedIds.has(id)) {
      id = `${label}${suffix++}`
      while (reservedIds.has(id)) id = `${label}${suffix++}`
    }
    usedIds.add(id)
    return {
      id,
      label,
      side: 'bottom',
      offset: conductors.length === 1 ? 0.5 : Number((0.12 + (index / (conductors.length - 1)) * 0.76).toFixed(3)),
      electricalType: inferPowerBusElectricalType(label, bus),
    }
  })
}

function inferPowerBusElectricalType(label: string, bus: PowerBus): DevicePort['electricalType'] {
  const normalized = label.trim().toUpperCase()
  if (normalized === 'PE' || normalized === 'GND' || normalized === 'GROUND') return 'ground'
  if (normalized === 'N' || /^N\d+$/.test(normalized)) return 'ac_neutral'
  if (/^L[1-3]$/.test(normalized)) return 'ac_phase'
  if (normalized === '+24V' || normalized === '24V' || normalized === 'P24') return 'power_pos'
  if (normalized === '0V' || normalized === 'M' || normalized === '-24V') return 'power_neg'
  return bus.signalType === 'ac_power' ? 'ac_phase' : 'generic'
}

function sideToElk(side: 'top' | 'bottom' | 'left' | 'right'): string {
  switch (side) {
    case 'top':
      return 'NORTH'
    case 'bottom':
      return 'SOUTH'
    case 'left':
      return 'WEST'
    case 'right':
      return 'EAST'
  }
}
