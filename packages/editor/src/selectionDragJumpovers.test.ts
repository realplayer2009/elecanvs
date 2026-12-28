import type { Graph } from '@antv/x6'
import { describe, expect, it, vi } from 'vitest'
import {
  installSelectionDragJumpoverDegrade,
  SELECTION_DRAG_JUMPOVER_BUDGET,
} from './selectionDragJumpovers.js'

type Listener = (payload: { name?: string }) => void

interface FakeEdge {
  id: string
  connector: { name: string; args?: Record<string, unknown> }
  getSourceCellId: () => string
  getTargetCellId: () => string
  getConnector: () => { name: string; args?: Record<string, unknown> }
  setConnector: ReturnType<typeof vi.fn>
  isEdge: () => boolean
}

function createDragGraph(edgeCount: number, affectedCount: number) {
  const listeners = new Map<string, Listener[]>()
  let activeBatch: string | null = null
  const edges: FakeEdge[] = Array.from({ length: edgeCount }, (_, index) => {
    const connector = { name: 'jumpover', args: { type: 'arc', size: 5, radius: 4 } }
    return {
      id: `e${index}`,
      connector,
      getSourceCellId: () => (index < affectedCount ? 'sel-0' : `other-${index}`),
      getTargetCellId: () => `other-t-${index}`,
      getConnector: () => connector,
      setConnector: vi.fn(),
      isEdge: () => true,
    }
  })
  const requestViewUpdate = vi.fn()
  const graph = {
    getEdges: () => edges,
    getSelectedCells: () => [{ id: 'sel-0' }, { id: 'sel-1' }],
    getCellById: (id: string) => edges.find((edge) => edge.id === id),
    findViewByCell: (edge: FakeEdge) => ({ id: edge.id, getFlag: () => 1 }),
    renderer: { requestViewUpdate },
    model: { hasActiveBatch: (name: string) => activeBatch === name },
    on: (event: string, handler: Listener) => {
      listeners.set(event, [...(listeners.get(event) ?? []), handler])
    },
  }
  installSelectionDragJumpoverDegrade(graph as unknown as Graph)
  const emit = (event: string, payload: { name?: string } = {}) => {
    for (const handler of listeners.get(event) ?? []) handler(payload)
  }
  return {
    edges,
    requestViewUpdate,
    startDrag: () => {
      activeBatch = 'move-selection'
      emit('batch:start', { name: 'move-selection' })
    },
    moveNode: () => emit('node:change:position'),
    endDrag: () => {
      emit('batch:stop', { name: 'move-selection' })
      activeBatch = null
    },
  }
}

describe('installSelectionDragJumpoverDegrade', () => {
  it('drops jumpover arcs during a large multi-selection drag and restores them', () => {
    const graph = createDragGraph(200, 101)
    expect(200 * 101).toBeGreaterThan(SELECTION_DRAG_JUMPOVER_BUDGET)
    graph.startDrag()
    graph.moveNode()
    for (const edge of graph.edges) {
      expect(edge.setConnector).toHaveBeenCalledTimes(1)
      expect(edge.setConnector).toHaveBeenLastCalledWith({ name: 'normal' }, { silent: true })
    }
    // Further position changes in the same drag keep the degraded connectors.
    graph.moveNode()
    expect(graph.edges[0].setConnector).toHaveBeenCalledTimes(1)
    graph.endDrag()
    for (const edge of graph.edges) {
      expect(edge.setConnector).toHaveBeenLastCalledWith(edge.connector, { silent: true })
    }
    expect(graph.requestViewUpdate).toHaveBeenCalledTimes(200)
    expect(graph.requestViewUpdate).toHaveBeenLastCalledWith(
      { id: 'e199', getFlag: expect.any(Function) },
      1,
      { async: true },
    )
  })

  it('keeps the arcs when the diagram is small enough', () => {
    const graph = createDragGraph(100, 100)
    expect(100 * 100).toBeLessThanOrEqual(SELECTION_DRAG_JUMPOVER_BUDGET)
    graph.startDrag()
    graph.moveNode()
    expect(graph.edges[0].setConnector).not.toHaveBeenCalled()
    graph.endDrag()
    expect(graph.requestViewUpdate).not.toHaveBeenCalled()
  })

  it('ignores position changes outside a move-selection batch', () => {
    const graph = createDragGraph(200, 101)
    graph.moveNode()
    expect(graph.edges[0].setConnector).not.toHaveBeenCalled()
  })

  it('degrades again on the next drag after a restore', () => {
    const graph = createDragGraph(200, 101)
    graph.startDrag()
    graph.moveNode()
    graph.endDrag()
    graph.startDrag()
    graph.moveNode()
    expect(graph.edges[0].setConnector).toHaveBeenCalledTimes(3)
    expect(graph.edges[0].setConnector).toHaveBeenLastCalledWith(
      { name: 'normal' },
      { silent: true },
    )
  })
})
