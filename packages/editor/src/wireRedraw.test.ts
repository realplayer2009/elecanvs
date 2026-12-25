import { describe, expect, it, vi } from 'vitest'
import type { Graph } from '@antv/x6'
import {
  bboxFromPoints,
  captureNodeBBoxes,
  collectAffectedEdgeIds,
  expandRect,
  rectsIntersect,
  refreshEdgesAfterNodeMove,
  type EdgeRedrawCandidate,
} from './wireRedraw.js'

describe('wireRedraw geometry helpers', () => {
  it('expands rects symmetrically and checks inclusive intersection', () => {
    const expanded = expandRect({ x: 10, y: 20, width: 30, height: 40 }, 5)
    expect(expanded).toEqual({ x: 5, y: 15, width: 40, height: 50 })
    expect(
      rectsIntersect({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 10, width: 5, height: 5 }),
    ).toBe(true)
    expect(
      rectsIntersect({ x: 0, y: 0, width: 10, height: 10 }, { x: 11, y: 0, width: 5, height: 5 }),
    ).toBe(false)
  })

  it('computes tight bounding boxes from finite points', () => {
    expect(bboxFromPoints([])).toBeNull()
    expect(
      bboxFromPoints([
        { x: 100, y: 40 },
        { x: 20, y: 90 },
        { x: Number.NaN, y: 10 },
      ]),
    ).toEqual({ x: 20, y: 40, width: 80, height: 50 })
  })
})

describe('collectAffectedEdgeIds', () => {
  const edges: EdgeRedrawCandidate[] = [
    {
      id: 'connected',
      sourceId: 'n1',
      targetId: 'n2',
      routerName: 'orth',
      connectorName: 'jumpover',
      routeBBox: { x: 100, y: 100, width: 120, height: 10 },
    },
    {
      id: 'obstacle_manhattan',
      sourceId: 'n3',
      targetId: 'n4',
      routerName: 'manhattan',
      connectorName: 'jumpover',
      routeBBox: { x: 150, y: 200, width: 200, height: 4 },
    },
    {
      id: 'obstacle_orth',
      sourceId: 'n3',
      targetId: 'n4',
      routerName: 'orth',
      connectorName: 'normal',
      routeBBox: { x: 150, y: 200, width: 200, height: 4 },
    },
    {
      id: 'crossing_jumpover',
      sourceId: 'n5',
      targetId: 'n6',
      routerName: 'orth',
      connectorName: 'jumpover',
      routeBBox: { x: 180, y: 80, width: 4, height: 220 },
    },
    {
      id: 'far_away',
      sourceId: 'n7',
      targetId: 'n8',
      routerName: 'manhattan',
      connectorName: 'jumpover',
      routeBBox: { x: 900, y: 900, width: 40, height: 40 },
    },
  ]

  it('includes directly connected edges, colliding manhattan edges, and crossing jumpovers', () => {
    const plan = collectAffectedEdgeIds(edges, new Set(['n1']), [
      { x: 190, y: 190, width: 40, height: 30 },
    ])
    expect(plan.routedIds).toEqual(['connected', 'obstacle_manhattan'])
    expect(plan.jumpoverIds).toEqual(['crossing_jumpover'])
  })

  it('skips unrelated edges when nothing intersects', () => {
    const plan = collectAffectedEdgeIds(edges, new Set(['n1']), [
      { x: 0, y: 0, width: 10, height: 10 },
    ])
    expect(plan.routedIds).toEqual(['connected'])
    expect(plan.jumpoverIds).toEqual(['crossing_jumpover'])
  })
})

describe('refreshEdgesAfterNodeMove', () => {
  it('captures previous bboxes and updates routed edges before crossing jumpovers', () => {
    const order: string[] = []
    const makeEdge = (
      id: string,
      sourceId: string,
      targetId: string,
      router: string,
      connector: string,
      pts: Array<{ x: number; y: number }>,
    ) => {
      const view = {
        sourcePoint: pts[0],
        targetPoint: pts[pts.length - 1],
        routePoints: pts.slice(1, -1),
        update: vi.fn(() => {
          order.push(id)
        }),
      }
      const cell = {
        id,
        isNode: () => false,
        isEdge: () => true,
        getSourceCellId: () => sourceId,
        getTargetCellId: () => targetId,
        getRouter: () => ({ name: router }),
        getConnector: () => ({ name: connector }),
      }
      return { cell, view }
    }

    const node = {
      id: 'moved',
      isNode: () => true,
      isEdge: () => false,
      getBBox: () => ({ x: 180, y: 180, width: 60, height: 40 }),
    }
    const e1 = makeEdge('e1', 'moved', 'other', 'manhattan', 'jumpover', [
      { x: 180, y: 200 },
      { x: 300, y: 200 },
    ])
    const e2 = makeEdge('e2', 'a', 'b', 'manhattan', 'jumpover', [
      { x: 50, y: 50 },
      { x: 250, y: 50 },
    ])
    const eCross = makeEdge('eCross', 'c', 'd', 'orth', 'jumpover', [
      { x: 220, y: 10 },
      { x: 220, y: 260 },
    ])

    const cells = new Map<string, unknown>([
      ['moved', node],
      ['e1', e1.cell],
      ['e2', e2.cell],
      ['eCross', eCross.cell],
    ])
    const views = new Map<string, unknown>([
      ['e1', e1.view],
      ['e2', e2.view],
      ['eCross', eCross.view],
    ])
    const graph = {
      getCellById: (id: string) => cells.get(id) ?? null,
      getEdges: () => [e1.cell, e2.cell, eCross.cell],
      findViewByCell: (cell: { id: string }) => views.get(cell.id) ?? null,
    } as unknown as Graph

    // Pretend `moved` used to sit on top of `e2` at y=40.
    const prev = captureNodeBBoxes(
      {
        getCellById: () => ({
          ...node,
          getBBox: () => ({ x: 120, y: 30, width: 60, height: 40 }),
        }),
      } as unknown as Graph,
      ['moved'],
    )
    const plan = refreshEdgesAfterNodeMove(graph, ['moved'], prev)
    expect(plan.routedIds).toEqual(['e1', 'e2'])
    expect(plan.jumpoverIds).toEqual(['eCross'])
    expect(order).toEqual(['e1', 'e2', 'eCross'])
  })

  it('no-ops cleanly on minimal test doubles missing findViewByCell', () => {
    const graph = { getCellById: () => null } as unknown as Graph
    expect(refreshEdgesAfterNodeMove(graph, ['n1'])).toEqual({
      routedIds: [],
      jumpoverIds: [],
    })
  })
})
