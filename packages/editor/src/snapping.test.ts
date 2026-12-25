import { describe, expect, it } from 'vitest'
import {
  collectPortAnchors,
  projectPointOnSegment,
  snapPortsToAlignment,
  snapVertexToRoute,
  toAbsolutePort,
  type PortAnchor,
} from './snapping.js'

function port(nodeId: string, portId: string, x: number, y: number): PortAnchor {
  return { nodeId, portId, x, y }
}

describe('port magnetic alignment', () => {
  it('aligns the Y of a horizontal wire whose ports are a few pixels apart', () => {
    // Moving port at y=303, target port at y=306: the 10 px grid would leave a 3 px jog.
    const result = snapPortsToAlignment(
      { x: 100, y: 300 },
      [port('a', 'X1', 100, 303)],
      [port('b', 'X2', 260, 306)],
    )
    expect(result).toEqual({ x: 100, y: 303, alignedX: false, alignedY: true })
  })

  it('aligns the X of a vertical wire whose ports are a few pixels apart', () => {
    const result = snapPortsToAlignment(
      { x: 400, y: 100 },
      [port('a', 'A2', 406, 180)],
      [port('b', 'N2', 400, 260)],
    )
    expect(result).toEqual({ x: 394, y: 100, alignedX: true, alignedY: false })
  })

  it('applies independent X and Y alignments from different port pairs', () => {
    const result = snapPortsToAlignment(
      { x: 200, y: 200 },
      [port('a', 'top', 204, 200), port('a', 'left', 200, 203)],
      [port('b', 'p1', 200, 320), port('c', 'p2', 360, 200)],
    )
    // p1 pulls X by -4 (204 → 200), p2 pulls Y by -3 (203 → 200).
    expect(result).toEqual({ x: 196, y: 197, alignedX: true, alignedY: true })
  })

  it('does not move when the nearest misalignment exceeds the threshold', () => {
    const result = snapPortsToAlignment(
      { x: 100, y: 300 },
      [port('a', 'X1', 100, 303)],
      [port('b', 'X2', 260, 320)],
    )
    expect(result).toEqual({ x: 100, y: 300, alignedX: false, alignedY: false })
  })

  it('ignores ports that are nearly coincident (would overlap the devices)', () => {
    const result = snapPortsToAlignment(
      { x: 100, y: 100 },
      [port('a', 'X1', 102, 102)],
      [port('b', 'X2', 106, 104)],
    )
    expect(result.alignedX).toBe(false)
    expect(result.alignedY).toBe(false)
  })

  it('prefers the smallest adjustment when several ports are in range', () => {
    const result = snapPortsToAlignment(
      { x: 0, y: 300 },
      [port('a', 'X1', 100, 305)],
      [port('b', 'far', 300, 312), port('c', 'near', 260, 307)],
    )
    expect(result.y).toBe(302)
    expect(result.alignedY).toBe(true)
  })

  it('never aligns a port with another port of the same node', () => {
    const result = snapPortsToAlignment(
      { x: 0, y: 0 },
      [port('a', 'p1', 100, 101), port('a', 'p2', 200, 104)],
      [port('a', 'p3', 300, 102)],
    )
    expect(result).toEqual({ x: 0, y: 0, alignedX: false, alignedY: false })
  })

  it('respects a custom threshold', () => {
    const result = snapPortsToAlignment(
      { x: 0, y: 0 },
      [port('a', 'p1', 100, 100)],
      [port('b', 'p2', 200, 112)],
      { threshold: 12 },
    )
    expect(result.y).toBe(12)
    expect(result.alignedY).toBe(true)
  })
})

describe('port anchor geometry', () => {
  it('adds the node origin to local port coordinates', () => {
    const anchors = collectPortAnchors('d1', { x: 40, y: 60, width: 80, height: 40, angle: 0 }, [
      { portId: 'L', x: 0, y: 20 },
      { portId: 'R', x: 80, y: 20 },
    ])
    expect(anchors).toEqual([
      { nodeId: 'd1', portId: 'L', x: 40, y: 80 },
      { nodeId: 'd1', portId: 'R', x: 120, y: 80 },
    ])
  })

  it('rotates ports around the node centre', () => {
    const geometry = { x: 0, y: 0, width: 100, height: 40, angle: 90 }
    const right = toAbsolutePort(geometry, { portId: 'R', x: 100, y: 20 })
    const top = toAbsolutePort(geometry, { portId: 'T', x: 50, y: 0 })
    expect(right.x).toBeCloseTo(50, 5)
    expect(right.y).toBeCloseTo(70, 5)
    // A 90° clockwise rotation turns the top port (50, 0) to the right (70, 20).
    expect(top.x).toBeCloseTo(70, 5)
    expect(top.y).toBeCloseTo(20, 5)
  })

  it('rotated devices can still be aligned on a non-grid coordinate', () => {
    const result = snapPortsToAlignment(
      { x: 0, y: 0 },
      [port('a', 'R', 50, 73)],
      [port('b', 'L', 200, 75)],
    )
    expect(result.y).toBe(2)
    expect(result.alignedY).toBe(true)
  })
})

describe('wire vertex insertion snapping', () => {
  const route = [
    { x: 216, y: 208.75 },
    { x: 216, y: 260 },
    { x: 218, y: 260 },
    { x: 218, y: 273.45 },
  ]

  it('projects a click onto the nearest segment', () => {
    const projection = projectPointOnSegment({ x: 240, y: 262 }, route[1], route[2])
    expect(projection.x).toBeCloseTo(218, 5)
    expect(projection.y).toBeCloseTo(260, 5)
    expect(projection.t).toBeCloseTo(1, 5)
  })

  it('keeps a new vertex on a horizontal wire instead of rounding its Y off the line', () => {
    // A straight wire between ports at y=163.4; clicking at y=162 must not snap to y=160.
    const snapped = snapVertexToRoute(
      { x: 874, y: 162 },
      [
        { x: 800, y: 163.4 },
        { x: 900, y: 163.4 },
      ],
      10,
    )
    expect(snapped).toEqual({ x: 870, y: 163.4 })
  })

  it('keeps a new vertex on a vertical wire instead of rounding its X off the line', () => {
    const snapped = snapVertexToRoute(
      { x: 217, y: 243 },
      [
        { x: 216.5, y: 200 },
        { x: 216.5, y: 300 },
      ],
      10,
    )
    expect(snapped).toEqual({ x: 216.5, y: 240 })
  })

  it('does not collapse a vertex onto an endpoint of a short segment', () => {
    const snapped = snapVertexToRoute(
      { x: 100, y: 51 },
      [
        { x: 100, y: 50 },
        { x: 100, y: 55 },
      ],
      10,
    )
    expect(snapped).toEqual({ x: 100, y: 51 })
  })

  it('falls back to grid rounding without a route and respects disabled snapping', () => {
    expect(snapVertexToRoute({ x: 123.4, y: 77.8 }, [], 10)).toEqual({ x: 120, y: 80 })
    expect(snapVertexToRoute({ x: 123.4, y: 77.8 }, [], null)).toEqual({ x: 123, y: 78 })
    expect(snapVertexToRoute({ x: 123.4, y: 77.8 }, [{ x: 0, y: 0 }], 10)).toEqual({
      x: 120,
      y: 80,
    })
  })
})
