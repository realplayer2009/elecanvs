import {
  listDiagramEntities,
  type DevicePort,
  type DocumentElkLayoutSettings,
  type ElecanvsDocument,
  type PowerBus,
} from '@elecanvs/ir'
import { isDevicePositionPinned } from './deviceLock.js'
import { CANVAS_SNAP_GRID_SIZE } from './grid.js'
import { stripAutoLabelOffsets } from './labelAvoidance.js'
import { normalizeElkLayoutSettings, type ElkLayoutSettings } from './elkLayoutSettings.js'
import {
  buildElkLayoutCandidatePlan,
  refineElkLayoutCandidatePlan,
  type ElkLayoutCandidate,
} from './elkLayoutSearch.js'
import { scoreRouteLayout, type LayoutRouteScore } from './elkRouteScore.js'
import { planElkPositionPins, resolveElkPositionPinPositions } from './elkPositionPin.js'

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
  width?: number
  height?: number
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

function layoutGeometry(result: ElkLayoutResult) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let nodeArea = 0
  let nodeCount = 0
  for (const child of result.children) {
    const width = Number(child.width ?? 0)
    const height = Number(child.height ?? 0)
    const x = Number(child.x ?? 0)
    const y = Number(child.y ?? 0)
    if (![width, height, x, y].every(Number.isFinite)) continue
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + width)
    maxY = Math.max(maxY, y + height)
    nodeArea += Math.max(0, width) * Math.max(0, height)
    nodeCount += 1
  }
  if (nodeCount === 0) return undefined
  return { width: maxX - minX, height: maxY - minY, nodeArea, nodeCount }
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

/** Above this device count only the default options run (ELK time grows fast). */
export const ELK_AUTO_PICK_MAX_DEVICES = 60

export interface ElkCandidateInfo {
  id: string
  pass: number
  kind: ElkLayoutCandidate['kind']
  /** Effective ELK root options, including mapped user settings. */
  options: Record<string, string>
  /** Document-scoring target, fixed across candidates even when their ELK aspect changes. */
  targetAspectRatio: number
  score?: number
  scoreParts?: LayoutRouteScore
  bestScore?: number
  error?: string
}

async function layoutBest(
  graph: Record<string, unknown>,
  deviceCount: number,
  settings: ElkLayoutSettings,
  onCandidate?: (info: ElkCandidateInfo) => void,
  forceSingleCandidate = false,
): Promise<ElkLayoutResult> {
  const baseOptions = graph.layoutOptions as Record<string, string>
  const automaticDirection = baseOptions['elk.direction'] === 'DOWN' ? 'DOWN' : 'RIGHT'
  const initial = buildElkLayoutCandidatePlan(baseOptions, settings, automaticDirection)
  let best: (ElkLayoutResult & { score: number; options: Record<string, string> }) | null = null
  const singleCandidate =
    forceSingleCandidate || deviceCount > ELK_AUTO_PICK_MAX_DEVICES || !settings.autoPick
  // One pass is the quick first-round sweep; additional passes keep refining
  // the current winner. Large graphs and autoPick=false stay single-candidate.
  const maxPasses = singleCandidate ? 1 : Math.max(1, settings.searchPasses)

  for (let pass = 1; pass <= maxPasses; pass += 1) {
    const candidates: ElkLayoutCandidate[] =
      pass === 1
        ? singleCandidate
          ? initial.slice(0, 1)
          : initial
        : best
          ? refineElkLayoutCandidatePlan(best.options, pass as 2 | 3)
          : []
    for (const candidate of candidates) {
      // ELK mutates its input graph; every attempt must start from the same
      // snapshot so one failed or successful candidate cannot affect another.
      const candidateGraph = structuredClone({
        ...graph,
        layoutOptions: { ...candidate.options },
      })
      try {
        const result = await layoutGraph(candidateGraph)
        const scoreParts = scoreRouteLayout(
          result.edges,
          layoutGeometry(result),
          settings.aspectRatio,
        )
        // Crossings dominate. Overlap length, paper shape and excessive span
        // are bounded tie-breakers, so readable layouts do not regress into
        // cramped diagrams just to remove one crossing.
        if (!best || scoreParts.total < best.score) {
          best = { ...result, score: scoreParts.total, options: { ...candidate.options } }
        }
        try {
          onCandidate?.({
            id: candidate.id,
            pass: candidate.pass,
            kind: candidate.kind,
            options: { ...candidate.options },
            targetAspectRatio: settings.aspectRatio,
            score: scoreParts.total,
            scoreParts,
            bestScore: best.score,
          })
        } catch {
          // Progress reporting is observational and must never fail layout.
        }
      } catch (error) {
        try {
          onCandidate?.({
            id: candidate.id,
            pass: candidate.pass,
            kind: candidate.kind,
            options: { ...candidate.options },
            targetAspectRatio: settings.aspectRatio,
            bestScore: best?.score,
            error: error instanceof Error ? error.message : String(error),
          })
        } catch {
          // See above.
        }
      }
    }
  }
  if (!best) throw new Error('ELK auto layout failed for every candidate option set')
  return { children: best.children, edges: best.edges }
}

export interface ElkAutoLayoutOptions {
  /** Explicit root options: run exactly one candidate, merged over mapped settings. */
  layoutOptions?: Record<string, string>
  /** Persisted document settings or an in-memory editor settings object. */
  settings?: ElkLayoutSettings | DocumentElkLayoutSettings
  /** Called after each attempted candidate for progress and diagnostics. */
  onCandidate?: (info: ElkCandidateInfo) => void
}

export async function runElkAutoLayout(
  doc: ElecanvsDocument,
  options?: ElkAutoLayoutOptions,
): Promise<ElecanvsDocument> {
  const settings = normalizeElkLayoutSettings(options?.settings ?? doc.metadata.elkLayout)
  const isVertical = doc.domain === 'power-secondary'
  const automaticDirection = isVertical ? 'DOWN' : 'RIGHT'
  const direction =
    settings.direction === 'auto'
      ? automaticDirection
      : settings.direction === 'vertical'
        ? 'DOWN'
        : 'RIGHT'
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
  const positionPinnedIds = new Set<string>()
  for (const device of doc.devices) {
    const rotated = Boolean(device.rotation && ((device.rotation % 360) + 360) % 360 !== 0)
    if (isDevicePositionPinned(device)) {
      positionPinnedIds.add(device.id)
      fixedEndpointSkipIds.add(device.id)
    }
    if (rotated) fixedEndpointSkipIds.add(device.id)
  }
  const positionPinPlan = planElkPositionPins(doc, positionPinnedIds)

  // Pinned entities are deliberately absent from the ELK graph: layered does
  // not guarantee child x/y. Their frozen bounds are applied after free layout.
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
      'elk.spacing.nodeNode': String(settings.nodeSpacing),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(settings.layerSpacing),
      'elk.layered.spacing.edgeNodeBetweenLayers': String(settings.edgeNodeSpacing),
      'elk.layered.spacing.edgeEdgeBetweenLayers': String(settings.edgeEdgeSpacing),
      'elk.aspectRatio': String(settings.aspectRatio),
      // Crossing reduction (2026-12-28 sweep over all 17 corpus circuits):
      // NETWORK_SIMPLEX node placement + 20 thoroughness rounds + ONE_SIDED
      // greedy switch cuts visualCrossings 70 -> 56, crossings 573 -> 209 and
      // overlapCrossings 402 -> 120 with no hits/labelHits/manhattan regressions.
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.thoroughness': String(settings.thoroughness),
      'elk.layered.crossingMinimization.greedySwitch.type': 'ONE_SIDED',
      ...options?.layoutOptions,
    },
    children: entities
      .filter((entity) => positionPinPlan.layoutEntityIds.has(entity.id))
      .map((entity) => {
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
    edges: doc.wires
      .filter(
        (w) =>
          positionPinPlan.layoutEntityIds.has(w.source.deviceId) &&
          positionPinPlan.layoutEntityIds.has(w.target.deviceId),
      )
      .map((w) => ({
        id: w.id,
        sources: [`${w.source.deviceId}::${w.source.portId}`],
        targets: [`${w.target.deviceId}::${w.target.portId}`],
      })),
  }

  const hasLayoutEntities = entities.some((entity) =>
    positionPinPlan.layoutEntityIds.has(entity.id),
  )
  const { children, edges } = hasLayoutEntities
    ? await layoutBest(
        graph,
        entities.filter((entity) => positionPinPlan.layoutEntityIds.has(entity.id)).length,
        settings,
        options?.onCandidate,
        options?.layoutOptions !== undefined,
      )
    : { children: [], edges: [] }
  const deviceRotationById = new Map(doc.devices.map((device) => [device.id, device.rotation ?? 0]))
  const { positions: posMap, translations } = resolveElkPositionPinPositions(
    children.map((child) => ({ ...child, rotation: deviceRotationById.get(child.id) })),
    positionPinPlan,
    {
      nodeSpacing: settings.nodeSpacing,
      offsetX: LAYOUT_OFFSET_X,
      offsetY: LAYOUT_OFFSET_Y,
      gridSize: CANVAS_SNAP_GRID_SIZE,
    },
  )
  const wireById = new Map(doc.wires.map((wire) => [wire.id, wire]))
  const edgeVerticesMap = new Map<string, ElkPoint[]>()
  for (const edge of edges) {
    const section = edge.sections?.[0]
    if (!section?.bendPoints || section.bendPoints.length === 0) continue
    const sourceId = wireById.get(edge.id)?.source.deviceId
    const translation = sourceId ? translations.get(sourceId) : undefined
    const shift = (point: ElkPoint | undefined): ElkPoint | undefined =>
      point && translation ? { x: point.x + translation.x, y: point.y + translation.y } : point
    const simplified = simplifyOrthVertices(
      shift(section.startPoint),
      section.bendPoints.map((point) => shift(point)!),
      shift(section.endPoint),
    )
    if (simplified.length > 0) edgeVerticesMap.set(edge.id, simplified)
  }

  const nextDevices = doc.devices.map((d) => {
    if (isDevicePositionPinned(d)) return d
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
    metadata: { ...doc.metadata, elkLayout: { ...settings } },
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
