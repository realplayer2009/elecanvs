/**
 * Lightweight crossing scorer for ELK orthogonal edge routes.
 *
 * `runElkAutoLayout` may try several layered-layout option sets for a document
 * and keep the one with the fewest crossings. Rendering every candidate to the
 * DOM would be far too slow, so the score is computed directly from the
 * `sections` ELK returns for each edge (startPoint → bendPoints → endPoint).
 *
 * Only proper horizontal/vertical crossings between *different* edges count;
 * collinear overlaps (shared trunks) and touching endpoints are ignored.
 */

export interface ElkRoutePoint {
  x: number
  y: number
}

export interface ElkRouteSection {
  startPoint?: ElkRoutePoint
  bendPoints?: ElkRoutePoint[]
  endPoint?: ElkRoutePoint
}

export interface ElkRouteEdge {
  id: string
  sections?: ElkRouteSection[]
}

interface Segment {
  x1: number
  y1: number
  x2: number
  y2: number
  horizontal: boolean
}

function toSegments(edge: ElkRouteEdge): Segment[] {
  const segments: Segment[] = []
  for (const section of edge.sections ?? []) {
    const points: ElkRoutePoint[] = []
    if (section.startPoint) points.push(section.startPoint)
    for (const bend of section.bendPoints ?? []) points.push(bend)
    if (section.endPoint) points.push(section.endPoint)
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1]
      const b = points[i]
      if (a.x === b.x && a.y === b.y) continue
      if (a.x === b.x) {
        segments.push({
          x1: a.x,
          y1: Math.min(a.y, b.y),
          x2: a.x,
          y2: Math.max(a.y, b.y),
          horizontal: false,
        })
      } else if (a.y === b.y) {
        segments.push({
          x1: Math.min(a.x, b.x),
          y1: a.y,
          x2: Math.max(a.x, b.x),
          y2: a.y,
          horizontal: true,
        })
      }
      // Non-orthogonal segments never appear with ORTHOGONAL edge routing.
    }
  }
  return segments
}

/** Count distinct interior crossing points between pairs of different edges. */
export function countRouteCrossings(edges: ElkRouteEdge[]): number {
  const all = edges.map(toSegments)
  let total = 0
  for (let i = 0; i < all.length; i += 1) {
    for (let j = i + 1; j < all.length; j += 1) {
      const hits = new Set<string>()
      for (const a of all[i]) {
        for (const b of all[j]) {
          if (a.horizontal === b.horizontal) continue
          const h = a.horizontal ? a : b
          const v = a.horizontal ? b : a
          if (v.x1 > h.x1 && v.x1 < h.x2 && h.y1 > v.y1 && h.y1 < v.y2) {
            hits.add(`${Math.round(v.x1 * 10)}:${Math.round(h.y1 * 10)}`)
          }
        }
      }
      total += hits.size
    }
  }
  return total
}

/**
 * Total length (px) of collinear overlaps between segments of different edges.
 * Same-net wires sharing a trunk count here too: the scorer does not know
 * nets, and long shared runs are what the audit reports as `overlapCrossings`.
 */
export function countRouteOverlapLength(edges: ElkRouteEdge[]): number {
  const all = edges.map(toSegments)
  let total = 0
  for (let i = 0; i < all.length; i += 1) {
    for (let j = i + 1; j < all.length; j += 1) {
      for (const a of all[i]) {
        for (const b of all[j]) {
          if (a.horizontal !== b.horizontal) continue
          if (a.horizontal) {
            if (Math.abs(a.y1 - b.y1) > 0.5) continue
            total += Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1))
          } else {
            if (Math.abs(a.x1 - b.x1) > 0.5) continue
            total += Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1))
          }
        }
      }
    }
  }
  return total
}

export interface RouteScore {
  crossings: number
  overlap: number
}

export function scoreRoutes(edges: ElkRouteEdge[]): RouteScore {
  return { crossings: countRouteCrossings(edges), overlap: countRouteOverlapLength(edges) }
}

/** Bounds of the laid-out nodes, in ELK coordinates. */
export interface ElkLayoutGeometry {
  width: number
  height: number
  nodeCount?: number
  nodeArea?: number
}

export interface LayoutRouteScore extends RouteScore {
  aspectRatioPenalty: number
  compactnessPenalty: number
  spanPenalty: number
  total: number
}

/**
 * Candidate score, deliberately weighted below one crossing:
 *
 *   crossings + overlap/1000 + aspectRatioPenalty + compactnessPenalty + spanPenalty
 *   aspectRatioPenalty = min(0.5, abs(log((width / height) / target)) * 0.25)
 *   compactnessPenalty = max(0, 0.3 - nodeArea / (width * height)) * 0.1
 *   spanPenalty = min(0.2, max(0, log2(max(width, height) / max(400, 180*sqrt(nodeCount)))) * 0.04)
 *
 * Geometry penalties total at most 0.73, below one crossing. The caps keep a
 * sparse but readable layout from losing to a tiny, cramped one solely because
 * of its paper shape. All terms are deterministic.
 */
export function scoreRouteLayout(
  edges: ElkRouteEdge[],
  geometry?: ElkLayoutGeometry,
  targetAspectRatio = 1.6,
): LayoutRouteScore {
  const routeScore = scoreRoutes(edges)
  let aspectRatioPenalty = 0
  let compactnessPenalty = 0
  let spanPenalty = 0
  if (geometry && geometry.width > 0 && geometry.height > 0) {
    const target =
      Number.isFinite(targetAspectRatio) && targetAspectRatio > 0 ? targetAspectRatio : 1.6
    aspectRatioPenalty = Math.min(
      0.5,
      Math.abs(Math.log(geometry.width / geometry.height / target)) * 0.25,
    )
    const area = geometry.width * geometry.height
    if (geometry.nodeArea !== undefined && Number.isFinite(geometry.nodeArea)) {
      const density = Math.min(1, Math.max(0, geometry.nodeArea) / area)
      compactnessPenalty = Math.max(0, 0.3 - density) * 0.1
    }
    if (geometry.nodeCount !== undefined && Number.isFinite(geometry.nodeCount)) {
      const referenceSpan = Math.max(400, 180 * Math.sqrt(Math.max(1, geometry.nodeCount)))
      spanPenalty = Math.min(
        0.2,
        Math.max(0, Math.log2(Math.max(geometry.width, geometry.height) / referenceSpan)) * 0.04,
      )
    }
  }
  return {
    ...routeScore,
    aspectRatioPenalty,
    compactnessPenalty,
    spanPenalty,
    total:
      routeScore.crossings +
      routeScore.overlap / 1000 +
      aspectRatioPenalty +
      compactnessPenalty +
      spanPenalty,
  }
}
