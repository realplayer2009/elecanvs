import { routerRegistry as x6RouterRegistry } from '@antv/x6'
import { getScopedFastOrthObstacleBoxes } from './fastOrthScope.js'
export { withFastOrthObstacleScope } from './fastOrthScope.js'

interface RouterRegistryLike {
  get: (name: string) => unknown
  register: (name: string, definition: unknown, force?: boolean) => unknown
}

// Node-side unit tests mock `@antv/x6` without a router registry; keep the
// module importable in that environment.
const routerRegistry = x6RouterRegistry as unknown as RouterRegistryLike | undefined

/**
 * Orthogonal wire router used as the fallback of X6's manhattan router.
 *
 * X6's manhattan router builds an anisotropic grid whose y-step is derived from
 * the target anchor offset. When two ports are nearly aligned (for example a
 * 1px vertical offset over a 420px span) that step collapses to 1px and the A*
 * search runs out of iterations. X6 then falls back to the `orth` router,
 * which ignores obstacles and can route a wire straight through both devices.
 *
 * This module routes on a regular fixed-step grid (plus the exact target
 * coordinate line), constrains the first stub to the source port's outward
 * normal, and keeps every segment outside the obstacle boxes (device bodies,
 * expanded by the wire clearance). It is only invoked when the built-in
 * manhattan search fails, so the common path keeps X6's own routing/perf.
 */

export type WireRouterDirection = 'top' | 'right' | 'bottom' | 'left'

export interface WireRouterPoint {
  x: number
  y: number
}

export interface WireRouterObstacleBox {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface WireRouterObstacleNodeLike {
  id: string
  shape?: string
  isVisible?: () => boolean
  getBBox: () => { x: number; y: number; width: number; height: number }
}

/**
 * A horizontal or vertical wire interval in document coordinates.
 *
 * Occupancy is a soft A* cost only: intervals never block devices or ports.
 * Diagonal/zero-length intervals are ignored. `occupancy` defaults to 1 and
 * supports fractional values; invalid/negative values also default to 1.
 */
export interface WireRouterOccupiedSegment {
  x1: number
  y1: number
  x2: number
  y2: number
  occupancy?: number
}

interface WireRouterRoutedEdgeLike {
  id: string
}

export interface WireRouterEdgeViewLike {
  cell?: { id?: string }
  graph?: {
    getNodes?: () => WireRouterObstacleNodeLike[]
    getEdges?: () => WireRouterRoutedEdgeLike[]
    findViewByCell?: (edge: WireRouterRoutedEdgeLike) => WireRouterRoutedViewLike | null
  }
  sourceAnchor?: WireRouterPoint
  targetAnchor?: WireRouterPoint
}

export interface WireRouterRoutedViewLike {
  routePoints?: WireRouterPoint[]
  sourcePoint?: WireRouterPoint
  targetPoint?: WireRouterPoint
  sourceAnchor?: WireRouterPoint
  targetAnchor?: WireRouterPoint
}

export type X6RouterFn = (
  this: unknown,
  vertices: WireRouterPoint[],
  options: Record<string, unknown>,
  edgeView: unknown,
) => WireRouterPoint[] | null | undefined

const DIRECTION_NAMES: readonly WireRouterDirection[] = ['right', 'left', 'bottom', 'top']
const NONE_DIRECTION = DIRECTION_NAMES.length
const DIRECTION_INDEX: Record<WireRouterDirection, number> = {
  right: 0,
  left: 1,
  bottom: 2,
  top: 3,
}
const OPPOSITE_DIRECTION_INDEX = [1, 0, 3, 2]
/**
 * Extra obstacle inflation for the protruding device ports (r=4 circles with a
 * 1.5px stroke centred on the device boundary → ~4.75px outside the body),
 * added on top of the configured wire clearance.
 */
export const PORT_ROUTING_CLEARANCE = 5
const DELTA_X = [1, -1, 0, 0]
const DELTA_Y = [0, 0, 1, -1]
const MAX_GRID_POINTS = 60000
const MAX_EXPANSIONS = 30000
// Reusable generation-stamped A* scratch buffers eliminate megabytes of
// per-wire Float64Array / Int32Array allocations and fill() sweeps.
const MAX_SCRATCH_STATES = MAX_GRID_POINTS * 5
let scratchStamp = 1
let scratchStateStamp = new Uint32Array(0)
let scratchGScore = new Float64Array(0)
let scratchParent = new Int32Array(0)
let scratchClosed = new Uint32Array(0)

function acquireAStarScratch(stateCount: number): {
  stamp: number
  stateStamp: Uint32Array
  gScore: Float64Array
  parent: Int32Array
  closed: Uint32Array
} {
  if (stateCount > scratchStateStamp.length && stateCount <= MAX_SCRATCH_STATES) {
    const capacity = Math.min(MAX_SCRATCH_STATES, Math.max(stateCount, 4096))
    scratchStateStamp = new Uint32Array(capacity)
    scratchGScore = new Float64Array(capacity)
    scratchParent = new Int32Array(capacity)
    scratchClosed = new Uint32Array(capacity)
    scratchStamp = 1
  }
  if (stateCount > scratchStateStamp.length) {
    return {
      stamp: 1,
      stateStamp: new Uint32Array(stateCount),
      gScore: new Float64Array(stateCount),
      parent: new Int32Array(stateCount),
      closed: new Uint32Array(stateCount),
    }
  }
  scratchStamp += 1
  if (scratchStamp >= 0xffffffff) {
    scratchStateStamp.fill(0)
    scratchClosed.fill(0)
    scratchStamp = 1
  }
  return {
    stamp: scratchStamp,
    stateStamp: scratchStateStamp,
    gScore: scratchGScore,
    parent: scratchParent,
    closed: scratchClosed,
  }
}

let scratchBlockedVerts = new Uint8Array(0)
let scratchHBlocked = new Uint8Array(0)
let scratchVBlocked = new Uint8Array(0)

function acquireObstacleRaster(
  gridSize: number,
  hSize: number,
  vSize: number,
): { blockedVerts: Uint8Array; hBlocked: Uint8Array; vBlocked: Uint8Array } {
  if (gridSize > scratchBlockedVerts.length) scratchBlockedVerts = new Uint8Array(gridSize)
  if (hSize > scratchHBlocked.length) scratchHBlocked = new Uint8Array(hSize)
  if (vSize > scratchVBlocked.length) scratchVBlocked = new Uint8Array(vSize)
  scratchBlockedVerts.fill(0, 0, gridSize)
  scratchHBlocked.fill(0, 0, hSize)
  scratchVBlocked.fill(0, 0, vSize)
  return { blockedVerts: scratchBlockedVerts, hBlocked: scratchHBlocked, vBlocked: scratchVBlocked }
}
// Bound preprocessing for pathological graphs. Explicit inputs retain their
// original order, making truncation deterministic.
const MAX_OCCUPIED_SEGMENTS = 4096

interface GridPoint {
  ix: number
  iy: number
}

interface RouteSearchLimits {
  maxGridPoints?: number
  maxExpansions?: number
}

interface HeapEntry {
  f: number
  state: number
}

class MinHeap {
  private readonly items: HeapEntry[] = []

  get size(): number {
    return this.items.length
  }

  push(f: number, state: number): void {
    const items = this.items
    items.push({ f, state })
    let index = items.length - 1
    while (index > 0) {
      const parentIndex = (index - 1) >> 1
      if (items[parentIndex].f <= items[index].f) break
      const tmp = items[parentIndex]
      items[parentIndex] = items[index]
      items[index] = tmp
      index = parentIndex
    }
  }

  pop(): HeapEntry | undefined {
    const items = this.items
    if (items.length === 0) return undefined
    const top = items[0]
    const last = items.pop()
    if (last && items.length > 0) {
      items[0] = last
      let index = 0
      for (;;) {
        const left = index * 2 + 1
        const right = left + 1
        let smallest = index
        if (left < items.length && items[left].f < items[smallest].f) smallest = left
        if (right < items.length && items[right].f < items[smallest].f) smallest = right
        if (smallest === index) break
        const tmp = items[smallest]
        items[smallest] = items[index]
        items[index] = tmp
        index = smallest
      }
    }
    return top
  }
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1000) / 1000
}

function sameCoordinate(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6
}

function resolveStep(options: Record<string, unknown>): number {
  const step = options.step
  if (typeof step === 'number' && Number.isFinite(step) && step > 0) return step
  return 16
}

function resolvePadding(options: Record<string, unknown>): number {
  const padding = options.padding
  if (typeof padding === 'number' && Number.isFinite(padding)) return Math.max(0, padding)
  const box = options.paddingBox as
    { x?: number; y?: number; width?: number; height?: number } | undefined
  if (box && typeof box === 'object') {
    const candidates = [box.x, box.y, box.width, box.height].filter(
      (value): value is number => typeof value === 'number' && Number.isFinite(value),
    )
    if (candidates.length > 0) return Math.max(...candidates.map((value) => Math.abs(value)))
  }
  return 0
}

function resolveStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === 'string')
}

function resolveCongestionPenalty(options: Record<string, unknown>, step: number): number {
  const penalty = options.congestionPenalty
  // Four grid steps make a one-lane detour (distance + two bends) cheaper
  // than sharing the whole lane, while congestion remains a soft cost.
  return typeof penalty === 'number' && Number.isFinite(penalty) && penalty >= 0
    ? penalty
    : step * 4
}

function sanitizeOccupiedSegments(value: unknown): WireRouterOccupiedSegment[] {
  if (!Array.isArray(value)) return []
  const result: WireRouterOccupiedSegment[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const segment = entry as Partial<WireRouterOccupiedSegment>
    const coordinates = [segment.x1, segment.y1, segment.x2, segment.y2]
    if (
      !coordinates.every(
        (coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate),
      )
    ) {
      continue
    }
    const horizontal =
      sameCoordinate(segment.y1!, segment.y2!) && !sameCoordinate(segment.x1!, segment.x2!)
    const vertical =
      sameCoordinate(segment.x1!, segment.x2!) && !sameCoordinate(segment.y1!, segment.y2!)
    if (!horizontal && !vertical) continue
    const occupancy = segment.occupancy
    result.push({
      x1: Math.min(segment.x1!, segment.x2!),
      y1: Math.min(segment.y1!, segment.y2!),
      x2: Math.max(segment.x1!, segment.x2!),
      y2: Math.max(segment.y1!, segment.y2!),
      occupancy:
        typeof occupancy === 'number' && Number.isFinite(occupancy) && occupancy >= 0
          ? Math.min(occupancy, 1e6)
          : 1,
    })
    if (result.length === MAX_OCCUPIED_SEGMENTS) break
  }
  return result
}

/**
 * Read existing rendered wires without invoking any router or mutating cells.
 * X6 v3 stores interior bends in EdgeView.routePoints; sourcePoint/targetPoint
 * (with anchors as fallback) supply the endpoints. Explicit occupiedSegments
 * takes precedence in routeOrthogonalWire, so callers can opt out with [].
 */
export function collectWireOccupiedSegments(
  edgeView: WireRouterEdgeViewLike,
): WireRouterOccupiedSegment[] {
  const graph = edgeView.graph
  if (!graph?.getEdges || !graph.findViewByCell) return []
  const result: WireRouterOccupiedSegment[] = []
  const currentEdgeId = edgeView.cell?.id
  for (const edge of graph.getEdges()) {
    if (currentEdgeId != null && edge.id === currentEdgeId) continue
    const view = graph.findViewByCell(edge)
    if (!view?.routePoints) continue
    const start = view.sourcePoint ?? view.sourceAnchor
    const end = view.targetPoint ?? view.targetAnchor
    const points = start ? [start, ...view.routePoints, ...(end ? [end] : [])] : view.routePoints
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i]
      const b = points[i + 1]
      if (!sameCoordinate(a.x, b.x) && !sameCoordinate(a.y, b.y)) continue
      result.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
      if (result.length === MAX_OCCUPIED_SEGMENTS) return result
    }
  }
  return result
}

function upperBound(values: number[], target: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] <= target) low = middle + 1
    else high = middle
  }
  return low
}

function lowerBound(values: number[], target: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] < target) low = middle + 1
    else high = middle
  }
  return low
}

/**
 * Precompute soft costs for every oriented grid edge in O(n log n + segments),
 * where n is the number of axis lines. This avoids scanning all wires at every
 * A* expansion and keeps MAX_EXPANSIONS effective on large drawings.
 */
function buildCongestionCosts(
  xs: number[],
  ys: number[],
  occupied: WireRouterOccupiedSegment[],
  penalty: number,
): Float64Array {
  const nx = xs.length
  const ny = ys.length
  const horizontalCosts = new Float64Array((nx - 1) * ny)
  const verticalCosts = new Float64Array(nx * (ny - 1))
  const horizontal = new Map<number, WireRouterOccupiedSegment[]>()
  const vertical = new Map<number, WireRouterOccupiedSegment[]>()
  for (const segment of occupied) {
    const horizontalLane = sameCoordinate(segment.y1, segment.y2)
    const lane = roundCoordinate(horizontalLane ? segment.y1 : segment.x1)
    const groups = horizontalLane ? horizontal : vertical
    const group = groups.get(lane)
    if (group) group.push(segment)
    else groups.set(lane, [segment])
  }

  const fillAxis = (
    crossLines: number[],
    groups: Map<number, WireRouterOccupiedSegment[]>,
    costs: Float64Array,
    acrossCount: number,
    horizontalAxis: boolean,
  ): void => {
    const edgeCount = crossLines.length - 1
    for (const [lane, segments] of groups) {
      const laneIndex = lowerBound(crossLines, lane)
      const crossIndex =
        laneIndex < crossLines.length && sameCoordinate(crossLines[laneIndex], lane)
          ? laneIndex
          : laneIndex > 0 && sameCoordinate(crossLines[laneIndex - 1], lane)
            ? laneIndex - 1
            : -1
      if (crossIndex < 0) continue
      const differences = new Float64Array(edgeCount + 1)
      const partialCosts = new Float64Array(edgeCount)
      for (const segment of segments) {
        const lo = Math.max(crossLines[0], horizontalAxis ? segment.x1 : segment.y1)
        const hi = Math.min(
          crossLines[crossLines.length - 1],
          horizontalAxis ? segment.x2 : segment.y2,
        )
        if (hi <= lo) continue
        const left = lowerBound(crossLines, lo) - 1
        const right = lowerBound(crossLines, hi) - 1
        if (left >= edgeCount || right < 0) continue
        const weight = segment.occupancy ?? 1
        if (left === right) {
          partialCosts[left] +=
            weight *
            Math.max(0, Math.min(crossLines[left + 1], hi) - Math.max(crossLines[left], lo))
          continue
        }
        partialCosts[left] += weight * (crossLines[left + 1] - lo)
        partialCosts[right] += weight * (hi - crossLines[right])
        if (right > left + 1) {
          differences[left + 1] += weight
          differences[right] -= weight
        }
      }
      let count = 0
      for (let edge = 0; edge < edgeCount; edge += 1) {
        count += differences[edge]
        const index = horizontalAxis
          ? crossIndex * edgeCount + edge
          : edge * acrossCount + crossIndex
        costs[index] =
          penalty * (partialCosts[edge] + count * (crossLines[edge + 1] - crossLines[edge]))
      }
    }
  }

  fillAxis(xs, horizontal, horizontalCosts, ny, true)
  fillAxis(ys, vertical, verticalCosts, nx, false)
  const costs = new Float64Array(horizontalCosts.length + verticalCosts.length)
  costs.set(horizontalCosts)
  costs.set(verticalCosts, horizontalCosts.length)
  return costs
}

function resolveDirection(value: unknown): number | null {
  const candidate = Array.isArray(value) ? value[0] : value
  if (typeof candidate !== 'string') return null
  const index = DIRECTION_NAMES.indexOf(candidate as WireRouterDirection)
  return index >= 0 ? index : null
}

export function collectWireObstacleBoxes(
  edgeView: WireRouterEdgeViewLike,
  options: { excludeNodes?: string[]; excludeShapes?: string[]; padding?: number },
): WireRouterObstacleBox[] {
  const excludedNodes = new Set(options.excludeNodes ?? [])
  const excludedShapes = new Set(options.excludeShapes ?? [])
  const padding = options.padding ?? 0
  const boxes: WireRouterObstacleBox[] = []
  const nodes = edgeView.graph?.getNodes?.() ?? []
  for (const node of nodes) {
    if (excludedNodes.has(node.id)) continue
    if (node.shape && excludedShapes.has(node.shape)) continue
    if (typeof node.isVisible === 'function' && !node.isVisible()) continue
    const bbox = node.getBBox()
    if (!bbox || bbox.width <= 0 || bbox.height <= 0) continue
    if (
      ![bbox.x, bbox.y, bbox.width, bbox.height].every(
        (coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate),
      )
    ) {
      continue
    }
    boxes.push({
      x1: bbox.x - padding,
      y1: bbox.y - padding,
      x2: bbox.x + bbox.width + padding,
      y2: bbox.y + bbox.height + padding,
    })
  }
  return boxes
}

function buildAxisLines(
  anchor: number,
  extra: number,
  min: number,
  max: number,
  step: number,
): number[] {
  const lines: number[] = []
  const startK = Math.ceil((min - anchor) / step)
  const endK = Math.floor((max - anchor) / step)
  for (let k = startK; k <= endK; k += 1) lines.push(roundCoordinate(anchor + k * step))
  lines.push(roundCoordinate(extra))
  lines.sort((a, b) => a - b)
  const unique: number[] = []
  for (const line of lines) {
    if (unique.length === 0 || !sameCoordinate(line, unique[unique.length - 1])) unique.push(line)
  }
  return unique
}

function simplifyOrthogonal(points: WireRouterPoint[]): WireRouterPoint[] {
  const result: WireRouterPoint[] = []
  for (const point of points) {
    const last = result[result.length - 1]
    if (last && sameCoordinate(last.x, point.x) && sameCoordinate(last.y, point.y)) continue
    result.push({ x: point.x, y: point.y })
    while (result.length >= 3) {
      const a = result[result.length - 3]
      const b = result[result.length - 2]
      const c = result[result.length - 1]
      const collinear =
        (sameCoordinate(a.x, b.x) && sameCoordinate(b.x, c.x)) ||
        (sameCoordinate(a.y, b.y) && sameCoordinate(b.y, c.y))
      if (!collinear) break
      result.splice(result.length - 2, 1)
    }
  }
  return result
}

function lastDirectionIndex(points: WireRouterPoint[]): number | null {
  if (points.length < 2) return null
  const a = points[points.length - 2]
  const b = points[points.length - 1]
  if (!sameCoordinate(a.x, b.x)) return b.x > a.x ? 0 : 1
  if (!sameCoordinate(a.y, b.y)) return b.y > a.y ? 2 : 3
  return null
}

function findStubPoint(
  anchor: WireRouterPoint,
  direction: number,
  xs: number[],
  ys: number[],
  step: number,
  isBlocked: (ix: number, iy: number) => boolean,
): GridPoint | null {
  const horizontal = direction === DIRECTION_INDEX.right || direction === DIRECTION_INDEX.left
  const lines = horizontal ? xs : ys
  const crossLines = horizontal ? ys : xs
  const anchorLine = roundCoordinate(horizontal ? anchor.x : anchor.y)
  const crossLine = roundCoordinate(horizontal ? anchor.y : anchor.x)
  const anchorIndex = lines.findIndex((value) => sameCoordinate(value, anchorLine))
  const crossIndex = crossLines.findIndex((value) => sameCoordinate(value, crossLine))
  if (anchorIndex < 0 || crossIndex < 0) return null
  const delta = direction === DIRECTION_INDEX.right || direction === DIRECTION_INDEX.bottom ? 1 : -1
  const minDistance = step / 2 - 1e-6
  for (let i = anchorIndex + delta; i >= 0 && i < lines.length; i += delta) {
    if (Math.abs(lines[i] - anchorLine) < minDistance) continue
    const ix = horizontal ? i : crossIndex
    const iy = horizontal ? crossIndex : i
    if (!isBlocked(ix, iy)) return { ix, iy }
  }
  return null
}

function findNearestAccessible(
  point: GridPoint,
  xs: number[],
  ys: number[],
  isBlocked: (ix: number, iy: number) => boolean,
): GridPoint | null {
  const nx = xs.length
  const ny = ys.length
  let best: GridPoint | null = null
  let bestDistance = Infinity
  for (let k = 1; k <= 12; k += 1) {
    const candidates: GridPoint[] = [
      { ix: point.ix + k, iy: point.iy },
      { ix: point.ix - k, iy: point.iy },
      { ix: point.ix, iy: point.iy + k },
      { ix: point.ix, iy: point.iy - k },
    ]
    for (const candidate of candidates) {
      if (candidate.ix < 0 || candidate.ix >= nx || candidate.iy < 0 || candidate.iy >= ny) continue
      if (isBlocked(candidate.ix, candidate.iy)) continue
      const distance =
        Math.abs(xs[candidate.ix] - xs[point.ix]) + Math.abs(ys[candidate.iy] - ys[point.iy])
      if (distance < bestDistance) {
        bestDistance = distance
        best = candidate
      }
    }
    if (best) return best
  }
  return best
}

function routeOrthogonalSegment(
  from: WireRouterPoint,
  to: WireRouterPoint,
  step: number,
  obstacles: WireRouterObstacleBox[],
  startDirection: number | null,
  endOutwardDirection: number | null,
  forbidFirstDirection: number | null,
  occupied: WireRouterOccupiedSegment[],
  congestionPenalty: number,
  limits: RouteSearchLimits = {},
): WireRouterPoint[] | null {
  const fx = roundCoordinate(from.x)
  const fy = roundCoordinate(from.y)
  const tx = roundCoordinate(to.x)
  const ty = roundCoordinate(to.y)
  if (
    ![fx, fy, tx, ty].every((coordinate) => Number.isFinite(coordinate)) ||
    Math.abs(fx) > 1e7 ||
    Math.abs(fy) > 1e7 ||
    Math.abs(tx) > 1e7 ||
    Math.abs(ty) > 1e7
  ) {
    return null
  }
  if (sameCoordinate(fx, tx) && sameCoordinate(fy, ty)) {
    return [
      { x: fx, y: fy },
      { x: tx, y: ty },
    ]
  }

  // Corridor bounds: start with the rectangle spanned by both endpoints and
  // grow to cover every obstacle that touches the corridor (with a margin so
  // the route can walk around it).
  const margin = step * 2
  let minX = Math.min(fx, tx) - margin
  let maxX = Math.max(fx, tx) + margin
  let minY = Math.min(fy, ty) - margin
  let maxY = Math.max(fy, ty) + margin
  for (let pass = 0; pass < 6; pass += 1) {
    let changed = false
    for (const box of obstacles) {
      if (box.x2 < minX || box.x1 > maxX || box.y2 < minY || box.y1 > maxY) continue
      if (box.x1 - margin < minX) {
        minX = box.x1 - margin
        changed = true
      }
      if (box.x2 + margin > maxX) {
        maxX = box.x2 + margin
        changed = true
      }
      if (box.y1 - margin < minY) {
        minY = box.y1 - margin
        changed = true
      }
      if (box.y2 + margin > maxY) {
        maxY = box.y2 + margin
        changed = true
      }
    }
    if (!changed) break
  }

  const maxGridPoints = limits.maxGridPoints ?? MAX_GRID_POINTS
  // Avoid allocating enormous axis arrays before the grid-size check below.
  if ((maxX - minX) / step + (maxY - minY) / step > maxGridPoints * 4) return null
  const xs = buildAxisLines(fx, tx, minX, maxX, step)
  const ys = buildAxisLines(fy, ty, minY, maxY, step)
  const nx = xs.length
  const ny = ys.length
  if (nx < 2 || ny < 2 || nx * ny > maxGridPoints) return null

  const corridorObstacles: WireRouterObstacleBox[] = []
  for (const box of obstacles) {
    if (box.x2 < minX || box.x1 > maxX || box.y2 < minY || box.y1 > maxY) continue
    corridorObstacles.push(box)
  }

  // Pre-rasterize obstacle boxes onto reusable grid buffers once so A*
  // checks run in O(1) instead of scanning every obstacle per expansion.
  const gridSize = nx * ny
  const { blockedVerts, hBlocked, vBlocked } = acquireObstacleRaster(
    gridSize,
    (nx - 1) * ny,
    nx * (ny - 1),
  )
  for (const box of corridorObstacles) {
    const vxStart = upperBound(xs, box.x1)
    const vxEnd = lowerBound(xs, box.x2)
    const vyStart = upperBound(ys, box.y1)
    const vyEnd = lowerBound(ys, box.y2)
    for (let iy = vyStart; iy < vyEnd; iy += 1) {
      const row = iy * nx
      for (let ix = vxStart; ix < vxEnd; ix += 1) blockedVerts[row + ix] = 1
    }
    const hxStart = Math.max(0, vxStart - 1)
    const hxEnd = Math.min(nx - 1, vxEnd)
    for (let iy = vyStart; iy < vyEnd; iy += 1) {
      const row = iy * (nx - 1)
      for (let ix = hxStart; ix < hxEnd; ix += 1) hBlocked[row + ix] = 1
    }
    const hyStart = Math.max(0, vyStart - 1)
    const hyEnd = Math.min(ny - 1, vyEnd)
    for (let iy = hyStart; iy < hyEnd; iy += 1) {
      const row = iy * nx
      for (let ix = vxStart; ix < vxEnd; ix += 1) vBlocked[row + ix] = 1
    }
  }

  const congestionCosts =
    occupied.length > 0 ? buildCongestionCosts(xs, ys, occupied, congestionPenalty) : null
  const isBlocked = (ix: number, iy: number): boolean => blockedVerts[iy * nx + ix] === 1
  const segmentBlocked = (ix1: number, iy1: number, ix2: number, iy2: number): boolean =>
    ix1 === ix2
      ? vBlocked[Math.min(iy1, iy2) * nx + ix1] === 1
      : hBlocked[iy1 * (nx - 1) + Math.min(ix1, ix2)] === 1

  let start: GridPoint | null
  if (startDirection != null) {
    start = findStubPoint(from, startDirection, xs, ys, step, isBlocked)
  } else {
    const ix = xs.findIndex((value) => sameCoordinate(value, fx))
    const iy = ys.findIndex((value) => sameCoordinate(value, fy))
    if (ix < 0 || iy < 0) return null
    start = isBlocked(ix, iy) ? findNearestAccessible({ ix, iy }, xs, ys, isBlocked) : { ix, iy }
  }
  if (!start) return null

  let goal: GridPoint | null
  if (endOutwardDirection != null) {
    goal = findStubPoint(to, endOutwardDirection, xs, ys, step, isBlocked)
  } else {
    const ix = xs.findIndex((value) => sameCoordinate(value, tx))
    const iy = ys.findIndex((value) => sameCoordinate(value, ty))
    if (ix < 0 || iy < 0) return null
    goal = isBlocked(ix, iy) ? findNearestAccessible({ ix, iy }, xs, ys, isBlocked) : { ix, iy }
  }
  if (!goal) return null

  const stateCount = nx * ny * 5
  const { stamp, stateStamp, gScore, parent, closed } = acquireAStarScratch(stateCount)
  const heap = new MinHeap()
  const heuristic = (ix: number, iy: number): number =>
    Math.abs(xs[ix] - xs[goal.ix]) + Math.abs(ys[iy] - ys[goal.iy])
  const startState = (start.iy * nx + start.ix) * 5 + (startDirection ?? NONE_DIRECTION)
  stateStamp[startState] = stamp
  gScore[startState] = 0
  parent[startState] = -1
  heap.push(heuristic(start.ix, start.iy), startState)

  const bendPenalty = step / 2
  let expansions = 0
  let goalState = -1
  const maxExpansions = limits.maxExpansions ?? MAX_EXPANSIONS
  while (heap.size > 0 && expansions < maxExpansions) {
    const entry = heap.pop()
    if (!entry) break
    const state = entry.state
    if (closed[state] === stamp) continue
    closed[state] = stamp
    expansions += 1
    const pointIndex = Math.floor(state / 5)
    const direction = state - pointIndex * 5
    const ix = pointIndex % nx
    const iy = Math.floor(pointIndex / nx)
    if (ix === goal.ix && iy === goal.iy) {
      goalState = state
      break
    }
    const g = stateStamp[state] === stamp ? gScore[state] : Infinity
    for (let d = 0; d < 4; d += 1) {
      if (direction !== NONE_DIRECTION && d === OPPOSITE_DIRECTION_INDEX[direction]) continue
      if (
        direction === NONE_DIRECTION &&
        forbidFirstDirection != null &&
        d === forbidFirstDirection
      ) {
        continue
      }
      const nix = ix + DELTA_X[d]
      const niy = iy + DELTA_Y[d]
      if (nix < 0 || nix >= nx || niy < 0 || niy >= ny) continue
      if (isBlocked(nix, niy)) continue
      if (segmentBlocked(ix, iy, nix, niy)) continue
      const distance = Math.abs(xs[nix] - xs[ix]) + Math.abs(ys[niy] - ys[iy])
      const bend = direction === NONE_DIRECTION || direction === d ? 0 : bendPenalty
      let congestion = 0
      if (congestionCosts) {
        const horizontalEdge = d === DIRECTION_INDEX.right || d === DIRECTION_INDEX.left
        const index = horizontalEdge
          ? iy * (nx - 1) + Math.min(ix, nix)
          : nx * ny + Math.min(iy, niy) * nx + ix
        congestion = congestionCosts[index]
      }
      const candidateG = g + distance + bend + congestion
      const nextState = (niy * nx + nix) * 5 + d
      const prevG = stateStamp[nextState] === stamp ? gScore[nextState] : Infinity
      if (candidateG < prevG) {
        stateStamp[nextState] = stamp
        gScore[nextState] = candidateG
        parent[nextState] = state
        heap.push(candidateG + heuristic(nix, niy), nextState)
      }
    }
  }
  if (goalState < 0) return null

  const path: GridPoint[] = []
  let cursor = goalState
  for (;;) {
    const pointIndex = Math.floor(cursor / 5)
    path.push({ ix: pointIndex % nx, iy: Math.floor(pointIndex / nx) })
    if (cursor === startState) break
    const previous = parent[cursor]
    if (previous < 0) return null
    cursor = previous
  }
  path.reverse()
  const points: WireRouterPoint[] = [
    { x: fx, y: fy },
    ...path.map((point) => ({ x: xs[point.ix], y: ys[point.iy] })),
    { x: tx, y: ty },
  ]
  return simplifyOrthogonal(points)
}

/**
 * Route an orthogonal wire from `edgeView.sourceAnchor` through the optional
 * user waypoints to `edgeView.targetAnchor`. Returns the intermediate bend
 * points (X6 router contract: anchors excluded), or null when no route exists.
 *
 * Options: `step` (grid pitch, default 16), `padding`, `excludeNodes`,
 * `excludeShapes`, `startDirections`/`endDirections`, `occupiedSegments`
 * (horizontal/vertical {x1,y1,x2,y2,occupancy?} intervals) and
 * `congestionPenalty` (cost per occupied grid unit, default step * 4).
 * Occupancy is soft; device obstacles remain hard. When occupiedSegments is
 * omitted, existing rendered graph edges are read as a best-effort fallback.
 */
export function routeOrthogonalWire(
  edgeView: WireRouterEdgeViewLike,
  vertices: WireRouterPoint[],
  options: Record<string, unknown>,
): WireRouterPoint[] | null {
  const source = edgeView.sourceAnchor
  const target = edgeView.targetAnchor
  if (!source || !target) return null
  const step = resolveStep(options)
  const padding = resolvePadding(options)
  const obstacles = collectWireObstacleBoxes(edgeView, {
    excludeNodes: resolveStringList(options.excludeNodes),
    excludeShapes: resolveStringList(options.excludeShapes),
    // Device ports are drawn as r=4 circles (1.5px stroke) centred on the
    // device boundary, protruding ~4.75px outside the body. Inflate the
    // obstacle footprint so a wire squeezing past a device never runs across
    // its ports (which reads as a connection and lets the wire's 10px hit
    // path swallow the port's pointer target).
    padding: padding + PORT_ROUTING_CLEARANCE,
  })
  const startDirection =
    resolveDirection(options.startDirections) ?? resolveDirection(options.sourceDirection)
  const endOutwardDirection =
    resolveDirection(options.endDirections) ?? resolveDirection(options.targetDirection)
  const occupied = Array.isArray(options.occupiedSegments)
    ? sanitizeOccupiedSegments(options.occupiedSegments)
    : collectWireOccupiedSegments(edgeView)
  const congestionPenalty = resolveCongestionPenalty(options, step)
  const points: WireRouterPoint[] = [
    { x: source.x, y: source.y },
    ...vertices.map((vertex) => ({ x: vertex.x, y: vertex.y })),
    { x: target.x, y: target.y },
  ]
  const route: WireRouterPoint[] = [points[0]]
  let previousDirection: number | null = null
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i]
    const to = points[i + 1]
    const isFirst = i === 0
    const isLast = i === points.length - 2
    const segment = routeOrthogonalSegment(
      from,
      to,
      step,
      obstacles,
      isFirst ? startDirection : null,
      isLast ? endOutwardDirection : null,
      isFirst || previousDirection == null ? null : OPPOSITE_DIRECTION_INDEX[previousDirection],
      // Preserve the original search and output byte-for-byte on the no-data
      // path, including baseline test expectations and fallback performance.
      occupied,
      congestionPenalty,
    )
    if (!segment) return null
    for (let k = 1; k < segment.length; k += 1) route.push(segment[k])
    previousDirection = lastDirectionIndex(segment) ?? previousDirection
  }
  const simplified = simplifyOrthogonal(route)
  return simplified.slice(1, -1)
}

export const ELECANVS_FAST_ORTH_ROUTER = 'elecanvs-fast-orth'
const FAST_MAX_WAYPOINTS = 64
const FAST_MAX_EXPANSIONS = 256
const FAST_MAX_GRID_POINTS = 16384
const FAST_MAX_DETOUR_LANES = 24

function finitePoint(point: WireRouterPoint | undefined | null): point is WireRouterPoint {
  return Boolean(
    point &&
    typeof point.x === 'number' &&
    Number.isFinite(point.x) &&
    typeof point.y === 'number' &&
    Number.isFinite(point.y) &&
    Math.abs(point.x) <= 1e7 &&
    Math.abs(point.y) <= 1e7,
  )
}

function pointInsideBox(point: WireRouterPoint, box: WireRouterObstacleBox): boolean {
  return point.x >= box.x1 && point.x <= box.x2 && point.y >= box.y1 && point.y <= box.y2
}

/** Strict interior intersection: touching a clearance boundary is allowed. */
function fastSegmentClear(
  from: WireRouterPoint,
  to: WireRouterPoint,
  obstacles: WireRouterObstacleBox[],
  endpointBoxes: ReadonlySet<WireRouterObstacleBox>,
): boolean {
  const horizontal = sameCoordinate(from.y, to.y)
  const vertical = sameCoordinate(from.x, to.x)
  if (!horizontal && !vertical) return false
  for (const box of obstacles) {
    // Exemption belongs to the real anchors, never an intermediate candidate
    // bend that happens to land inside an unrelated device.
    if (endpointBoxes.has(box)) continue
    if (horizontal) {
      if (
        from.y > box.y1 &&
        from.y < box.y2 &&
        Math.max(from.x, to.x) > box.x1 &&
        Math.min(from.x, to.x) < box.x2
      ) {
        return false
      }
    } else if (
      from.x > box.x1 &&
      from.x < box.x2 &&
      Math.max(from.y, to.y) > box.y1 &&
      Math.min(from.y, to.y) < box.y2
    ) {
      return false
    }
  }
  return true
}

function fastCandidateClear(
  points: WireRouterPoint[],
  obstacles: WireRouterObstacleBox[],
  startDirection: number | null,
  endOutwardDirection: number | null,
  endpointBoxes: ReadonlySet<WireRouterObstacleBox>,
): boolean {
  if (points.length < 2) return false
  const firstDirection = lastDirectionIndex(points.slice(0, 2))
  const lastDirection = lastDirectionIndex(points.slice(-2))
  if (startDirection != null && firstDirection !== startDirection) return false
  if (
    endOutwardDirection != null &&
    (lastDirection == null || lastDirection !== OPPOSITE_DIRECTION_INDEX[endOutwardDirection])
  ) {
    return false
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    if (
      sameCoordinate(points[i].x, points[i + 1].x) &&
      sameCoordinate(points[i].y, points[i + 1].y)
    ) {
      return false
    }
    if (!fastSegmentClear(points[i], points[i + 1], obstacles, endpointBoxes)) return false
  }
  return true
}

function fastCandidateScore(points: WireRouterPoint[]): number {
  let length = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    length += Math.abs(points[i + 1].x - points[i].x) + Math.abs(points[i + 1].y - points[i].y)
  }
  return length + (points.length - 2) * 1024
}

/**
 * Large-diagram router: straight/L/Z candidates first, then a tightly bounded
 * orthogonal A*. It never performs the full manhattan search and deliberately
 * ignores wire congestion: obstacle safety is hard, congestion is optional.
 */
export function routeFastOrthogonalWire(
  edgeView: WireRouterEdgeViewLike,
  vertices: WireRouterPoint[],
  options: Record<string, unknown> = {},
): WireRouterPoint[] | null {
  const source = edgeView?.sourceAnchor
  const target = edgeView?.targetAnchor
  if (!finitePoint(source) || !finitePoint(target)) return null
  const step = Math.min(128, Math.max(8, resolveStep(options)))
  const obstacles =
    getScopedFastOrthObstacleBoxes(edgeView.graph, {
      excludeNodes: resolveStringList(options.excludeNodes),
      excludeShapes: resolveStringList(options.excludeShapes),
      padding: resolvePadding(options) + PORT_ROUTING_CLEARANCE,
    }) ??
    collectWireObstacleBoxes(edgeView, {
      excludeNodes: resolveStringList(options.excludeNodes),
      excludeShapes: resolveStringList(options.excludeShapes),
      padding: resolvePadding(options) + PORT_ROUTING_CLEARANCE,
    })
  const startDirection =
    resolveDirection(options.startDirections) ?? resolveDirection(options.sourceDirection)
  const endOutwardDirection =
    resolveDirection(options.endDirections) ?? resolveDirection(options.targetDirection)
  const waypoints = (Array.isArray(vertices) ? vertices : [])
    .filter(finitePoint)
    .slice(0, FAST_MAX_WAYPOINTS)
    .map((point) => ({ x: point.x, y: point.y }))
  const anchors: WireRouterPoint[] = [
    { x: source.x, y: source.y },
    ...waypoints,
    { x: target.x, y: target.y },
  ]
  const route: WireRouterPoint[] = [anchors[0]]

  const routeSegment = (
    from: WireRouterPoint,
    to: WireRouterPoint,
    first: boolean,
    last: boolean,
  ): boolean => {
    if (sameCoordinate(from.x, to.x) && sameCoordinate(from.y, to.y)) return true
    const endpointBoxes = new Set(
      obstacles.filter((box) => pointInsideBox(from, box) || pointInsideBox(to, box)),
    )
    const segmentStart = first ? startDirection : null
    const segmentEnd = last ? endOutwardDirection : null
    const candidates: WireRouterPoint[][] = [
      [from, to],
      [from, { x: to.x, y: from.y }, to],
      [from, { x: from.x, y: to.y }, to],
    ]
    let best: WireRouterPoint[] | null = null
    let bestScore = Infinity
    for (const candidate of candidates) {
      if (fastCandidateClear(candidate, obstacles, segmentStart, segmentEnd, endpointBoxes)) {
        const score = fastCandidateScore(candidate)
        if (score < bestScore) {
          best = candidate
          bestScore = score
        }
      }
    }
    if (!best) {
      // Deterministic Z-shaped lanes around the obstacles blocking the simple
      // candidates. This resolves most same-axis blocked wires without A*.
      const blocking = obstacles.filter(
        (box) =>
          pointInsideBox(from, box) ||
          pointInsideBox(to, box) ||
          !fastSegmentClear(from, to, [box], endpointBoxes),
      )
      const distanceToBox = (box: WireRouterObstacleBox): number =>
        Math.max(box.x1 - to.x, 0, from.x - box.x2) + Math.max(box.y1 - to.y, 0, from.y - box.y2)
      blocking.sort((a, b) => distanceToBox(a) - distanceToBox(b))
      for (const box of blocking.slice(0, FAST_MAX_DETOUR_LANES)) {
        for (const lane of [box.x1, box.x2]) {
          const candidate = [from, { x: lane, y: from.y }, { x: lane, y: to.y }, to]
          if (fastCandidateClear(candidate, obstacles, segmentStart, segmentEnd, endpointBoxes)) {
            const score = fastCandidateScore(candidate)
            if (score < bestScore) {
              best = candidate
              bestScore = score
            }
          }
        }
        for (const lane of [box.y1, box.y2]) {
          const candidate = [from, { x: from.x, y: lane }, { x: to.x, y: lane }, to]
          if (fastCandidateClear(candidate, obstacles, segmentStart, segmentEnd, endpointBoxes)) {
            const score = fastCandidateScore(candidate)
            if (score < bestScore) {
              best = candidate
              bestScore = score
            }
          }
        }
      }
      // Two-bend Z lanes cannot cross two device rows. Add a small set of
      // three-bend (HVHV/VHVH) lanes around the nearest blockers before A*.
      for (const box of blocking.slice(0, 8)) {
        for (const laneX of [box.x1, box.x2]) {
          for (const laneY of [box.y1, box.y2]) {
            const candidatesX = [
              [from, { x: laneX, y: from.y }, { x: laneX, y: laneY }, { x: to.x, y: laneY }, to],
              [from, { x: from.x, y: laneY }, { x: laneX, y: laneY }, { x: laneX, y: to.y }, to],
            ]
            for (const candidate of candidatesX) {
              if (
                fastCandidateClear(candidate, obstacles, segmentStart, segmentEnd, endpointBoxes)
              ) {
                const score = fastCandidateScore(candidate)
                if (score < bestScore) {
                  best = candidate
                  bestScore = score
                }
              }
            }
          }
        }
      }
    }
    if (!best) {
      // Last resort is still bounded: no full-graph per-edge A* and no
      // obstacle-blind orth fallback. Null lets X6 report an unroutable edge.
      best = routeOrthogonalSegment(
        from,
        to,
        step,
        obstacles,
        segmentStart,
        segmentEnd,
        null,
        [],
        0,
        { maxGridPoints: FAST_MAX_GRID_POINTS, maxExpansions: FAST_MAX_EXPANSIONS },
      )
    }
    if (!best) return false
    for (let i = 1; i < best.length; i += 1) route.push(best[i])
    return true
  }

  for (let i = 0; i < anchors.length - 1; i += 1) {
    if (!routeSegment(anchors[i], anchors[i + 1], i === 0, i === anchors.length - 2)) return null
  }
  return simplifyOrthogonal(route).slice(1, -1)
}

/** Registered X6 router used by forceOrth; idempotent under HMR/tests. */
export function ensureElecanvsFastOrthRouter(): void {
  const registry = routerRegistry
  if (!registry || typeof registry.get !== 'function' || typeof registry.register !== 'function') {
    return
  }
  if (registry.get(ELECANVS_FAST_ORTH_ROUTER)) return
  registry.register(
    ELECANVS_FAST_ORTH_ROUTER,
    function (
      this: unknown,
      vertices: WireRouterPoint[],
      options: Record<string, unknown>,
      edgeView: unknown,
    ) {
      return routeFastOrthogonalWire(edgeView as WireRouterEdgeViewLike, vertices, options ?? {})
    },
    true,
  )
}

/**
 * Fallback router invoked by X6's manhattan router when its own A* search
 * fails. Falls back to X6's `orth` router as a last resort so the edge always
 * receives a route.
 */
function elecanvsManhattanFallback(
  this: unknown,
  vertices: WireRouterPoint[],
  options: Record<string, unknown>,
  edgeView: unknown,
): WireRouterPoint[] {
  const waypoints = Array.isArray(vertices) ? vertices : []
  const routed = routeOrthogonalWire(edgeView as WireRouterEdgeViewLike, waypoints, options ?? {})
  if (routed) return routed
  const orth = routerRegistry?.get('orth') as X6RouterFn | null | undefined
  if (orth) {
    const result = orth.call(this, waypoints, { padding: resolveStep(options ?? {}) }, edgeView)
    if (result) return result
  }
  return waypoints
}

type WrappedRouter = X6RouterFn & { __elecanvsFallbackWrapped?: boolean }

/**
 * Wrap the registered `manhattan` router so its failure path uses the
 * obstacle-aware orthogonal router above. Idempotent (safe for HMR/tests).
 */
export function ensureElecanvsManhattanRouter(): void {
  const registry = routerRegistry
  if (!registry || typeof registry.get !== 'function' || typeof registry.register !== 'function') {
    return
  }
  const current = registry.get('manhattan') as WrappedRouter | null | undefined
  if (current && current.__elecanvsFallbackWrapped) return
  const native = current ?? null
  const wrapped: WrappedRouter = function (this: unknown, vertices, options, edgeView) {
    if (!native) return elecanvsManhattanFallback.call(this, vertices, options, edgeView)
    const result = native.call(
      this,
      vertices,
      { ...(options ?? {}), fallbackRouter: elecanvsManhattanFallback },
      edgeView,
    )
    return result ?? elecanvsManhattanFallback.call(this, vertices, options, edgeView)
  }
  wrapped.__elecanvsFallbackWrapped = true
  registry.register('manhattan', wrapped, true)
}
