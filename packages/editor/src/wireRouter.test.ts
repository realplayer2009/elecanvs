import { describe, expect, it, vi } from 'vitest'
import { routerRegistry } from '@antv/x6'
import {
  collectWireObstacleBoxes,
  ensureElecanvsManhattanRouter,
  PORT_ROUTING_CLEARANCE,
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
