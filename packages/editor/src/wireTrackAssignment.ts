import { buildNetlist } from '@elecanvs/ir'
import type { Device, ElecanvsDocument, Point, Wire } from '@elecanvs/ir'

/** Axis-aligned keep-out rectangle in document coordinates. */
export interface TrackObstacle {
  x: number
  y: number
  width: number
  height: number
}

export interface WireTrackAssignmentOptions {
  /** Preferred lane pitch. Defaults to metadata.wireSpacing or 16 px; capped at 64 px. */
  spacing?: number
  /** Maximum repacking passes. Defaults to 4 and is clamped to 1..8. */
  maxPasses?: number
  /** Keep manually routed wires with user vertices untouched. Defaults to true. */
  protectManualRoutes?: boolean
  /** Coordinate clustering tolerance. Defaults to 1 px and is clamped to 0..4 px. */
  tolerance?: number
  /** Additional keep-out rectangles; document device bodies are always included. */
  obstacles?: TrackObstacle[]
  /** Explicit canonical wire→network ids. Otherwise computed with buildNetlist(doc). */
  netIds?: Readonly<Record<string, string>>
  /** Complete source → bends → target paths, keyed by wire id (e.g. resolved X6 anchors). */
  paths?: Readonly<Record<string, Point[]>>
}

export interface WireTrackAssignmentStats {
  /** Orthogonal segments whose lane changed relative to the input. */
  movedSegments: number
  /** Reduction in different-network collinear overlap pairs. */
  separatedOverlaps: number
  /** Different-network collinear overlap pairs still present after repacking. */
  remainingOverlaps: number
  affectedWireIds: string[]
}

export interface WireTrackAssignmentResult {
  wires: Wire[]
  stats: WireTrackAssignmentStats
}

interface Segment {
  wireId: string
  netId: string
  index: number
  pathIndex: number
  horizontal: boolean
  start: number
  end: number
  coordinate: number
  movable: boolean
}

interface ExpandedObstacle extends TrackObstacle {
  maxX: number
  maxY: number
}

const DEFAULT_SPACING = 16
const MAX_READABLE_SPACING = 64
const MAX_LANES = 64
const MAX_SEGMENTS = 2000
const EPSILON = 1e-6

function positive(value: number | undefined, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

function portAnchor(
  entity: Pick<Device, 'x' | 'y' | 'width' | 'height' | 'rotation'> & { ports?: Device['ports'] },
  portId: string,
): Point | undefined {
  const port = entity.ports?.find((candidate) => candidate.id === portId)
  if (!port) return undefined
  let x = entity.x
  let y = entity.y
  if (port.side === 'right') x += entity.width
  if (port.side === 'bottom') y += entity.height
  if (port.side === 'left' || port.side === 'right') y += entity.height * port.offset
  else x += entity.width * port.offset
  const angle = ((entity.rotation ?? 0) * Math.PI) / 180
  if (angle === 0) return { x, y }
  const cx = entity.x + entity.width / 2
  const cy = entity.y + entity.height / 2
  const dx = x - cx
  const dy = y - cy
  return {
    x: cx + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: cy + dx * Math.sin(angle) + dy * Math.cos(angle),
  }
}

function pathForWire(wire: Wire, doc: ElecanvsDocument, explicit?: Point[]): Point[] | undefined {
  if (explicit) return explicit.map((point) => ({ x: point.x, y: point.y }))
  const sourceEntity =
    doc.devices.find((device) => device.id === wire.source.deviceId) ??
    doc.powerBuses?.find((bus) => bus.id === wire.source.deviceId)
  const targetEntity =
    doc.devices.find((device) => device.id === wire.target.deviceId) ??
    doc.powerBuses?.find((bus) => bus.id === wire.target.deviceId)
  if (!sourceEntity || !targetEntity) return undefined
  const source = portAnchor(sourceEntity, wire.source.portId)
  const target = portAnchor(targetEntity, wire.target.portId)
  if (!source || !target) return undefined
  return [source, ...(wire.vertices ?? []).map((point) => ({ x: point.x, y: point.y })), target]
}

function collectSegments(
  paths: Map<string, Point[]>,
  netIds: Map<string, string>,
  fixedWireIds: ReadonlySet<string>,
): Segment[] {
  const segments: Segment[] = []
  for (const wireId of Array.from(paths.keys()).sort()) {
    const path = paths.get(wireId)!
    if (
      path.length < 2 ||
      path.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))
    )
      continue
    const firstSegment = segments.length
    let orthogonal = true
    for (let index = 1; index < path.length; index += 1) {
      const a = path[index - 1]!
      const b = path[index]!
      if (a.x === b.x && a.y === b.y) continue
      if (a.x !== b.x && a.y !== b.y) {
        orthogonal = false
        break
      }
      segments.push({
        wireId,
        netId: netIds.get(wireId)!,
        index: segments.length,
        pathIndex: index - 1,
        horizontal: a.y === b.y,
        start: Math.min(a.x, b.x),
        end: Math.max(a.x, b.x),
        coordinate: a.y,
        movable: true,
      })
      const segment = segments[segments.length - 1]!
      if (!segment.horizontal) {
        segment.start = Math.min(a.y, b.y)
        segment.end = Math.max(a.y, b.y)
        segment.coordinate = a.x
      }
      // Endpoint-adjacent segments are fixed: only interior bends/doglegs may move.
      segment.movable =
        !fixedWireIds.has(wireId) &&
        (!(index === 1 || index === path.length - 1) || path.length === 2)
    }
    if (!orthogonal) {
      // Roll back this wire's segments if any diagonal was encountered.
      segments.splice(firstSegment)
    }
  }
  return segments
}

function clusterSegments(segments: Segment[], horizontal: boolean, tolerance: number): Segment[][] {
  const sorted = segments
    .filter((segment) => segment.horizontal === horizontal)
    .slice()
    .sort(
      (a, b) =>
        a.coordinate - b.coordinate ||
        a.wireId.localeCompare(b.wireId) ||
        a.pathIndex - b.pathIndex,
    )
  const clusters: Segment[][] = []
  for (const segment of sorted) {
    const cluster = clusters[clusters.length - 1]
    if (
      cluster &&
      Math.abs(segment.coordinate - cluster[cluster.length - 1]!.coordinate) <= tolerance
    )
      cluster.push(segment)
    else clusters.push([segment])
  }
  return clusters
}

function activeOverlaps(active: Segment[], segment: Segment): Segment[] {
  return active.filter(
    (other) => other.end > segment.start + EPSILON && other.netId !== segment.netId,
  )
}

function segmentHitsObstacle(
  a: Point,
  b: Point,
  obstacles: ExpandedObstacle[],
  trimStart: number,
  trimEnd: number,
): boolean {
  const horizontal = a.y === b.y
  let start = Math.min(a.x, b.x)
  let end = Math.max(a.x, b.x)
  let coordinate = a.y
  if (!horizontal) {
    start = Math.min(a.y, b.y)
    end = Math.max(a.y, b.y)
    coordinate = a.x
  }
  start += trimStart
  end -= trimEnd
  if (end <= start + EPSILON) return false
  return obstacles.some((box) => {
    const crossMin = horizontal ? box.y : box.x
    const crossMax = horizontal ? box.maxY : box.maxX
    const alongMin = horizontal ? box.x : box.y
    const alongMax = horizontal ? box.maxX : box.maxY
    return (
      coordinate > crossMin + EPSILON &&
      coordinate < crossMax - EPSILON &&
      end > alongMin + EPSILON &&
      start < alongMax - EPSILON
    )
  })
}

function shiftedPath(path: Point[], segment: Segment, delta: number): Point[] | undefined {
  const a = path[segment.pathIndex]!
  const b = path[segment.pathIndex + 1]!
  const moved = (value: number) =>
    segment.horizontal ? { x: value, y: a.y + delta } : { x: a.x + delta, y: value }
  const low = Math.min(segment.start, segment.end)
  const high = Math.max(segment.start, segment.end)
  if (high - low < 4) return undefined
  if (path.length === 2) {
    // Move the whole span, leaving only orthogonal terminal stubs at the
    // original anchors. A quarter-point dogleg would retain long collinear
    // overlaps with the wire that stayed on the base lane.
    return [a, moved(low), moved(high), b]
  }
  return [
    ...path.slice(0, segment.pathIndex),
    a,
    moved(low),
    moved(high),
    b,
    ...path.slice(segment.pathIndex + 2),
  ]
}

function pathIsSafe(path: Point[], obstacles: ExpandedObstacle[], clearance: number): boolean {
  const allowance = clearance + 1
  for (let index = 1; index < path.length; index += 1) {
    const a = path[index - 1]!
    const b = path[index]!
    if ((a.x !== b.x && a.y !== b.y) || (a.x === b.x && a.y === b.y)) return false
    // A short terminal stub is allowed inside the inflated attachment body.
    const trimStart = index === 1 ? allowance : 0
    const trimEnd = index === path.length - 1 ? allowance : 0
    if (segmentHitsObstacle(a, b, obstacles, trimStart, trimEnd)) return false
  }
  return true
}

function countOverlaps(segments: Segment[], tolerance: number): number {
  let total = 0
  for (const horizontal of [true, false]) {
    for (const cluster of clusterSegments(segments, horizontal, tolerance)) {
      const active: Segment[] = []
      for (const segment of cluster.slice().sort((a, b) => a.start - b.start || a.end - b.end)) {
        for (let index = active.length - 1; index >= 0; index -= 1) {
          if (active[index]!.end <= segment.start + EPSILON) active.splice(index, 1)
        }
        total += activeOverlaps(active, segment).length
        active.push(segment)
      }
    }
  }
  return total
}

function expandedObstacles(
  doc: ElecanvsDocument,
  options: WireTrackAssignmentOptions,
  clearance: number,
): ExpandedObstacle[] {
  const boxes = [
    ...doc.devices
      .filter((device) => device.itemKind !== 'annotation' && device.width > 0 && device.height > 0)
      .map((device) => {
        const angle = ((device.rotation ?? 0) * Math.PI) / 180
        if (angle === 0) {
          return { x: device.x, y: device.y, width: device.width, height: device.height }
        }
        const cx = device.x + device.width / 2
        const cy = device.y + device.height / 2
        const cos = Math.abs(Math.cos(angle))
        const sin = Math.abs(Math.sin(angle))
        const width = device.width * cos + device.height * sin
        const height = device.width * sin + device.height * cos
        return { x: cx - width / 2, y: cy - height / 2, width, height }
      }),
    ...(options.obstacles ?? []),
  ]
  return boxes.map((box) => ({
    x: box.x - clearance,
    y: box.y - clearance,
    width: box.width + clearance * 2,
    height: box.height + clearance * 2,
    maxX: box.x + box.width + clearance,
    maxY: box.y + box.height + clearance,
  }))
}

/**
 * Deterministically repack collinear orthogonal wire segments into track lanes.
 * Returns new wire objects; endpoint anchors are never written to `vertices`.
 * No DOM, rendering, timers or dependencies beyond the existing IR package.
 */
export function assignWireTracks(
  doc: ElecanvsDocument,
  options: WireTrackAssignmentOptions = {},
): WireTrackAssignmentResult {
  const spacing = positive(
    options.spacing ?? doc.metadata.wireSpacing,
    DEFAULT_SPACING,
    1,
    MAX_READABLE_SPACING,
  )
  const tolerance = positive(options.tolerance, 1, 0, 4)
  const maxPasses = Math.floor(positive(options.maxPasses, 4, 1, 8))
  const clearance = positive(doc.metadata.wireClearance, 2, 0, 64)
  const obstacles = expandedObstacles(doc, options, clearance)
  const canonicalNets = options.netIds ? undefined : buildNetlist(doc).wireToNetId
  const netIds = new Map<string, string>()
  const paths = new Map<string, Point[]>()
  const fixedWireIds = new Set<string>()
  const changedWireIds = new Set<string>()
  for (const wire of doc.wires) {
    netIds.set(
      wire.id,
      options.netIds?.[wire.id] ?? canonicalNets?.[wire.id] ?? `declared:${wire.netId ?? wire.id}`,
    )
    if (
      options.protectManualRoutes !== false &&
      wire.manualRoute &&
      (wire.vertices?.length ?? 0) > 0
    )
      fixedWireIds.add(wire.id)
    const path = pathForWire(wire, doc, options.paths?.[wire.id])
    if (path) paths.set(wire.id, path)
  }

  const initialSegments = collectSegments(paths, netIds, fixedWireIds)
  const initialOverlaps = countOverlaps(initialSegments, tolerance)

  for (let pass = 0; pass < maxPasses; pass += 1) {
    const segments = collectSegments(paths, netIds, fixedWireIds).slice(0, MAX_SEGMENTS)
    let changed = false
    for (const horizontal of [true, false]) {
      for (const cluster of clusterSegments(segments, horizontal, tolerance)) {
        const base = cluster[0]!.coordinate
        const active: Segment[] = []
        for (const segment of cluster
          .slice()
          .sort((a, b) => a.start - b.start || a.end - b.end || a.wireId.localeCompare(b.wireId))) {
          for (let index = active.length - 1; index >= 0; index -= 1) {
            if (active[index]!.end <= segment.start + EPSILON) active.splice(index, 1)
          }
          const conflicts = activeOverlaps(active, segment)
          if (conflicts.length > 0 && segment.movable) {
            const preferred = Math.round((segment.coordinate - base) / spacing)
            const occupied = new Set(
              conflicts.map((other) => Math.round((other.coordinate - base) / spacing)),
            )
            const candidates = Array.from({ length: MAX_LANES }, (_, lane) => lane).sort(
              (a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b,
            )
            for (const lane of candidates) {
              if (occupied.has(lane)) continue
              const coordinate = base + lane * spacing
              const delta = coordinate - segment.coordinate
              if (Math.abs(delta) <= EPSILON) break
              const path = paths.get(segment.wireId)!
              const candidate = shiftedPath(path, segment, delta)
              if (candidate && pathIsSafe(candidate, obstacles, clearance)) {
                paths.set(segment.wireId, candidate)
                changedWireIds.add(segment.wireId)
                segment.coordinate = coordinate
                changed = true
                break
              }
            }
          }
          active.push(segment)
        }
      }
    }
    if (!changed) break
  }

  const wires = doc.wires.map((wire) => {
    if (!changedWireIds.has(wire.id)) return wire
    const path = paths.get(wire.id)
    if (!path) return wire
    const vertices = path.slice(1, -1).map((point) => ({ x: point.x, y: point.y }))
    const previous = wire.vertices ?? []
    if (
      vertices.length === previous.length &&
      vertices.every(
        (point, index) => point.x === previous[index]!.x && point.y === previous[index]!.y,
      )
    )
      return wire
    return { ...wire, vertices, autoRouted: true }
  })
  const finalSegments = collectSegments(paths, netIds, fixedWireIds)
  const finalByWire = new Map<string, Segment[]>()
  for (const segment of finalSegments) {
    const list = finalByWire.get(segment.wireId) ?? []
    list.push(segment)
    finalByWire.set(segment.wireId, list)
  }
  const affected = new Set<string>()
  let movedSegments = 0
  for (const initial of initialSegments) {
    const unchanged = (finalByWire.get(initial.wireId) ?? []).some(
      (segment) =>
        segment.horizontal === initial.horizontal &&
        Math.abs(segment.start - initial.start) <= EPSILON &&
        Math.abs(segment.end - initial.end) <= EPSILON &&
        Math.abs(segment.coordinate - initial.coordinate) <= EPSILON,
    )
    if (!unchanged) {
      movedSegments += 1
      affected.add(initial.wireId)
    }
  }
  const remainingOverlaps = countOverlaps(finalSegments, tolerance)
  return {
    wires,
    stats: {
      movedSegments,
      separatedOverlaps: Math.max(0, initialOverlaps - remainingOverlaps),
      remainingOverlaps,
      affectedWireIds: Array.from(affected).sort(),
    },
  }
}
