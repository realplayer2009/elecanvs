import {
  listDiagramEntities,
  type DevicePort,
  type ElecanvsDocument,
  type PowerBus,
} from '@elecanvs/ir'
import { isDeviceLocked } from './deviceLock.js'
import { CANVAS_SNAP_GRID_SIZE } from './grid.js'
import { stripAutoLabelOffsets } from './labelAvoidance.js'

type ElkModule = typeof import('elkjs/lib/elk.bundled.js')
type ElkInstance = InstanceType<ElkModule['default']>

// The main-thread ELK engine is only a fallback when Web Workers are
// unavailable or crash. Keep elkjs out of the initial bundle by importing it
// lazily and caching the constructed instance across fallback layouts.
let fallbackElkPromise: Promise<ElkInstance> | null = null

function getFallbackElk(): Promise<ElkInstance> {
  if (!fallbackElkPromise) {
    fallbackElkPromise = import('elkjs/lib/elk.bundled.js')
      .then((module) => new module.default())
      .catch((error: unknown) => {
        fallbackElkPromise = null
        throw error
      })
  }
  return fallbackElkPromise
}

interface ElkChild {
  id: string
  x?: number
  y?: number
}

interface ElkWorkerResponse {
  id: number
  ok: boolean
  children?: ElkChild[]
  error?: string
}

let layoutWorker: Worker | null = null
let workerUnavailable = false
let requestSeq = 0
const pending = new Map<
  number,
  { resolve: (children: ElkChild[]) => void; reject: (error: Error) => void }
>()

function getLayoutWorker(): Worker | null {
  if (workerUnavailable || typeof Worker === 'undefined') return null
  if (layoutWorker) return layoutWorker
  try {
    const worker = new Worker(new URL('./elkWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<ElkWorkerResponse>) => {
      const data = event.data
      const entry = pending.get(data.id)
      if (!entry) return
      pending.delete(data.id)
      if (data.ok) entry.resolve(data.children ?? [])
      else entry.reject(new Error(data.error ?? 'ELK worker failed'))
    }
    worker.onerror = () => {
      workerUnavailable = true
      for (const entry of pending.values()) entry.reject(new Error('ELK worker crashed'))
      pending.clear()
      worker.terminate()
      if (layoutWorker === worker) layoutWorker = null
    }
    layoutWorker = worker
    return worker
  } catch {
    workerUnavailable = true
    return null
  }
}

/**
 * Run ELK in a Web Worker; fall back to the main thread when workers are not
 * available (SSR, unit tests) or the worker failed to start.
 */
async function layoutChildren(graph: Record<string, unknown>): Promise<ElkChild[]> {
  const worker = getLayoutWorker()
  if (worker) {
    try {
      return await new Promise<ElkChild[]>((resolve, reject) => {
        const id = ++requestSeq
        pending.set(id, { resolve, reject })
        worker.postMessage({ id, graph })
      })
    } catch {
      // fall through to the synchronous main-thread engine
    }
  }
  const elk = await getFallbackElk()
  const laidOut = await elk.layout(graph as never)
  return (laidOut.children ?? []) as ElkChild[]
}

export async function runElkAutoLayout(doc: ElecanvsDocument): Promise<ElecanvsDocument> {
  const isVertical = doc.domain === 'power-secondary'
  const direction = isVertical ? 'DOWN' : 'RIGHT'
  const powerBusPorts = new Map<string, DevicePort[]>(
    (doc.powerBuses ?? []).map((bus) => [bus.id, powerBusLayoutPorts(bus)]),
  )

  // Snapshot which devices belong inside each GroupBox before layout moves them.
  const groupMemberIds = new Map<string, string[]>()
  for (const g of doc.groups ?? []) {
    const members: string[] = []
    for (const d of doc.devices) {
      if (d.symbolId === 'group_box') continue
      const cx = d.x + d.width / 2
      const cy = d.y + d.height / 2
      if (cx >= g.x && cx <= g.x + g.width && cy >= g.y && cy <= g.y + g.height) {
        members.push(d.id)
      }
    }
    groupMemberIds.set(g.id, members)
  }

  const graph = {
    id: doc.id,
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '76',
      'elk.layered.spacing.nodeNodeBetweenLayers': '100',
      'elk.layered.spacing.edgeNodeBetweenLayers': '60',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '44',
      'elk.portConstraints': 'FIXED_SIDE',
      'elk.aspectRatio': '1.6',
      'elk.layered.wrapping.strategy': 'MULTI_EDGE',
    },
    children: listDiagramEntities(doc).map((entity) => ({
      id: entity.id,
      width: entity.source.width,
      height: entity.source.height,
      ports: (entity.kind === 'powerBus' ? (powerBusPorts.get(entity.id) ?? []) : entity.ports).map(
        (p) => ({
          id: `${entity.id}::${p.id}`,
          width: 8,
          height: 8,
          layoutOptions: {
            'elk.port.side': sideToElk(p.side),
          },
        }),
      ),
    })),
    edges: doc.wires.map((w) => ({
      id: w.id,
      sources: [`${w.source.deviceId}::${w.source.portId}`],
      targets: [`${w.target.deviceId}::${w.target.portId}`],
    })),
  }

  const children = await layoutChildren(graph)
  const posMap = new Map<string, { x: number; y: number }>()
  for (const child of children) {
    posMap.set(child.id, {
      x: Math.round(((child.x ?? 0) + 60) / CANVAS_SNAP_GRID_SIZE) * CANVAS_SNAP_GRID_SIZE,
      y: Math.round(((child.y ?? 0) + 40) / CANVAS_SNAP_GRID_SIZE) * CANVAS_SNAP_GRID_SIZE,
    })
  }

  const nextDevices = doc.devices.map((d) => {
    if (isDeviceLocked(d)) return d
    const pos = posMap.get(d.id)
    return pos ? { ...d, x: pos.x, y: pos.y } : d
  })
  const deviceById = new Map(nextDevices.map((d) => [d.id, d]))

  const nextGroups = doc.groups?.map((g) => {
    const memberIds = groupMemberIds.get(g.id) ?? []
    const members = memberIds
      .map((id) => deviceById.get(id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d))
    if (members.length === 0) return g
    const padSide = 28
    const padTop = 48
    const padBottom = 28
    const minX = Math.min(...members.map((d) => d.x))
    const minY = Math.min(...members.map((d) => d.y))
    const maxX = Math.max(...members.map((d) => d.x + d.width))
    const maxY = Math.max(...members.map((d) => d.y + d.height))
    const x = Math.floor((minX - padSide) / CANVAS_SNAP_GRID_SIZE) * CANVAS_SNAP_GRID_SIZE
    const y = Math.floor((minY - padTop) / CANVAS_SNAP_GRID_SIZE) * CANVAS_SNAP_GRID_SIZE
    const right = Math.ceil((maxX + padSide) / CANVAS_SNAP_GRID_SIZE) * CANVAS_SNAP_GRID_SIZE
    const bottom = Math.ceil((maxY + padBottom) / CANVAS_SNAP_GRID_SIZE) * CANVAS_SNAP_GRID_SIZE
    return {
      ...g,
      x,
      y,
      width: right - x,
      height: bottom - y,
    }
  })

  return {
    ...doc,
    // Wire routes are recomputed from scratch, so drop label offsets produced
    // by the previous post-route avoidance pass; App re-runs it after layout.
    devices: nextDevices.map(stripAutoLabelOffsets),
    groups: nextGroups,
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
      offset:
        conductors.length === 1
          ? 0.5
          : Number((0.12 + (index / (conductors.length - 1)) * 0.76).toFixed(3)),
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
