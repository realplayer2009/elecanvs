import type { Edge, Graph, Node } from '@antv/x6'

export interface RectBox {
  x: number
  y: number
  width: number
  height: number
}

export interface EdgeRedrawCandidate {
  id: string
  sourceId: string | null
  targetId: string | null
  routerName: string | null
  connectorName: string | null
  routeBBox: RectBox | null
}

/** Expand a rectangle outward on every side by `padding` px. */
export function expandRect(rect: RectBox, padding: number): RectBox {
  return {
    x: rect.x - padding,
    y: rect.y - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  }
}

/** Axis-aligned bounding-box intersection check (inclusive of touching edges). */
export function rectsIntersect(a: RectBox, b: RectBox): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  )
}

/** Compute the tight bounding box covering a list of points, or `null` when empty. */
export function bboxFromPoints(points: readonly { x: number; y: number }[]): RectBox | null {
  if (points.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const pt of points) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue
    if (pt.x < minX) minX = pt.x
    if (pt.y < minY) minY = pt.y
    if (pt.x > maxX) maxX = pt.x
    if (pt.y > maxY) maxY = pt.y
  }
  if (!Number.isFinite(minX)) return null
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

export interface AffectedEdgePlan {
  /** Pass 1: directly connected edges and unrelated manhattan edges intersecting moved nodes. */
  routedIds: string[]
  /** Pass 2: jumpover edges crossing any pass-1 edge so crossing arcs stay in sync. */
  jumpoverIds: string[]
}

export interface CollectAffectedEdgesOptions {
  /** Padding around moved/resized node boxes when checking unrelated manhattan wires. */
  nodePadding?: number
  /** Padding around routed edge boxes when finding crossing jumpover edges. */
  crossingPadding?: number
}

/**
 * Determine which edges need a redraw after one or more nodes change geometry.
 *
 * X6's built-in scheduler only invalidates edges directly attached to a moved
 * node, and its `jumpover` connector only re-runs after `cell:mouseup` via
 * `setTimeout`. This planner catches both gaps:
 *   1. Pass 1 refreshes directly connected edges AND unrelated `manhattan`
 *      edges whose route intersects a moved node's old or new bounding box.
 *   2. Pass 2 refreshes `jumpover` edges whose box intersects any pass-1 edge
 *      so crossing arcs update immediately for keyboard nudges, grid snaps,
 *      alignment, undo/redo, and live dragging.
 */
export function collectAffectedEdgeIds(
  edges: readonly EdgeRedrawCandidate[],
  movedNodeIds: ReadonlySet<string>,
  nodeDirtyBoxes: readonly RectBox[],
  options: CollectAffectedEdgesOptions = {},
): AffectedEdgePlan {
  if (movedNodeIds.size === 0 && nodeDirtyBoxes.length === 0) {
    return { routedIds: [], jumpoverIds: [] }
  }
  const nodePadding = options.nodePadding ?? 16
  const crossingPadding = options.crossingPadding ?? 8
  const paddedNodeBoxes = nodeDirtyBoxes.map((box) => expandRect(box, nodePadding))

  const routedSet = new Set<string>()
  const routedBoxes: RectBox[] = []

  for (const edge of edges) {
    const isConnected =
      (edge.sourceId !== null && movedNodeIds.has(edge.sourceId)) ||
      (edge.targetId !== null && movedNodeIds.has(edge.targetId))
    const isManhattan = edge.routerName === 'manhattan' || edge.routerName === null
    const hitsDirtyBox =
      isManhattan &&
      edge.routeBBox !== null &&
      paddedNodeBoxes.some((nodeBox) => rectsIntersect(edge.routeBBox!, nodeBox))

    if (isConnected || hitsDirtyBox) {
      routedSet.add(edge.id)
      if (edge.routeBBox) routedBoxes.push(expandRect(edge.routeBBox, crossingPadding))
    }
  }

  const jumpoverIds: string[] = []
  if (routedBoxes.length > 0) {
    for (const edge of edges) {
      if (routedSet.has(edge.id)) continue
      if (edge.connectorName !== 'jumpover' || !edge.routeBBox) continue
      if (routedBoxes.some((box) => rectsIntersect(edge.routeBBox!, box))) {
        jumpoverIds.push(edge.id)
      }
    }
  }

  return { routedIds: [...routedSet], jumpoverIds }
}

/** Max edge count for live unrelated-edge scanning (matches X6 `orth` LOD threshold). */
export const MAX_EDGES_FOR_OBSTACLE_REDRAW = 200

type EdgeViewLike = {
  sourcePoint?: { x: number; y: number } | null
  targetPoint?: { x: number; y: number } | null
  routePoints?: Array<{ x: number; y: number }> | null
  update?: () => unknown
}

function getEdgeRouterName(edge: Edge): string | null {
  const router = edge.getRouter?.()
  if (typeof router === 'string') return router
  if (router && typeof router === 'object' && 'name' in router) {
    const name = (router as { name?: unknown }).name
    return typeof name === 'string' ? name : null
  }
  return null
}

function getEdgeConnectorName(edge: Edge): string | null {
  const connector = edge.getConnector?.()
  if (typeof connector === 'string') return connector
  if (connector && typeof connector === 'object' && 'name' in connector) {
    const name = (connector as { name?: unknown }).name
    return typeof name === 'string' ? name : null
  }
  return null
}

function readNodeBBox(node: Node): RectBox | null {
  const maybeGetBBox = (node as unknown as { getBBox?: () => RectBox }).getBBox
  if (typeof maybeGetBBox === 'function') {
    const box = maybeGetBBox.call(node)
    if (box && Number.isFinite(box.x) && Number.isFinite(box.y)) return box
  }
  const maybePos = (node as unknown as { getPosition?: () => { x: number; y: number } }).getPosition
  const maybeSize = (node as unknown as { getSize?: () => { width: number; height: number } })
    .getSize
  if (typeof maybePos === 'function' && typeof maybeSize === 'function') {
    const pos = maybePos.call(node)
    const size = maybeSize.call(node)
    return { x: pos.x, y: pos.y, width: size.width, height: size.height }
  }
  return null
}

function readEdgeBBox(edge: Edge, view: EdgeViewLike | null): RectBox | null {
  if (view) {
    const pts: Array<{ x: number; y: number }> = []
    if (view.sourcePoint) pts.push(view.sourcePoint)
    if (Array.isArray(view.routePoints)) pts.push(...view.routePoints)
    if (view.targetPoint) pts.push(view.targetPoint)
    const box = bboxFromPoints(pts)
    if (box) return box
  }
  const maybeGetBBox = (edge as unknown as { getBBox?: () => RectBox }).getBBox
  if (typeof maybeGetBBox === 'function') {
    const box = maybeGetBBox.call(edge)
    if (box && Number.isFinite(box.x) && Number.isFinite(box.y)) return box
  }
  return null
}

/** Snapshot the bounding boxes of specific nodes before mutating them. */
export function captureNodeBBoxes(graph: Graph, nodeIds: Iterable<string>): Map<string, RectBox> {
  const out = new Map<string, RectBox>()
  if (typeof graph.getCellById !== 'function') return out
  for (const id of nodeIds) {
    const cell = graph.getCellById(id)
    if (!cell || typeof cell.isNode !== 'function' || !cell.isNode()) continue
    const box = readNodeBBox(cell)
    if (box) out.set(id, box)
  }
  return out
}

/**
 * Force-refresh edge views affected by moved/resized/rotated nodes.
 * Safe no-op for minimal graph test doubles missing `findViewByCell` or `getEdges`.
 */
export function refreshEdgesAfterNodeMove(
  graph: Graph,
  movedNodeIds: Iterable<string>,
  previousBBoxes?: ReadonlyMap<string, RectBox>,
  options: { includeJumpovers?: boolean; includeObstacleHits?: boolean } = {},
): AffectedEdgePlan {
  const empty: AffectedEdgePlan = { routedIds: [], jumpoverIds: [] }
  if (typeof graph.findViewByCell !== 'function' || typeof graph.getEdges !== 'function') {
    return empty
  }
  const movedSet = new Set(movedNodeIds)
  if (movedSet.size === 0) return empty

  const allEdges = graph.getEdges()
  if (allEdges.length === 0) return empty

  const includeObstacleHits =
    options.includeObstacleHits ?? allEdges.length <= MAX_EDGES_FOR_OBSTACLE_REDRAW
  const includeJumpovers =
    options.includeJumpovers ?? allEdges.length <= MAX_EDGES_FOR_OBSTACLE_REDRAW

  const dirtyBoxes: RectBox[] = []
  if (includeObstacleHits) {
    for (const id of movedSet) {
      const prev = previousBBoxes?.get(id)
      if (prev) dirtyBoxes.push(prev)
      const cell = graph.getCellById(id)
      if (cell?.isNode()) {
        const next = readNodeBBox(cell)
        if (next) dirtyBoxes.push(next)
      }
    }
  }

  const views = new Map<string, EdgeViewLike>()
  const candidates: EdgeRedrawCandidate[] = []
  for (const edge of allEdges) {
    const view = graph.findViewByCell(edge) as EdgeViewLike | null
    if (view) views.set(edge.id, view)
    candidates.push({
      id: edge.id,
      sourceId: edge.getSourceCellId?.() || null,
      targetId: edge.getTargetCellId?.() || null,
      routerName: getEdgeRouterName(edge),
      connectorName: includeJumpovers ? getEdgeConnectorName(edge) : null,
      routeBBox: includeObstacleHits || includeJumpovers ? readEdgeBBox(edge, view) : null,
    })
  }

  const plan = collectAffectedEdgeIds(candidates, movedSet, dirtyBoxes)
  const extraJumpoverSet = new Set<string>(plan.jumpoverIds)

  // Pass 1: recompute directly connected + intersecting manhattan edges.
  const updatedBoxes: RectBox[] = []
  for (const id of plan.routedIds) {
    const view = views.get(id)
    view?.update?.()
    if (includeJumpovers) {
      const edge = graph.getCellById(id)
      if (edge?.isEdge()) {
        const box = readEdgeBBox(edge, view ?? null)
        if (box) updatedBoxes.push(expandRect(box, 8))
      }
    }
  }

  // Pass 2: include jumpover edges crossing the *newly routed* positions as well.
  if (includeJumpovers && updatedBoxes.length > 0) {
    for (const candidate of candidates) {
      if (extraJumpoverSet.has(candidate.id) || plan.routedIds.includes(candidate.id)) continue
      if (candidate.connectorName !== 'jumpover' || !candidate.routeBBox) continue
      if (updatedBoxes.some((box) => rectsIntersect(candidate.routeBBox!, box))) {
        extraJumpoverSet.add(candidate.id)
      }
    }
  }

  const finalJumpoverIds = [...extraJumpoverSet]
  for (const id of finalJumpoverIds) {
    views.get(id)?.update?.()
  }

  return { routedIds: plan.routedIds, jumpoverIds: finalJumpoverIds }
}
