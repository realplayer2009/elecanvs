/**
 * Geometry helpers for magnetic snapping.
 *
 * Devices sit on a coarse 10 px grid, but port anchors are computed from
 * arbitrary symbol dimensions and port offsets (e.g. `height * 0.7`), so a
 * port can sit at any integer pixel inside the device. Two ports that should
 * form a straight horizontal wire therefore often differ by 2–8 px in Y; a
 * 10 px grid can never cancel that remainder, and an orthogonal router has to
 * draw a tiny Z-shaped jog. The helpers below let a dropped device leave the
 * grid by a few pixels when one of its ports can be aligned exactly with a
 * port of another device, and keep manually inserted wire vertices on the
 * current route so they never introduce a jog themselves.
 */

export interface SnapPoint {
  x: number
  y: number
}

export interface NodeGeometry extends SnapPoint {
  width: number
  height: number
  /** Rotation in degrees around the node centre (X6 convention). */
  angle: number
}

export interface LocalPort {
  portId: string
  /** Port anchor relative to the node's top-left corner before rotation. */
  x: number
  y: number
}

export interface PortAnchor extends SnapPoint {
  nodeId: string
  portId: string
}

export interface PortSnapOptions {
  /** Maximum distance (px) a port may be off before it is pulled into alignment. */
  threshold?: number
  /** Minimum separation along the wire so coincident ports are not treated as a wire. */
  minSeparation?: number
}

export interface PortSnapResult extends SnapPoint {
  alignedX: boolean
  alignedY: boolean
}

export const PORT_SNAP_THRESHOLD = 8
export const PORT_SNAP_MIN_SEPARATION = 12

function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100
}

/** Convert a port anchor local to the node into canvas coordinates (rotation-aware). */
export function toAbsolutePort(geometry: NodeGeometry, local: LocalPort): SnapPoint {
  const dx = local.x - geometry.width / 2
  const dy = local.y - geometry.height / 2
  if (!geometry.angle) {
    return {
      x: roundCoordinate(geometry.x + local.x),
      y: roundCoordinate(geometry.y + local.y),
    }
  }
  const radians = (geometry.angle * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const centerX = geometry.x + geometry.width / 2
  const centerY = geometry.y + geometry.height / 2
  return {
    x: roundCoordinate(centerX + dx * cos - dy * sin),
    y: roundCoordinate(centerY + dx * sin + dy * cos),
  }
}

export function collectPortAnchors(
  nodeId: string,
  geometry: NodeGeometry,
  ports: readonly LocalPort[],
): PortAnchor[] {
  return ports.map((port) => ({
    nodeId,
    portId: port.portId,
    ...toAbsolutePort(geometry, port),
  }))
}

/**
 * Given the grid-snapped origin of a moving node and its port anchors at that
 * origin, nudge the origin by at most `threshold` px per axis so a moving port
 * shares Y (horizontal wire) or X (vertical wire) with a port of another node.
 * The perpendicular axis is left untouched, so a wire between the two ports can
 * be routed as one straight segment. X and Y adjustments are independent and
 * may come from different port pairs.
 */
export function snapPortsToAlignment(
  base: SnapPoint,
  movingPorts: readonly PortAnchor[],
  targetPorts: readonly PortAnchor[],
  options: PortSnapOptions = {},
): PortSnapResult {
  const threshold = options.threshold ?? PORT_SNAP_THRESHOLD
  const minSeparation = options.minSeparation ?? PORT_SNAP_MIN_SEPARATION
  let bestDx: { delta: number; cost: number } | null = null
  let bestDy: { delta: number; cost: number } | null = null

  for (const moving of movingPorts) {
    for (const target of targetPorts) {
      if (moving.nodeId === target.nodeId) continue
      const dx = target.x - moving.x
      const dy = target.y - moving.y
      // Vertical wire: align X, ports must be separated vertically.
      if (Math.abs(dx) <= threshold && Math.abs(dy) >= minSeparation) {
        const cost = Math.abs(dx)
        if (cost > 0.001 && (!bestDx || cost < bestDx.cost)) bestDx = { delta: dx, cost }
      }
      // Horizontal wire: align Y, ports must be separated horizontally.
      if (Math.abs(dy) <= threshold && Math.abs(dx) >= minSeparation) {
        const cost = Math.abs(dy)
        if (cost > 0.001 && (!bestDy || cost < bestDy.cost)) bestDy = { delta: dy, cost }
      }
    }
  }

  return {
    x: roundCoordinate(base.x + (bestDx?.delta ?? 0)),
    y: roundCoordinate(base.y + (bestDy?.delta ?? 0)),
    alignedX: Boolean(bestDx),
    alignedY: Boolean(bestDy),
  }
}

export interface SegmentProjection {
  x: number
  y: number
  /** 0 at `a`, 1 at `b`. */
  t: number
  distance: number
}

/** Closest point on segment a–b to `point`. */
export function projectPointOnSegment(
  point: SnapPoint,
  a: SnapPoint,
  b: SnapPoint,
): SegmentProjection {
  const vx = b.x - a.x
  const vy = b.y - a.y
  const lengthSquared = vx * vx + vy * vy
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * vx + (point.y - a.y) * vy) / lengthSquared))
  const x = a.x + vx * t
  const y = a.y + vy * t
  return { x, y, t, distance: Math.hypot(point.x - x, point.y - y) }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function snapAlongSegment(value: number, start: number, end: number, step: number): number | null {
  const min = Math.min(start, end)
  const max = Math.max(start, end)
  const snapped = Math.round(value / step) * step
  // Do not collapse an inserted vertex onto an existing endpoint.
  if (snapped <= min + 0.5 || snapped >= max - 0.5) return null
  return clamp(snapped, min, max)
}

/**
 * Place a newly inserted wire vertex on the existing route so double-clicking a
 * wire never bends it by itself. On a horizontal/vertical segment the vertex
 * may snap along the segment to the grid, but its perpendicular coordinate is
 * kept exactly on the wire. Without a usable route, fall back to grid rounding
 * (or 1 px precision when grid snapping is disabled).
 */
export function snapVertexToRoute(
  point: SnapPoint,
  routePoints: readonly SnapPoint[],
  gridStep: number | null,
): SnapPoint {
  if (routePoints.length >= 2) {
    let best: { projection: SegmentProjection; a: SnapPoint; b: SnapPoint } | null = null
    for (let index = 0; index < routePoints.length - 1; index += 1) {
      const a = routePoints[index]
      const b = routePoints[index + 1]
      const projection = projectPointOnSegment(point, a, b)
      if (!best || projection.distance < best.projection.distance) {
        best = { projection, a, b }
      }
    }
    if (best) {
      const { projection, a, b } = best
      const horizontal = Math.abs(b.y - a.y) <= 0.5 && Math.abs(b.x - a.x) > 0.5
      const vertical = Math.abs(b.x - a.x) <= 0.5 && Math.abs(b.y - a.y) > 0.5
      if (gridStep && horizontal) {
        const snappedX = snapAlongSegment(projection.x, a.x, b.x, gridStep)
        return {
          x: roundCoordinate(snappedX ?? projection.x),
          y: roundCoordinate(a.y),
        }
      }
      if (gridStep && vertical) {
        const snappedY = snapAlongSegment(projection.y, a.y, b.y, gridStep)
        return {
          x: roundCoordinate(a.x),
          y: roundCoordinate(snappedY ?? projection.y),
        }
      }
      return { x: roundCoordinate(projection.x), y: roundCoordinate(projection.y) }
    }
  }
  const step = gridStep ?? 1
  return {
    x: Math.round(point.x / step) * step,
    y: Math.round(point.y / step) * step,
  }
}
