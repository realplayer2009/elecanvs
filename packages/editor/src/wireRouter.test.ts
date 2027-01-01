import { describe, expect, it, vi } from 'vitest'
import { routerRegistry } from '@antv/x6'
import {
  collectWireObstacleBoxes,
  collectWireOccupiedSegments,
  ELECANVS_FAST_ORTH_ROUTER,
  ensureElecanvsManhattanRouter,
  ensureElecanvsFastOrthRouter,
  PORT_ROUTING_CLEARANCE,
  routeFastOrthogonalWire,
  routeOrthogonalWire,
  type WireRouterEdgeViewLike,
  type WireRouterObstacleBox,
  type WireRouterPoint,
} from './wireRouter'

// X6 cannot be loaded directly in Node (its ESM package ships a CJS-style lib
// bundle); the router wrapper only needs a registry.
vi.mock('@antv/x6', () => {
  const data: Record<string, unknown> = {
    manhattan: () => null,
    orth: () => [],
  }
  return {
    routerRegistry: {
      get: (name: string) => data[name] ?? null,
      register: (name: string, definition: unknown) => {
        data[name] = definition
        return definition
      },
    },
  }
})

interface FakeBox {
  id: string
  x: number
  y: number
  width: number
  height: number
}

function makeEdgeView(
  boxes: FakeBox[],
  sourceAnchor: WireRouterPoint,
  targetAnchor: WireRouterPoint,
): WireRouterEdgeViewLike {
  return {
    sourceAnchor,
    targetAnchor,
    graph: {
      getNodes: () =>
        boxes.map((box) => ({
          id: box.id,
          shape: 'elecanvs-device',
          isVisible: () => true,
          getBBox: () => ({ x: box.x, y: box.y, width: box.width, height: box.height }),
        })),
    },
  }
}

function assertOrthogonal(points: WireRouterPoint[]): void {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    const horizontal = Math.abs(a.y - b.y) < 1e-6
    const vertical = Math.abs(a.x - b.x) < 1e-6
    expect(horizontal || vertical).toBe(true)
  }
}

function assertNoInteriorCrossing(
  points: WireRouterPoint[],
  box: WireRouterObstacleBox,
  epsilon = 0.01,
  skipPortStubs = false,
): void {
  const first = skipPortStubs ? 1 : 0
  const last = skipPortStubs ? points.length - 2 : points.length - 1
  for (let i = first; i < last; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    const minX = Math.min(a.x, b.x)
    const maxX = Math.max(a.x, b.x)
    const minY = Math.min(a.y, b.y)
    const maxY = Math.max(a.y, b.y)
    if (Math.abs(a.x - b.x) < 1e-6) {
      // vertical segment: blocked if it runs through the box interior
      const insideX = a.x > box.x1 + epsilon && a.x < box.x2 - epsilon
      const overlapsY = maxY > box.y1 + epsilon && minY < box.y2 - epsilon
      expect(insideX && overlapsY).toBe(false)
    } else {
      const insideY = a.y > box.y1 + epsilon && a.y < box.y2 - epsilon
      const overlapsX = maxX > box.x1 + epsilon && minX < box.x2 - epsilon
      expect(insideY && overlapsX).toBe(false)
    }
  }
}

describe('routeOrthogonalWire', () => {
  it('routes a straight line between facing ports with no bends', () => {
    const boxes: FakeBox[] = [
      { id: 'A', x: 0, y: 0, width: 100, height: 90 },
      { id: 'B', x: 220, y: 0, width: 100, height: 90 },
    ]
    const source = { x: 100, y: 45 }
    const target = { x: 220, y: 45 }
    const bends = routeOrthogonalWire(makeEdgeView(boxes, source, target), [], {
      step: 16,
      padding: 2,
      startDirections: ['right'],
      endDirections: ['left'],
    })
    expect(bends).not.toBeNull()
    expect(bends).toEqual([])
  })

  it('routes the degenerate 1px-offset ports around the devices instead of through them', () => {
    // Mirrors the real safety_relay S22 (left port of A) -> 14 (right port of B)
    // geometry: 1px vertical offset over a 420px span, which collapses X6's
    // manhattan grid to a 1px step and triggers its obstacle-blind orth fallback.
    // Port anchors sit a few px inside the device box (the wire is clipped at
    // the box edge), so the first/last segments are the port stubs.
    const boxes: FakeBox[] = [
      { id: 'A', x: 0, y: 0, width: 130, height: 130 },
      { id: 'B', x: 290, y: 0, width: 130, height: 130 },
    ]
    const source = { x: 4.75, y: 90 }
    const target = { x: 415.25, y: 91 }
    const bends = routeOrthogonalWire(makeEdgeView(boxes, source, target), [], {
      step: 16,
      padding: 2,
      startDirections: ['left'],
      endDirections: ['right'],
    })
    expect(bends).not.toBeNull()
    const points = [source, ...(bends ?? []), target]
    assertOrthogonal(points)
    // leaves the source to the left (outward normal)
    expect(points[1].x).toBeLessThan(source.x)
    expect(points[1].x).toBeLessThan(-2)
    // arrives at the target from the right (outward normal), moving left
    expect(points[points.length - 2].x).toBeGreaterThan(target.x)
    expect(points[points.length - 2].x).toBeGreaterThan(422)
    expect(points[points.length - 2].y).toBeCloseTo(target.y, 6)
    const boxA = { x1: -2, y1: -2, x2: 132, y2: 132 }
    const boxB = { x1: 288, y1: -2, x2: 422, y2: 132 }
    assertNoInteriorCrossing(points, boxA, 0.01, true)
    assertNoInteriorCrossing(points, boxB, 0.01, true)
    // a sane number of bends (not a maze)
    expect((bends ?? []).length).toBeLessThanOrEqual(6)
  })

  it('detours around a third device blocking the straight corridor', () => {
    const boxes: FakeBox[] = [
      { id: 'A', x: 0, y: 0, width: 60, height: 60 },
      { id: 'C', x: 100, y: -40, width: 80, height: 140 },
      { id: 'B', x: 240, y: 0, width: 60, height: 60 },
    ]
    const source = { x: 60, y: 30 }
    const target = { x: 240, y: 30 }
    const bends = routeOrthogonalWire(makeEdgeView(boxes, source, target), [], {
      step: 16,
      padding: 2,
      startDirections: ['right'],
      endDirections: ['left'],
    })
    expect(bends).not.toBeNull()
    const points = [source, ...(bends ?? []), target]
    assertOrthogonal(points)
    assertNoInteriorCrossing(points, { x1: -2, y1: -2, x2: 62, y2: 62 }, 0.01, true)
    assertNoInteriorCrossing(points, { x1: 98, y1: -42, x2: 182, y2: 102 })
    assertNoInteriorCrossing(points, { x1: 238, y1: -2, x2: 302, y2: 62 }, 0.01, true)
    // must leave the y=30 corridor to get around C
    expect(points.some((point) => Math.abs(point.y - 30) > 40)).toBe(true)
  })

  it('keeps wires outside the port protrusion zone when port clearance is included', () => {
    // Mirrors the drag-blur regression: a wire detouring around a generic
    // component must not run across the r=4 port circles on its boundary
    // (routeOrthogonalWire adds PORT_ROUTING_CLEARANCE on top of `padding`).
    const boxes: FakeBox[] = [
      { id: 'A', x: 0, y: 20, width: 80, height: 80 },
      { id: 'C', x: 292, y: 0, width: 220, height: 160 },
      { id: 'B', x: 640, y: 20, width: 80, height: 80 },
    ]
    const source = { x: 80, y: 60 }
    const target = { x: 640, y: 60 }
    const clearance = 2
    const padding = clearance + PORT_ROUTING_CLEARANCE
    const bends = routeOrthogonalWire(makeEdgeView(boxes, source, target), [], {
      step: 8,
      padding: clearance,
      startDirections: ['right'],
      endDirections: ['left'],
    })
    expect(bends).not.toBeNull()
    const points = [source, ...(bends ?? []), target]
    assertOrthogonal(points)
    assertNoInteriorCrossing(
      points,
      {
        x1: 292 - padding,
        y1: 0 - padding,
        x2: 292 + 220 + padding,
        y2: 160 + padding,
      },
      0.01,
      true,
    )
    // The wire must stay clear of the port circles (outer radius 4.75px)
    // beyond the configured clearance, not just the device body.
    const portZone = {
      x1: 292 - clearance - 4.75,
      y1: 0 - clearance - 4.75,
      x2: 292 + 220 + clearance + 4.75,
      y2: 160 + clearance + 4.75,
    }
    assertNoInteriorCrossing(points, portZone, 0.01, true)
  })

  it('routes through user waypoints while staying orthogonal', () => {
    const boxes: FakeBox[] = [
      { id: 'A', x: 0, y: 0, width: 100, height: 100 },
      { id: 'B', x: 260, y: 0, width: 100, height: 100 },
    ]
    const source = { x: 100, y: 50 }
    const target = { x: 260, y: 50 }
    const waypoint = { x: 180, y: 150 }
    const bends = routeOrthogonalWire(makeEdgeView(boxes, source, target), [waypoint], {
      step: 16,
      padding: 2,
      startDirections: ['right'],
      endDirections: ['left'],
    })
    expect(bends).not.toBeNull()
    const points = [source, ...(bends ?? []), target]
    assertOrthogonal(points)
    expect(points.some((point) => point.x === waypoint.x && point.y === waypoint.y)).toBe(true)
  })

  describe('congestion-aware routing', () => {
    const edgeView = makeEdgeView([], { x: 0, y: 0 }, { x: 300, y: 0 })
    const baseOptions = { step: 10, startDirections: ['right'], endDirections: ['left'] }
    const occupiedLane = { x1: 0, y1: 0, x2: 300, y2: 0 }

    it('keeps the no-occupancy and empty-occupancy baselines identical', () => {
      const baseline = routeOrthogonalWire(edgeView, [], baseOptions)
      expect(baseline).toEqual([])
      expect(routeOrthogonalWire(edgeView, [], { ...baseOptions, occupiedSegments: [] })).toEqual(
        baseline,
      )
    })

    it('changes to an adjacent lane instead of sharing an occupied lane', () => {
      const bends = routeOrthogonalWire(edgeView, [], {
        ...baseOptions,
        occupiedSegments: [occupiedLane],
      })
      expect(bends).not.toBeNull()
      const points = [{ x: 0, y: 0 }, ...(bends ?? []), { x: 300, y: 0 }]
      assertOrthogonal(points)
      expect(points[1]).toEqual({ x: 10, y: 0 })
      expect(points[points.length - 2]).toEqual({ x: 290, y: 0 })
      const hasHorizontalLane = (y: number) =>
        points.some(
          (point, index) =>
            index > 0 &&
            index < points.length - 1 &&
            point.y === y &&
            points[index - 1].y === y &&
            Math.min(point.x, points[index - 1].x) < 290 &&
            Math.max(point.x, points[index - 1].x) > 10,
        )
      expect(hasHorizontalLane(10) || hasHorizontalLane(-10)).toBe(true)
      expect(hasHorizontalLane(0)).toBe(false)
    })

    it('increases cost with repeated and fractional occupancy counts', () => {
      const duplicate = routeOrthogonalWire(edgeView, [], {
        ...baseOptions,
        occupiedSegments: [occupiedLane, { ...occupiedLane }],
      })
      const counted = routeOrthogonalWire(edgeView, [], {
        ...baseOptions,
        occupiedSegments: [{ ...occupiedLane, occupancy: 2 }],
      })
      expect(counted).toEqual(duplicate)
      const withBusyNeighbour = routeOrthogonalWire(edgeView, [], {
        ...baseOptions,
        occupiedSegments: [occupiedLane, { x1: 0, y1: 10, x2: 300, y2: 10, occupancy: 0.5 }],
      })
      const points = [{ x: 0, y: 0 }, ...(withBusyNeighbour ?? []), { x: 300, y: 0 }]
      const hasHorizontalLane = (y: number) =>
        points.some(
          (point, index) =>
            index > 0 &&
            index < points.length - 1 &&
            point.y === y &&
            points[index - 1].y === y &&
            Math.min(point.x, points[index - 1].x) < 290 &&
            Math.max(point.x, points[index - 1].x) > 10,
        )
      expect(hasHorizontalLane(-10)).toBe(true)
      expect(hasHorizontalLane(10)).toBe(false)
    })

    it('honors congestionPenalty=0 as a soft-cost disable', () => {
      expect(
        routeOrthogonalWire(edgeView, [], {
          ...baseOptions,
          occupiedSegments: [occupiedLane],
          congestionPenalty: 0,
        }),
      ).toEqual([])
    })

    it('returns the cheapest route when every corridor lane is congested', () => {
      const bends = routeOrthogonalWire(edgeView, [], {
        ...baseOptions,
        occupiedSegments: [-20, -10, 0, 10, 20].map((y) => ({
          x1: 0,
          y1: y,
          x2: 300,
          y2: y,
          occupancy: Math.abs(y) === 20 ? 1 : 2,
        })),
      })
      expect(bends).not.toBeNull()
      const points = [{ x: 0, y: 0 }, ...(bends ?? []), { x: 300, y: 0 }]
      assertOrthogonal(points)
      expect(points.every((point) => Math.abs(point.y) <= 20)).toBe(true)
      expect(points.some((point) => Math.abs(point.y) === 20)).toBe(true)
    })

    it('never crosses a device obstacle to avoid congestion', () => {
      const boxes: FakeBox[] = [{ id: 'C', x: 130, y: -20, width: 40, height: 40 }]
      const blockedEdge = makeEdgeView(boxes, { x: 0, y: 0 }, { x: 300, y: 0 })
      const bends = routeOrthogonalWire(blockedEdge, [], {
        ...baseOptions,
        occupiedSegments: [occupiedLane, { x1: 0, y1: 10, x2: 300, y2: 10 }],
      })
      expect(bends).not.toBeNull()
      const points = [{ x: 0, y: 0 }, ...(bends ?? []), { x: 300, y: 0 }]
      assertOrthogonal(points)
      assertNoInteriorCrossing(points, { x1: 123, y1: -27, x2: 177, y2: 27 })
    })

    it('retains waypoints and outward port normals under congestion', () => {
      const boxes: FakeBox[] = [
        { id: 'A', x: -20, y: -20, width: 20, height: 40 },
        { id: 'B', x: 300, y: -20, width: 20, height: 40 },
      ]
      const source = { x: 0, y: 0 }
      const target = { x: 300, y: 0 }
      const waypoint = { x: 150, y: 70 }
      const bends = routeOrthogonalWire(makeEdgeView(boxes, source, target), [waypoint], {
        ...baseOptions,
        occupiedSegments: [occupiedLane],
      })
      expect(bends).not.toBeNull()
      const points = [source, ...(bends ?? []), target]
      assertOrthogonal(points)
      expect(points[1].x).toBeGreaterThan(source.x)
      expect(points[1].y).toBe(source.y)
      expect(points[points.length - 2].x).toBeLessThan(target.x)
      expect(points[points.length - 2].y).toBe(target.y)
      expect(points).toContainEqual(waypoint)
    })

    it('is deterministic across repeated calls and occupancy order', () => {
      const segments = [occupiedLane, { x1: 0, y1: 10, x2: 300, y2: 10, occupancy: 2 }]
      const first = routeOrthogonalWire(edgeView, [], {
        ...baseOptions,
        occupiedSegments: segments,
      })
      expect(
        routeOrthogonalWire(edgeView, [], { ...baseOptions, occupiedSegments: segments }),
      ).toEqual(first)
      expect(
        routeOrthogonalWire(edgeView, [], {
          ...baseOptions,
          occupiedSegments: [...segments].reverse(),
        }),
      ).toEqual(first)
    })

    it('collects graph routes without routing or mutating cells and supports opt-out', () => {
      const edge = { id: 'existing' }
      const findViewByCell = vi.fn(() => ({
        sourcePoint: { x: 0, y: 0 },
        routePoints: [{ x: 150, y: 0 }],
        targetPoint: { x: 300, y: 0 },
      }))
      const getEdges = vi.fn(() => [edge])
      const graphEdgeView: WireRouterEdgeViewLike = {
        sourceAnchor: { x: 0, y: 0 },
        targetAnchor: { x: 300, y: 0 },
        cell: { id: 'current' },
        graph: { getEdges, findViewByCell },
      }
      expect(collectWireOccupiedSegments(graphEdgeView)).toEqual([
        { x1: 0, y1: 0, x2: 150, y2: 0 },
        { x1: 150, y1: 0, x2: 300, y2: 0 },
      ])
      expect(findViewByCell).toHaveBeenCalledWith(edge)
      expect(routeOrthogonalWire(graphEdgeView, [], baseOptions)).not.toEqual([])
      expect(
        routeOrthogonalWire(graphEdgeView, [], { ...baseOptions, occupiedSegments: [] }),
      ).toEqual([])
      expect(getEdges).toHaveBeenCalledTimes(2)
    })
  })

  it('respects excludeNodes (labels) when collecting obstacles', () => {
    const boxes: FakeBox[] = [
      { id: 'A', x: 0, y: 0, width: 100, height: 100 },
      { id: 'label-1', x: 150, y: 20, width: 60, height: 20 },
    ]
    const edgeView = makeEdgeView(boxes, { x: 100, y: 50 }, { x: 300, y: 50 })
    expect(collectWireObstacleBoxes(edgeView, { padding: 2 }).map((box) => box)).toHaveLength(2)
    expect(
      collectWireObstacleBoxes(edgeView, { padding: 2, excludeNodes: ['label-1'] }),
    ).toHaveLength(1)
  })

  it('returns null when anchors are missing', () => {
    expect(routeOrthogonalWire({}, [], {})).toBeNull()
  })
})

describe('ensureElecanvsManhattanRouter', () => {
  it('wraps the manhattan router once and delegates to the orthogonal fallback', () => {
    const registry = routerRegistry as unknown as {
      get: (name: string) => unknown
      register: (name: string, definition: unknown, force?: boolean) => unknown
    }
    ensureElecanvsManhattanRouter()
    const wrapped = registry.get('manhattan') as {
      __elecanvsFallbackWrapped?: boolean
      call: (thisArg: unknown, ...args: unknown[]) => unknown
    }
    expect(wrapped.__elecanvsFallbackWrapped).toBe(true)
    ensureElecanvsManhattanRouter()
    expect(registry.get('manhattan')).toBe(wrapped)

    // native router that fails -> the wrapper retries with the fallback router
    const failingNative = (() => null) as unknown as {
      __elecanvsFallbackWrapped?: boolean
    }
    registry.register('manhattan', failingNative, true)
    ensureElecanvsManhattanRouter()
    const rewrapped = registry.get('manhattan') as unknown as {
      __elecanvsFallbackWrapped?: boolean
      call: (
        thisArg: unknown,
        vertices: WireRouterPoint[],
        options: Record<string, unknown>,
        edgeView: unknown,
      ) => WireRouterPoint[] | null
    }
    const boxes: FakeBox[] = [
      { id: 'A', x: 0, y: 0, width: 130, height: 130 },
      { id: 'B', x: 290, y: 0, width: 130, height: 130 },
    ]
    const edgeView = makeEdgeView(boxes, { x: 4.75, y: 90 }, { x: 415.25, y: 91 })
    const result = rewrapped.call(
      null,
      [],
      {
        step: 16,
        padding: 2,
        startDirections: ['left'],
        endDirections: ['right'],
      },
      edgeView,
    )
    expect(result).not.toBeNull()
    expect(Array.isArray(result)).toBe(true)
    expect((result ?? []).length).toBeGreaterThan(0)
  })
})

describe('elecanvs-fast-orth', () => {
  it('registers deterministically under the stable X6 router name', () => {
    ensureElecanvsFastOrthRouter()
    const registry = routerRegistry as unknown as { get: (name: string) => unknown }
    const first = registry.get(ELECANVS_FAST_ORTH_ROUTER)
    expect(ELECANVS_FAST_ORTH_ROUTER).toBe('elecanvs-fast-orth')
    expect(typeof first).toBe('function')
    ensureElecanvsFastOrthRouter()
    expect(registry.get(ELECANVS_FAST_ORTH_ROUTER)).toBe(first)
  })

  it('keeps an unobstructed wire perfectly straight', () => {
    const source = { x: 0, y: 0 }
    const target = { x: 300, y: 0 }
    expect(
      routeFastOrthogonalWire(makeEdgeView([], source, target), [], {
        startDirections: ['right'],
        endDirections: ['left'],
      }),
    ).toEqual([])
  })

  it('uses one L bend to avoid a device body', () => {
    const source = { x: 0, y: 0 }
    const target = { x: 300, y: 120 }
    const box = { id: 'C', x: 120, y: 0, width: 60, height: 90 }
    const bends = routeFastOrthogonalWire(makeEdgeView([box], source, target), [], { padding: 2 })
    expect(bends).toEqual([{ x: 0, y: 120 }])
    const points = [source, ...(bends ?? []), target]
    assertOrthogonal(points)
    assertNoInteriorCrossing(points, { x1: 113, y1: -7, x2: 187, y2: 97 })
  })

  it('detours around a same-axis blocker and respects excludeNodes', () => {
    const source = { x: 0, y: 0 }
    const target = { x: 300, y: 0 }
    const blocker = { id: 'C', x: 120, y: -40, width: 60, height: 80 }
    const edgeView = makeEdgeView([blocker], source, target)
    const bends = routeFastOrthogonalWire(edgeView, [], { padding: 2 })
    expect(bends).not.toBeNull()
    const points = [source, ...(bends ?? []), target]
    assertOrthogonal(points)
    assertNoInteriorCrossing(points, { x1: 113, y1: -47, x2: 187, y2: 47 })
    expect(points.some((point) => Math.abs(point.y) >= 47)).toBe(true)
    expect(routeFastOrthogonalWire(edgeView, [], { padding: 2, excludeNodes: ['C'] })).toEqual([])
  })

  it('retains waypoints and outward port directions', () => {
    const source = { x: 0, y: 0 }
    const target = { x: 300, y: 0 }
    const waypoint = { x: 150, y: 100 }
    const bends = routeFastOrthogonalWire(makeEdgeView([], source, target), [waypoint], {
      startDirections: ['bottom'],
      endDirections: ['right'],
    })
    expect(bends).not.toBeNull()
    const points = [source, ...(bends ?? []), target]
    assertOrthogonal(points)
    expect(
      points.some((point, index) => {
        if (index === 0) return false
        const previous = points[index - 1]
        const onHorizontal =
          Math.abs(previous.y - waypoint.y) < 1e-6 &&
          Math.abs(point.y - waypoint.y) < 1e-6 &&
          waypoint.x >= Math.min(previous.x, point.x) &&
          waypoint.x <= Math.max(previous.x, point.x)
        const onVertical =
          previous.x === waypoint.x &&
          point.x === waypoint.x &&
          waypoint.y >= Math.min(previous.y, point.y) &&
          waypoint.y <= Math.max(previous.y, point.y)
        return onHorizontal || onVertical
      }),
    ).toBe(true)
    expect(points[1]).toEqual({ x: 0, y: 100 })
    expect(points[points.length - 2].x).toBeGreaterThanOrEqual(300)
    expect(points[points.length - 2].y).toBe(0)
  })

  it('handles degenerate and pathological inputs without throwing', () => {
    expect(routeFastOrthogonalWire({}, [], {})).toBeNull()
    expect(
      routeFastOrthogonalWire(makeEdgeView([], { x: Number.NaN, y: 0 }, { x: 1, y: 1 }), [], {}),
    ).toBeNull()
    expect(
      routeFastOrthogonalWire(
        makeEdgeView([], { x: 0, y: 0 }, { x: Number.MAX_VALUE, y: 0 }),
        [],
        {},
      ),
    ).toBeNull()
    expect(
      routeFastOrthogonalWire(makeEdgeView([], { x: 0, y: 0 }, { x: 1e7, y: 1e7 }), [], {
        step: Number.MIN_VALUE,
        padding: Number.POSITIVE_INFINITY,
      }),
    ).toEqual([{ x: 1e7, y: 0 }])
    expect(
      routeFastOrthogonalWire(makeEdgeView([], { x: 1, y: 1 }, { x: 1, y: 1 }), [], {}),
    ).toEqual([])
  })

  it('routes every pair in a fully connected local grid without crossing devices', () => {
    const boxes: FakeBox[] = Array.from({ length: 9 }, (_, i) => ({
      id: `local${i}`,
      x: (i % 3) * 160,
      y: Math.floor(i / 3) * 160,
      width: 60,
      height: 60,
    }))
    for (let sourceIndex = 0; sourceIndex < boxes.length; sourceIndex += 1) {
      for (let targetIndex = 0; targetIndex < boxes.length; targetIndex += 1) {
        if (sourceIndex === targetIndex) continue
        const sourceBox = boxes[sourceIndex]
        const targetBox = boxes[targetIndex]
        const source = { x: sourceBox.x + 60, y: sourceBox.y + 30 }
        const target = { x: targetBox.x, y: targetBox.y + 30 }
        const bends = routeFastOrthogonalWire(makeEdgeView(boxes, source, target), [], {
          padding: 2,
        })
        expect(bends).not.toBeNull()
        const points = [source, ...(bends ?? []), target]
        assertOrthogonal(points)
        for (const box of boxes) {
          if (box === sourceBox || box === targetBox) continue
          assertNoInteriorCrossing(points, {
            x1: box.x - 7,
            y1: box.y - 7,
            x2: box.x + 67,
            y2: box.y + 67,
          })
        }
        expect(
          routeFastOrthogonalWire(makeEdgeView(boxes, source, target), [], { padding: 2 }),
        ).toEqual(bends)
      }
    }
  })

  it('routes a synthetic 2002-item graph without full per-edge A*', () => {
    const deviceCount = 615
    const wireCount = 1387
    const boxes: FakeBox[] = Array.from({ length: deviceCount }, (_, i) => ({
      id: `sd${i}`,
      x: (i % 30) * 220,
      y: Math.floor(i / 30) * 160,
      width: 60,
      height: 60,
    }))
    const views = Array.from({ length: wireCount }, (_, i) => {
      const sourceBox = boxes[i % deviceCount]
      const targetBox = boxes[(i * 7 + 1) % deviceCount]
      return makeEdgeView(
        boxes,
        { x: sourceBox.x, y: sourceBox.y + 30 },
        { x: targetBox.x + 60, y: targetBox.y + 30 },
      )
    })
    const start = performance.now()
    const routes = views.map((view) => routeFastOrthogonalWire(view, [], { padding: 2 }))
    const elapsed = performance.now() - start
    console.info(
      `[perf] fast-orth synthetic 2002-item: ${elapsed.toFixed(1)}ms, routed=${routes.filter((route) => route != null).length}/${routes.length}`,
    )
    // Dense random cross-sheet-style pairs deliberately exceed the bounded
    // search. Unroutable edges return null instead of an obstacle-blind orth
    // fallback; the common straight/L/Z cases must remain cheap and routable.
    expect(routes.filter((route) => route != null).length).toBeGreaterThan(routes.length / 3)
    for (let i = 0; i < routes.length; i += 1) {
      if (routes[i] == null) continue
      assertOrthogonal([views[i].sourceAnchor!, ...routes[i]!, views[i].targetAnchor!])
    }
    // V8 coverage instrumentation adds substantial per-call overhead on the
    // 1,387-edge stress case; keep the guard far below full per-edge A* while
    // avoiding machine-dependent failures in `test:coverage`.
    expect(elapsed).toBeLessThan(15000)
  }, 20000)
})
