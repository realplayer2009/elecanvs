import { routerRegistry as x6RouterRegistry } from '@antv/x6'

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

export interface WireRouterEdgeViewLike {
  graph?: { getNodes?: () => WireRouterObstacleNodeLike[] }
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

interface GridPoint {
  ix: number
  iy: number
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
): WireRouterPoint[] | null {
  const fx = roundCoordinate(from.x)
  const fy = roundCoordinate(from.y)
  const tx = roundCoordinate(to.x)
  const ty = roundCoordinate(to.y)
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

  const xs = buildAxisLines(fx, tx, minX, maxX, step)
  const ys = buildAxisLines(fy, ty, minY, maxY, step)
  const nx = xs.length
  const ny = ys.length
  if (nx < 2 || ny < 2 || nx * ny > MAX_GRID_POINTS) return null

  const blockedCache = new Int8Array(nx * ny)
  const isBlocked = (ix: number, iy: number): boolean => {
    const key = iy * nx + ix
    const cached = blockedCache[key]
    if (cached !== 0) return cached === 2
    const px = xs[ix]
    const py = ys[iy]
    let blocked = false
    for (const box of obstacles) {
      if (px > box.x1 && px < box.x2 && py > box.y1 && py < box.y2) {
        blocked = true
        break
      }
    }
    blockedCache[key] = blocked ? 2 : 1
    return blocked
  }

  const segmentBlocked = (ix1: number, iy1: number, ix2: number, iy2: number): boolean => {
    const x1 = xs[ix1]
    const y1 = ys[iy1]
    const x2 = xs[ix2]
    const y2 = ys[iy2]
    if (sameCoordinate(x1, x2)) {
      const lo = Math.min(y1, y2)
      const hi = Math.max(y1, y2)
      for (const box of obstacles) {
        if (x1 > box.x1 && x1 < box.x2 && hi > box.y1 && lo < box.y2) return true
      }
    } else {
      const lo = Math.min(x1, x2)
      const hi = Math.max(x1, x2)
      for (const box of obstacles) {
        if (y1 > box.y1 && y1 < box.y2 && hi > box.x1 && lo < box.x2) return true
      }
    }
    return false
  }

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
  const gScore = new Float64Array(stateCount)
  gScore.fill(Infinity)
  const parent = new Int32Array(stateCount)
  parent.fill(-1)
  const closed = new Uint8Array(stateCount)
  const heap = new MinHeap()
  const heuristic = (ix: number, iy: number): number =>
    Math.abs(xs[ix] - xs[goal.ix]) + Math.abs(ys[iy] - ys[goal.iy])
  const startState = (start.iy * nx + start.ix) * 5 + (startDirection ?? NONE_DIRECTION)
  gScore[startState] = 0
  heap.push(heuristic(start.ix, start.iy), startState)

  const bendPenalty = step / 2
  let expansions = 0
  let goalState = -1
  while (heap.size > 0 && expansions < MAX_EXPANSIONS) {
    const entry = heap.pop()
    if (!entry) break
    const state = entry.state
    if (closed[state]) continue
    closed[state] = 1
    expansions += 1
    const pointIndex = Math.floor(state / 5)
    const direction = state - pointIndex * 5
    const ix = pointIndex % nx
    const iy = Math.floor(pointIndex / nx)
    if (ix === goal.ix && iy === goal.iy) {
      goalState = state
      break
    }
    const g = gScore[state]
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
      const candidateG = g + distance + bend
      const nextState = (niy * nx + nix) * 5 + d
      if (candidateG < gScore[nextState]) {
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
    )
    if (!segment) return null
    for (let k = 1; k < segment.length; k += 1) route.push(segment[k])
    previousDirection = lastDirectionIndex(segment) ?? previousDirection
  }
  const simplified = simplifyOrthogonal(route)
  return simplified.slice(1, -1)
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
