import { useEffect } from 'react'
import type { MutableRefObject } from 'react'
import { Graph, Selection, Snapline, Keyboard, Export, MiniMap, Shape } from '@antv/x6'
import type { ElecanvsDocument, Wire } from '@elecanvs/ir'
import { inspectTerminalStrip } from '@elecanvs/terminal-plugin'
import {
  getNonCollinearRoutePoints,
  normalizeWireLabelPosition,
  pointsEqual,
  roundVertices,
} from '../x6Adapter.js'
import type { HighlightedTerminalUnit, TabKey } from '../constants.js'
import { localize } from '../i18n.js'

interface UseElecanvsGraphOptions {
  containerRef: MutableRefObject<HTMLDivElement | null>
  minimapRef: MutableRefObject<HTMLDivElement | null>
  graphRef: MutableRefObject<Graph | null>
  isSyncingRef: MutableRefObject<boolean>
  docRef: MutableRefObject<ElecanvsDocument>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  selectedIdRef: MutableRefObject<string | null>
  jumpToSheetRef: MutableRefObject<
    ((targetSheetId: string, opts?: { focusCellId?: string; status?: string }) => boolean) | null
  >
  isDraggingEdgeToolRef: MutableRefObject<boolean>
  dirtyLabelEdgesRef: MutableRefObject<Set<string>>
  attachEdgeToolsRef: MutableRefObject<
    ((edge: ReturnType<Graph['getCellById']>, mode: 'hover' | 'selected') => void) | null
  >
  previewDoc: ElecanvsDocument | null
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
}

export function useElecanvsGraph({
  containerRef,
  minimapRef,
  graphRef,
  isSyncingRef,
  docRef,
  baseDocRef,
  selectedIdRef,
  jumpToSheetRef,
  isDraggingEdgeToolRef,
  dirtyLabelEdgesRef,
  attachEdgeToolsRef,
  previewDoc,
  snapGridRef,
  commitDoc,
  commitWirePatchFromCanvas,
  setSelectedId,
  setActiveTab,
  setSelectedStripTag,
  setHighlightedTerminalUnit,
  setStatusMsg,
}: UseElecanvsGraphOptions) {
  // Initialize AntV X6 graph once
  useEffect(() => {
    if (!containerRef.current) return
    containerRef.current.replaceChildren()
    const graph = new Graph({
      container: containerRef.current,
      async: false,
      autoResize: true,
      background: { color: '#f8fafc' },
      grid: {
        visible: true,
        type: 'doubleMesh',
        size: 10,
        args: [
          { color: '#e2e8f0', thickness: 1 },
          { color: '#cbd5e1', thickness: 1, factor: 5 },
        ],
      },
      panning: { enabled: true, modifiers: ['space'] },
      mousewheel: { enabled: true, modifiers: ['ctrl', 'meta'], minScale: 0.35, maxScale: 2.5 },
      interacting: {
        edgeLabelMovable: true,
        vertexAddable: true,
        vertexMovable: true,
        vertexDeletable: true,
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
                .filter((n) => (n.getData() as { kind?: string } | undefined)?.kind === 'group')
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
                targetMarker: { name: 'block', width: 5, height: 4, fill: '#2563eb' },
              },
            },
          })
        },
        validateConnection({ sourceCell, targetCell, sourcePort, targetPort }) {
          if (!sourceCell || !targetCell || !sourcePort || !targetPort) return false
          return !(sourceCell.id === targetCell.id && sourcePort === targetPort)
        },
      },
      highlighting: {
        magnetAdsorbed: {
          name: 'stroke',
          args: { attrs: { fill: '#dbeafe', stroke: '#2563eb', strokeWidth: 2.5 } },
        },
      },
    })

    graph.use(new Snapline({ enabled: true, sharp: true }))
    graph.use(
      new Selection({
        enabled: true,
        multiple: true,
        rubberband: true,
        showNodeSelectionBox: true,
      }),
    )
    // X6's Selection plugin toggles multi-selection with Ctrl/Meta by default.
    // Also honor Shift+click, which the shortcut help advertises.
    let shiftSelectionSnapshot: string[] = []
    graph.on('node:mousedown', ({ e }) => {
      const mouse = e as unknown as MouseEvent
      shiftSelectionSnapshot = mouse.shiftKey
        ? graph
            .getSelectedCells()
            .filter((cell) => cell.isNode())
            .map((cell) => cell.id)
        : []
    })
    graph.on('node:click', ({ node, e }) => {
      const mouse = e as unknown as MouseEvent
      if (!mouse.shiftKey) return
      const prev = shiftSelectionSnapshot
      shiftSelectionSnapshot = []
      const next = prev.includes(node.id) ? prev.filter((id) => id !== node.id) : [...prev, node.id]
      graph.select(next)
    })
    graph.use(new Keyboard({ enabled: true }))
    graph.use(new Export())
    if (minimapRef.current) {
      minimapRef.current.replaceChildren()
      graph.use(
        new MiniMap({
          container: minimapRef.current,
          width: 176,
          height: 118,
          padding: 8,
          graphOptions: { async: false },
        }),
      )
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
            setSelectedId(edgeCell.id)
            setActiveTab('props')
            if (verts.length > 0) {
              commitWirePatchFromCanvas(
                edgeCell.id,
                { vertices: verts, manualRoute: true },
                localize('已手动调整线段（{n} 个折点，已锁定正交路径）', { n: verts.length }),
              )
            } else {
              commitWirePatchFromCanvas(
                edgeCell.id,
                { vertices: undefined, manualRoute: undefined },
                localize('已恢复导线自动走线'),
              )
            }
          },
        },
      }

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
          onChanged: () => {
            isDraggingEdgeToolRef.current = false
            const verts = roundVertices(edgeCell.getVertices())
            setSelectedId(edgeCell.id)
            setActiveTab('props')
            if (verts.length > 0) {
              commitWirePatchFromCanvas(
                edgeCell.id,
                { vertices: verts, manualRoute: true },
                localize('已更新导线折点（{n} 个）', { n: verts.length }),
              )
            } else {
              commitWirePatchFromCanvas(
                edgeCell.id,
                { vertices: undefined, manualRoute: undefined },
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
      setActiveTab('props')
    })

    graph.on('node:port:click', ({ node, e }) => {
      const rawEvent = (e as { originalEvent?: Event } | undefined)?.originalEvent ?? null
      if (rawEvent && rawEvent === lastHandledPortEvent) return
      const portId = extractPortIdFromTarget(e?.target)
      if (portId) handleTerminalPortSelect(node.id, portId, rawEvent)
    })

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
      if (!ref) return
      jumpToSheetRef.current?.(ref.targetSheetId, {
        status: localize('已从跨图引用（{signal}）跳转到 {id}', {
          signal: ref.signal,
          id: ref.targetSheetId,
        }),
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
      const snapped = { x: Math.round(x / 10) * 10, y: Math.round(y / 10) * 10 }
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
            { vertices: verts, manualRoute: true },
            localize('{action}（共 {n} 个）', { action, n: verts.length }),
          )
        } else {
          commitWirePatchFromCanvas(
            edge.id,
            { vertices: undefined, manualRoute: undefined },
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

    graph.on('node:moved', ({ node }) => {
      if (isSyncingRef.current) return
      const currentDoc = baseDocRef.current
      const currentEntity =
        currentDoc.devices.find((d) => d.id === node.id) ??
        currentDoc.groups?.find((g) => g.id === node.id) ??
        currentDoc.references?.find((r) => r.id === node.id) ??
        currentDoc.powerBuses?.find((b) => b.id === node.id)
      const pos = node.getPosition()
      const step = snapGridRef.current ? 10 : 1
      const rx = Math.round(pos.x / step) * step
      const ry = Math.round(pos.y / step) * step
      if (!currentEntity || (currentEntity.x === rx && currentEntity.y === ry)) return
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
      })
    })

    graph.on('node:resized', ({ node }) => {
      if (isSyncingRef.current) return
      const currentDoc = baseDocRef.current
      const currentEntity =
        currentDoc.devices.find((d) => d.id === node.id) ??
        currentDoc.groups?.find((g) => g.id === node.id) ??
        currentDoc.references?.find((r) => r.id === node.id) ??
        currentDoc.powerBuses?.find((b) => b.id === node.id)
      const size = node.getSize()
      const step = snapGridRef.current ? 10 : 1
      const width = Math.max(40, Math.round(size.width / step) * step)
      const height = Math.max(30, Math.round(size.height / step) * step)
      if (!currentEntity || (currentEntity.width === width && currentEntity.height === height))
        return
      commitDoc({
        ...currentDoc,
        devices: currentDoc.devices.map((d) => (d.id === node.id ? { ...d, width, height } : d)),
        groups: currentDoc.groups?.map((g) => (g.id === node.id ? { ...g, width, height } : g)),
        references: currentDoc.references?.map((r) =>
          r.id === node.id ? { ...r, width, height } : r,
        ),
        powerBuses: currentDoc.powerBuses?.map((b) =>
          b.id === node.id ? { ...b, width, height } : b,
        ),
      })
    })

    graph.on('edge:connected', ({ edge, isNew }) => {
      if (!isNew || isSyncingRef.current) return
      const currentDoc = baseDocRef.current
      const s = edge.getSourceCellId()
      const sp = edge.getSourcePortId()
      const t = edge.getTargetCellId()
      const tp = edge.getTargetPortId()
      if (!s || !sp || !t || !tp) return
      const id = `w_${Date.now()}`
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

    graph.bindKey(['backspace', 'delete'], () => {
      if (isSyncingRef.current) return
      const cells = graph.getSelectedCells()
      if (cells.length === 0) return
      const ids = new Set(cells.map((c) => c.id))
      const currentDoc = baseDocRef.current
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
    })

    graphRef.current = graph
    return () => {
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
    dirtyLabelEdgesRef,
    docRef,
    graphRef,
    isDraggingEdgeToolRef,
    isSyncingRef,
    jumpToSheetRef,
    minimapRef,
    previewDoc,
    selectedIdRef,
    setActiveTab,
    setHighlightedTerminalUnit,
    setSelectedId,
    setSelectedStripTag,
    setStatusMsg,
  ])
}
