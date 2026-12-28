import type { Graph } from '@antv/x6'

/**
 * Edge-count × connected-edge product above which multi-selection drags drop
 * the jumpover arcs while the drag is running. Below it the arcs are cheap
 * enough to keep.
 */
export const SELECTION_DRAG_JUMPOVER_BUDGET = 20_000

type JumpoverConnector = { name: string; args?: Record<string, unknown> }

/**
 * Multi-selection dragging is handled by X6's Selection plugin, which
 * translates every selected node once per animation frame; X6 then re-routes
 * every edge connected to them. Its jumpover connector scans all other edges
 * for intersections on each of those updates (O(E²)), so dragging a large
 * selection turns into a slideshow. While a `move-selection` batch is active
 * and the edge count product exceeds the budget, swap the jumpover connector
 * for the plain `normal` connector and restore the arcs when the batch ends.
 */
export function installSelectionDragJumpoverDegrade(graph: Graph): void {
  let draggedConnectors: Map<string, JumpoverConnector> | null = null

  const degrade = () => {
    if (draggedConnectors) return
    const edges = graph.getEdges()
    const selectedIds = new Set(graph.getSelectedCells().map((cell) => cell.id))
    let affectedEdges = 0
    for (const edge of edges) {
      const sourceId = edge.getSourceCellId()
      const targetId = edge.getTargetCellId()
      if (
        (sourceId !== undefined && selectedIds.has(sourceId)) ||
        (targetId !== undefined && selectedIds.has(targetId))
      ) {
        affectedEdges += 1
      }
    }
    if (edges.length * affectedEdges <= SELECTION_DRAG_JUMPOVER_BUDGET) return
    const degraded = new Map<string, JumpoverConnector>()
    for (const edge of edges) {
      const connector = edge.getConnector() as JumpoverConnector | undefined
      if (connector?.name !== 'jumpover') continue
      degraded.set(edge.id, connector)
      edge.setConnector({ name: 'normal' }, { silent: true })
    }
    if (degraded.size > 0) draggedConnectors = degraded
  }

  const restore = () => {
    const degraded = draggedConnectors
    draggedConnectors = null
    if (!degraded) return
    for (const [edgeId, connector] of degraded) {
      const edge = graph.getCellById(edgeId)
      if (!edge?.isEdge()) continue
      edge.setConnector(connector, { silent: true })
      const view = graph.findViewByCell(edge)
      if (view) graph.renderer.requestViewUpdate(view, view.getFlag('update'), { async: true })
    }
  }

  graph.on('node:change:position', () => {
    if (graph.model.hasActiveBatch('move-selection')) degrade()
  })
  graph.on('batch:stop', ({ name }: { name?: string }) => {
    if (name === 'move-selection') restore()
  })
}
