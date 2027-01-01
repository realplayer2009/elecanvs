import { Model } from '@antv/x6'
import type { Graph } from '@antv/x6'
import { captureNodeBBoxes, refreshEdgesAfterNodeMove } from './wireRedraw.js'
import { withDeferredRender } from './deferredRender.js'
import { updateEdgeLabelsInPlace } from './edgeLabelUpdate.js'
import type { GraphCellJson } from './graphCellDiff.js'
import { withFastOrthObstacleScope } from './fastOrthScope.js'

export interface GraphCellUpdatePlan {
  changedCells: GraphCellJson[]
  changedIds: string[]
  removedIds: string[]
}

interface SyncNodeView {
  translate?: () => void
  resize?: () => void
  rotate?: () => void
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
 * X6 consumes these props in shape `propHooks` when a cell is created (image
 * URLs are copied into `attrs.image`, the legacy top-level `label` into
 * `attrs.text`). Writing them onto an existing cell stores an inert value that
 * no view reads, but still clones the cell store and dispatches change events.
 */
const CREATION_ONLY_PROPS = new Set(['imageUrl', 'imageWidth', 'imageHeight', 'label'])

/** Structural equality for plain JSON-like cell props (order-insensitive). */
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false
    }
    return true
  }
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false
    if (!deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
      return false
    }
  }
  return true
}

/**
 * True when every value described by `desired` is already present in
 * `current`. X6 normalizes props at creation (shape defaults are merged in and
 * port-group attrs are copied into each port item), so `current` may carry
 * extra keys or fields our desired JSON never mentions. Those extras are
 * harmless; a missing or differing leaf means the prop is out of sync.
 */
function valuesMatch(current: unknown, desired: unknown): boolean {
  if (Object.is(current, desired)) return true
  if (desired === null || typeof desired !== 'object') return false
  if (current === null || typeof current !== 'object') return false
  if (Array.isArray(desired)) {
    if (!Array.isArray(current) || current.length !== desired.length) return false
    for (let i = 0; i < desired.length; i += 1) {
      if (!valuesMatch(current[i], desired[i])) return false
    }
    return true
  }
  if (Array.isArray(current)) return false
  const currentRecord = current as Record<string, unknown>
  const desiredRecord = desired as Record<string, unknown>
  for (const key of Object.keys(desiredRecord)) {
    if (!valuesMatch(currentRecord[key], desiredRecord[key])) return false
  }
  return true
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
  previousCells?: ReadonlyMap<string, GraphCellJson>,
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
      const rotatedViews: SyncNodeView[] = []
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
            if (typeof desired.angle === 'number') {
              const prevAngle = typeof existing.getAngle === 'function' ? existing.getAngle() : 0
              if (prevAngle !== desired.angle) {
                // Angle changes inside a graph batch do not schedule the X6
                // view's rotate action. Update the model silently and rotate
                // the view explicitly, just like position and size above.
                existing.setProp('angle', desired.angle, { silent: true })
                const view = findView?.(existing) as SyncNodeView | null
                if (view) rotatedViews.push(view)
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
      for (const view of rotatedViews) {
        view.rotate?.()
      }
      // Silent geometry updates skip position / size / angle change actions, so X6's
      // shared manhattan ObstacleMap cache must be marked dirty once after all
      // nodes reach their final geometry (Selection only inspects `removed`).
      if (translatedViews.length > 0 || resizedNodes.length > 0 || rotatedViews.length > 0) {
        internals.model?.trigger?.('updated', { added: [], removed: [] })
      }

      for (const { existing, desired } of cellsToUpdate) {
        if (!existing) continue
        const previousDesired = previousCells?.get(existing.id)
        const readProp =
          typeof (existing as { prop?: unknown }).prop === 'function'
            ? (key: string) => (existing as { prop: (key: string) => unknown }).prop(key)
            : null
        for (const [key, value] of Object.entries(desired)) {
          if (key === 'id' || key === 'shape' || key === 'x' || key === 'y' || key === 'angle') {
            continue
          }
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
          if (CREATION_ONLY_PROPS.has(key)) continue
          if (readProp) {
            const current = readProp(key)
            if (current === value) continue
            const previousSame =
              previousDesired !== undefined &&
              Object.prototype.hasOwnProperty.call(previousDesired, key) &&
              deepEqual(previousDesired[key], value)
            // When our desired value did not change since the previous sync,
            // the store only needs to be checked against the normalized
            // current value. When it did change, require an exact match so
            // removed keys (e.g. a dropped sub-diagram frame) are cleared.
            if (previousSame ? valuesMatch(current, value) : deepEqual(current, value)) continue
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
    withFastOrthObstacleScope(graph, () => {
      refreshEdgesAfterNodeMove(graph, movedExistingNodeIds, previousNodeBBoxes)
    })
  }
}
