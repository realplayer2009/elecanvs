import type { Graph } from '@antv/x6'

/**
 * Synchronize X6 segments/vertices tools for the currently selected wire in
 * O(1) using `getCellById` instead of sweeping every edge in the graph.
 * Returns the edge id that now owns selected tools (or `null`).
 */
export function syncSelectedEdgeTools(
  graph: Graph | null,
  prevEdgeId: string | null,
  selectedId: string | null,
  isDraggingTool: boolean,
  attach: ((edge: ReturnType<Graph['getCellById']>, mode: 'hover' | 'selected') => void) | null,
): string | null {
  if (!graph) return prevEdgeId
  if (prevEdgeId && prevEdgeId !== selectedId && !isDraggingTool) {
    const prev = graph.getCellById(prevEdgeId)
    if (prev?.isEdge()) prev.removeTools()
  }
  const next = selectedId ? graph.getCellById(selectedId) : null
  if (next?.isEdge()) {
    next.removeTools()
    attach?.(next, 'selected')
    return next.id
  }
  return null
}
