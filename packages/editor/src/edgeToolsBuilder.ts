import type { Graph } from '@antv/x6'
import type { Wire } from '@elecanvs/ir'
import { getNonCollinearRoutePoints, pointsEqual, roundVertices } from './x6Adapter.js'
import type { TabKey } from './constants.js'
import { localize } from './i18n.js'

export interface AttachEdgeToolsDeps {
  graph: Graph
  setDragging: (dragging: boolean) => void
  setSelectedId: (id: string | null) => void
  setActiveTab: (tab: TabKey) => void
  commitWirePatchFromCanvas: (wireId: string, patch: Partial<Wire>, statusMsg?: string) => void
}

/**
 * Create the X6 segments + vertices tool attacher for a wire edge.
 * Extracted from `useElecanvsGraph` so the drag/commit logic stays isolated
 * from the main graph lifecycle hook.
 */
export function createEdgeToolsAttacher({
  graph,
  setDragging,
  setSelectedId,
  setActiveTab,
  commitWirePatchFromCanvas,
}: AttachEdgeToolsDeps) {
  return (edgeCell: ReturnType<Graph['getCellById']>, mode: 'hover' | 'selected') => {
    if (!edgeCell || !edgeCell.isEdge()) return
    let dragState: {
      seeded: boolean
      origRouter: ReturnType<typeof edgeCell.getRouter>
      origVertices: Array<{ x: number; y: number }>
    } | null = null

    const segmentsTool = {
      name: 'segments',
      args: {
        snapRadius: 10,
        threshold: 28,
        removeRedundancies: true,
        attrs: {
          width: 18,
          height: 8,
          x: -9,
          y: -4,
          rx: 4,
          ry: 4,
          fill: '#2563eb',
          stroke: '#ffffff',
          'stroke-width': 1.5,
        },
        processHandle: (handle: { on: (evt: string, fn: () => void) => void }) => {
          handle.on('change', () => {
            setDragging(true)
            const ev = graph.findViewByCell(edgeCell) as unknown as {
              routePoints?: Array<{ x: number; y: number }>
            } | null
            if (
              edgeCell.getVertices().length === 0 &&
              ev?.routePoints &&
              ev.routePoints.length > 0
            ) {
              const seededPts = getNonCollinearRoutePoints(ev.routePoints)
              if (seededPts.length > 0) {
                dragState = {
                  seeded: true,
                  origRouter: edgeCell.getRouter(),
                  origVertices: seededPts,
                }
                edgeCell.prop('vertices', seededPts, { silent: true })
                edgeCell.prop('router', { name: 'orth', args: { padding: 16 } }, { silent: true })
                return
              }
            }
            dragState = {
              seeded: false,
              origRouter: edgeCell.getRouter(),
              origVertices: roundVertices(edgeCell.getVertices()),
            }
          })
        },
        onChanged: () => {
          setDragging(false)
          const verts = roundVertices(edgeCell.getVertices())
          const wasSeeded = dragState?.seeded ?? false
          const origVerts = dragState?.origVertices
          const origRouter = dragState?.origRouter
          dragState = null
          if (wasSeeded && pointsEqual(verts, origVerts)) {
            edgeCell.prop('vertices', [], { silent: true })
            if (origRouter) edgeCell.prop('router', origRouter, { silent: true })
            return
          }
          if (!wasSeeded && origVerts && pointsEqual(verts, origVerts)) {
            // A plain click on a hover segment pill (no drag) only selects the
            // wire — it must not lock an ELK / auto-routed wire into a manual route.
            setSelectedId(edgeCell.id)
            setActiveTab('props')
            return
          }
          setSelectedId(edgeCell.id)
          setActiveTab('props')
          if (verts.length > 0) {
            commitWirePatchFromCanvas(
              edgeCell.id,
              { vertices: verts, manualRoute: true, autoRouted: undefined },
              localize('已手动调整线段（{n} 个折点，已锁定正交路径）', { n: verts.length }),
            )
          } else {
            commitWirePatchFromCanvas(
              edgeCell.id,
              { vertices: undefined, manualRoute: undefined, autoRouted: undefined },
              localize('已恢复导线自动走线'),
            )
          }
        },
      },
    }

    let vertexDragOrigin: Array<{ x: number; y: number }> | null = null
    const verticesTool = {
      name: 'vertices',
      args: {
        snapRadius: 15,
        // Keep addable false so X6's invisible overlay path never swallows wire label drags.
        // Users can double-click the wire body to insert a vertex (handled by `edge:dblclick`).
        addable: false,
        removable: true,
        removeRedundancies: true,
        attrs: {
          r: 5.5,
          fill: '#ffffff',
          stroke: '#2563eb',
          'stroke-width': 2,
          cursor: 'move',
        },
        processHandle: (handle: { on: (evt: string, fn: () => void) => void }) => {
          handle.on('change', () => {
            vertexDragOrigin = roundVertices(edgeCell.getVertices())
          })
        },
        onChanged: () => {
          setDragging(false)
          const verts = roundVertices(edgeCell.getVertices())
          const origin = vertexDragOrigin
          vertexDragOrigin = null
          setSelectedId(edgeCell.id)
          setActiveTab('props')
          if (origin && pointsEqual(verts, origin)) return
          if (verts.length > 0) {
            commitWirePatchFromCanvas(
              edgeCell.id,
              { vertices: verts, manualRoute: true, autoRouted: undefined },
              localize('已更新导线折点（{n} 个）', { n: verts.length }),
            )
          } else {
            commitWirePatchFromCanvas(
              edgeCell.id,
              { vertices: undefined, manualRoute: undefined, autoRouted: undefined },
              localize('已清除折点，恢复自动走线'),
            )
          }
        },
      },
    }

    // Mount vertices before segments so segment pills stay on top.
    edgeCell.addTools(mode === 'selected' ? [verticesTool, segmentsTool] : [segmentsTool])
  }
}
