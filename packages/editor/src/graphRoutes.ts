import type { Graph } from '@antv/x6'
import type { AvoidanceRoute } from './labelAvoidance.js'

/** Subset of an X6 EdgeView needed to read a routed wire polyline. */
export interface RoutedEdgeView {
  routePoints?: Array<{ x: number; y: number }>
  sourcePoint?: { x: number; y: number }
  targetPoint?: { x: number; y: number }
  sourceAnchor?: { x: number; y: number }
  targetAnchor?: { x: number; y: number }
}

/**
 * Collect the routed wire polylines (document coordinates) from the X6 graph.
 *
 * X6 v3 keeps only the interior bend points in `EdgeView.routePoints`; the two
 * endpoints (connection points on the node boundary, falling back to anchors)
 * have to be prepended/appended so hit tests cover the whole wire.
 */
export function collectGraphRoutes(graph: Graph): AvoidanceRoute[] {
  const routes: AvoidanceRoute[] = []
  for (const edge of graph.getEdges()) {
    const view = graph.findViewByCell(edge) as RoutedEdgeView | null
    if (!view?.routePoints) continue
    const start = view.sourcePoint ?? view.sourceAnchor
    const end = view.targetPoint ?? view.targetAnchor
    const points: Array<{ x: number; y: number }> = []
    if (start) points.push({ x: start.x, y: start.y })
    for (const point of view.routePoints) points.push({ x: point.x, y: point.y })
    if (end) points.push({ x: end.x, y: end.y })
    if (points.length >= 2) routes.push({ id: edge.id, points })
  }
  return routes
}
