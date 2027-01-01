import type { Graph } from '@antv/x6'
import type { ElecanvsDocument, Point, Wire } from '@elecanvs/ir'
import { assignWireTracks, type WireTrackAssignmentResult } from './wireTrackAssignment'

type EdgeRouteView = {
  routePoints?: Array<{ x: number; y: number }>
  container?: Element | null
}

function simplifyRoutePoints(points: Point[]): Point[] {
  if (points.length <= 2)
    return points.map((point) => ({ x: Math.round(point.x), y: Math.round(point.y) }))
  const result: Point[] = [{ x: Math.round(points[0].x), y: Math.round(points[0].y) }]
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = result[result.length - 1]
    const current = { x: Math.round(points[index].x), y: Math.round(points[index].y) }
    const next = { x: Math.round(points[index + 1].x), y: Math.round(points[index + 1].y) }
    const cross =
      (current.x - previous.x) * (next.y - previous.y) -
      (current.y - previous.y) * (next.x - previous.x)
    if (cross !== 0) result.push(current)
  }
  const last = points[points.length - 1]
  result.push({ x: Math.round(last.x), y: Math.round(last.y) })
  return result
}

function sampleRenderedRoute(view: EdgeRouteView | null): Point[] {
  const path = view?.container?.querySelector('path[stroke="transparent"]') as SVGPathElement | null
  if (!path || typeof path.getTotalLength !== 'function') return []
  const total = path.getTotalLength()
  if (!Number.isFinite(total) || total <= 0) return []
  const steps = Math.max(2, Math.ceil(total / 4))
  const points: Point[] = []
  for (let index = 0; index <= steps; index += 1) {
    const point = path.getPointAtLength((total * index) / steps)
    points.push({ x: point.x, y: point.y })
  }
  return points
}

/** Read the routes currently rendered by X6, including router-generated paths absent from the IR. */
export function collectRenderedWirePaths(
  graph: Graph | null,
  wires: Wire[],
): Record<string, Point[]> {
  const paths: Record<string, Point[]> = {}
  if (!graph) return paths
  for (const wire of wires) {
    if (wire.vertices?.length) continue
    const edge = graph.getCellById(wire.id)
    if (!edge) continue
    const view = graph.findViewByCell(edge) as EdgeRouteView | null
    const raw = view?.routePoints?.length ? view.routePoints : sampleRenderedRoute(view)
    if (raw.length < 2) continue
    const points = simplifyRoutePoints(raw)
    if (points.length >= 2) paths[wire.id] = points
  }
  return paths
}

export function tidyWireDocument(
  doc: ElecanvsDocument,
  graph: Graph | null,
): WireTrackAssignmentResult {
  return assignWireTracks(doc, { paths: collectRenderedWirePaths(graph, doc.wires) })
}

export interface LaidOutWireTidyResult {
  document: ElecanvsDocument
  stats: WireTrackAssignmentResult['stats'] | null
}

/**
 * Apply the persisted post-layout tidy intent without waiting for an X6 render.
 * ELK already writes every automatic route into `wire.vertices`, so the pure
 * track assigner can use the same canonical paths directly.
 */
export function tidyLaidOutDocument(
  doc: ElecanvsDocument,
  enabled: boolean,
): LaidOutWireTidyResult {
  if (!enabled) return { document: doc, stats: null }
  const result = assignWireTracks(doc)
  return {
    document: result.stats.movedSegments > 0 ? { ...doc, wires: result.wires } : doc,
    stats: result.stats,
  }
}
