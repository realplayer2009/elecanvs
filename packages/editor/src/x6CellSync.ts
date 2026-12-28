import { Model } from '@antv/x6'
import type { Graph } from '@antv/x6'
import { captureNodeBBoxes, refreshEdgesAfterNodeMove } from './wireRedraw.js'
import { withDeferredRender } from './deferredRender.js'
import { updateEdgeLabelsInPlace } from './edgeLabelUpdate.js'
import type { GraphCellJson } from './graphCellDiff.js'

export interface GraphCellUpdatePlan {
  changedCells: GraphCellJson[]
  changedIds: string[]
  removedIds: string[]
}

interface SyncNodeView {
  translate?: () => void
  resize?: () => void
}

interface SyncEdgeView {
  updateTerminalProperties?: (type: 'source' | 'target') => boolean
}

interface SyncGraphInternals {
  startBatch?: (name?: string) => void
  stopBatch?: (name?: string) => void
  addCells?: (cells: unknown) => void
  model?: { trigger?: (event: string, args: unknown) => void }
  renderer?: {
    schedule?: { queue?: { clearJobs(): void; flushJobsSync(): void } }
  }
}

/**
 * Apply a planned incremental cell diff to an X6 Graph without triggering
 * intermediate synchronous edge routes against half-moved node positions.
 *
 * X6's `setPosition` / `setSize` dispatch `JOB_PRIORITY.PRIOR` synchronous
 * translate/resize actions that bypass `withDeferredRender`, routing connected
 * edges while sibling nodes still sit at their old coordinates. We apply every
 * node's geometry silently first, sync DOM transforms, invalidate X6's shared
 * manhattan `ObstacleMap` once via `model.trigger('updated', ...)`, flush all
 * non-geometry prop updates in a single deferred batch, sync any size-only
 * views, refresh cached edge terminal references, and run one final edge pass.
 */
export function applyGraphCellUpdatePlan(
  graph: Graph,
  plan: GraphCellUpdatePlan,
  movedNodeIds: string[],
): void {
  const previousNodeBBoxes = captureNodeBBoxes(graph, movedNodeIds)
  const internals = graph as unknown as SyncGraphInternals
  const schedule = internals.renderer?.schedule
  schedule?.queue?.clearJobs()
  // Nodes that are about to be added already route their edges when X6 creates
  // the edge views; only nodes that existed before need the post-move refresh.
  const existingNodeIds = new Set<string>()
  if (typeof graph.getCells === 'function') {
    for (const cell of graph.getCells()) {
      if (typeof cell.isNode === 'function' && cell.isNode()) existingNodeIds.add(cell.id)
    }
  }
  const movedExistingNodeIds = movedNodeIds.filter((id) => existingNodeIds.has(id))

  const resizedNodes: Array<{ id: string; view: SyncNodeView | null }> = []
  const attrUpdatedNodeIds = new Set<string>()
  const findView =
    typeof graph.findViewByCell === 'function'
      ? (cell: unknown) => graph.findViewByCell(cell as never)
      : null

  withDeferredRender(graph, () => {
    internals.startBatch?.('elecanvs-render')
    try {
      const staleIds = new Set(plan.removedIds)
      const staleEdges = graph.getEdges().filter((edge) => staleIds.has(edge.id))
      const staleNodes = graph.getNodes().filter((node) => staleIds.has(node.id))
      if (staleEdges.length > 0) graph.removeCells(staleEdges)
      if (staleNodes.length > 0) graph.removeCells(staleNodes)

      const translatedViews: SyncNodeView[] = []
      const cellsToUpdate: Array<{
        existing: ReturnType<Graph['getCellById']>
        desired: GraphCellJson
      }> = []
      const cellsToAdd: GraphCellJson[] = []

      for (const desired of plan.changedCells) {
        const existing = graph.getCellById(desired.id)
        if (existing && existing.shape === desired.shape) {
          if (existing.isNode()) {
            if (typeof desired.x === 'number' && typeof desired.y === 'number') {
              const prevPos =
                typeof existing.getPosition === 'function' ? existing.getPosition() : null
              if (!prevPos || prevPos.x !== desired.x || prevPos.y !== desired.y) {
                existing.setPosition(desired.x, desired.y, { silent: true })
                const view = findView?.(existing) as SyncNodeView | null
                if (view) translatedViews.push(view)
              }
            }
            if (typeof desired.width === 'number' && typeof desired.height === 'number') {
              const prevSize = typeof existing.getSize === 'function' ? existing.getSize() : null
              if (
                !prevSize ||
                prevSize.width !== desired.width ||
                prevSize.height !== desired.height
              ) {
                existing.setSize(desired.width, desired.height, { silent: true })
                const view = findView?.(existing) as SyncNodeView | null
                resizedNodes.push({ id: existing.id, view })
              }
            }
          }
          cellsToUpdate.push({ existing, desired })
        } else {
          if (existing) graph.removeCell(existing)
          cellsToAdd.push(desired)
        }
      }

      for (const view of translatedViews) {
        view.translate?.()
      }
      // Silent geometry updates skip `cell:change:position` / `size`, so X6's
      // shared manhattan ObstacleMap cache must be marked dirty once after all
      // nodes reach their final geometry (Selection only inspects `removed`).
      if (translatedViews.length > 0 || resizedNodes.length > 0) {
        internals.model?.trigger?.('updated', { added: [], removed: [] })
      }

      for (const { existing, desired } of cellsToUpdate) {
        if (!existing) continue
        const readProp =
          typeof (existing as { prop?: unknown }).prop === 'function'
            ? (key: string) => (existing as { prop: (key: string) => unknown }).prop(key)
            : null
        for (const [key, value] of Object.entries(desired)) {
          if (key === 'id' || key === 'shape' || key === 'x' || key === 'y') continue
          if (key === 'width' || key === 'height') continue
          if (key === 'labels' && existing.isEdge()) {
            if (!updateEdgeLabelsInPlace(existing, value)) {
              existing.setLabels(value as Parameters<typeof existing.setLabels>[0])
            }
            continue
          }
          // X6's setProp deep-clones and deep-merges the value on every call.
          // A nudged device drags its connected edges into the changed-cell
          // list too, so most keys are identical; skip them instead of paying
          // for a clone + merge + change event each.
          if (readProp) {
            const current = readProp(key)
            if (current === value) continue
            if (
              value !== null &&
              typeof value === 'object' &&
              JSON.stringify(current) === JSON.stringify(value)
            ) {
              continue
            }
          }
          if (existing.isNode() && (key === 'attrs' || key === 'ports')) {
            attrUpdatedNodeIds.add(existing.id)
          }
          existing.setProp(key, value)
        }
      }

      if (cellsToAdd.length > 0) {
        // Drain pending removal jobs before re-adding cells that reuse ids,
        // otherwise X6's id-deduped queue overwrites the removal callback.
        schedule?.queue?.flushJobsSync()
        const nextCells = Model.fromJSON({ cells: cellsToAdd })
        // X6's Collection sorts the whole cell list on every single add
        // (O(n² log n) for a bulk load: ~145 ms for 2000 items). Suspend the
        // comparator for the bulk add and sort the collection once afterwards.
        const collection = (
          graph.model as unknown as {
            collection?: { comparator?: unknown; sort?: (options?: { silent?: boolean }) => void }
          }
        )?.collection
        const comparator = collection?.comparator
        if (collection && comparator) collection.comparator = null
        try {
          if (typeof internals.addCells === 'function') {
            internals.addCells(nextCells)
          } else {
            nextCells.forEach((cell) => graph.addCell(cell))
          }
        } finally {
          if (collection && comparator) {
            collection.comparator = comparator
            collection.sort?.({ silent: true })
          }
        }
      }
    } finally {
      internals.stopBatch?.('elecanvs-render')
    }
  })

  for (const { id, view } of resizedNodes) {
    if (!attrUpdatedNodeIds.has(id)) view?.resize?.()
  }

  if (movedExistingNodeIds.length > 0) {
    const movedSet = new Set(movedExistingNodeIds)
    for (const edge of graph.getEdges?.() ?? []) {
      const sourceMoved = movedSet.has(edge.getSourceCellId?.() ?? '')
      const targetMoved = movedSet.has(edge.getTargetCellId?.() ?? '')
      if (!sourceMoved && !targetMoved) continue
      const edgeView = findView?.(edge) as SyncEdgeView | null
      if (sourceMoved) edgeView?.updateTerminalProperties?.('source')
      if (targetMoved) edgeView?.updateTerminalProperties?.('target')
    }
    refreshEdgesAfterNodeMove(graph, movedExistingNodeIds, previousNodeBBoxes)
  }
}
