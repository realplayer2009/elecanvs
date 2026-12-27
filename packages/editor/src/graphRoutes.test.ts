import type { Graph } from '@antv/x6'
import { describe, expect, it } from 'vitest'
import { collectGraphRoutes, type RoutedEdgeView } from './graphRoutes.js'

function fakeGraph(views: Record<string, RoutedEdgeView | null>): Graph {
  const edges = Object.keys(views).map((id) => ({ id }))
  return {
    getEdges: () => edges,
    findViewByCell: (edge: { id: string }) => views[edge.id] ?? null,
  } as unknown as Graph
}

describe('collectGraphRoutes', () => {
  it('wraps X6 interior route points with the source and target connection points', () => {
    const graph = fakeGraph({
      w1: {
        routePoints: [{ x: 10, y: 20 }],
        sourcePoint: { x: 0, y: 0 },
        targetPoint: { x: 30, y: 20 },
      },
    })
    expect(collectGraphRoutes(graph)).toEqual([
      {
        id: 'w1',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 20 },
          { x: 30, y: 20 },
        ],
      },
    ])
  })

  it('keeps straight wires (no interior points) and falls back to anchors', () => {
    const graph = fakeGraph({
      w1: {
        routePoints: [],
        sourceAnchor: { x: 0, y: 0 },
        targetAnchor: { x: 0, y: 50 },
      },
    })
    expect(collectGraphRoutes(graph)).toEqual([
      {
        id: 'w1',
        points: [
          { x: 0, y: 0 },
          { x: 0, y: 50 },
        ],
      },
    ])
  })

  it('skips edges without a view and views without route points', () => {
    const graph = fakeGraph({
      w1: null,
      w2: {},
      w3: { routePoints: [{ x: 5, y: 5 }], sourcePoint: { x: 0, y: 0 } },
    })
    expect(collectGraphRoutes(graph)).toEqual([
      {
        id: 'w3',
        points: [
          { x: 0, y: 0 },
          { x: 5, y: 5 },
        ],
      },
    ])
  })
})
