import {
  listDiagramEntities,
  type DevicePort,
  type ElecanvsDocument,
  type PowerBus,
} from '@elecanvs/ir'
import { isDeviceLocked } from './deviceLock.js'
import { CANVAS_SNAP_GRID_SIZE } from './grid.js'
import { stripAutoLabelOffsets } from './labelAvoidance.js'
import { scoreRoutes } from './elkRouteScore.js'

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

interface ElkPoint {
  x: number
  y: number
}

interface ElkEdgeSection {
  startPoint?: ElkPoint
  endPoint?: ElkPoint
  bendPoints?: ElkPoint[]
}

interface ElkEdge {
  id: string
  sections?: ElkEdgeSection[]
}

interface ElkLayoutResult {
  children: ElkChild[]
  edges: ElkEdge[]
}

interface ElkWorkerResponse {
  id: number
  ok: boolean
  children?: ElkChild[]
  edges?: ElkEdge[]
  error?: string
}

let layoutWorker: Worker | null = null
let workerUnavailable = false
let requestSeq = 0
const pending = new Map<
  number,
  { resolve: (result: ElkLayoutResult) => void; reject: (error: Error) => void }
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
      if (data.ok) entry.resolve({ children: data.children ?? [], edges: data.edges ?? [] })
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
async function layoutGraph(graph: Record<string, unknown>): Promise<ElkLayoutResult> {
  const worker = getLayoutWorker()
  if (worker) {
    try {
      return await new Promise<ElkLayoutResult>((resolve, reject) => {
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
  return {
    children: (laidOut.children ?? []) as ElkChild[],
    edges: (laidOut.edges ?? []) as ElkEdge[],
  }
}

const LAYOUT_OFFSET_X = 60
const LAYOUT_OFFSET_Y = 40

function snapCoord(value: number, offset: number): number {
  return Math.round((value + offset) / CANVAS_SNAP_GRID_SIZE) * CANVAS_SNAP_GRID_SIZE
}

/** Preserve 0.1px alignment with fractional port offsets (e.g. 160 * 0.14 = 22.4). */
function roundRouteCoord(value: number, offset: number): number {
  return Math.round((value + offset) * 10) / 10
}

function getPortLocalPosition(port: DevicePort, width: number, height: number): ElkPoint {
  switch (port.side) {
    case 'top':
      return { x: width * port.offset, y: 0 }
    case 'bottom':
      return { x: width * port.offset, y: height }
    case 'left':
      return { x: 0, y: height * port.offset }
    case 'right':
      return { x: width, y: height * port.offset }
  }
}

/** Drop consecutive duplicates and collinear interior points from an orthogonal bend list. */
function simplifyOrthVertices(
  start: ElkPoint | undefined,
  bends: ElkPoint[],
  end: ElkPoint | undefined,
): ElkPoint[] {
  const raw = bends.map((p) => ({
    x: roundRouteCoord(p.x, LAYOUT_OFFSET_X),
    y: roundRouteCoord(p.y, LAYOUT_OFFSET_Y),
  }))
  const deduped: ElkPoint[] = []
  for (const pt of raw) {
    const prev = deduped[deduped.length - 1]
    if (!prev || Math.abs(pt.x - prev.x) >= 0.5 || Math.abs(pt.y - prev.y) >= 0.5) {
      deduped.push(pt)
    }
  }
  if (deduped.length === 0) return []
  const startSnapped = start
    ? { x: roundRouteCoord(start.x, LAYOUT_OFFSET_X), y: roundRouteCoord(start.y, LAYOUT_OFFSET_Y) }
    : null
  const endSnapped = end
    ? { x: roundRouteCoord(end.x, LAYOUT_OFFSET_X), y: roundRouteCoord(end.y, LAYOUT_OFFSET_Y) }
    : null
  const full: ElkPoint[] = [
    ...(startSnapped ? [startSnapped] : []),
    ...deduped,
    ...(endSnapped ? [endSnapped] : []),
  ]
  const keep: ElkPoint[] = []
  const startIdx = startSnapped ? 1 : 0
  const endIdx = endSnapped ? full.length - 1 : full.length
  for (let i = startIdx; i < endIdx; i += 1) {
    const prev = keep.length > 0 ? keep[keep.length - 1] : i > 0 ? full[i - 1] : null
    const curr = full[i]
    const next = i + 1 < full.length ? full[i + 1] : null
    if (prev && next) {
      const sameX = Math.abs(prev.x - curr.x) < 0.5 && Math.abs(curr.x - next.x) < 0.5
      const sameY = Math.abs(prev.y - curr.y) < 0.5 && Math.abs(curr.y - next.y) < 0.5
      if (sameX || sameY) continue
    }
    keep.push(curr)
  }
  return keep
}

/**
 * Candidate layered-layout option sets tried for small/medium documents.
 * The first entry is the default; the rest are single-purpose variations that
 * measured well across the 17-document corpus (2026-12-29): horizontal reading
 * direction, INTERACTIVE node placement, COFFMAN_GRAHAM layering and
 * STRETCH_WIDTH layering (2026-12-29 second sweep: visualCrossings 42 → 40,
 * crossings 149 → 143, overlapCrossings 96 → 94). SIMPLE placement, DOWN
 * direction, LONGEST_PATH/NETWORK_SIMPLEX layering, TWO_SIDED greedy switch,
 * thoroughness 40, NODES_AND_EDGES model order, BRANDES_KOEPF placement and
 * the edge-spacing candidates were dropped — they reduced the raw ELK crossing
 * count but made the rendered audit worse (stacked parallel wires inflate
 * `overlapCrossings`). Each candidate is scored on ELK's own edge sections
 * and the best one wins.
 */
const ELK_LAYOUT_CANDIDATES: readonly Record<string, string>[] = [
  {},
  { 'elk.direction': 'RIGHT' },
  { 'elk.layered.nodePlacement.strategy': 'INTERACTIVE' },
  { 'elk.layered.layering.strategy': 'COFFMAN_GRAHAM' },
  { 'elk.layered.layering.strategy': 'STRETCH_WIDTH' },
]

/** Above this device count only the default options run (ELK time grows fast). */
export const ELK_AUTO_PICK_MAX_DEVICES = 60

async function layoutBest(
  graph: Record<string, unknown>,
  deviceCount: number,
  overrides?: Record<string, string>,
): Promise<ElkLayoutResult> {
  const baseOptions = graph.layoutOptions as Record<string, string>
  if (overrides) {
    return layoutGraph({ ...graph, layoutOptions: { ...baseOptions, ...overrides } })
  }
  const candidates = deviceCount <= ELK_AUTO_PICK_MAX_DEVICES ? ELK_LAYOUT_CANDIDATES : [{}]
  let best: (ElkLayoutResult & { score: number }) | null = null
  for (const extra of candidates) {
    // ELK mutates the graph it is given (node positions), and the main-thread
    // fallback would otherwise feed one candidate's result into the next.
    const candidateGraph = structuredClone(
      Object.keys(extra).length === 0
        ? graph
        : { ...graph, layoutOptions: { ...baseOptions, ...extra } },
    )
    try {
      const result = await layoutGraph(candidateGraph)
      const { crossings, overlap } = scoreRoutes(result.edges)
      // Crossing points dominate; shared/parallel wire length is a tie-breaker
      // so candidates that stack many wires side by side do not win on a
      // technicality (they read worse and inflate the sampled crossing count).
      const score = crossings + overlap / 1000
      if (!best || score < best.score) best = { ...result, score }
      if (score === 0) break
    } catch {
      // A candidate that makes ELK throw must not break the whole layout.
    }
  }
  if (!best) throw new Error('ELK auto layout failed for every candidate option set')
  return { children: best.children, edges: best.edges }
}

export interface ElkAutoLayoutOptions {
  /** Extra root layout options merged over the defaults (candidate sweeps, tests). */
  layoutOptions?: Record<string, string>
}

export async function runElkAutoLayout(
  doc: ElecanvsDocument,
  options?: ElkAutoLayoutOptions,
): Promise<ElecanvsDocument> {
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

  const entities = listDiagramEntities(doc)
  const fixedEndpointSkipIds = new Set<string>()
  for (const device of doc.devices) {
    const rotated = Boolean(device.rotation && ((device.rotation % 360) + 360) % 360 !== 0)
    if (isDeviceLocked(device) || rotated) fixedEndpointSkipIds.add(device.id)
  }

  // Child-level FIXED_POS keeps ELK's port coordinates aligned with our exact
  // device port offsets so orthogonal edge sections attach with zero skew.
  // Omit MULTI_EDGE wrapping here because elkjs@0.12.2 crashes (`reading 'Qg'`)
  // when combining child-level portConstraints with MULTI_EDGE wrapping.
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
      'elk.aspectRatio': '1.6',
      // Crossing reduction (2026-12-28 sweep over all 17 corpus circuits):
      // NETWORK_SIMPLEX node placement + 20 thoroughness rounds + ONE_SIDED
      // greedy switch cuts visualCrossings 70 -> 56, crossings 573 -> 209 and
      // overlapCrossings 402 -> 120 with no hits/labelHits/manhattan regressions.
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.thoroughness': '20',
      'elk.layered.crossingMinimization.greedySwitch.type': 'ONE_SIDED',
      ...options?.layoutOptions,
    },
    children: entities.map((entity) => {
      const entityPorts =
        entity.kind === 'powerBus' ? (powerBusPorts.get(entity.id) ?? []) : entity.ports
      const useFixedPos = !fixedEndpointSkipIds.has(entity.id)
      return {
        id: entity.id,
        width: entity.source.width,
        height: entity.source.height,
        layoutOptions: {
          'elk.portConstraints': useFixedPos ? 'FIXED_POS' : 'FIXED_SIDE',
        },
        ports: entityPorts.map((p) => {
          const pt = getPortLocalPosition(p, entity.source.width, entity.source.height)
          return {
            id: `${entity.id}::${p.id}`,
            width: 0,
            height: 0,
            ...(useFixedPos ? { x: pt.x, y: pt.y } : {}),
            layoutOptions: {
              'elk.port.side': sideToElk(p.side),
            },
          }
        }),
      }
    }),
    edges: doc.wires.map((w) => ({
      id: w.id,
      sources: [`${w.source.deviceId}::${w.source.portId}`],
      targets: [`${w.target.deviceId}::${w.target.portId}`],
    })),
  }

  const { children, edges } = await layoutBest(graph, doc.devices.length, options?.layoutOptions)
  const posMap = new Map<string, { x: number; y: number }>()
  for (const child of children) {
    posMap.set(child.id, {
      x: snapCoord(child.x ?? 0, LAYOUT_OFFSET_X),
      y: snapCoord(child.y ?? 0, LAYOUT_OFFSET_Y),
    })
  }
  const edgeVerticesMap = new Map<string, ElkPoint[]>()
  for (const edge of edges) {
    const section = edge.sections?.[0]
    if (!section?.bendPoints || section.bendPoints.length === 0) continue
    const simplified = simplifyOrthVertices(
      section.startPoint,
      section.bendPoints,
      section.endPoint,
    )
    if (simplified.length > 0) edgeVerticesMap.set(edge.id, simplified)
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
    wires: doc.wires.map((w) => {
      const skip =
        fixedEndpointSkipIds.has(w.source.deviceId) || fixedEndpointSkipIds.has(w.target.deviceId)
      const vertices = skip ? undefined : edgeVerticesMap.get(w.id)
      const hasAutoRoute = Boolean(vertices && vertices.length > 0)
      return {
        ...w,
        manualRoute: undefined,
        autoRouted: hasAutoRoute ? true : undefined,
        vertices: hasAutoRoute ? vertices : undefined,
        labelPosition: undefined,
      }
    }),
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
