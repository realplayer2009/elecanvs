import ELK from 'elkjs/lib/elk.bundled.js'
import { listDiagramEntities, type ElecanvsDocument } from '@elecanvs/ir'

const elk = new ELK()

export async function runElkAutoLayout(doc: ElecanvsDocument): Promise<ElecanvsDocument> {
  const isVertical = doc.domain === 'power-secondary'
  const direction = isVertical ? 'DOWN' : 'RIGHT'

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
      ports: entity.ports.map((p) => ({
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
      return pos ? { ...bus, x: pos.x, y: pos.y } : bus
    }),
    wires: doc.wires.map((w) => ({
      ...w,
      manualRoute: undefined,
      vertices: undefined,
      labelPosition: undefined,
    })),
  }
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
