import { useEffect } from 'react'
import type { MutableRefObject } from 'react'
import {
  CellView,
  Graph,
  Selection,
  Snapline,
  Keyboard,
  Export,
  MiniMap,
  Shape,
  Transform,
} from '@antv/x6'
import type { Node, NodeView } from '@antv/x6'
import { createId, getGroupLabelLayout } from '@elecanvs/ir'
import type { Device, ElecanvsDocument, GroupBox, Wire } from '@elecanvs/ir'
import { inspectTerminalStrip } from '@elecanvs/terminal-plugin'
import {
  getDeviceLabelId,
  getDeviceLabelOffset,
  getGroupLabelId,
  getGroupLabelOffset,
  getNonCollinearRoutePoints,
  isRoutingNeutralDevice,
  normalizeWireLabelPosition,
  pointsEqual,
  roundVertices,
} from '../x6Adapter.js'
import type { HighlightedTerminalUnit, TabKey } from '../constants.js'
import type { ContextMenuState } from '../components/CanvasContextMenu.js'
import { clampDeviceScale, getDeviceBaseSize } from '../deviceScale.js'
import { isDeviceLocked, restoreLockedDevicePosition } from '../deviceLock.js'
import {
  getGenericPortLocalPosition,
  getGenericPortOffsetFromGraphPoint,
  getGenericPortOffsetForMove,
  isGenericComponent,
} from '../genericComponent.js'
import { localize } from '../i18n.js'
import { attachMiddleButtonPan } from '../middleButtonPan.js'
import { clearAutoRoutedWiresForDevices } from '../elkAutoRoute.js'
import { isRelayStripDevice } from '../relayStrip.js'
import {
  expandComboSelectionIds,
  findComboForCell,
  getComboMemberDevices,
  isComboGroup,
  type ComboGroup,
} from '../deviceCombo.js'
import {
  collectPortAnchors,
  snapPortsToAlignment,
  snapVertexToRoute,
  type LocalPort,
  type NodeGeometry,
  type PortAnchor,
} from '../snapping.js'
import { CANVAS_SNAP_GRID_SIZE } from '../grid.js'
import { refreshEdgesAfterNodeMove, type RectBox } from '../wireRedraw.js'
import { installFastCellViewOptions } from '../x6ViewOptions.js'
import { installSelectionDragJumpoverDegrade } from '../selectionDragJumpovers.js'

/** Canvas-space anchors of every port on an X6 node, optionally at a hypothetical origin. */
function getNodePortAnchors(node: Node, origin?: { x: number; y: number }): PortAnchor[] {
  const pos = origin ?? node.getPosition()
  const size = node.getSize()
  const geometry: NodeGeometry = {
    x: pos.x,
    y: pos.y,
    width: size.width,
    height: size.height,
    angle: node.angle() || 0,
  }
  const ports: LocalPort[] = []
  for (const port of node.getPorts()) {
    const args = port.args as { x?: number; y?: number } | undefined
    if (!args || typeof args.x !== 'number' || typeof args.y !== 'number') continue
    ports.push({ portId: String(port.id ?? ''), x: args.x, y: args.y })
  }
  return collectPortAnchors(node.id, geometry, ports)
}

/**
 * Port alignment is only meaningful while dragging exactly one device. For a
 * multi-selection every node gets the plain grid rounding so relative spacing
 * of the selection is preserved.
 */
/** Sample a rendered edge path (graph coordinates) so clicks can be projected onto it. */
function sampleRenderedRoute(
  view: { container?: Element | null } | null,
): Array<{ x: number; y: number }> {
  const el = view?.container?.querySelector('path[stroke="transparent"]') as SVGPathElement | null
  if (!el || typeof el.getTotalLength !== 'function') return []
  const total = el.getTotalLength()
  if (!Number.isFinite(total) || total <= 0) return []
  const steps = Math.max(2, Math.ceil(total / 4))
  const points: Array<{ x: number; y: number }> = []
  for (let i = 0; i <= steps; i += 1) {
    const point = el.getPointAtLength((total * i) / steps)
    points.push({ x: point.x, y: point.y })
  }
  return points
}

function isSingleNodeDrag(graph: Graph, nodeId: string): boolean {
  const selectedNodes = graph.getSelectedCells().filter((cell) => cell.isNode())
  return (
    selectedNodes.length === 0 || (selectedNodes.length === 1 && selectedNodes[0].id === nodeId)
  )
}

interface UseElecanvsGraphOptions {
  containerRef: MutableRefObject<HTMLDivElement | null>
  minimapRef: MutableRefObject<HTMLDivElement | null>
  graphRef: MutableRefObject<Graph | null>
  isSyncingRef: MutableRefObject<boolean>
  docRef: MutableRefObject<ElecanvsDocument>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  previewDocRef: MutableRefObject<ElecanvsDocument | null>
  selectedIdRef: MutableRefObject<string | null>
  jumpToSheetRef: MutableRefObject<
    ((targetSheetId: string, opts?: { focusCellId?: string; status?: string }) => boolean) | null
  >
  isDraggingEdgeToolRef: MutableRefObject<boolean>
  dirtyLabelEdgesRef: MutableRefObject<Set<string>>
  attachEdgeToolsRef: MutableRefObject<
    ((edge: ReturnType<Graph['getCellById']>, mode: 'hover' | 'selected') => void) | null
  >
  snapGridRef: MutableRefObject<boolean>
  commitDoc: (next: ElecanvsDocument, recordHistory?: boolean) => void
  commitWirePatchFromCanvas: (
    wireId: string,
    changes: Partial<Omit<Wire, 'id'>>,
    message?: string,
  ) => void
  setSelectedId: (id: string | null) => void
  setActiveTab: (tab: TabKey) => void
  setSelectedStripTag: (tag: string) => void
  setHighlightedTerminalUnit: (unit: HighlightedTerminalUnit | null) => void
  setStatusMsg: (msg: string) => void
  preserveSelectionOnSyncRef?: MutableRefObject<boolean>
  onContextMenuRef?: MutableRefObject<((state: ContextMenuState) => void) | null>
  deleteSelectionRef?: MutableRefObject<(() => void) | null>
}

export function useElecanvsGraph({
  containerRef,
  minimapRef,
  graphRef,
  isSyncingRef,
  docRef,
  baseDocRef,
  previewDocRef,
  selectedIdRef,
  jumpToSheetRef,
  isDraggingEdgeToolRef,
  dirtyLabelEdgesRef,
  attachEdgeToolsRef,
  snapGridRef,
  commitDoc,
  commitWirePatchFromCanvas,
  setSelectedId,
  setActiveTab,
  setSelectedStripTag,
  setHighlightedTerminalUnit,
  setStatusMsg,
  preserveSelectionOnSyncRef,
  onContextMenuRef,
  deleteSelectionRef,
}: UseElecanvsGraphOptions) {
  // Initialize AntV X6 graph once
  useEffect(() => {
    if (!containerRef.current) return
    containerRef.current.replaceChildren()
    const readCanvasTheme = () => {
      const rootStyle = getComputedStyle(document.documentElement)
      const isDark = document.documentElement.dataset.theme === 'dark'
      return {
        background:
          rootStyle.getPropertyValue('--canvas-bg').trim() || (isDark ? '#0f172a' : '#f8fafc'),
        gridColor:
          rootStyle.getPropertyValue('--canvas-grid').trim() || (isDark ? '#334155' : '#d7e0ea'),
      }
    }
    const initialCanvasTheme = readCanvasTheme()
    let stoppingDragOnBlur = false
    installFastCellViewOptions(CellView)
    const graph = new Graph({
      container: containerRef.current,
      async: false,
      autoResize: true,
      background: { color: initialCanvasTheme.background },
      grid: {
        visible: true,
        type: 'dot',
        size: CANVAS_SNAP_GRID_SIZE,
        args: [{ color: initialCanvasTheme.gridColor, thickness: 1 }],
      },
      panning: { enabled: true, modifiers: ['space'] },
      mousewheel: { enabled: true, modifiers: ['ctrl', 'meta'], minScale: 0.35, maxScale: 2.5 },
      interacting: {
        nodeMovable: (cellView) => {
          if (previewDocRef.current) return false
          const data = cellView.cell.getData() as { kind?: string } | undefined
          if (data?.kind === 'group' && (data as { combo?: boolean }).combo) return false
          if (data?.kind !== 'device') return true
          const device = baseDocRef.current.devices.find((item) => item.id === cellView.cell.id)
          return !isDeviceLocked(device)
        },
        edgeMovable: () => !previewDocRef.current,
        edgeLabelMovable: () => !previewDocRef.current,
        arrowheadMovable: () => !previewDocRef.current,
        magnetConnectable: () => !previewDocRef.current,
        useEdgeTools: () => !previewDocRef.current,
        toolsAddable: () => !previewDocRef.current,
        vertexAddable: () => !previewDocRef.current,
        vertexMovable: () => !previewDocRef.current,
        vertexDeletable: () => !previewDocRef.current,
      },
      connecting: {
        allowBlank: false,
        allowLoop: false,
        allowMulti: true,
        snap: { radius: 18 },
        router: {
          name: 'manhattan',
          args: {
            padding: 12,
            step: 10,
            maxDirectionChange: 90,
            maxLoopCount: 4000,
            excludeNodes: () =>
              graphRef.current
                ?.getNodes()
                .filter((n) => {
                  const data = n.getData() as { kind?: string; symbolId?: string } | undefined
                  if (
                    data?.kind === 'group' ||
                    data?.kind === 'group_label' ||
                    data?.kind === 'device_label'
                  )
                    return true
                  // Text annotations / note points must not deflect the wire
                  // preview while connecting either.
                  return (
                    data?.kind === 'device' &&
                    isRoutingNeutralDevice({ symbolId: data.symbolId ?? '' })
                  )
                })
                .map((n) => n.id)
                .sort() ?? [],
          },
        },
        connector: { name: 'jumpover', args: { type: 'arc', size: 5, radius: 4 } },
        createEdge() {
          return new Shape.Edge({
            attrs: {
              line: {
                stroke: '#2563eb',
                strokeWidth: 2,
              },
            },
          })
        },
        validateConnection({ sourceCell, targetCell, sourcePort, targetPort }) {
          if (!sourceCell || !targetCell || !sourcePort || !targetPort) return false
          return !(sourceCell.id === targetCell.id && sourcePort === targetPort)
        },
        validateEdge: () => !stoppingDragOnBlur,
      },
      highlighting: {
        magnetAdsorbed: {
          name: 'stroke',
          args: { attrs: { fill: '#dbeafe', stroke: '#2563eb', strokeWidth: 2.5 } },
        },
      },
    })

    // CAD 风格：按住鼠标中键拖动平移视图（X6 原生 panning 只有空格+左键 / 右键 / 滚轮）。
    const detachMiddleButtonPan = attachMiddleButtonPan(graph.container, (dx, dy) => {
      graph.translateBy(dx, dy)
    })

    const applyCanvasTheme = () => {
      const canvasTheme = readCanvasTheme()
      graph.drawBackground({ color: canvasTheme.background })
      graph.drawGrid({
        type: 'dot',
        args: [{ color: canvasTheme.gridColor, thickness: 1 }],
      })
    }
    window.addEventListener('elecanvs-theme-change', applyCanvasTheme)

    graph.use(new Snapline({ enabled: CANVAS_SNAP_GRID_SIZE > 1, sharp: true }))
    graph.use(
      new Selection({
        enabled: true,
        multiple: true,
        rubberband: true,
        rubberEdge: true,
        showNodeSelectionBox: true,
        // Labels stay glued to their device; never treat them as standalone
        // selection members (they would drift during a rubberband drag).
        filter: (cell) =>
          (cell.getData() as { kind?: string } | undefined)?.kind !== 'device_label',
      }),
    )
    graph.use(
      new Transform({
        resizing: {
          enabled: (node) => {
            const data = node.getData() as { kind?: string; symbolId?: string } | undefined
            if (data?.kind === 'group') return !(data as { combo?: boolean }).combo
            if (
              data?.kind !== 'device' ||
              ['text_annotation', 'note_point', 'group_box', 'cross_sheet_reference'].includes(
                data.symbolId ?? '',
              )
            ) {
              return false
            }
            const device = baseDocRef.current.devices.find((item) => item.id === node.id)
            return !isDeviceLocked(device)
          },
          minWidth: 24,
          minHeight: 24,
          maxWidth: 1200,
          maxHeight: 1200,
          preserveAspectRatio: true,
        },
        rotating: {
          grid: 15,
          enabled: (node) => {
            const data = node.getData() as { kind?: string; symbolId?: string } | undefined
            if (
              data?.kind !== 'device' ||
              [
                'text_annotation',
                'note_point',
                'group_box',
                'cross_sheet_reference',
                'subsheet_view',
              ].includes(data.symbolId ?? '')
            ) {
              return false
            }
            const device = baseDocRef.current.devices.find((item) => item.id === node.id)
            return !isDeviceLocked(device)
          },
        },
      }),
    )
    // X6's Selection plugin toggles multi-selection with Ctrl/Meta by default.
    // Also honor Shift+click, which the shortcut help advertises.
    let shiftSelectionSnapshot: string[] = []
    graph.on('node:mousedown', ({ node, e }) => {
      const data = node.getData() as
        { kind?: string; deviceId?: string; labelKind?: string; combo?: boolean } | undefined
      if (data?.kind === 'device_label' && data.deviceId) {
        graph.cleanSelection()
        setSelectedId(data.deviceId)
        setActiveTab('props')
        return
      }
      // A combo behaves as one unit: clicking any member (or its frame) selects
      // every member so a subsequent drag / delete / copy acts on all of them.
      const combo =
        findComboForCell(baseDocRef.current, node.id) ??
        (data?.kind === 'group'
          ? (baseDocRef.current.groups ?? []).find(
              (group): group is ComboGroup => group.id === node.id && isComboGroup(group),
            )
          : undefined)
      if (combo) {
        const currentIds = graph.getSelectedCells().map((cell) => cell.id)
        const complete =
          currentIds.length === combo.memberIds.length &&
          combo.memberIds.every((id) => currentIds.includes(id))
        if (!complete) graph.resetSelection(combo.memberIds)
        shiftSelectionSnapshot = []
        return
      }
      const mouse = e as unknown as MouseEvent
      shiftSelectionSnapshot = mouse.shiftKey
        ? graph
            .getSelectedCells()
            .filter((cell) => cell.isNode())
            .map((cell) => cell.id)
        : []
    })
    graph.on('node:click', ({ node, e }) => {
      const data = node.getData() as { kind?: string; deviceId?: string } | undefined
      if (data?.kind === 'device_label' && data.deviceId) {
        if (!graph.getSelectedCells().some((cell) => cell.id === data.deviceId)) {
          graph.select([data.deviceId])
        }
        setSelectedId(data.deviceId)
        setActiveTab('props')
        return
      }
      const mouse = e as unknown as MouseEvent
      if (!mouse.shiftKey) return
      const prev = shiftSelectionSnapshot
      shiftSelectionSnapshot = []
      const next = prev.includes(node.id) ? prev.filter((id) => id !== node.id) : [...prev, node.id]
      graph.select(next)
    })
    graph.use(new Keyboard({ enabled: true }))
    graph.use(new Export())
    let stopMinimapDrag: (() => void) | undefined
    let minimapFitTimer: number | undefined
    let lastPointerClientX = -1
    let lastPointerClientY = -1
    const trackPointerPosition = (event: PointerEvent) => {
      lastPointerClientX = event.clientX
      lastPointerClientY = event.clientY
    }
    if (minimapRef.current) {
      minimapRef.current.replaceChildren()
      const minimap = new MiniMap({
        container: minimapRef.current,
        width: 176,
        height: 118,
        padding: 8,
        graphOptions: { async: true },
      })
      // X6 MiniMap only detaches its document drag listeners on mouseup/touchend.
      // If the window loses focus first, those listeners remain active and the
      // next canvas drag keeps moving the source graph as if it were a minimap drag.
      stopMinimapDrag = () => {
        ;(minimap as unknown as { stopAction?: () => void }).stopAction?.()
      }
      graph.use(minimap)
      // X6 MiniMap refits its shared-model preview (`targetGraph.zoomToFit()`)
      // on every `model:updated` event, i.e. once per added cell. Each fit walks
      // every cell bbox (edge polyline → terminal points → port label layout
      // deep merges), which costs ~1 s for 500 items and ~1.7 s for 2000.
      // Coalesce those fits into one per macrotask instead.
      const mini = minimap as unknown as {
        targetGraph: { zoomToFit: () => void }
        onModelUpdated: () => void
      }
      graph.off('model:updated', mini.onModelUpdated, minimap)
      const fitMinimap = () => {
        minimapFitTimer = undefined
        mini.targetGraph.zoomToFit()
      }
      mini.onModelUpdated = () => {
        if (minimapFitTimer !== undefined) return
        minimapFitTimer = window.setTimeout(fitMinimap, 0)
      }
      graph.on('model:updated', mini.onModelUpdated, minimap)
    }
    // GraphView, Selection, Transform and the minimap all delegate drag events to
    // document and only finish them on mouseup/touchend. If the window loses
    // focus first, synthesize mouseup at the last pointer position so every
    // participant runs its normal cleanup instead of leaving a stale drag alive.
    const stopDraggingOnBlur = () => {
      stopMinimapDrag?.()
      stoppingDragOnBlur = true
      try {
        graph.container.dispatchEvent(
          new MouseEvent('mouseup', {
            bubbles: true,
            cancelable: true,
            clientX: lastPointerClientX,
            clientY: lastPointerClientY,
            button: 0,
            buttons: 0,
          }),
        )
        const spaceKeyUp = new KeyboardEvent('keyup', {
          key: ' ',
          code: 'Space',
          bubbles: true,
          cancelable: true,
        })
        Object.defineProperty(spaceKeyUp, 'which', { value: 32 })
        document.body.dispatchEvent(spaceKeyUp)
      } finally {
        stoppingDragOnBlur = false
      }
    }
    document.addEventListener('pointermove', trackPointerPosition, true)
    window.addEventListener('blur', stopDraggingOnBlur)

    const syncDeviceLabels = (deviceNode: Node, device: Device) => {
      const pos = deviceNode.getPosition()
      const size = deviceNode.getSize()
      const centerX = pos.x + size.width / 2
      const centerY = pos.y + size.height / 2
      for (const kind of ['tag', 'name'] as const) {
        const labelNode = graph.getCellById(getDeviceLabelId(device.id, kind))
        if (!labelNode || !labelNode.isNode()) continue
        const { dx, dy } = getDeviceLabelOffset(device, kind)
        const labelSize = labelNode.getSize()
        labelNode.setPosition(
          {
            x: Math.round(centerX + dx - labelSize.width / 2),
            y: Math.round(centerY + dy - labelSize.height / 2),
          },
          { silent: true },
        )
      }
    }

    const syncGroupLabel = (groupNode: Node, group: GroupBox) => {
      const labelNode = graph.getCellById(getGroupLabelId(group.id))
      if (!labelNode || !labelNode.isNode()) return
      const pos = groupNode.getPosition()
      const size = groupNode.getSize()
      const layout = getGroupLabelLayout({
        ...group,
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
      })
      // Non-silent updates so the label view follows the frame live while it is
      // dragged or resized (the label has no wires, so nothing re-routes).
      labelNode.setPosition({ x: layout.x, y: layout.y })
      const labelSize = labelNode.getSize()
      if (labelSize.width !== layout.width || labelSize.height !== layout.height) {
        // While the frame is resized, re-wrap the label live so it never spills
        // past the frame edge; the committed doc re-renders with the same layout.
        labelNode.setSize({ width: layout.width, height: layout.height })
        labelNode.setAttrs({
          label: {
            text: layout.text,
            fontSize: layout.fontSize,
            lineHeight: layout.lineHeight,
            fill: layout.color,
          },
        })
      }
    }

    const attachEdgeTools = (
      edgeCell: ReturnType<Graph['getCellById']>,
      mode: 'hover' | 'selected',
    ) => {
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
              isDraggingEdgeToolRef.current = true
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
            isDraggingEdgeToolRef.current = false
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
            isDraggingEdgeToolRef.current = false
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
    attachEdgeToolsRef.current = attachEdgeTools

    let lastHandledPortEvent: Event | null = null
    let genericPortDragCleanup: (() => void) | null = null
    const handleTerminalPortSelect = (
      nodeId: string,
      portId: string,
      rawEvent?: Event | null,
    ): boolean => {
      const currentDoc = docRef.current
      const dev = currentDoc.devices.find((d) => d.id === nodeId)
      if (!dev || (dev.symbolId !== 'terminal_block' && dev.symbolId !== 'terminal_strip')) {
        return false
      }
      const view = inspectTerminalStrip(currentDoc, nodeId)
      if (!view) return false
      const unit = view.units.find(
        (u) => u.internalPortIds.includes(portId) || u.externalPortIds.includes(portId),
      )
      if (!unit) return false
      if (rawEvent) lastHandledPortEvent = rawEvent
      const portIds = [...unit.internalPortIds, ...unit.externalPortIds]
      setSelectedId(nodeId)
      setSelectedStripTag(view.tag)
      setActiveTab('terminal')
      setHighlightedTerminalUnit({
        stripDeviceId: nodeId,
        unitNumber: unit.number,
        portIds,
      })
      setStatusMsg(
        localize('已联动高亮端子 {tag}:{n}（孔位：{ports}）', {
          tag: view.tag,
          n: unit.number,
          ports: portIds.join(', '),
        }),
      )
      return true
    }

    const extractPortIdFromTarget = (target: EventTarget | null | undefined): string | null => {
      const el = target as Element | null
      if (!el || typeof el.closest !== 'function') return null
      return (
        el.closest('[port]')?.getAttribute('port') ??
        el.closest('.x6-port')?.querySelector('[port]')?.getAttribute('port') ??
        null
      )
    }

    graph.on('cell:click', ({ cell, e }) => {
      if (cell.isNode()) {
        const portId = extractPortIdFromTarget(e?.target)
        const rawEvent = (e as { originalEvent?: Event } | undefined)?.originalEvent ?? null
        if (portId && handleTerminalPortSelect(cell.id, portId, rawEvent)) {
          return
        }
      }
      setHighlightedTerminalUnit(null)
      setSelectedId(cell.id)
      // Clicking a terminal strip opens its own settings on the right; other cells go back
      // to the property inspector so the strip panel is never shown all the time.
      const dev = cell.isNode() ? docRef.current.devices.find((d) => d.id === cell.id) : undefined
      const isStrip =
        dev && (dev.symbolId === 'terminal_block' || dev.symbolId === 'terminal_strip')
      if (isStrip && dev) {
        setSelectedStripTag(dev.tag)
        setActiveTab('terminal')
        setStatusMsg(localize('已选中端子排 {tag}，右侧显示其短接与参数设定', { tag: dev.tag }))
      } else if (dev && isRelayStripDevice(dev)) {
        setSelectedStripTag('')
        setActiveTab('relay')
        setStatusMsg(
          localize('已选中多路继电器组 {tag}，右侧显示其路数与排列参数', { tag: dev.tag }),
        )
      } else {
        setActiveTab('props')
      }
    })

    graph.on('node:port:click', ({ node, e }) => {
      const rawEvent = (e as { originalEvent?: Event } | undefined)?.originalEvent ?? null
      if (rawEvent && rawEvent === lastHandledPortEvent) return
      const portId = extractPortIdFromTarget(e?.target)
      if (portId) handleTerminalPortSelect(node.id, portId, rawEvent)
    })

    const onGenericPortMouseDown = (event: MouseEvent) => {
      if (!event.altKey) return
      const portId = extractPortIdFromTarget(event.target)
      const nodeElement = (event.target as Element | null)?.closest('[data-cell-id]')
      const nodeId = nodeElement?.getAttribute('data-cell-id')
      if (!portId || !nodeId) return
      const node = graph.getCellById(nodeId)
      if (!node?.isNode()) return
      const device = docRef.current.devices.find((item) => item.id === nodeId)
      const targetPort = device?.ports.find((item) => item.id === portId)
      if (!device || !targetPort || !isGenericComponent(device)) return
      if (isDeviceLocked(device)) {
        setStatusMsg(localize('元件已锁定，请先解锁后再调整端口位置。'))
        return
      }
      if (docRef.current !== baseDocRef.current) {
        setStatusMsg(localize('Diff 预览期间不能拖动端口，请先应用或拒绝补丁。'))
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      node.setPortProp(portId, 'attrs/circle/magnet', false, { silent: true })

      let latestOffset = targetPort.offset
      let changed = false
      const onMove = (moveEvent: MouseEvent) => {
        moveEvent.preventDefault()
        const currentDevice = docRef.current.devices.find((item) => item.id === nodeId)
        const currentPort = currentDevice?.ports.find((item) => item.id === portId)
        if (!currentDevice || !currentPort) return
        const point = graph.clientToLocal(moveEvent.clientX, moveEvent.clientY)
        const rawOffset = getGenericPortOffsetFromGraphPoint(currentDevice, currentPort, point)
        latestOffset = getGenericPortOffsetForMove(
          currentDevice,
          currentDevice.ports,
          currentPort.id,
          rawOffset,
        )
        changed = Math.abs(latestOffset - targetPort.offset) > 0.001
        const nextPosition = getGenericPortLocalPosition(
          { ...currentPort, offset: latestOffset },
          currentDevice.width,
          currentDevice.height,
        )
        node.setPortProp(portId, 'position/args', nextPosition, { silent: true })
        const nodeView = node.findView(graph) as NodeView | null
        nodeView
          ?.findPortElem(portId)
          ?.closest('.x6-port')
          ?.setAttribute('transform', `translate(${nextPosition.x}, ${nextPosition.y})`)
      }
      const cleanup = () => {
        document.removeEventListener('mousemove', onMove, true)
        document.removeEventListener('mouseup', onUp, true)
        node.setPortProp(portId, 'attrs/circle/magnet', true, { silent: true })
        genericPortDragCleanup = null
      }
      const onUp = () => {
        cleanup()
        if (!changed) return
        const currentDoc = docRef.current
        const currentDevice = currentDoc.devices.find((item) => item.id === nodeId)
        if (!currentDevice) return
        commitDoc({
          ...currentDoc,
          devices: currentDoc.devices.map((item) =>
            item.id === nodeId
              ? {
                  ...item,
                  ports: item.ports.map((itemPort) =>
                    itemPort.id === portId ? { ...itemPort, offset: latestOffset } : itemPort,
                  ),
                }
              : item,
          ),
        })
        setSelectedId(nodeId)
        setActiveTab('props')
        setStatusMsg(
          localize('已调整 {tag} 端口 {port} 位置至 {percent}%', {
            tag: currentDevice.tag,
            port: targetPort.label,
            percent: Math.round(latestOffset * 100),
          }),
        )
      }
      genericPortDragCleanup = cleanup
      document.addEventListener('mousemove', onMove, true)
      document.addEventListener('mouseup', onUp, true)
    }
    graph.container.addEventListener('mousedown', onGenericPortMouseDown, true)

    graph.on('blank:click', () => {
      setSelectedId(null)
      setHighlightedTerminalUnit(null)
    })

    graph.on('edge:mouseenter', ({ edge }) => {
      if (isDraggingEdgeToolRef.current || edge.id === selectedIdRef.current) return
      attachEdgeTools(edge, 'hover')
    })

    graph.on('edge:mouseleave', ({ edge }) => {
      if (isDraggingEdgeToolRef.current || edge.id === selectedIdRef.current) return
      edge.removeTools()
    })

    graph.on('node:dblclick', ({ node }) => {
      if (isSyncingRef.current) return
      const ref = docRef.current.references?.find((r) => r.id === node.id)
      if (ref) {
        jumpToSheetRef.current?.(ref.targetSheetId, {
          status: localize('已从跨图引用（{signal}）跳转到 {id}', {
            signal: ref.signal,
            id: ref.targetSheetId,
          }),
        })
        return
      }
      const dev = docRef.current.devices.find((d) => d.id === node.id)
      if (dev?.symbolId === 'text_annotation') {
        setSelectedId(dev.id)
        setActiveTab('props')
        // Focus the description textarea on the next paint so double-clicking any
        // text box lets the user start typing immediately.
        requestAnimationFrame(() => {
          setTimeout(() => {
            const input = document.querySelector<HTMLTextAreaElement>(
              '[data-testid="text-annotation-input"]',
            )
            input?.focus()
          }, 0)
        })
        return
      }
      if (dev?.symbolId === 'note_point') {
        setSelectedId(dev.id)
        setActiveTab('props')
        requestAnimationFrame(() => {
          setTimeout(() => {
            const input = document.querySelector<HTMLTextAreaElement>(
              '[data-testid="note-point-input"]',
            )
            input?.focus()
            input?.select()
          }, 0)
        })
        return
      }
      if (dev?.childSheetId) {
        jumpToSheetRef.current?.(dev.childSheetId, {
          status: localize('已下钻进入模块 {tag} 的内部子图 {id}', {
            tag: dev.tag,
            id: dev.childSheetId,
          }),
        })
      }
    })

    graph.on('blank:contextmenu', ({ e }) => {
      e.preventDefault()
      onContextMenuRef?.current?.({
        x: e.clientX,
        y: e.clientY,
        targetKind: 'blank',
      })
    })

    graph.on('node:contextmenu', ({ e, node }) => {
      e.preventDefault()
      const data = node.getData() as { kind?: string } | undefined
      if (data?.kind === 'device_label') return
      const id = node.id
      const d = docRef.current
      let targetKind: NonNullable<ContextMenuState>['targetKind'] = 'device'
      if (d.groups?.some((g) => g.id === id)) targetKind = 'group'
      else if (d.references?.some((r) => r.id === id)) targetKind = 'reference'
      else if (d.powerBuses?.some((b) => b.id === id)) targetKind = 'bus'
      setSelectedId(id)
      onContextMenuRef?.current?.({
        x: e.clientX,
        y: e.clientY,
        targetKind,
        targetId: id,
      })
    })

    graph.on('edge:contextmenu', ({ e, edge }) => {
      e.preventDefault()
      setSelectedId(edge.id)
      onContextMenuRef?.current?.({
        x: e.clientX,
        y: e.clientY,
        targetKind: 'wire',
        targetId: edge.id,
      })
    })

    graph.on('edge:dblclick', ({ e, edge, x, y }) => {
      if (isSyncingRef.current) return
      const target = e.target as Element | null
      if (
        target?.closest('.x6-edge-label') ||
        target?.closest('.x6-edge-tool-vertex') ||
        target?.closest('.x6-edge-tool-segment')
      ) {
        return
      }
      const ev = graph.findViewByCell(edge) as unknown as {
        routePoints?: Array<{ x: number; y: number }>
        getVertexIndex?: (px: number, py: number) => number
      } | null
      if (edge.getVertices().length === 0 && ev?.routePoints && ev.routePoints.length > 0) {
        const seededPts = getNonCollinearRoutePoints(ev.routePoints)
        edge.prop('vertices', seededPts, { silent: true })
        edge.prop('router', { name: 'orth', args: { padding: 16 } }, { silent: true })
      }
      // Keep a double-click-inserted vertex on the existing route: rounding its
      // perpendicular coordinate to the 10 px grid would bend a straight wire.
      // Manhattan-routed wires have no `routePoints`; sample their rendered path
      // instead of falling back to the grid, which would move the vertex off the wire.
      const routePoints =
        ev?.routePoints && ev.routePoints.length > 0
          ? ev.routePoints
          : sampleRenderedRoute(ev as { container?: Element | null } | null)
      const snapped = snapVertexToRoute(
        { x, y },
        routePoints,
        snapGridRef.current ? CANVAS_SNAP_GRID_SIZE : null,
      )
      const index = ev?.getVertexIndex
        ? ev.getVertexIndex(snapped.x, snapped.y)
        : edge.getVertices().length
      edge.insertVertex(snapped, index, { ui: true })
      setSelectedId(edge.id)
      setActiveTab('props')
    })

    graph.on('edge:change:vertices', ({ edge, options }) => {
      if (isSyncingRef.current) return
      // Double-click vertex removal invokes removeVertexAt with { ui: true } and no toolId.
      const opts = options as { ui?: boolean; toolId?: string } | undefined
      if (opts?.ui && !opts?.toolId) {
        const verts = roundVertices(edge.getVertices())
        const prevCount =
          baseDocRef.current.wires.find((w) => w.id === edge.id)?.vertices?.length ?? 0
        if (verts.length > 0) {
          const action = verts.length > prevCount ? localize('已新增折点') : localize('已删除折点')
          commitWirePatchFromCanvas(
            edge.id,
            { vertices: verts, manualRoute: true, autoRouted: undefined },
            localize('{action}（共 {n} 个）', { action, n: verts.length }),
          )
        } else {
          commitWirePatchFromCanvas(
            edge.id,
            { vertices: undefined, manualRoute: undefined, autoRouted: undefined },
            localize('已删除最后一个折点，恢复自动走线'),
          )
        }
      }
    })

    graph.on('edge:change:labels', ({ edge }) => {
      if (isSyncingRef.current) return
      dirtyLabelEdgesRef.current.add(edge.id)
    })

    graph.on('edge:mouseup', ({ edge }) => {
      if (isSyncingRef.current) return
      if (!dirtyLabelEdgesRef.current.has(edge.id)) return
      dirtyLabelEdgesRef.current.delete(edge.id)
      const label = edge.getLabelAt(0)
      const normalized = normalizeWireLabelPosition(label?.position)
      if (!normalized) return
      commitWirePatchFromCanvas(
        edge.id,
        { labelPosition: normalized },
        localize('已调整并保存线号标签位置'),
      )
    })

    const dragStartBBoxByNode = new Map<string, RectBox>()
    const dragPrevBBoxByNode = new Map<string, RectBox>()
    const pendingMovingNodeIds = new Set<string>()
    let liveWireRefreshRaf: number | null = null
    const flushLiveWireRefresh = () => {
      liveWireRefreshRaf = null
      if (pendingMovingNodeIds.size === 0 || isSyncingRef.current) {
        pendingMovingNodeIds.clear()
        return
      }
      const ids = [...pendingMovingNodeIds]
      pendingMovingNodeIds.clear()
      refreshEdgesAfterNodeMove(graph, ids, dragPrevBBoxByNode)
      for (const id of ids) {
        const cell = graph.getCellById(id)
        if (cell?.isNode()) dragPrevBBoxByNode.set(id, cell.getBBox())
      }
    }

    interface ComboDragState {
      comboId: string
      originPos: Map<string, { x: number; y: number }>
      originVertices: Map<string, Array<{ x: number; y: number }>>
      movedDeviceIds: string[]
    }
    let comboDragState: ComboDragState | null = null
    const beginComboDrag = (combo: ComboGroup): ComboDragState => {
      const doc = baseDocRef.current
      const originPos = new Map<string, { x: number; y: number }>()
      const originVertices = new Map<string, Array<{ x: number; y: number }>>()
      const movedDeviceIds: string[] = []
      for (const id of combo.memberIds) {
        const device = doc.devices.find((item) => item.id === id)
        if (device) {
          originPos.set(id, { x: device.x, y: device.y })
          movedDeviceIds.push(id)
        }
        const wire = doc.wires.find((item) => item.id === id)
        if (wire) {
          originVertices.set(
            id,
            (wire.vertices ?? []).map((point) => ({ x: point.x, y: point.y })),
          )
        }
      }
      const frame = graph.getCellById(combo.id)
      if (frame?.isNode()) originPos.set(combo.id, { x: combo.x, y: combo.y })
      return { comboId: combo.id, originPos, originVertices, movedDeviceIds }
    }

    /**
     * Direct node-view dragging only moves the grabbed cell. For a combo we
     * mirror that raw delta onto every sibling device / frame / wire vertex so
     * the whole unit follows the pointer live; commitComboDrag() snaps and
     * writes the final positions to the IR afterwards.
     */
    const syncComboDrag = (draggedNodeId: string) => {
      const state = comboDragState
      if (!state) return
      const draggedCell = graph.getCellById(draggedNodeId)
      if (!draggedCell || !draggedCell.isNode()) return
      const origin = state.originPos.get(draggedNodeId)
      if (!origin) return
      const pos = draggedCell.getPosition()
      const dx = pos.x - origin.x
      const dy = pos.y - origin.y
      if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return
      for (const [id, original] of state.originPos) {
        if (id === draggedNodeId) continue
        const cell = graph.getCellById(id)
        if (cell?.isNode()) cell.setPosition(original.x + dx, original.y + dy)
      }
      for (const [wireId, vertices] of state.originVertices) {
        if (vertices.length === 0) continue
        const edge = graph.getCellById(wireId)
        if (edge?.isEdge()) {
          edge.setVertices(vertices.map((point) => ({ x: point.x + dx, y: point.y + dy })))
        }
      }
      for (const id of state.movedDeviceIds) {
        const cell = graph.getCellById(id)
        const device = baseDocRef.current.devices.find((item) => item.id === id)
        if (!cell?.isNode() || !device) continue
        if (!dragPrevBBoxByNode.has(id)) {
          const box = {
            x: device.x,
            y: device.y,
            width: device.width,
            height: device.height,
          }
          dragStartBBoxByNode.set(id, box)
          dragPrevBBoxByNode.set(id, box)
        }
        syncDeviceLabels(cell, device)
        pendingMovingNodeIds.add(id)
      }
      const comboGroup = baseDocRef.current.groups?.find((group) => group.id === state.comboId)
      const comboGroupCell = graph.getCellById(state.comboId)
      if (comboGroup && comboGroupCell?.isNode()) syncGroupLabel(comboGroupCell, comboGroup)
      if (liveWireRefreshRaf === null) {
        liveWireRefreshRaf = requestAnimationFrame(flushLiveWireRefresh)
      }
    }

    const commitComboDrag = (draggedNodeId: string) => {
      const state = comboDragState
      comboDragState = null
      if (!state) return
      const draggedCell = graph.getCellById(draggedNodeId)
      const origin = state.originPos.get(draggedNodeId)
      if (!draggedCell?.isNode() || !origin) return
      const pos = draggedCell.getPosition()
      const step = CANVAS_SNAP_GRID_SIZE
      const dx = Math.round(pos.x / step) * step - origin.x
      const dy = Math.round(pos.y / step) * step - origin.y
      const startBoxes = new Map<string, RectBox>()
      for (const id of state.movedDeviceIds) {
        const box = dragStartBBoxByNode.get(id)
        if (box) startBoxes.set(id, box)
        dragStartBBoxByNode.delete(id)
        dragPrevBBoxByNode.delete(id)
        pendingMovingNodeIds.delete(id)
      }
      if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
        if (startBoxes.size > 0) {
          refreshEdgesAfterNodeMove(graph, state.movedDeviceIds, startBoxes)
        }
        return
      }
      const doc = baseDocRef.current
      const memberDeviceIds = new Set(state.movedDeviceIds)
      const nextWires = clearAutoRoutedWiresForDevices(
        doc.wires.map((wire) => {
          const vertices = state.originVertices.get(wire.id)
          if (!vertices || vertices.length === 0) return wire
          return {
            ...wire,
            vertices: vertices.map((point) => ({
              x: Math.round(point.x + dx),
              y: Math.round(point.y + dy),
            })),
            ...(wire.autoRouted ? { autoRouted: true } : { manualRoute: true }),
          }
        }),
        memberDeviceIds,
        { preservePairsWhereBothMoved: true },
      )
      if (preserveSelectionOnSyncRef) preserveSelectionOnSyncRef.current = true
      commitDoc({
        ...doc,
        devices: doc.devices.map((device) =>
          memberDeviceIds.has(device.id)
            ? { ...device, x: Math.round(device.x + dx), y: Math.round(device.y + dy) }
            : device,
        ),
        wires: nextWires,
      })
      if (startBoxes.size > 0) {
        refreshEdgesAfterNodeMove(graph, state.movedDeviceIds, startBoxes)
      }
      const combo = (doc.groups ?? []).find((group) => group.id === state.comboId)
      if (combo) {
        setStatusMsg(localize('已整体移动组合「{label}」', { label: combo.label }))
      }
    }

    graph.on('node:moving', ({ node }) => {
      if (isSyncingRef.current) return
      const data = node.getData() as { kind?: string; symbolId?: string } | undefined
      const doc = baseDocRef.current
      const comboForNode =
        data?.kind === 'group'
          ? (doc.groups ?? []).find(
              (group): group is ComboGroup => group.id === node.id && isComboGroup(group),
            )
          : findComboForCell(doc, node.id)
      if (comboForNode) {
        // A locked member freezes the whole combo: keep relative geometry intact.
        if (getComboMemberDevices(doc, comboForNode).some((item) => isDeviceLocked(item))) {
          const draggedDevice = doc.devices.find((item) => item.id === node.id)
          if (draggedDevice) restoreLockedDevicePosition(node, draggedDevice)
          setStatusMsg(
            localize('组合「{label}」中有锁定元件，整体移动已取消。', {
              label: comboForNode.label,
            }),
          )
          return
        }
        if (!comboDragState || comboDragState.comboId !== comboForNode.id) {
          comboDragState = beginComboDrag(comboForNode)
        }
        syncComboDrag(node.id)
        return
      }
      if (data?.kind === 'group') {
        const group = doc.groups?.find((item) => item.id === node.id)
        if (group) syncGroupLabel(node, group)
        return
      }
      if (data?.kind !== 'device') return
      const device = doc.devices.find((item) => item.id === node.id)
      if (!device) return
      if (isDeviceLocked(device)) {
        restoreLockedDevicePosition(node, device)
        return
      }
      // Text annotations and note points are purely visual: dragging them must
      // never trigger live wire rerouting around their text boxes.
      if (isRoutingNeutralDevice(device)) return
      if (!dragStartBBoxByNode.has(node.id)) {
        const initialBox = {
          x: device.x,
          y: device.y,
          width: device.width,
          height: device.height,
        }
        dragStartBBoxByNode.set(node.id, initialBox)
        dragPrevBBoxByNode.set(node.id, initialBox)
      }
      if (device) syncDeviceLabels(node, device)
      pendingMovingNodeIds.add(node.id)
      if (liveWireRefreshRaf === null) {
        liveWireRefreshRaf = requestAnimationFrame(flushLiveWireRefresh)
      }
    })

    graph.on('node:resizing', ({ node }) => {
      if (isSyncingRef.current) return
      const data = node.getData() as { kind?: string } | undefined
      if (data?.kind === 'group') {
        const group = baseDocRef.current.groups?.find((item) => item.id === node.id)
        if (group) syncGroupLabel(node, group)
        return
      }
      if (data?.kind !== 'device') return
      const device = baseDocRef.current.devices.find((item) => item.id === node.id)
      if (!device || isDeviceLocked(device)) return
      if (device) syncDeviceLabels(node, device)
    })

    graph.on('node:moved', ({ node }) => {
      if (isSyncingRef.current) return
      const currentDoc = baseDocRef.current
      const data = node.getData() as
        | {
            kind?: string
            deviceId?: string
            groupId?: string
            labelKind?: 'tag' | 'name'
          }
        | undefined
      if (comboDragState && comboDragState.originPos.has(node.id)) {
        commitComboDrag(node.id)
        return
      }
      if (data?.kind === 'device_label' && data.deviceId && data.labelKind) {
        const device = currentDoc.devices.find((item) => item.id === data.deviceId)
        if (!device) return
        const pos = node.getPosition()
        const size = node.getSize()
        const dx = Math.round((pos.x + size.width / 2 - (device.x + device.width / 2)) * 10) / 10
        const dy = Math.round((pos.y + size.height / 2 - (device.y + device.height / 2)) * 10) / 10
        const key = `${data.labelKind}LabelDx` as 'tagLabelDx' | 'nameLabelDx'
        const keyY = `${data.labelKind}LabelDy` as 'tagLabelDy' | 'nameLabelDy'
        const currentOffset = getDeviceLabelOffset(device, data.labelKind)
        if (currentOffset.dx === dx && currentOffset.dy === dy) return
        commitDoc({
          ...currentDoc,
          devices: currentDoc.devices.map((item) =>
            item.id === device.id
              ? { ...item, meta: { ...item.meta, [key]: dx, [keyY]: dy } }
              : item,
          ),
        })
        setStatusMsg(
          localize('已调整 {tag} 的{label}位置', {
            tag: device.tag,
            label: data.labelKind === 'tag' ? localize('位号') : localize('名称'),
          }),
        )
        return
      }
      if (data?.kind === 'group_label' && data.groupId) {
        const group = currentDoc.groups?.find((item) => item.id === data.groupId)
        if (!group) return
        const pos = node.getPosition()
        const dx = Math.round((pos.x - group.x) * 10) / 10
        const dy = Math.round((pos.y - group.y) * 10) / 10
        const currentOffset = getGroupLabelOffset(group)
        if (currentOffset.dx === dx && currentOffset.dy === dy) return
        commitDoc({
          ...currentDoc,
          groups: currentDoc.groups?.map((item) =>
            item.id === group.id ? { ...item, labelDx: dx, labelDy: dy } : item,
          ),
        })
        setStatusMsg(localize('已调整分组名称位置'))
        return
      }
      const currentEntity =
        currentDoc.devices.find((d) => d.id === node.id) ??
        currentDoc.groups?.find((g) => g.id === node.id) ??
        currentDoc.references?.find((r) => r.id === node.id) ??
        currentDoc.powerBuses?.find((b) => b.id === node.id)
      const lockedDevice = currentDoc.devices.find(
        (device) => device.id === node.id && isDeviceLocked(device),
      )
      if (lockedDevice) {
        restoreLockedDevicePosition(node, lockedDevice)
        return
      }
      const pos = node.getPosition()
      const step = CANVAS_SNAP_GRID_SIZE
      let rx = Math.round(pos.x / step) * step
      let ry = Math.round(pos.y / step) * step
      let alignedPorts = false
      const movedDevice = currentDoc.devices.find((d) => d.id === node.id)
      if (movedDevice && snapGridRef.current && isSingleNodeDrag(graph, node.id)) {
        const movingAnchors = getNodePortAnchors(node, { x: rx, y: ry })
        if (movingAnchors.length > 0) {
          const anchorsByNode = new Map<string, PortAnchor[]>()
          for (const other of graph.getNodes()) {
            if (other.id === node.id) continue
            const otherData = other.getData() as { kind?: string } | undefined
            if (otherData?.kind !== 'device') continue
            anchorsByNode.set(other.id, getNodePortAnchors(other))
          }
          // Prefer the exact ports this device is wired to. If it has any wires,
          // only those partners may pull it: aligning to an unrelated port would
          // break the wire that is already straight. Devices without wires can
          // still align magnetically to any nearby device port.
          const connectedAnchors: PortAnchor[] = []
          for (const wire of currentDoc.wires) {
            const other =
              wire.source.deviceId === node.id
                ? wire.target
                : wire.target.deviceId === node.id
                  ? wire.source
                  : null
            if (!other) continue
            const anchor = anchorsByNode
              .get(other.deviceId)
              ?.find((candidate) => candidate.portId === other.portId)
            if (anchor) connectedAnchors.push(anchor)
          }
          const targetAnchors: PortAnchor[] =
            connectedAnchors.length > 0 ? connectedAnchors : [...anchorsByNode.values()].flat()
          // Ports sit on arbitrary integer pixels (device size × offset), so a
          // coarse grid alone can never line two ports up. Leave the grid by up
          // to PORT_SNAP_THRESHOLD px when that makes a wire perfectly straight.
          const aligned = snapPortsToAlignment({ x: rx, y: ry }, movingAnchors, targetAnchors)
          rx = aligned.x
          ry = aligned.y
          alignedPorts = aligned.alignedX || aligned.alignedY
        }
      }
      const dragStartBox = dragStartBBoxByNode.get(node.id)
      dragStartBBoxByNode.delete(node.id)
      dragPrevBBoxByNode.delete(node.id)
      pendingMovingNodeIds.delete(node.id)
      if (!currentEntity || (currentEntity.x === rx && currentEntity.y === ry)) {
        if (dragStartBox) {
          refreshEdgesAfterNodeMove(graph, [node.id], new Map([[node.id, dragStartBox]]))
        }
        return
      }
      commitDoc({
        ...currentDoc,
        devices: currentDoc.devices.map((d) => (d.id === node.id ? { ...d, x: rx, y: ry } : d)),
        groups: currentDoc.groups?.map((g) => (g.id === node.id ? { ...g, x: rx, y: ry } : g)),
        references: currentDoc.references?.map((r) =>
          r.id === node.id ? { ...r, x: rx, y: ry } : r,
        ),
        powerBuses: currentDoc.powerBuses?.map((b) =>
          b.id === node.id ? { ...b, x: rx, y: ry } : b,
        ),
        wires: clearAutoRoutedWiresForDevices(currentDoc.wires, new Set([node.id])),
      })
      if (alignedPorts) setStatusMsg(localize('已吸附对齐端口，连线保持平直'))
    })

    // Drop jumpover arcs while a large multi-selection is dragged (see
    // selectionDragJumpovers.ts) so the per-frame re-routing stays smooth.
    installSelectionDragJumpoverDegrade(graph)
    // Multi-selection dragging is handled inside X6's Selection plugin, which
    // translates the selected cells directly and never emits node:moving /
    // node:moved. Commit the final geometry when its `move-selection` batch
    // ends so the IR (and undo history) stays in sync with the canvas.
    graph.on('batch:stop', ({ name }: { name?: string }) => {
      if (name !== 'move-selection' || isSyncingRef.current) return
      const currentDoc = baseDocRef.current
      const step = CANVAS_SNAP_GRID_SIZE
      const deviceDeltas = new Map<string, { dx: number; dy: number }>()
      const groupDeltas = new Map<string, { dx: number; dy: number }>()
      const referenceDeltas = new Map<string, { dx: number; dy: number }>()
      const busDeltas = new Map<string, { dx: number; dy: number }>()
      const lockedDeviceIds = new Set(
        currentDoc.devices.filter(isDeviceLocked).map((device) => device.id),
      )
      // Selection-plugin drags move every selected node directly: a combo that
      // contains any locked member must snap back as a whole instead of letting
      // the unlocked members drift away from it.
      const blockedComboMemberIds = new Set<string>()
      const blockedComboLabels: string[] = []
      for (const group of currentDoc.groups ?? []) {
        if (!isComboGroup(group)) continue
        if (group.memberIds.some((id) => lockedDeviceIds.has(id))) {
          blockedComboLabels.push(group.label)
          for (const id of group.memberIds) blockedComboMemberIds.add(id)
        }
      }
      for (const device of currentDoc.devices) {
        const cell = graph.getCellById(device.id)
        if (!cell?.isNode()) continue
        const pos = cell.getPosition()
        if (isDeviceLocked(device)) {
          if (pos.x !== device.x || pos.y !== device.y) restoreLockedDevicePosition(cell, device)
          continue
        }
        if (blockedComboMemberIds.has(device.id)) {
          if (pos.x !== device.x || pos.y !== device.y) restoreLockedDevicePosition(cell, device)
          continue
        }
        if (Math.abs(pos.x - device.x) > 0.01 || Math.abs(pos.y - device.y) > 0.01) {
          deviceDeltas.set(device.id, { dx: pos.x - device.x, dy: pos.y - device.y })
        }
      }
      for (const group of currentDoc.groups ?? []) {
        // Combo frames are auto-fitted to their members (syncComboGeometry).
        if (isComboGroup(group)) continue
        const cell = graph.getCellById(group.id)
        if (!cell?.isNode()) continue
        const pos = cell.getPosition()
        if (Math.abs(pos.x - group.x) > 0.01 || Math.abs(pos.y - group.y) > 0.01) {
          groupDeltas.set(group.id, { dx: pos.x - group.x, dy: pos.y - group.y })
        }
      }
      for (const reference of currentDoc.references ?? []) {
        const cell = graph.getCellById(reference.id)
        if (!cell?.isNode()) continue
        const pos = cell.getPosition()
        if (Math.abs(pos.x - reference.x) > 0.01 || Math.abs(pos.y - reference.y) > 0.01) {
          referenceDeltas.set(reference.id, { dx: pos.x - reference.x, dy: pos.y - reference.y })
        }
      }
      for (const bus of currentDoc.powerBuses ?? []) {
        const cell = graph.getCellById(bus.id)
        if (!cell?.isNode()) continue
        const pos = cell.getPosition()
        if (Math.abs(pos.x - bus.x) > 0.01 || Math.abs(pos.y - bus.y) > 0.01) {
          busDeltas.set(bus.id, { dx: pos.x - bus.x, dy: pos.y - bus.y })
        }
      }
      const changedEdges = new Map<string, Array<{ x: number; y: number }>>()
      for (const wire of currentDoc.wires) {
        const cell = graph.getCellById(wire.id)
        if (!cell?.isEdge()) continue
        const verts = roundVertices(cell.getVertices())
        if (blockedComboMemberIds.has(wire.id)) {
          if (!pointsEqual(verts, wire.vertices)) cell.setVertices(wire.vertices ?? [])
          continue
        }
        if (!pointsEqual(verts, wire.vertices)) changedEdges.set(wire.id, verts)
      }
      const anchorDelta =
        deviceDeltas.values().next().value ??
        groupDeltas.values().next().value ??
        referenceDeltas.values().next().value ??
        busDeltas.values().next().value
      if (!anchorDelta && changedEdges.size === 0) {
        if (blockedComboLabels.length > 0) {
          setStatusMsg(
            localize('组合「{label}」中有锁定元件，整体移动已取消。', {
              label: blockedComboLabels[0],
            }),
          )
        }
        return
      }
      // Snap the selection's anchor to the grid, then apply the same snapped
      // delta to every moved node so relative spacing is preserved exactly.
      const snapDx = anchorDelta ? Math.round(anchorDelta.dx / step) * step : 0
      const snapDy = anchorDelta ? Math.round(anchorDelta.dy / step) * step : 0
      if (
        anchorDelta &&
        Math.abs(snapDx) < 0.001 &&
        Math.abs(snapDy) < 0.001 &&
        changedEdges.size === 0
      ) {
        // Only a sub-grid jitter: re-render restores the original positions.
        commitDoc(currentDoc)
        return
      }
      const nextDevices = currentDoc.devices.map((device) =>
        deviceDeltas.has(device.id)
          ? { ...device, x: device.x + snapDx, y: device.y + snapDy }
          : device,
      )
      const nextGroups = currentDoc.groups?.map((group) =>
        groupDeltas.has(group.id) ? { ...group, x: group.x + snapDx, y: group.y + snapDy } : group,
      )
      const nextReferences = currentDoc.references?.map((reference) =>
        referenceDeltas.has(reference.id)
          ? { ...reference, x: reference.x + snapDx, y: reference.y + snapDy }
          : reference,
      )
      const nextBuses = currentDoc.powerBuses?.map((bus) =>
        busDeltas.has(bus.id) ? { ...bus, x: bus.x + snapDx, y: bus.y + snapDy } : bus,
      )
      const movedSelectionIds = new Set<string>([
        ...deviceDeltas.keys(),
        ...referenceDeltas.keys(),
        ...busDeltas.keys(),
      ])
      const nextWires = clearAutoRoutedWiresForDevices(
        currentDoc.wires.map((wire) => {
          const graphVerts = changedEdges.get(wire.id)
          if (!graphVerts) return wire
          const baseVerts = wire.vertices ?? []
          const vertices =
            baseVerts.length > 0 && anchorDelta
              ? baseVerts.map((point) => ({
                  x: Math.round(point.x + snapDx),
                  y: Math.round(point.y + snapDy),
                }))
              : graphVerts
          return {
            ...wire,
            vertices,
            ...(wire.autoRouted ? { autoRouted: true } : { manualRoute: true }),
          }
        }),
        movedSelectionIds,
        { preservePairsWhereBothMoved: true },
      )
      const movedNodeCount =
        deviceDeltas.size + groupDeltas.size + referenceDeltas.size + busDeltas.size
      if (preserveSelectionOnSyncRef) preserveSelectionOnSyncRef.current = true
      commitDoc({
        ...currentDoc,
        devices: nextDevices,
        groups: nextGroups,
        references: nextReferences,
        powerBuses: nextBuses,
        wires: nextWires,
      })
      if (movedNodeCount > 1) {
        setStatusMsg(localize('已移动 {n} 个对象', { n: movedNodeCount }))
      }
    })

    graph.on('node:rotated', ({ node }) => {
      if (isSyncingRef.current) return
      const data = node.getData() as { kind?: string } | undefined
      if (data?.kind !== 'device') return
      const currentDoc = baseDocRef.current
      const device = currentDoc.devices.find((item) => item.id === node.id)
      if (!device) return
      if (isDeviceLocked(device)) return
      const rotation = ((Math.round(node.angle()) % 360) + 360) % 360
      if ((device.rotation ?? 0) === rotation) return
      commitDoc({
        ...currentDoc,
        devices: currentDoc.devices.map((item) =>
          item.id === device.id ? { ...item, rotation } : item,
        ),
        wires: clearAutoRoutedWiresForDevices(currentDoc.wires, new Set([device.id])),
      })
      setStatusMsg(localize('{tag} 已旋转至 {angle}°', { tag: device.tag, angle: rotation }))
    })

    graph.on('node:resized', ({ node }) => {
      if (isSyncingRef.current) return
      const currentDoc = baseDocRef.current
      const data = node.getData() as { kind?: string } | undefined
      if (data?.kind === 'device') {
        const device = currentDoc.devices.find((item) => item.id === node.id)
        if (!device) return
        if (isDeviceLocked(device)) return
        const size = node.getSize()
        const pos = node.getPosition()
        const base = getDeviceBaseSize(device)
        const currentScale = device.width / base.width
        const requestedScale = size.width / device.width
        const nextScale = clampDeviceScale(currentScale * requestedScale)
        const width = Math.max(1, Math.round(base.width * nextScale))
        const height = Math.max(1, Math.round(base.height * nextScale))
        const step = CANVAS_SNAP_GRID_SIZE
        const x = Math.round(pos.x / step) * step
        const y = Math.round(pos.y / step) * step
        if (device.width === width && device.height === height && device.x === x && device.y === y)
          return
        commitDoc({
          ...currentDoc,
          devices: currentDoc.devices.map((item) =>
            item.id === device.id
              ? {
                  ...item,
                  x,
                  y,
                  width,
                  height,
                  meta: {
                    ...item.meta,
                    originalWidth: base.width,
                    originalHeight: base.height,
                  },
                }
              : item,
          ),
          wires: clearAutoRoutedWiresForDevices(currentDoc.wires, new Set([device.id])),
        })
        setStatusMsg(
          localize('{tag} 已缩放至 {scale}%', {
            tag: device.tag,
            scale: Math.round(nextScale * 100),
          }),
        )
        return
      }
      const currentEntity =
        currentDoc.groups?.find((g) => g.id === node.id) ??
        currentDoc.references?.find((r) => r.id === node.id) ??
        currentDoc.powerBuses?.find((b) => b.id === node.id)
      const size = node.getSize()
      const pos = node.getPosition()
      const step = CANVAS_SNAP_GRID_SIZE
      const width = Math.max(data?.kind === 'group' ? 80 : 40, Math.round(size.width / step) * step)
      const height = Math.max(
        data?.kind === 'group' ? 60 : 30,
        Math.round(size.height / step) * step,
      )
      const x = Math.round(pos.x / step) * step
      const y = Math.round(pos.y / step) * step
      if (
        !currentEntity ||
        (currentEntity.width === width &&
          currentEntity.height === height &&
          currentEntity.x === x &&
          currentEntity.y === y)
      )
        return
      if (data?.kind === 'group' && preserveSelectionOnSyncRef) {
        preserveSelectionOnSyncRef.current = true
      }
      commitDoc({
        ...currentDoc,
        groups: currentDoc.groups?.map((g) =>
          g.id === node.id ? { ...g, x, y, width, height } : g,
        ),
        references: currentDoc.references?.map((r) =>
          r.id === node.id ? { ...r, x, y, width, height } : r,
        ),
        powerBuses: currentDoc.powerBuses?.map((b) =>
          b.id === node.id ? { ...b, x, y, width, height } : b,
        ),
      })
      if (data?.kind === 'group') {
        setStatusMsg(localize('已调整分组框大小 {width}×{height}', { width, height }))
        requestAnimationFrame(() => graph.resetSelection([node.id]))
      }
    })

    graph.on('edge:connected', ({ edge, isNew }) => {
      if (!isNew || isSyncingRef.current) return
      const currentDoc = baseDocRef.current
      const s = edge.getSourceCellId()
      const sp = edge.getSourcePortId()
      const t = edge.getTargetCellId()
      const tp = edge.getTargetPortId()
      if (!s || !sp || !t || !tp) return
      const id = createId('w')
      const newWire: Wire = {
        id,
        label: `L${currentDoc.wires.length + 1}`,
        source: { deviceId: s, portId: sp },
        target: { deviceId: t, portId: tp },
        signalType: currentDoc.domain === 'robotics-harness' ? 'io_signal' : 'dc_control',
        gauge: currentDoc.domain === 'robotics-harness' ? '0.5mm²' : '1.5mm²',
      }
      commitDoc({ ...currentDoc, wires: [...currentDoc.wires, newWire] })
      setSelectedId(id)
      setStatusMsg(
        localize('已新建导线 {label}（{from} → {to}）', { label: newWire.label, from: sp, to: tp }),
      )
    })

    const handleDeleteSelection = () => {
      const cells = graph.getSelectedCells()
      if (cells.length === 0) return
      const currentDoc = baseDocRef.current
      const selectedIds = new Set(
        expandComboSelectionIds(
          currentDoc,
          cells.map((c) => c.id),
        ),
      )
      // Locked devices (and the wires attached to them) must survive Delete/Backspace.
      const lockedIds = new Set(currentDoc.devices.filter(isDeviceLocked).map((d) => d.id))
      // A combo is atomic: if any member is locked, none of its members may be deleted.
      const blockedComboMemberIds = new Set<string>()
      for (const group of currentDoc.groups ?? []) {
        if (!isComboGroup(group)) continue
        if (
          group.memberIds.some((id) => selectedIds.has(id)) &&
          group.memberIds.some((id) => lockedIds.has(id))
        ) {
          for (const id of group.memberIds) blockedComboMemberIds.add(id)
        }
      }
      const lockedSelected = [...selectedIds].filter((id) => lockedIds.has(id))
      if (lockedSelected.length > 0) {
        setStatusMsg(
          localize('已跳过 {n} 个锁定元件；请先解锁后再删除。', { n: lockedSelected.length }),
        )
      }
      const ids = new Set(
        [...selectedIds].filter((id) => !lockedIds.has(id) && !blockedComboMemberIds.has(id)),
      )
      if (ids.size === 0) return
      const hasDeletableCell =
        currentDoc.devices.some((device) => ids.has(device.id)) ||
        currentDoc.groups?.some((group) => ids.has(group.id)) ||
        currentDoc.references?.some((reference) => ids.has(reference.id)) ||
        currentDoc.powerBuses?.some((bus) => ids.has(bus.id)) ||
        currentDoc.wires.some(
          (wire) =>
            ids.has(wire.id) || ids.has(wire.source.deviceId) || ids.has(wire.target.deviceId),
        )
      if (!hasDeletableCell) return
      commitDoc({
        ...currentDoc,
        devices: currentDoc.devices.filter((d) => !ids.has(d.id)),
        groups: currentDoc.groups?.filter((g) => !ids.has(g.id)),
        references: currentDoc.references?.filter((r) => !ids.has(r.id)),
        powerBuses: currentDoc.powerBuses?.filter((b) => !ids.has(b.id)),
        wires: currentDoc.wires.filter(
          (w) => !ids.has(w.id) && !ids.has(w.source.deviceId) && !ids.has(w.target.deviceId),
        ),
      })
      setSelectedId(null)
    }
    if (deleteSelectionRef) deleteSelectionRef.current = handleDeleteSelection
    graph.bindKey(['backspace', 'delete'], () => {
      if (isSyncingRef.current) return
      handleDeleteSelection()
    })

    graphRef.current = graph
    return () => {
      if (deleteSelectionRef?.current === handleDeleteSelection) deleteSelectionRef.current = null
      if (liveWireRefreshRaf !== null) {
        cancelAnimationFrame(liveWireRefreshRaf)
        liveWireRefreshRaf = null
      }
      if (minimapFitTimer !== undefined) {
        window.clearTimeout(minimapFitTimer)
        minimapFitTimer = undefined
      }
      window.removeEventListener('elecanvs-theme-change', applyCanvasTheme)
      window.removeEventListener('blur', stopDraggingOnBlur)
      document.removeEventListener('pointermove', trackPointerPosition, true)
      genericPortDragCleanup?.()
      graph.container.removeEventListener('mousedown', onGenericPortMouseDown, true)
      detachMiddleButtonPan()
      attachEdgeToolsRef.current = null
      const schedule = (
        graph.renderer as unknown as { schedule?: { queue?: { clearJobs(): void } } }
      ).schedule
      schedule?.queue?.clearJobs()
      graph.dispose()
      graphRef.current = null
    }
  }, [
    attachEdgeToolsRef,
    baseDocRef,
    commitDoc,
    commitWirePatchFromCanvas,
    containerRef,
    deleteSelectionRef,
    dirtyLabelEdgesRef,
    docRef,
    previewDocRef,
    graphRef,
    isDraggingEdgeToolRef,
    isSyncingRef,
    jumpToSheetRef,
    minimapRef,
    onContextMenuRef,
    preserveSelectionOnSyncRef,
    selectedIdRef,
    snapGridRef,
    setActiveTab,
    setHighlightedTerminalUnit,
    setSelectedId,
    setSelectedStripTag,
    setStatusMsg,
  ])
}
