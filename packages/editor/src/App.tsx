import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Graph, Selection, Snapline, Keyboard, Export, MiniMap, Shape } from '@antv/x6'
import {
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  addSheet,
  applyPatch,
  countSheetItems,
  explainDevice,
  exportBomCsv,
  exportTerminalStripCsv,
  exportWireListCsv,
  exportWireVizYaml,
  filterDocumentBySheet,
  findIncomingReferences,
  getDefaultSheetId,
  getDocumentSheets,
  mergeDevicePortMetadata,
  parseDevicePortDefinitions,
  removeSheet,
  resolveItemSheetId,
  serializeDevicePortDefinitions,
  runErc,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
  updateSheet,
  validateDocument,
} from '@elecanvs/ir'
import type {
  CrossSheetReference,
  Device,
  DocumentDiff,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
  PatchOperation,
  SignalType,
  TraceResult,
  Wire,
} from '@elecanvs/ir'
import {
  SYMBOL_LIBRARY,
  buildDeviceSvgDataUrl,
  getSymbol,
  instantiateDeviceFromSymbol,
} from '@elecanvs/symbols'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  GitCompareArrows,
  LayoutGrid,
  Plus,
  Redo2,
  Route,
  Sparkles,
  Trash2,
  Undo2,
  Zap,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react'
import { exportDxf, importQetXml, importWireVizYaml } from '@elecanvs/importers'
import {
  addTerminalBridge,
  appendTerminals,
  autoRenumberTerminals,
  checkTerminalStrips,
  configureTerminalStrip,
  createTerminalStrip,
  getTerminalStripSpec,
  inspectTerminalStrip,
  listTerminalStrips,
  renderTerminalStripCsv,
  renderTerminalStripHtml,
  renderTerminalStripSvg,
} from '@elecanvs/terminal-plugin'
import type {
  BlockedTerminalPort,
  SimpleTerminalKind,
  TerminalOrientation,
  TerminalStripSpec,
} from '@elecanvs/terminal-plugin'
import {
  applyHighlights,
  getNonCollinearRoutePoints,
  labelPositionsEqual,
  normalizeWireLabelPosition,
  pointsEqual,
  renderDocumentToGraph,
  roundVertices,
} from './x6Adapter.js'
import { runElkAutoLayout } from './elkLayout.js'

type TabKey = 'props' | 'trace' | 'erc' | 'terminal' | 'ai' | 'io'

const SAMPLE_DOCS: Record<string, ElecanvsDocument> = {
  '10kv': SAMPLE_10KV_SECONDARY,
  cabinet: SAMPLE_CABINET_WIRING,
  robotics: SAMPLE_ROBOTICS_HARNESS,
}

const DEFAULT_PATCH_PRESETS: Array<{ label: string; domain: string; ops: PatchOperation[] }> = [
  {
    label: '10kV：补齐 CT S2 一点接地',
    domain: '10kv',
    ops: [
      {
        op: 'add_device',
        device: {
          id: 'dev_pe_ct',
          tag: 'PE1',
          symbolId: 'ground_symbol',
          name: 'CT 二次保护接地',
          category: '端子与接地',
          width: 64,
          height: 54,
          x: 1050,
          y: 250,
          spec: 'PE',
          ports: [{ id: 'G', label: 'PE', side: 'top', offset: 0.5, electricalType: 'ground' }],
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'w_ct_pe',
          label: 'N411-PE',
          netId: 'net_n411',
          source: { deviceId: 'dev_x1', portId: '2R' },
          target: { deviceId: 'dev_pe_ct', portId: 'G' },
          signalType: 'ground',
          gauge: '2.5mm²',
          color: 'GNYE',
          notes: 'AI 建议补齐 CT 二次一点接地',
        },
      },
    ],
  },
  {
    label: '机器人：补齐 CAN 120Ω 终端电阻',
    domain: 'robotics',
    ops: [
      {
        op: 'add_device',
        device: {
          id: 'rb_rt1',
          tag: 'RT1',
          symbolId: 'can_terminator',
          name: 'CAN 120Ω 终端电阻',
          category: '机器人控制与驱动',
          width: 92,
          height: 64,
          x: 920,
          y: 225,
          spec: '120Ω 0.25W',
          ports: [
            { id: 'H', label: 'H', side: 'left', offset: 0.35, electricalType: 'can_h' },
            { id: 'L', label: 'L', side: 'left', offset: 0.65, electricalType: 'can_l' },
          ],
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'rw_term_h',
          label: 'CANH-T',
          netId: 'net_canh',
          source: { deviceId: 'rb_drv2', portId: 'CAN_H' },
          target: { deviceId: 'rb_rt1', portId: 'H' },
          signalType: 'can_bus',
          gauge: '0.5mm²',
          color: 'VT',
          shielded: true,
          twistedPair: true,
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'rw_term_l',
          label: 'CANL-T',
          netId: 'net_canl',
          source: { deviceId: 'rb_drv2', portId: 'CAN_L' },
          target: { deviceId: 'rb_rt1', portId: 'L' },
          signalType: 'can_bus',
          gauge: '0.5mm²',
          color: 'BU',
          shielded: true,
          twistedPair: true,
        },
      },
    ],
  },
]

function downloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export default function App() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const minimapRef = useRef<HTMLDivElement | null>(null)
  const terminalSvgBoxRef = useRef<HTMLDivElement | null>(null)
  const sheetTabsRef = useRef<HTMLDivElement | null>(null)
  const graphRef = useRef<Graph | null>(null)
  const isSyncingRef = useRef(false)
  const docRef = useRef<ElecanvsDocument>(structuredClone(SAMPLE_CABINET_WIRING))
  const baseDocRef = useRef<ElecanvsDocument>(structuredClone(SAMPLE_CABINET_WIRING))
  const previewDocRef = useRef<ElecanvsDocument | null>(null)
  const bridgeSessionRef = useRef<string | null>(null)
  const bridgeRevisionRef = useRef<number>(0)
  const selectedIdRef = useRef<string | null>(null)
  const activeSheetIdRef = useRef<string>(getDefaultSheetId(SAMPLE_CABINET_WIRING))
  const pendingFocusIdRef = useRef<string | null>(null)
  const jumpToSheetRef = useRef<((targetSheetId: string, opts?: { focusCellId?: string; status?: string }) => boolean) | null>(null)
  const renameGuardRef = useRef<string | null>(null)
  const isDraggingEdgeToolRef = useRef(false)
  const dirtyLabelEdgesRef = useRef<Set<string>>(new Set())
  const attachEdgeToolsRef = useRef<((edge: ReturnType<Graph['getCellById']>, mode: 'hover' | 'selected') => void) | null>(null)

  const [sampleKey, setSampleKey] = useState<'10kv' | 'cabinet' | 'robotics'>('cabinet')
  const [doc, setDoc] = useState<ElecanvsDocument>(() => structuredClone(SAMPLE_CABINET_WIRING))
  const [activeSheetId, setActiveSheetId] = useState<string>(() => getDefaultSheetId(SAMPLE_CABINET_WIRING))
  const [editingSheetId, setEditingSheetId] = useState<string | null>(null)
  const [editingSheetName, setEditingSheetName] = useState<string>('')
  const [past, setPast] = useState<ElecanvsDocument[]>([])
  const [future, setFuture] = useState<ElecanvsDocument[]>([])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [portDraft, setPortDraft] = useState('')
  const [portMsg, setPortMsg] = useState('')
  const [busConductorsDraft, setBusConductorsDraft] = useState('')
  const [busPortDraft, setBusPortDraft] = useState('')
  const [busPortMsg, setBusPortMsg] = useState('')
  const [activeTab, setActiveTab] = useState<TabKey>('erc')
  const [selectedStripTag, setSelectedStripTag] = useState<string>('1D')
  const [highlightedTerminalUnit, setHighlightedTerminalUnit] = useState<{
    stripDeviceId: string
    unitNumber: string
    portIds: string[]
  } | null>(null)
  const [specDraft, setSpecDraft] = useState<TerminalStripSpec | null>(null)
  const [specError, setSpecError] = useState<{ message: string; blockedPorts?: BlockedTerminalPort[] } | null>(null)
  const [specOkMsg, setSpecOkMsg] = useState('')
  const [symbolFilter, setSymbolFilter] = useState('')
  const [routeMode, setRouteMode] = useState<'manhattan' | 'orth' | 'er'>('manhattan')
  const [sheetTabsOverflow, setSheetTabsOverflow] = useState(false)

  // Trace state
  const [traceFrom, setTraceFrom] = useState('')
  const [traceTo, setTraceTo] = useState('')
  const [traceResult, setTraceResult] = useState<TraceResult | null>(null)

  // AI Patch preview / diff state
  const [patchJson, setPatchJson] = useState(() => JSON.stringify(DEFAULT_PATCH_PRESETS[0].ops, null, 2))
  const [previewDiff, setPreviewDiff] = useState<DocumentDiff | null>(null)
  const [previewDoc, setPreviewDoc] = useState<ElecanvsDocument | null>(null)
  const [patchMsg, setPatchMsg] = useState('')

  // Export mode
  const [ioFormat, setIoFormat] = useState<'json' | 'wirelist' | 'bom' | 'terminal' | 'wireviz' | 'dxf'>('wireviz')
  const [statusMsg, setStatusMsg] = useState('就绪：点击或拖拽左侧符号到画布，拖拽蓝点端口可直接正交接线。')

  const effectiveDoc = previewDoc ?? doc
  docRef.current = effectiveDoc
  baseDocRef.current = doc
  previewDocRef.current = previewDoc
  selectedIdRef.current = selectedId

  const sheets = useMemo(() => getDocumentSheets(effectiveDoc), [effectiveDoc])
  const resolvedActiveSheetId = sheets.some((s) => s.id === activeSheetId) ? activeSheetId : sheets[0].id
  const activeSheet = sheets.find((s) => s.id === resolvedActiveSheetId) ?? sheets[0]
  const sheetDoc = useMemo(
    () => filterDocumentBySheet(effectiveDoc, resolvedActiveSheetId),
    [effectiveDoc, resolvedActiveSheetId],
  )
  const incomingRefs = useMemo(
    () => findIncomingReferences(effectiveDoc, resolvedActiveSheetId),
    [effectiveDoc, resolvedActiveSheetId],
  )
  const isSheetEmpty =
    sheetDoc.devices.length === 0 &&
    !sheetDoc.groups?.length &&
    !sheetDoc.references?.length &&
    !sheetDoc.powerBuses?.length
  activeSheetIdRef.current = resolvedActiveSheetId

  const prevSheetIdRef = useRef<string>(resolvedActiveSheetId)

  const ercIssues = useMemo(() => runErc(effectiveDoc), [effectiveDoc])
  const ercErrorCount = ercIssues.filter((i) => i.severity === 'error').length
  const ercWarnCount = ercIssues.filter((i) => i.severity === 'warning').length

  const terminalStrips = useMemo(() => listTerminalStrips(effectiveDoc), [effectiveDoc])
  const activeStripTag = terminalStrips.some((s) => s.tag === selectedStripTag)
    ? selectedStripTag
    : terminalStrips[0]?.tag ?? ''
  const activeStripView = useMemo(
    () => (activeStripTag ? inspectTerminalStrip(effectiveDoc, activeStripTag) : null),
    [effectiveDoc, activeStripTag],
  )
  const activeStripDevice = useMemo(
    () => (activeStripView ? effectiveDoc.devices.find((d) => d.id === activeStripView.deviceId) : undefined),
    [effectiveDoc.devices, activeStripView],
  )
  const terminalIssues = useMemo(
    () => checkTerminalStrips(effectiveDoc, activeStripTag || undefined),
    [effectiveDoc, activeStripTag],
  )

  useEffect(() => {
    if (!activeStripDevice) {
      setSpecDraft(null)
      setSpecError(null)
      return
    }
    setSpecDraft(getTerminalStripSpec(activeStripDevice))
    setSpecError(null)
  }, [activeStripDevice])

  useEffect(() => {
    setSpecOkMsg('')
  }, [activeStripDevice?.id])

  const commitDoc = useCallback((next: ElecanvsDocument, recordHistory = true) => {
    const previous = baseDocRef.current
    setPreviewDoc(null)
    setPreviewDiff(null)
    if (recordHistory) {
      setPast((p) => [...p.slice(-29), structuredClone(previous)])
      setFuture([])
    }
    baseDocRef.current = next
    docRef.current = next
    previewDocRef.current = null
    bridgeRevisionRef.current += 1
    setDoc(next)
  }, [])

  const commitWirePatchFromCanvas = useCallback(
    (wireId: string, changes: Partial<Omit<Wire, 'id'>>, message?: string) => {
      if (previewDocRef.current) {
        setStatusMsg('Diff 预览中，请先应用或取消补丁后再调整导线。')
        return
      }
      const currentDoc = baseDocRef.current
      const existing = currentDoc.wires.find((w) => w.id === wireId)
      if (!existing) return
      const nextWire: Wire = { ...existing, ...changes }
      const unchangedVertices = pointsEqual(existing.vertices, nextWire.vertices)
      const unchangedManual = Boolean(existing.manualRoute) === Boolean(nextWire.manualRoute)
      const unchangedLabelPos = labelPositionsEqual(existing.labelPosition, nextWire.labelPosition)
      if (unchangedVertices && unchangedManual && unchangedLabelPos) return
      commitDoc({
        ...currentDoc,
        wires: currentDoc.wires.map((w) => (w.id === wireId ? { ...w, ...changes } : w)),
      })
      if (message) setStatusMsg(message)
    },
    [commitDoc],
  )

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
    graph.use(new Selection({ enabled: true, multiple: true, rubberband: true, showNodeSelectionBox: true }))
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

    const attachEdgeTools = (edgeCell: ReturnType<Graph['getCellById']>, mode: 'hover' | 'selected') => {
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
              if (edgeCell.getVertices().length === 0 && ev?.routePoints && ev.routePoints.length > 0) {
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
                `已手动调整线段（${verts.length} 个折点，已锁定正交路径）`,
              )
            } else {
              commitWirePatchFromCanvas(
                edgeCell.id,
                { vertices: undefined, manualRoute: undefined },
                '已恢复导线自动走线',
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
                `已更新导线折点（${verts.length} 个）`,
              )
            } else {
              commitWirePatchFromCanvas(
                edgeCell.id,
                { vertices: undefined, manualRoute: undefined },
                '已清除折点，恢复自动走线',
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
    const handleTerminalPortSelect = (nodeId: string, portId: string, rawEvent?: Event | null): boolean => {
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
      setStatusMsg(`已联动高亮端子 ${view.tag}:${unit.number}（孔位：${portIds.join('、')}）`)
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
        status: `已从跨图引用（${ref.signal}）跳转到 ${ref.targetSheetId}`,
      })
    })

    graph.on('edge:dblclick', ({ e, edge, x, y }) => {
      if (isSyncingRef.current) return
      const target = e.target as Element | null
      if (target?.closest('.x6-edge-label') || target?.closest('.x6-edge-tool-vertex') || target?.closest('.x6-edge-tool-segment')) {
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
      const index = ev?.getVertexIndex ? ev.getVertexIndex(snapped.x, snapped.y) : edge.getVertices().length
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
        const prevCount = baseDocRef.current.wires.find((w) => w.id === edge.id)?.vertices?.length ?? 0
        if (verts.length > 0) {
          const action = verts.length > prevCount ? '已新增折点' : '已删除折点'
          commitWirePatchFromCanvas(
            edge.id,
            { vertices: verts, manualRoute: true },
            `${action}（共 ${verts.length} 个）`,
          )
        } else {
          commitWirePatchFromCanvas(
            edge.id,
            { vertices: undefined, manualRoute: undefined },
            '已删除最后一个折点，恢复自动走线',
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
      commitWirePatchFromCanvas(edge.id, { labelPosition: normalized }, '已调整并保存线号标签位置')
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
      const rx = Math.round(pos.x / 10) * 10
      const ry = Math.round(pos.y / 10) * 10
      if (!currentEntity || (currentEntity.x === rx && currentEntity.y === ry)) return
      commitDoc({
        ...currentDoc,
        devices: currentDoc.devices.map((d) => (d.id === node.id ? { ...d, x: rx, y: ry } : d)),
        groups: currentDoc.groups?.map((g) => (g.id === node.id ? { ...g, x: rx, y: ry } : g)),
        references: currentDoc.references?.map((r) => (r.id === node.id ? { ...r, x: rx, y: ry } : r)),
        powerBuses: currentDoc.powerBuses?.map((b) => (b.id === node.id ? { ...b, x: rx, y: ry } : b)),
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
      const width = Math.max(40, Math.round(size.width / 10) * 10)
      const height = Math.max(30, Math.round(size.height / 10) * 10)
      if (!currentEntity || (currentEntity.width === width && currentEntity.height === height)) return
      commitDoc({
        ...currentDoc,
        devices: currentDoc.devices.map((d) => (d.id === node.id ? { ...d, width, height } : d)),
        groups: currentDoc.groups?.map((g) => (g.id === node.id ? { ...g, width, height } : g)),
        references: currentDoc.references?.map((r) => (r.id === node.id ? { ...r, width, height } : r)),
        powerBuses: currentDoc.powerBuses?.map((b) => (b.id === node.id ? { ...b, width, height } : b)),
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
      setStatusMsg(`已新建导线 ${newWire.label}（${sp} → ${tp}）`)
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
          (wire) => ids.has(wire.id) || ids.has(wire.source.deviceId) || ids.has(wire.target.deviceId),
        )
      if (!hasDeletableCell) return
      commitDoc({
        ...currentDoc,
        devices: currentDoc.devices.filter((d) => !ids.has(d.id)),
        groups: currentDoc.groups?.filter((g) => !ids.has(g.id)),
        references: currentDoc.references?.filter((r) => !ids.has(r.id)),
        powerBuses: currentDoc.powerBuses?.filter((b) => !ids.has(b.id)),
        wires: currentDoc.wires.filter((w) => !ids.has(w.id) && !ids.has(w.source.deviceId) && !ids.has(w.target.deviceId)),
      })
      setSelectedId(null)
    })

    graphRef.current = graph
    return () => {
      attachEdgeToolsRef.current = null
      const schedule = (graph.renderer as unknown as { schedule?: { queue?: { clearJobs(): void } } }).schedule
      schedule?.queue?.clearJobs()
      graph.dispose()
      graphRef.current = null
    }
  }, [commitWirePatchFromCanvas, commitDoc, previewDoc])

  // Sync current sheet IR document -> X6 canvas
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    isSyncingRef.current = true
    const docWithMode: ElecanvsDocument = {
      ...sheetDoc,
      wires: sheetDoc.wires.map((w) => ({
        ...w,
        routeMode: w.manualRoute && w.vertices?.length ? 'orth' : routeMode,
      })),
    }
    try {
      renderDocumentToGraph(graph, docWithMode)
    } finally {
      isSyncingRef.current = false
    }
  }, [sheetDoc, routeMode])

  // Keep segments + vertices tools attached to the currently selected wire (including after re-sync).
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    const attach = attachEdgeToolsRef.current
    for (const edge of graph.getEdges()) {
      if (edge.id === selectedId) {
        edge.removeTools()
        attach?.(edge, 'selected')
      } else if (!isDraggingEdgeToolRef.current) {
        edge.removeTools()
      }
    }
  }, [sheetDoc, routeMode, selectedId])

  // Handle cross-sheet navigation focus and viewport fitting when active sheet changes
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    const pendingId = pendingFocusIdRef.current
    const sheetChanged = prevSheetIdRef.current !== resolvedActiveSheetId
    prevSheetIdRef.current = resolvedActiveSheetId

    if (pendingId) {
      const cell = graph.getCellById(pendingId)
      if (cell) {
        pendingFocusIdRef.current = null
        setSelectedId(pendingId)
        const timer = setTimeout(() => {
          const currentGraph = graphRef.current
          const targetCell = currentGraph?.getCellById(pendingId)
          if (currentGraph && targetCell) currentGraph.centerCell(targetCell)
        }, 30)
        return () => clearTimeout(timer)
      }
    }

    if (sheetChanged) {
      if (!pendingId) setSelectedId(null)
      if (!isSheetEmpty) {
        const timer = setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 30)
        return () => clearTimeout(timer)
      }
    }
  }, [resolvedActiveSheetId, sheetDoc, isSheetEmpty])

  // Keep active sheet tab visible and detect horizontal tab overflow
  useEffect(() => {
    const el = sheetTabsRef.current
    if (!el) return
    const checkOverflow = () => {
      setSheetTabsOverflow(el.scrollWidth > el.clientWidth + 1)
    }
    checkOverflow()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(checkOverflow) : null
    observer?.observe(el)
    window.addEventListener('resize', checkOverflow)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', checkOverflow)
    }
  }, [sheets.length])

  useEffect(() => {
    const activeEl = sheetTabsRef.current?.querySelector('.sheet-tab.active')
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }
  }, [resolvedActiveSheetId, sheets.length])

  // Initial fit on mount and sample change
  useEffect(() => {
    const timer = setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 50)
    return () => clearTimeout(timer)
  }, [sampleKey])

  // Listen for host messages when embedded in dsh right-sidebar tab
  useEffect(() => {
    const isValidHttpOrigin = (value: unknown): value is string => {
      if (typeof value !== 'string') return false
      const trimmed = value.trim()
      if (!trimmed || trimmed !== value || trimmed === '*' || trimmed === 'null') return false
      try {
        const parsed = new URL(trimmed)
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === trimmed
      } catch {
        return false
      }
    }

    const queryHostOrigin = new URLSearchParams(window.location.search).get('hostOrigin')
    const allowedHostOrigin = isValidHttpOrigin(queryHostOrigin) ? queryHostOrigin : window.location.origin

    const onMessage = (evt: MessageEvent) => {
      if (!isValidHttpOrigin(evt.origin) || evt.origin !== allowedHostOrigin) return
      const data = evt.data as Record<string, unknown> | null
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.source !== 'dsh-elecanvs-host') return

      const reply = (msg: Record<string, unknown>) => {
        const sourceWin = evt.source as WindowProxy | null
        const targetWin = sourceWin && typeof sourceWin.postMessage === 'function' ? sourceWin : window
        targetWin.postMessage(msg, evt.origin)
      }

      const replyError = (code: string, message: string, requestId?: string, sessionId?: string) => {
        reply({
          source: 'dsh-elecanvs-editor',
          type: 'error',
          ...(requestId ? { requestId } : {}),
          ...(sessionId ? { sessionId } : {}),
          ok: false,
          code,
          message,
        })
      }

      const type = data.type
      const sessionId = typeof data.sessionId === 'string' && data.sessionId.trim() ? data.sessionId : undefined
      const requestId = typeof data.requestId === 'string' && data.requestId.trim() ? data.requestId : undefined

      if (type === 'hello') {
        if (!sessionId) {
          replyError('INVALID_SESSION', 'hello 缺少有效的 sessionId')
          return
        }
        if (data.allowedOrigin !== undefined && data.allowedOrigin !== window.location.origin) {
          replyError(
            'ORIGIN_MISMATCH',
            `allowedOrigin (${String(data.allowedOrigin)}) 与编辑器来源 (${window.location.origin}) 不匹配`,
            undefined,
            sessionId,
          )
          return
        }
        bridgeSessionRef.current = sessionId
        reply({
          source: 'dsh-elecanvs-editor',
          type: 'ready',
          sessionId,
          documentId: baseDocRef.current.id,
          revision: bridgeRevisionRef.current,
        })
        return
      }

      if (!requestId) {
        replyError('INVALID_PAYLOAD', `${String(type)} 缺少有效的 requestId`, undefined, sessionId)
        return
      }

      if (!bridgeSessionRef.current || !sessionId || sessionId !== bridgeSessionRef.current) {
        replyError('INVALID_SESSION', '未完成 hello 握手或 sessionId 不匹配', requestId, sessionId)
        return
      }

      if (type === 'load_document') {
        const res = validateDocument(data.payload)
        if (!res.valid || !res.document) {
          replyError(
            'INVALID_PAYLOAD',
            res.issues.map((i) => `${i.path}: ${i.message}`).join('; ') || '文档校验失败',
            requestId,
            sessionId,
          )
          return
        }
        baseDocRef.current = res.document
        docRef.current = res.document
        previewDocRef.current = null
        bridgeRevisionRef.current += 1
        setDoc(res.document)
        setActiveSheetId(getDefaultSheetId(res.document))
        setEditingSheetId(null)
        setEditingSheetName('')
        pendingFocusIdRef.current = null
        setPreviewDoc(null)
        setPreviewDiff(null)
        setStatusMsg(`已从 dsh 加载图纸：${res.document.title}`)
        setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
        reply({
          source: 'dsh-elecanvs-editor',
          type: 'result',
          requestId,
          sessionId,
          ok: true,
          data: {
            documentId: res.document.id,
            title: res.document.title,
            revision: bridgeRevisionRef.current,
          },
        })
        return
      }

      if (type === 'preview_patch' || type === 'apply_patch') {
        if (
          data.baseRevision !== undefined &&
          (typeof data.baseRevision !== 'number' || !Number.isFinite(data.baseRevision))
        ) {
          replyError('INVALID_PAYLOAD', 'baseRevision 必须是有限数字', requestId, sessionId)
          return
        }
        if (data.baseRevision !== undefined && data.baseRevision !== bridgeRevisionRef.current) {
          replyError(
            'REVISION_CONFLICT',
            `版本冲突：期望 revision ${data.baseRevision}，当前 revision ${bridgeRevisionRef.current}`,
            requestId,
            sessionId,
          )
          return
        }
        if (!Array.isArray(data.payload)) {
          replyError('INVALID_PAYLOAD', `${type} 的 payload 必须是数组`, requestId, sessionId)
          return
        }
        const ops = data.payload as PatchOperation[]
        let res: ReturnType<typeof applyPatch>
        try {
          res = applyPatch(baseDocRef.current, ops)
        } catch (err) {
          replyError('PATCH_ERROR', err instanceof Error ? err.message : String(err), requestId, sessionId)
          return
        }
        if (res.errors.length > 0) {
          replyError('PATCH_ERROR', res.errors.join('; '), requestId, sessionId)
          return
        }
        setPatchJson(JSON.stringify(ops, null, 2))
        if (type === 'preview_patch') {
          setPreviewDoc(res.document)
          setPreviewDiff(res.diff)
          setActiveTab('ai')
          setPatchMsg(`dsh 推送补丁预览：${res.diff.summary}`)
        } else {
          commitDoc(res.document)
          setActiveTab('ai')
          setPatchMsg(`dsh 已应用补丁：${res.diff.summary}`)
        }
        reply({
          source: 'dsh-elecanvs-editor',
          type: 'result',
          requestId,
          sessionId,
          ok: true,
          data: {
            applied: res.applied,
            diff: res.diff,
            revision: bridgeRevisionRef.current,
          },
        })
        return
      }

      if (type === 'trace') {
        if (!data.payload || typeof data.payload !== 'object' || Array.isArray(data.payload)) {
          replyError('INVALID_PAYLOAD', 'trace 的 payload 必须是对象', requestId, sessionId)
          return
        }
        const { from, to } = data.payload as { from?: unknown; to?: unknown }
        if (typeof from !== 'string' || !from.trim()) {
          replyError('INVALID_PAYLOAD', 'trace.payload.from 必须是非空字符串', requestId, sessionId)
          return
        }
        if (to !== undefined && typeof to !== 'string') {
          replyError('INVALID_PAYLOAD', 'trace.payload.to 必须是字符串', requestId, sessionId)
          return
        }
        setTraceFrom(from)
        setTraceTo(to ?? '')
        const tr = to ? tracePath(docRef.current, from, to) : traceConnectedComponent(docRef.current, from)
        setTraceResult(tr)
        setActiveTab('trace')
        reply({
          source: 'dsh-elecanvs-editor',
          type: 'result',
          requestId,
          sessionId,
          ok: true,
          data: {
            found: Boolean(tr),
            trace: tr,
            revision: bridgeRevisionRef.current,
          },
        })
        return
      }

      replyError('INVALID_PAYLOAD', `不支持的消息类型: ${String(type)}`, requestId, sessionId)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [commitDoc])

  // Keyboard shortcuts for undo/redo/fit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        setPast((p) => {
          if (p.length === 0) return p
          const prev = p[p.length - 1]
          setFuture((f) => [structuredClone(baseDocRef.current), ...f])
          setDoc(prev)
          return p.slice(0, -1)
        })
      } else if (mod && ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')) {
        e.preventDefault()
        setFuture((f) => {
          if (f.length === 0) return f
          const next = f[0]
          setPast((p) => [...p, structuredClone(baseDocRef.current)])
          setDoc(next)
          return f.slice(1)
        })
      } else if (mod && e.key === '0') {
        e.preventDefault()
        graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Validate highlighted terminal unit when doc or active strip changes
  useEffect(() => {
    setHighlightedTerminalUnit((prev) => {
      if (!prev) return null
      const view =
        activeStripView?.deviceId === prev.stripDeviceId
          ? activeStripView
          : inspectTerminalStrip(effectiveDoc, prev.stripDeviceId)
      if (!view) return null
      const unit = view.units.find((u) => u.number === prev.unitNumber)
      if (!unit) return null
      const nextPortIds = [...unit.internalPortIds, ...unit.externalPortIds]
      if (
        nextPortIds.length === prev.portIds.length &&
        nextPortIds.every((pid, idx) => pid === prev.portIds[idx])
      ) {
        return prev
      }
      return { ...prev, portIds: nextPortIds }
    })
  }, [effectiveDoc, activeStripView])

  // Auto-scroll highlighted terminal row into view in the right panel
  useEffect(() => {
    if (activeTab !== 'terminal' || !highlightedTerminalUnit) return
    const el = terminalSvgBoxRef.current?.querySelector('.term-unit-row[data-highlighted="true"]')
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [activeTab, highlightedTerminalUnit, activeStripView])

  // Apply trace / ERC / Diff / Cross-reference / Terminal highlights
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    const selectedDev = effectiveDoc.devices.find((d) => d.id === selectedId)
    const crossRefIds = new Set<string>()
    if (selectedDev?.crossRefGroup) {
      for (const d of effectiveDoc.devices) {
        if (d.crossRefGroup === selectedDev.crossRefGroup) crossRefIds.add(d.id)
      }
    }
    applyHighlights(graph, sheetDoc, {
      selectedId,
      crossRefIds,
      traceDeviceIds: traceResult ? new Set(traceResult.deviceIds) : undefined,
      traceWireIds: traceResult ? new Set(traceResult.wireIds) : undefined,
      ercIssues,
      diff: previewDiff,
      highlightedTerminalDeviceId: highlightedTerminalUnit?.stripDeviceId ?? null,
      highlightedTerminalPortIds: highlightedTerminalUnit
        ? new Set(highlightedTerminalUnit.portIds)
        : undefined,
    })
  }, [effectiveDoc, sheetDoc, routeMode, selectedId, traceResult, ercIssues, previewDiff, highlightedTerminalUnit])

  const jumpToSheet = useCallback(
    (targetSheetId: string, opts?: { focusCellId?: string; status?: string }): boolean => {
      const targetSheets = getDocumentSheets(docRef.current)
      const targetSheet = targetSheets.find((s) => s.id === targetSheetId)
      if (!targetSheet) {
        setStatusMsg(`未找到目标图纸页：${targetSheetId}`)
        return false
      }
      if (targetSheet.id === activeSheetIdRef.current) {
        pendingFocusIdRef.current = null
        if (opts?.focusCellId) {
          setSelectedId(opts.focusCellId)
          const cell = graphRef.current?.getCellById(opts.focusCellId)
          if (cell) graphRef.current?.centerCell(cell)
        }
        if (opts?.status) setStatusMsg(opts.status)
        return true
      }
      pendingFocusIdRef.current = opts?.focusCellId ?? null
      setHighlightedTerminalUnit(null)
      if (!opts?.focusCellId) setSelectedId(null)
      setActiveSheetId(targetSheet.id)
      setStatusMsg(opts?.status ?? `已切换到图纸页：${targetSheet.id} · ${targetSheet.name}`)
      return true
    },
    [],
  )
  jumpToSheetRef.current = jumpToSheet

  const handleAddSheet = () => {
    const res = addSheet(doc)
    commitDoc(res.document)
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setEditingSheetId(null)
    setEditingSheetName('')
    setActiveSheetId(res.sheet.id)
    setStatusMsg(`已新建图纸页：${res.sheet.id} · ${res.sheet.name}`)
  }

  const commitSheetRename = (sheetId: string) => {
    if (renameGuardRef.current === sheetId) {
      renameGuardRef.current = null
      return
    }
    const nextName = editingSheetName.trim()
    const currentSheet = sheets.find((s) => s.id === sheetId)
    setEditingSheetId(null)
    setEditingSheetName('')
    if (!nextName || !currentSheet || nextName === currentSheet.name) return
    commitDoc(updateSheet(doc, sheetId, { name: nextName }))
    setStatusMsg(`已重命名图纸页 ${sheetId} 为：${nextName}`)
  }

  const handleRemoveSheet = (sheetId: string) => {
    const prevSheets = getDocumentSheets(doc)
    const idx = prevSheets.findIndex((s) => s.id === sheetId)
    const res = removeSheet(doc, sheetId)
    if (!res.ok) {
      setStatusMsg(res.message)
      return
    }
    commitDoc(res.document)
    const remaining = getDocumentSheets(res.document)
    const nextActiveId =
      sheetId === resolvedActiveSheetId
        ? idx > 0 && prevSheets[idx - 1] && remaining.some((s) => s.id === prevSheets[idx - 1].id)
          ? prevSheets[idx - 1].id
          : remaining[0]?.id ?? getDefaultSheetId(res.document)
        : remaining.some((s) => s.id === resolvedActiveSheetId)
          ? resolvedActiveSheetId
          : remaining[0]?.id ?? getDefaultSheetId(res.document)
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setEditingSheetId(null)
    setEditingSheetName('')
    setActiveSheetId(nextActiveId)
    setStatusMsg(res.message)
  }

  const switchSample = (key: '10kv' | 'cabinet' | 'robotics') => {
    const next = structuredClone(SAMPLE_DOCS[key])
    setSampleKey(key)
    setDoc(next)
    setActiveSheetId(getDefaultSheetId(next))
    setEditingSheetId(null)
    setEditingSheetName('')
    pendingFocusIdRef.current = null
    setPast([])
    setFuture([])
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setTraceResult(null)
    setPreviewDoc(null)
    setPreviewDiff(null)
    setPatchMsg('')
    setTraceFrom(next.devices[0]?.tag ?? '')
    setTraceTo('')
    const preset = DEFAULT_PATCH_PRESETS.find((p) => p.domain === key)
    if (preset) setPatchJson(JSON.stringify(preset.ops, null, 2))
    setStatusMsg(`已加载示例：${next.title}`)
    setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
  }

  const handleUndo = () => {
    if (past.length === 0) return
    const prev = past[past.length - 1]
    setPast((p) => p.slice(0, -1))
    setFuture((f) => [structuredClone(doc), ...f])
    setDoc(prev)
  }

  const handleRedo = () => {
    if (future.length === 0) return
    const next = future[0]
    setFuture((f) => f.slice(1))
    setPast((p) => [...p, structuredClone(doc)])
    setDoc(next)
  }

  const handleAddSymbol = (symbolId: string, x?: number, y?: number) => {
    const sym = getSymbol(symbolId)
    const px = x !== undefined ? Math.round(x / 10) * 10 : 220 + (sheetDoc.devices.length % 5) * 24
    const py = y !== undefined ? Math.round(y / 10) * 10 : 180 + (sheetDoc.devices.length % 5) * 24
    if (symbolId === 'group_box') {
      const group: GroupBox = {
        id: `grp_${Date.now()}`,
        label: sym?.name ?? '功能分组',
        description: '虚线框内的设备属于同一功能单元',
        x: px,
        y: py,
        width: sym?.width ?? 320,
        height: sym?.height ?? 180,
        color: '#2563eb',
        sheetId: resolvedActiveSheetId,
      }
      commitDoc({ ...doc, groups: [...(doc.groups ?? []), group] })
      setSelectedId(group.id)
      setActiveTab('props')
      setStatusMsg(`已添加功能分组框 ${group.label}`)
      return
    }
    if (symbolId === 'cross_sheet_reference') {
      const otherSheet = sheets.find((s) => s.id !== resolvedActiveSheetId)
      const reference: CrossSheetReference = {
        id: `ref_${Date.now()}`,
        targetSheetId: otherSheet?.id ?? resolvedActiveSheetId,
        signal: 'A411',
        targetRef: '端子排/设备',
        direction: 'right',
        x: px,
        y: py,
        width: sym?.width ?? 150,
        height: sym?.height ?? 54,
        color: '#0284c7',
        sheetId: resolvedActiveSheetId,
      }
      commitDoc({ ...doc, references: [...(doc.references ?? []), reference] })
      setSelectedId(reference.id)
      setActiveTab('props')
      setStatusMsg('已添加跨图引用，可在属性中修改目标图纸和信号。')
      return
    }
    if (symbolId === 'power_bus') {
      const bus: PowerBus = {
        id: `bus_${Date.now()}`,
        tag: `WB${(doc.powerBuses?.length ?? 0) + 1}`,
        name: sym?.name ?? '交流电源母线',
        conductors: sym?.ports.map((p) => p.label) ?? ['N', 'L1', 'L2', 'L3', 'N', 'PE'],
        signalType: 'ac_power',
        voltage: 'AC220/380V',
        x: px,
        y: py,
        width: sym?.width ?? 260,
        height: sym?.height ?? 60,
        color: sym?.accent ?? '#b45309',
        ports: sym?.ports.map((p) => ({ ...p })) ?? [],
        sheetId: resolvedActiveSheetId,
      }
      commitDoc({ ...doc, powerBuses: [...(doc.powerBuses ?? []), bus] })
      setSelectedId(bus.id)
      setActiveTab('props')
      setStatusMsg(`已添加电源母线 ${bus.tag}`)
      return
    }
    const idx = doc.devices.filter((d) => d.symbolId === symbolId).length + 1
    const device = {
      ...instantiateDeviceFromSymbol(symbolId, idx, px, py),
      sheetId: resolvedActiveSheetId,
    }
    commitDoc({ ...doc, devices: [...doc.devices, device] })
    setSelectedId(device.id)
    setActiveTab('props')
    setStatusMsg(`已添加符号：${device.tag} (${device.name})`)
  }

  const handleAutoLayout = async () => {
    setStatusMsg('正在使用 ELK (elkjs) 计算正交布局...')
    const laidOut = await runElkAutoLayout(effectiveDoc)
    commitDoc(laidOut)
    setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 50)
    setStatusMsg('ELK 自动正交布局完成。')
  }

  const handleExportSvg = () => {
    graphRef.current?.exportSVG(`${doc.id}.svg`)
    setStatusMsg(`已导出 ${doc.id}.svg`)
  }

  const handleDeleteSelected = () => {
    if (!selectedId) return
    commitDoc({
      ...doc,
      devices: doc.devices.filter((d) => d.id !== selectedId),
      groups: doc.groups?.filter((g) => g.id !== selectedId),
      references: doc.references?.filter((r) => r.id !== selectedId),
      powerBuses: doc.powerBuses?.filter((b) => b.id !== selectedId),
      wires: doc.wires.filter((w) => w.id !== selectedId && w.source.deviceId !== selectedId && w.target.deviceId !== selectedId),
    })
    setSelectedId(null)
  }

  const handleRunTrace = () => {
    if (!traceFrom) return
    if (traceTo.trim()) {
      const path = tracePath(effectiveDoc, traceFrom, traceTo.trim())
      setTraceResult(path)
      setStatusMsg(path ? path.summary : `未找到从 ${traceFrom} 到 ${traceTo} 的电气通路`)
    } else {
      const res = traceConnectedComponent(effectiveDoc, traceFrom)
      setTraceResult(res)
      setStatusMsg(res.summary)
    }
  }

  const handlePreviewPatch = () => {
    try {
      const ops = JSON.parse(patchJson) as PatchOperation[]
      const res = applyPatch(doc, ops)
      if (res.errors.length > 0) {
        setPatchMsg(`补丁存在错误：\n${res.errors.join('\n')}`)
        return
      }
      setPreviewDoc(res.document)
      setPreviewDiff(res.diff)
      setPatchMsg(`预览成功：${res.diff.summary}（绿色为新增，琥珀色为修改）。`)
      setStatusMsg(`AI 补丁 Diff 预览中：${res.diff.summary}`)
      setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 60)
    } catch (e) {
      setPatchMsg(`JSON 解析失败：${(e as Error).message}`)
    }
  }

  const handleApplyPreview = () => {
    if (!previewDoc) return
    commitDoc(previewDoc)
    setPatchMsg('已应用 AI 补丁并写入当前图纸历史记录。')
    setStatusMsg('已应用 AI 补丁，ERC 规则已自动重新校核。')
  }

  const handleRejectPreview = () => {
    setPreviewDoc(null)
    setPreviewDiff(null)
    setPatchMsg('已放弃 Diff 预览，恢复原图纸。')
  }

  const selectedDevice: Device | undefined = effectiveDoc.devices.find((d) => d.id === selectedId)
  const selectedWire: Wire | undefined = effectiveDoc.wires.find((w) => w.id === selectedId)
  const selectedGroup: GroupBox | undefined = effectiveDoc.groups?.find((g) => g.id === selectedId)
  const selectedReference: CrossSheetReference | undefined = effectiveDoc.references?.find((r) => r.id === selectedId)
  const selectedPowerBus: PowerBus | undefined = effectiveDoc.powerBuses?.find((b) => b.id === selectedId)

  useEffect(() => {
    setBusPortMsg('')
  }, [selectedPowerBus?.id])

  useEffect(() => {
    setBusConductorsDraft(selectedPowerBus?.conductors.join(', ') ?? '')
  }, [selectedPowerBus?.id, selectedPowerBus?.conductors])

  useEffect(() => {
    setBusPortDraft(serializeDevicePortDefinitions(selectedPowerBus?.ports ?? []))
  }, [selectedPowerBus?.id, selectedPowerBus?.ports])

  useEffect(() => {
    if (!selectedDevice) {
      setPortDraft('')
      setPortMsg('')
      return
    }
    setPortDraft(serializeDevicePortDefinitions(selectedDevice.ports))
    setPortMsg('')
  }, [selectedDevice?.id, selectedDevice?.ports])

  const applyPortDefinitions = () => {
    if (!selectedDevice) return
    try {
      const ports = mergeDevicePortMetadata(selectedDevice.ports, parseDevicePortDefinitions(portDraft))
      const portIds = new Set(ports.map((p) => p.id))
      const removedCount = selectedDevice.ports.filter((p) => !portIds.has(p.id)).length
      commitDoc({
        ...doc,
        devices: doc.devices.map((d) => (d.id === selectedDevice.id ? { ...d, ports } : d)),
        wires: doc.wires.filter(
          (w) =>
            !(w.source.deviceId === selectedDevice.id && !portIds.has(w.source.portId)) &&
            !(w.target.deviceId === selectedDevice.id && !portIds.has(w.target.portId)),
        ),
      })
      setPortMsg(`已应用 ${ports.length} 个引脚${removedCount ? `，移除 ${removedCount} 个旧引脚及其导线` : ''}。`)
      setStatusMsg(`${selectedDevice.tag} 引脚配置已更新`)
    } catch (error) {
      setPortMsg(`引脚配置错误：${(error as Error).message}`)
    }
  }

  const updatePowerBus = (changes: Partial<Omit<PowerBus, 'id'>>) => {
    if (!selectedPowerBus) return
    const currentDoc = baseDocRef.current
    commitDoc({
      ...currentDoc,
      powerBuses: currentDoc.powerBuses?.map((bus) => (bus.id === selectedPowerBus.id ? { ...bus, ...changes } : bus)),
    })
  }

  const applyBusConductors = () => {
    if (!selectedPowerBus) return
    const conductors = busConductorsDraft
      .split(',')
      .map((conductor) => conductor.trim())
      .filter(Boolean)
    if (conductors.length === 0) {
      setStatusMsg('母线至少需要一根导体标识。')
      setBusConductorsDraft(selectedPowerBus.conductors.join(', '))
      return
    }
    if (conductors.join(',') === selectedPowerBus.conductors.join(',')) {
      setBusConductorsDraft(selectedPowerBus.conductors.join(', '))
      return
    }
    updatePowerBus({ conductors })
    setStatusMsg(`${selectedPowerBus.tag} 导体标识已更新`)
  }

  const applyBusPortDefinitions = () => {
    if (!selectedPowerBus) return
    try {
      const previousPorts = selectedPowerBus.ports ?? []
      const ports = mergeDevicePortMetadata(previousPorts, parseDevicePortDefinitions(busPortDraft))
      const portIds = new Set(ports.map((port) => port.id))
      const removedCount = previousPorts.filter((port) => !portIds.has(port.id)).length
      const currentDoc = baseDocRef.current
      commitDoc({
        ...currentDoc,
        powerBuses: currentDoc.powerBuses?.map((bus) => (bus.id === selectedPowerBus.id ? { ...bus, ports } : bus)),
        wires: currentDoc.wires.filter(
          (wire) =>
            !(wire.source.deviceId === selectedPowerBus.id && !portIds.has(wire.source.portId)) &&
            !(wire.target.deviceId === selectedPowerBus.id && !portIds.has(wire.target.portId)),
        ),
      })
      setBusPortMsg(`已应用 ${ports.length} 个母线端口${removedCount ? `，移除 ${removedCount} 个旧端口及其导线` : ''}。`)
      setStatusMsg(`${selectedPowerBus.tag} 母线端口已更新`)
    } catch (error) {
      setBusPortMsg(`母线端口配置错误：${(error as Error).message}`)
    }
  }

  const groupedSymbols = useMemo(() => {
    const q = symbolFilter.trim().toLowerCase()
    const map = new Map<string, typeof SYMBOL_LIBRARY>()
    for (const s of SYMBOL_LIBRARY) {
      if (q && !`${s.name} ${s.category} ${s.id} ${s.defaultTagPrefix}`.toLowerCase().includes(q)) continue
      const list = map.get(s.category) ?? []
      list.push(s)
      map.set(s.category, list)
    }
    return Array.from(map.entries())
  }, [symbolFilter])

  const exportContent = useMemo(() => {
    if (ioFormat === 'wirelist') return exportWireListCsv(effectiveDoc)
    if (ioFormat === 'bom') return exportBomCsv(effectiveDoc)
    if (ioFormat === 'terminal') return exportTerminalStripCsv(effectiveDoc)
    if (ioFormat === 'wireviz') return exportWireVizYaml(effectiveDoc)
    if (ioFormat === 'dxf') return exportDxf(effectiveDoc)
    return JSON.stringify(effectiveDoc, null, 2)
  }, [effectiveDoc, ioFormat])

  const resolveEntitySheetId = (targetDoc: ElecanvsDocument, entityId: string): string | null => {
    const defaultSheet = getDefaultSheetId(targetDoc)
    const dev = targetDoc.devices.find((d) => d.id === entityId)
    if (dev) return resolveItemSheetId(dev.sheetId, defaultSheet)
    const bus = targetDoc.powerBuses?.find((b) => b.id === entityId)
    if (bus) return resolveItemSheetId(bus.sheetId, defaultSheet)
    const grp = targetDoc.groups?.find((g) => g.id === entityId)
    if (grp) return resolveItemSheetId(grp.sheetId, defaultSheet)
    const ref = targetDoc.references?.find((r) => r.id === entityId)
    if (ref) return resolveItemSheetId(ref.sheetId, defaultSheet)
    const wire = targetDoc.wires.find((w) => w.id === entityId)
    if (wire) {
      return (
        resolveEntitySheetId(targetDoc, wire.source.deviceId) ??
        resolveEntitySheetId(targetDoc, wire.target.deviceId)
      )
    }
    return null
  }

  const focusIssue = (deviceIds: string[], wireIds: string[]) => {
    const targetId = deviceIds[0] ?? wireIds[0]
    if (!targetId) return
    const targetSheetId = resolveEntitySheetId(effectiveDoc, targetId)
    if (targetSheetId && targetSheetId !== resolvedActiveSheetId) {
      jumpToSheet(targetSheetId, {
        focusCellId: targetId,
        status: `已切换到图纸页 ${targetSheetId} 并定位目标图元`,
      })
      return
    }
    setSelectedId(targetId)
    const cell = graphRef.current?.getCellById(targetId)
    if (cell) graphRef.current?.centerCell(cell)
  }

  const summary = useMemo(() => summarizeDocument(effectiveDoc), [effectiveDoc])

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <Zap size={18} color="#38bdf8" />
          <span>elecanvs</span>
          <span className="brand-badge">dsh · MIT</span>
        </div>

        <div className="toolbar-group">
          <select
            className="toolbar-select"
            value={sampleKey}
            onChange={(e) => switchSample(e.target.value as '10kv' | 'cabinet' | 'robotics')}
          >
            <option value="10kv">示例：10kV 二次分合闸与 CT 回路</option>
            <option value="cabinet">示例：柜内端子接线图（GB/T 4728）</option>
            <option value="robotics">示例：机器人内部线束（24V/急停/CAN）</option>
          </select>

          <select
            className="toolbar-select"
            value={routeMode}
            onChange={(e) => setRouteMode(e.target.value as 'manhattan' | 'orth' | 'er')}
            title="走线算法"
          >
            <option value="manhattan">避障正交 (Manhattan)</option>
            <option value="orth">标准正交 (Orth)</option>
            <option value="er">ER 折线</option>
          </select>
        </div>

        <div className="toolbar-group">
          <button className="tb-btn" onClick={handleUndo} disabled={past.length === 0} title="撤销">
            <Undo2 size={14} />
          </button>
          <button className="tb-btn" onClick={handleRedo} disabled={future.length === 0} title="重做">
            <Redo2 size={14} />
          </button>
          <button className="tb-btn" onClick={handleAutoLayout} title="ELK 自动正交布局">
            <LayoutGrid size={14} /> 自动布局
          </button>
          <button className="tb-btn" onClick={() => graphRef.current?.zoom(0.15)} title="放大">
            <ZoomIn size={14} />
          </button>
          <button className="tb-btn" onClick={() => graphRef.current?.zoom(-0.15)} title="缩小">
            <ZoomOut size={14} />
          </button>
          <button className="tb-btn" onClick={() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 })} title="适配画布">
            <Maximize2 size={14} />
          </button>
          <button className="tb-btn primary" onClick={handleExportSvg}>
            <Download size={14} /> 导出 SVG
          </button>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="sidebar-header">
            <span>符号库（IEC / GB/T）</span>
            <span className="badge ok">{SYMBOL_LIBRARY.length}</span>
          </div>
          <input
            className="sidebar-search"
            placeholder="搜索断路器、线圈、CT、伺服..."
            value={symbolFilter}
            onChange={(e) => setSymbolFilter(e.target.value)}
          />
          <div className="palette-scroll">
            {groupedSymbols.length === 0 ? (
              <div className="palette-empty">
                <span>未找到与「{symbolFilter}」匹配的符号</span>
                <button type="button" className="btn" onClick={() => setSymbolFilter('')}>
                  清空搜索
                </button>
              </div>
            ) : (
              groupedSymbols.map(([cat, list]) => (
                <div key={cat}>
                  <div className="palette-cat">{cat}</div>
                  <div className="palette-grid">
                    {list.map((sym) => (
                      <button
                        key={sym.id}
                        className="symbol-card"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('application/elecanvs-symbol', sym.id)}
                        onClick={() => handleAddSymbol(sym.id)}
                        title={`点击或拖拽到画布 (${sym.standard})`}
                      >
                        <img src={buildDeviceSvgDataUrl(sym, sym.defaultTagPrefix)} alt={sym.name} />
                        <span>{sym.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        <main className="canvas-wrap">
          <div
            className="canvas-stage"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const symId = e.dataTransfer.getData('application/elecanvs-symbol')
              if (!symId || !graphRef.current) return
              const pt = graphRef.current.clientToLocal(e.clientX, e.clientY)
              handleAddSymbol(symId, pt.x - 45, pt.y - 30)
            }}
          >
            <div ref={containerRef} className="canvas-host" />
            {isSheetEmpty && (
              <div className="empty-sheet-hint">
                当前图纸页（{activeSheet.id} · {activeSheet.name}）为空，可从左侧符号库点击或拖拽图元到此页
              </div>
            )}
            <div className="canvas-overlay">
              {traceResult && (
                <div className="pill info">
                  <Route size={13} />
                  <span>追踪高亮：{traceResult.deviceIds.length} 设备 / {traceResult.wireIds.length} 导线</span>
                  <button onClick={() => setTraceResult(null)} title="清除高亮">×</button>
                </div>
              )}
              {previewDiff && (
                <div className="pill diff">
                  <GitCompareArrows size={13} />
                  <span>Diff 预览：{previewDiff.summary}</span>
                  <button onClick={handleApplyPreview}>应用</button>
                  <button onClick={handleRejectPreview}>取消</button>
                </div>
              )}
              {incomingRefs.map((r) => (
                <div key={r.id} className="pill ref-incoming">
                  <span>
                    ↪ 来自 {r.sourceSheetId}：{r.signal}
                    {r.targetRef ? `（${r.targetRef}）` : ''}
                  </span>
                  <button
                    type="button"
                    className="pill-action"
                    onClick={() =>
                      jumpToSheet(r.sourceSheetId, {
                        focusCellId: r.id,
                        status: `已返回图纸页 ${r.sourceSheetId} 并定位跨图引用 ${r.signal}`,
                      })
                    }
                  >
                    返回 {r.sourceSheetId}
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div ref={minimapRef} className="minimap-box" />
          <div className="sheet-bar" role="tablist" aria-label="图纸页">
            {sheetTabsOverflow && (
              <button
                type="button"
                className="sheet-scroll-btn"
                title="向左滚动页签"
                aria-label="向左滚动页签"
                onClick={() => sheetTabsRef.current?.scrollBy({ left: -160, behavior: 'smooth' })}
              >
                ‹
              </button>
            )}
            <div ref={sheetTabsRef} className="sheet-tabs">
              {sheets.map((s, idx) => {
                const isActive = s.id === resolvedActiveSheetId
                const count = countSheetItems(effectiveDoc, s.id).total
                const isEditing = editingSheetId === s.id
                const folio = s.folioNumber?.trim() || String(idx + 1).padStart(2, '0')
                return (
                  <div
                    key={s.id}
                    role="tab"
                    aria-selected={isActive}
                    className={`sheet-tab ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      if (isEditing || s.id === resolvedActiveSheetId) return
                      pendingFocusIdRef.current = null
                      setSelectedId(null)
                      setHighlightedTerminalUnit(null)
                      setActiveSheetId(s.id)
                      setStatusMsg(`已切换到图纸页：${s.id} · ${s.name}`)
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      renameGuardRef.current = null
                      setEditingSheetId(s.id)
                      setEditingSheetName(s.name)
                    }}
                    title={`${folio} · ${s.id} · ${s.name}（双击重命名）`}
                  >
                    <span className="sheet-folio">{folio}</span>
                    <span className="sheet-id">{s.id}</span>
                    {isEditing ? (
                      <input
                        className="sheet-rename-input"
                        autoFocus
                        value={editingSheetName}
                        onChange={(e) => setEditingSheetName(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onBlur={() => commitSheetRename(s.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            renameGuardRef.current = null
                            commitSheetRename(s.id)
                          } else if (e.key === 'Escape') {
                            e.preventDefault()
                            renameGuardRef.current = s.id
                            setEditingSheetId(null)
                            setEditingSheetName('')
                          }
                        }}
                      />
                    ) : (
                      <span className="sheet-name">{s.name}</span>
                    )}
                    <span className="sheet-count">{count}</span>
                    {isActive && sheets.length > 1 && (
                      <button
                        type="button"
                        className="sheet-close-btn"
                        title={`删除图纸页 ${s.id}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleRemoveSheet(s.id)
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
            {sheetTabsOverflow && (
              <button
                type="button"
                className="sheet-scroll-btn"
                title="向右滚动页签"
                aria-label="向右滚动页签"
                onClick={() => sheetTabsRef.current?.scrollBy({ left: 160, behavior: 'smooth' })}
              >
                ›
              </button>
            )}
            <button
              type="button"
              className="sheet-add-btn"
              onClick={handleAddSheet}
              title="新建图纸页"
            >
              <Plus size={12} /> 新建图纸页
            </button>
          </div>
        </main>

        <aside className="inspector">
          <div className="tab-bar">
            <button className={`tab-btn ${activeTab === 'props' ? 'active' : ''}`} onClick={() => setActiveTab('props')}>属性</button>
            <button className={`tab-btn ${activeTab === 'trace' ? 'active' : ''}`} onClick={() => setActiveTab('trace')}>追踪</button>
            <button className={`tab-btn ${activeTab === 'erc' ? 'active' : ''}`} onClick={() => setActiveTab('erc')}>
              ERC {ercIssues.length > 0 ? `(${ercIssues.length})` : ''}
            </button>
            <button className={`tab-btn ${activeTab === 'terminal' ? 'active' : ''}`} onClick={() => setActiveTab('terminal')}>
              端子排 {terminalStrips.length > 0 ? `(${terminalStrips.length})` : ''}
            </button>
            <button className={`tab-btn ${activeTab === 'ai' ? 'active' : ''}`} onClick={() => setActiveTab('ai')}>AI 补丁</button>
            <button className={`tab-btn ${activeTab === 'io' ? 'active' : ''}`} onClick={() => setActiveTab('io')}>导入导出</button>
          </div>

          <div className="inspector-body">
            {activeTab === 'props' && (
              <div>
                {selectedDevice ? (
                  <>
                    <div className="field">
                      <label>位号 (Tag)</label>
                      <input
                        value={selectedDevice.tag}
                        onChange={(e) =>
                          commitDoc({
                            ...doc,
                            devices: doc.devices.map((d) => (d.id === selectedDevice.id ? { ...d, tag: e.target.value } : d)),
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>名称</label>
                      <input
                        value={selectedDevice.name}
                        onChange={(e) =>
                          commitDoc({
                            ...doc,
                            devices: doc.devices.map((d) => (d.id === selectedDevice.id ? { ...d, name: e.target.value } : d)),
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>型号 / 规格 (BOM)</label>
                      <input
                        value={selectedDevice.spec ?? ''}
                        onChange={(e) =>
                          commitDoc({
                            ...doc,
                            devices: doc.devices.map((d) => (d.id === selectedDevice.id ? { ...d, spec: e.target.value } : d)),
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>安装位置 / 柜号</label>
                      <input
                        value={selectedDevice.location ?? ''}
                        onChange={(e) =>
                          commitDoc({
                            ...doc,
                            devices: doc.devices.map((d) => (d.id === selectedDevice.id ? { ...d, location: e.target.value } : d)),
                          })
                        }
                      />
                    </div>
                    <details className="field" open>
                      <summary style={{ cursor: 'pointer', fontWeight: 600, marginBottom: 8 }}>引脚 / 端口配置</summary>
                      <textarea
                        rows={9}
                        value={portDraft}
                        onChange={(e) => setPortDraft(e.target.value)}
                        spellCheck={false}
                        style={{ fontFamily: 'monospace', fontSize: 11 }}
                      />
                      <div className="hint-box" style={{ marginTop: 6 }}>
                        每行一个：id|名称|侧别|电气类型|可选|电压。侧别：top / bottom / left / right。
                      </div>
                      <button className="btn primary" style={{ marginTop: 6 }} onClick={applyPortDefinitions}>
                        应用引脚配置
                      </button>
                      {portMsg && <div style={{ marginTop: 6, fontSize: 11, color: portMsg.startsWith('引脚配置错误') ? '#dc2626' : '#15803d' }}>{portMsg}</div>}
                    </details>
                    <div className="field">
                      <label>AI 语义解读（引脚连接）</label>
                      <div className="code-preview">{explainDevice(effectiveDoc, selectedDevice.id)}</div>
                    </div>
                    <div className="btn-row">
                      <button
                        className="btn primary"
                        onClick={() => {
                          setTraceFrom(selectedDevice.tag)
                          setTraceTo('')
                          setTraceResult(traceConnectedComponent(effectiveDoc, selectedDevice.id))
                          setActiveTab('trace')
                        }}
                      >
                        <Route size={13} /> 追踪关联回路
                      </button>
                      <button className="btn danger" onClick={handleDeleteSelected}>
                        <Trash2 size={13} /> 删除设备
                      </button>
                    </div>
                  </>
                ) : selectedGroup ? (
                  <>
                    <div className="field">
                      <label>功能分组名称</label>
                      <input
                        value={selectedGroup.label}
                        onChange={(e) =>
                          commitDoc({ ...doc, groups: doc.groups?.map((g) => (g.id === selectedGroup.id ? { ...g, label: e.target.value } : g)) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>说明</label>
                      <textarea
                        rows={3}
                        value={selectedGroup.description ?? ''}
                        onChange={(e) =>
                          commitDoc({ ...doc, groups: doc.groups?.map((g) => (g.id === selectedGroup.id ? { ...g, description: e.target.value } : g)) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>宽度</label>
                      <input
                        type="number"
                        min={80}
                        value={selectedGroup.width ?? 320}
                        onChange={(e) =>
                          commitDoc({ ...doc, groups: doc.groups?.map((g) => (g.id === selectedGroup.id ? { ...g, width: Math.max(80, Number(e.target.value)) } : g)) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>高度</label>
                      <input
                        type="number"
                        min={60}
                        value={selectedGroup.height ?? 180}
                        onChange={(e) =>
                          commitDoc({ ...doc, groups: doc.groups?.map((g) => (g.id === selectedGroup.id ? { ...g, height: Math.max(60, Number(e.target.value)) } : g)) })
                        }
                      />
                    </div>
                    <button className="btn danger" onClick={handleDeleteSelected}><Trash2 size={13} /> 删除分组框</button>
                  </>
                ) : selectedReference ? (
                  <>
                    <div className="field">
                      <label>信号 / 线号</label>
                      <input
                        value={selectedReference.signal}
                        onChange={(e) =>
                          commitDoc({ ...doc, references: doc.references?.map((r) => (r.id === selectedReference.id ? { ...r, signal: e.target.value } : r)) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>目标图纸</label>
                      <select
                        value={selectedReference.targetSheetId}
                        onChange={(e) =>
                          commitDoc({ ...doc, references: doc.references?.map((r) => (r.id === selectedReference.id ? { ...r, targetSheetId: e.target.value } : r)) })
                        }
                      >
                        {!sheets.some((s) => s.id === selectedReference.targetSheetId) && (
                          <option value={selectedReference.targetSheetId}>
                            {selectedReference.targetSheetId}（不存在）
                          </option>
                        )}
                        {sheets.map((sheet) => <option key={sheet.id} value={sheet.id}>{sheet.id} · {sheet.name}</option>)}
                      </select>
                    </div>
                    {(() => {
                      const targetSheet = sheets.find((s) => s.id === selectedReference.targetSheetId)
                      return (
                        <div className="field">
                          <button
                            type="button"
                            className="btn primary"
                            style={{ width: '100%' }}
                            disabled={!targetSheet}
                            onClick={() => {
                              if (!targetSheet) return
                              jumpToSheet(targetSheet.id, {
                                status: `已从跨图引用（${selectedReference.signal}）跳转到 ${targetSheet.id} · ${targetSheet.name}`,
                              })
                            }}
                          >
                            <ArrowRight size={13} />
                            {targetSheet
                              ? `跳转到目标图纸（${targetSheet.id} · ${targetSheet.name}）`
                              : `目标图纸不存在（${selectedReference.targetSheetId}）`}
                          </button>
                          {!targetSheet && (
                            <div className="ref-missing-warning">
                              目标图纸「{selectedReference.targetSheetId}」不存在，请重新选择目标图纸或新建对应页签。
                            </div>
                          )}
                        </div>
                      )
                    })()}
                    <div className="field">
                      <label>目标端子 / 设备</label>
                      <input
                        value={selectedReference.targetRef ?? ''}
                        onChange={(e) =>
                          commitDoc({ ...doc, references: doc.references?.map((r) => (r.id === selectedReference.id ? { ...r, targetRef: e.target.value } : r)) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>箭头方向</label>
                      <select
                        value={selectedReference.direction ?? 'right'}
                        onChange={(e) =>
                          commitDoc({ ...doc, references: doc.references?.map((r) => (r.id === selectedReference.id ? { ...r, direction: e.target.value as 'left' | 'right' | 'up' | 'down' } : r)) })
                        }
                      >
                        <option value="right">向右</option><option value="left">向左</option><option value="up">向上</option><option value="down">向下</option>
                      </select>
                    </div>
                    <button className="btn danger" onClick={handleDeleteSelected}><Trash2 size={13} /> 删除跨图引用</button>
                  </>
                ) : selectedPowerBus ? (
                  <>
                    <div className="field">
                      <label>位号 (Tag)</label>
                      <input value={selectedPowerBus.tag} onChange={(e) => updatePowerBus({ tag: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>母线名称</label>
                      <input
                        value={selectedPowerBus.name}
                        onChange={(e) => updatePowerBus({ name: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>额定参数</label>
                      <input
                        value={selectedPowerBus.voltage ?? ''}
                        onChange={(e) => updatePowerBus({ voltage: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>信号类型</label>
                      <select value={selectedPowerBus.signalType} onChange={(e) => updatePowerBus({ signalType: e.target.value as SignalType })}>
                        <option value="dc_control">dc_control (直流控制)</option>
                        <option value="ac_power">ac_power (电机三相/交流)</option>
                        <option value="ct_current">ct_current (CT 电流)</option>
                        <option value="vt_voltage">vt_voltage (VT 电压)</option>
                        <option value="power_24v">power_24v (24V/12V 电源)</option>
                        <option value="power_gnd">power_gnd (GND)</option>
                        <option value="can_bus">can_bus (CAN 总线)</option>
                        <option value="ethercat">ethercat (EtherCAT)</option>
                        <option value="rs485">rs485 (RS485)</option>
                        <option value="pwm">pwm (PWM)</option>
                        <option value="io_signal">io_signal (IO 信号)</option>
                        <option value="safety">safety (急停安全)</option>
                        <option value="shield">shield (屏蔽)</option>
                        <option value="ground">ground (PE 接地)</option>
                        <option value="generic">generic (通用)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>导体标识（逗号分隔）</label>
                      <input
                        value={busConductorsDraft}
                        onChange={(e) => setBusConductorsDraft(e.target.value)}
                        onBlur={applyBusConductors}
                        placeholder="N, L1, L2, L3, PE"
                      />
                      <div className="hint-box" style={{ marginTop: 6 }}>
                        用于母线标签；未配置显式端口时，自动布局会按顺序生成底部端口。
                      </div>
                    </div>
                    <details className="field" open>
                      <summary style={{ cursor: 'pointer', fontWeight: 600, marginBottom: 8 }}>母线端口配置</summary>
                      <textarea
                        rows={8}
                        value={busPortDraft}
                        onChange={(e) => setBusPortDraft(e.target.value)}
                        spellCheck={false}
                        style={{ fontFamily: 'monospace', fontSize: 11 }}
                      />
                      <div className="hint-box" style={{ marginTop: 6 }}>
                        每行一个：id|名称|侧别|电气类型|可选|电压。侧别：top / bottom / left / right。
                      </div>
                      <button className="btn primary" style={{ marginTop: 6 }} onClick={applyBusPortDefinitions}>
                        应用母线端口配置
                      </button>
                      {busPortMsg && (
                        <div style={{ marginTop: 6, fontSize: 11, color: busPortMsg.startsWith('母线端口配置错误') ? '#dc2626' : '#15803d' }}>
                          {busPortMsg}
                        </div>
                      )}
                    </details>
                    <button className="btn danger" onClick={handleDeleteSelected}><Trash2 size={13} /> 删除母线</button>
                  </>
                ) : selectedWire ? (
                  <>
                    <div className="field">
                      <label>线号 / 回路标号</label>
                      <input
                        value={selectedWire.label}
                        onChange={(e) =>
                          commitDoc({
                            ...doc,
                            wires: doc.wires.map((w) => (w.id === selectedWire.id ? { ...w, label: e.target.value } : w)),
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>信号类型</label>
                      <select
                        value={selectedWire.signalType}
                        onChange={(e) =>
                          commitDoc({
                            ...doc,
                            wires: doc.wires.map((w) =>
                              w.id === selectedWire.id ? { ...w, signalType: e.target.value as SignalType } : w,
                            ),
                          })
                        }
                      >
                        <option value="dc_control">dc_control (直流控制)</option>
                        <option value="ct_current">ct_current (CT 电流)</option>
                        <option value="vt_voltage">vt_voltage (VT 电压)</option>
                        <option value="power_24v">power_24v (24V/12V 电源)</option>
                        <option value="power_gnd">power_gnd (GND)</option>
                        <option value="safety">safety (急停安全)</option>
                        <option value="can_bus">can_bus (CAN 总线)</option>
                        <option value="ethercat">ethercat (EtherCAT)</option>
                        <option value="ac_power">ac_power (电机三相/交流)</option>
                        <option value="ground">ground (PE 接地)</option>
                        <option value="io_signal">io_signal (IO 信号)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>线径 / 截面积</label>
                      <input
                        value={selectedWire.gauge ?? ''}
                        placeholder="如 1.5mm² / 20AWG"
                        onChange={(e) =>
                          commitDoc({
                            ...doc,
                            wires: doc.wires.map((w) => (w.id === selectedWire.id ? { ...w, gauge: e.target.value } : w)),
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>线色（IEC）</label>
                      <input
                        value={selectedWire.color ?? ''}
                        placeholder="如 RD / BU / VT / GNYE"
                        onChange={(e) =>
                          commitDoc({
                            ...doc,
                            wires: doc.wires.map((w) => (w.id === selectedWire.id ? { ...w, color: e.target.value } : w)),
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>
                        <input
                          type="checkbox"
                          style={{ width: 'auto', marginRight: 6 }}
                          checked={Boolean(selectedWire.shielded)}
                          onChange={(e) =>
                            commitDoc({
                              ...doc,
                              wires: doc.wires.map((w) => (w.id === selectedWire.id ? { ...w, shielded: e.target.checked } : w)),
                            })
                          }
                        />
                        屏蔽线（画布虚线显示）
                      </label>
                    </div>
                    <div className="hint-box" style={{ marginBottom: 10 }}>
                      <strong>走线模式：</strong>
                      {selectedWire.manualRoute && (selectedWire.vertices?.length ?? 0) > 0
                        ? `手动锁定（${selectedWire.vertices?.length ?? 0} 个折点）`
                        : `自动正交（${selectedWire.routeMode ?? routeMode}）`}
                      {selectedWire.labelPosition && (
                        <>
                          <br />
                          <strong>标签位置：</strong>distance {selectedWire.labelPosition.distance}
                          {selectedWire.labelPosition.offset !== undefined
                            ? ` · offset ${JSON.stringify(selectedWire.labelPosition.offset)}`
                            : ''}
                        </>
                      )}
                      <br />
                      <span style={{ fontSize: 10.5 }}>
                        可悬停/选中后平行拖线段；选中后双击导线新增折点、拖动折点、双击折点删除；直接拖动线号标签调整位置。
                      </span>
                    </div>
                    <div className="btn-row">
                      {(selectedWire.manualRoute || (selectedWire.vertices?.length ?? 0) > 0) && (
                        <button
                          className="btn"
                          onClick={() => {
                            commitDoc({
                              ...doc,
                              wires: doc.wires.map((w) =>
                                w.id === selectedWire.id
                                  ? { ...w, manualRoute: undefined, vertices: undefined }
                                  : w,
                              ),
                            })
                            setStatusMsg(`已将导线 ${selectedWire.label || selectedWire.id} 重置为自动走线`)
                          }}
                        >
                          重置自动走线
                        </button>
                      )}
                      {selectedWire.labelPosition && (
                        <button
                          className="btn"
                          onClick={() => {
                            commitDoc({
                              ...doc,
                              wires: doc.wires.map((w) =>
                                w.id === selectedWire.id ? { ...w, labelPosition: undefined } : w,
                              ),
                            })
                            setStatusMsg(`已重置导线 ${selectedWire.label || selectedWire.id} 标签位置`)
                          }}
                        >
                          重置标签位置
                        </button>
                      )}
                      <button className="btn danger" onClick={handleDeleteSelected}>
                        <Trash2 size={13} /> 删除导线
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="hint-box">
                    <strong>{summary.title}</strong>
                    <br />
                    标准：{summary.standard} · 设备：{summary.deviceCount} · 导线：{summary.wireCount} · 网络：{summary.netCount}
                    <br />
                    <br />
                    点击画布上的任意设备或导线，即可编辑属性并查看 AI 引脚级解释。按住 <kbd>Space</kbd> 拖动画布，按住 <kbd>⌘/Ctrl</kbd> 滚轮缩放。
                  </div>
                )}
              </div>
            )}

            {activeTab === 'trace' && (
              <div>
                <div className="field">
                  <label>起始设备（位号或 ID）</label>
                  <select value={traceFrom} onChange={(e) => setTraceFrom(e.target.value)}>
                    <option value="">选择设备...</option>
                    {effectiveDoc.devices.map((d) => (
                      <option key={d.id} value={d.tag}>
                        {d.tag} — {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>目标设备（留空则追踪整个连通回路）</label>
                  <select value={traceTo} onChange={(e) => setTraceTo(e.target.value)}>
                    <option value="">（整个回路）</option>
                    {effectiveDoc.devices.map((d) => (
                      <option key={d.id} value={d.tag}>
                        {d.tag} — {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="btn-row" style={{ marginBottom: 10 }}>
                  <button className="btn primary" onClick={handleRunTrace}>
                    <Route size={13} /> 开始追踪
                  </button>
                  <button className="btn" onClick={() => setTraceResult(null)}>
                    清除高亮
                  </button>
                </div>
                {traceResult && (
                  <div className="hint-box">
                    <strong>{traceResult.summary}</strong>
                    <br />
                    <br />
                    {traceResult.hops.map((h, i) => (
                      <div key={i}>
                        {i === 0 ? '起点' : `→ [${h.wireLabel ?? h.wireId}]`} <strong>{h.deviceTag}</strong>.{h.portId}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'erc' && (
              <div>
                <div className="btn-row" style={{ marginBottom: 10 }}>
                  <span className={`badge ${ercErrorCount > 0 ? 'err' : 'ok'}`}>错误 {ercErrorCount}</span>
                  <span className={`badge ${ercWarnCount > 0 ? 'warn' : 'ok'}`}>告警 {ercWarnCount}</span>
                </div>
                {ercIssues.length === 0 ? (
                  <div className="hint-box">
                    <CheckCircle2 size={14} color="#16a34a" style={{ verticalAlign: -2, marginRight: 4 }} />
                    未发现电气规则问题！
                  </div>
                ) : (
                  ercIssues.map((issue) => (
                    <div
                      key={issue.id}
                      className={`erc-item ${issue.severity}`}
                      onClick={() => focusIssue(issue.deviceIds, issue.wireIds)}
                    >
                      <div className="erc-code">
                        <AlertTriangle size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                        {issue.code}
                      </div>
                      <div className="erc-msg">{issue.message}</div>
                      <div className="erc-sug">建议：{issue.suggestion}</div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'terminal' && (
              <div>
                <div className="btn-row" style={{ marginBottom: 8 }}>
                  <button
                    className="btn primary"
                    onClick={() => {
                      const nextIdx = terminalStrips.length + 1
                      const tag = `XT${nextIdx}`
                      const res = createTerminalStrip(doc, {
                        tag,
                        unitCount: 4,
                        kind: doc.domain === 'power-secondary' ? 'test' : 'feed_through',
                        x: 860 + (nextIdx - 1) * 40,
                        y: 160 + (nextIdx - 1) * 30,
                      })
                      commitDoc(res.document)
                      setSelectedStripTag(tag)
                      setStatusMsg(`已新建 DIN 导轨端子排 ${tag}（4 位）`)
                    }}
                  >
                    <Plus size={12} /> 新建端子排
                  </button>
                  {activeStripView && (
                    <>
                      <button
                        className="btn"
                        onClick={() => {
                          commitDoc(appendTerminals(doc, activeStripView.tag, 1, activeStripView.units[0]?.kind ?? 'feed_through'))
                          setStatusMsg(`已向 ${activeStripView.tag} 追加 1 位端子`)
                        }}
                      >
                        +1 端子位
                      </button>
                      <button
                        className="btn"
                        onClick={() => {
                          const u1 = activeStripView.units[0]?.internalPortIds[0]
                          const u2 = activeStripView.units[1]?.internalPortIds[0]
                          if (!u1 || !u2) return
                          commitDoc(addTerminalBridge(doc, activeStripView.tag, u1, u2, 'shorting_bar', '短接'))
                          setStatusMsg(`已在 ${activeStripView.tag} 添加短接片 ${u1}↔${u2}`)
                        }}
                      >
                        短接 1↔2
                      </button>
                      <button
                        className="btn"
                        onClick={() => {
                          commitDoc(autoRenumberTerminals(doc, activeStripView.tag))
                          setStatusMsg(`已自动重排 ${activeStripView.tag} 端子号`)
                        }}
                      >
                        重排号
                      </button>
                    </>
                  )}
                </div>

                {terminalStrips.length === 0 ? (
                  <div className="hint-box">
                    当前图纸暂无端子排。点击上方「新建端子排」，或从左侧符号库拖入「端子排 (X/1D)」。
                  </div>
                ) : (
                  <>
                    <div className="field">
                      <label>当前端子排</label>
                      <select
                        value={activeStripTag}
                        onChange={(e) => {
                          setSelectedStripTag(e.target.value)
                          setHighlightedTerminalUnit(null)
                          const st = terminalStrips.find((s) => s.tag === e.target.value)
                          if (st) focusIssue([st.deviceId], [])
                        }}
                      >
                        {terminalStrips.map((s) => (
                          <option key={s.deviceId} value={s.tag}>
                            {s.tag} — {s.name}（{s.usedUnits}/{s.totalUnits} 在用）
                          </option>
                        ))}
                      </select>
                    </div>

                    {activeStripView && (
                      <>
                        {specDraft && (
                          <details className="term-config-box" open>
                            <summary>端子排参数配置</summary>
                            <div className="term-config-grid">
                              <div className="field">
                                <label>数量</label>
                                <input
                                  type="number"
                                  min={1}
                                  max={128}
                                  value={specDraft.unitCount}
                                  onChange={(e) => {
                                    setSpecOkMsg('')
                                    setSpecDraft({
                                      ...specDraft,
                                      unitCount: Math.max(1, Math.min(128, Math.floor(Number(e.target.value) || 1))),
                                    })
                                  }}
                                />
                              </div>
                              <div className="field">
                                <label>进线孔</label>
                                <select
                                  value={specDraft.inCount}
                                  onChange={(e) => {
                                    setSpecOkMsg('')
                                    setSpecDraft({
                                      ...specDraft,
                                      inCount: Number(e.target.value) as 1 | 2 | 3 | 4,
                                    })
                                  }}
                                >
                                  <option value={1}>1</option>
                                  <option value={2}>2</option>
                                  <option value={3}>3</option>
                                  <option value={4}>4</option>
                                </select>
                              </div>
                              <div className="field">
                                <label>出线孔</label>
                                <select
                                  value={specDraft.outCount}
                                  onChange={(e) => {
                                    setSpecOkMsg('')
                                    setSpecDraft({
                                      ...specDraft,
                                      outCount: Number(e.target.value) as 1 | 2 | 3 | 4,
                                    })
                                  }}
                                >
                                  <option value={1}>1</option>
                                  <option value={2}>2</option>
                                  <option value={3}>3</option>
                                  <option value={4}>4</option>
                                </select>
                              </div>
                              <div className="field">
                                <label>方向</label>
                                <select
                                  value={specDraft.orientation}
                                  onChange={(e) => {
                                    setSpecOkMsg('')
                                    setSpecDraft({
                                      ...specDraft,
                                      orientation: e.target.value as TerminalOrientation,
                                    })
                                  }}
                                >
                                  <option value="vertical">竖排</option>
                                  <option value="horizontal">横排</option>
                                </select>
                              </div>
                              <div className="field">
                                <label>类型</label>
                                <select
                                  value={specDraft.kind}
                                  onChange={(e) => {
                                    setSpecOkMsg('')
                                    setSpecDraft({
                                      ...specDraft,
                                      kind: e.target.value as SimpleTerminalKind,
                                    })
                                  }}
                                >
                                  <option value="feed_through">直通</option>
                                  <option value="test">试验</option>
                                  <option value="ground">接地</option>
                                </select>
                              </div>
                              <div className="field">
                                <label>编号前缀</label>
                                <input
                                  type="text"
                                  placeholder="如 U"
                                  value={specDraft.numbering.prefix}
                                  onChange={(e) => {
                                    setSpecOkMsg('')
                                    setSpecDraft({
                                      ...specDraft,
                                      numbering: { ...specDraft.numbering, prefix: e.target.value },
                                    })
                                  }}
                                />
                              </div>
                              <div className="field">
                                <label>起始号</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={specDraft.numbering.start}
                                  onChange={(e) => {
                                    setSpecOkMsg('')
                                    setSpecDraft({
                                      ...specDraft,
                                      numbering: {
                                        ...specDraft.numbering,
                                        start: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                      },
                                    })
                                  }}
                                />
                              </div>
                              <div className="field">
                                <label>步长</label>
                                <input
                                  type="number"
                                  min={1}
                                  value={specDraft.numbering.step}
                                  onChange={(e) => {
                                    setSpecOkMsg('')
                                    setSpecDraft({
                                      ...specDraft,
                                      numbering: {
                                        ...specDraft.numbering,
                                        step: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                                      },
                                    })
                                  }}
                                />
                              </div>
                            </div>
                            <div className="btn-row">
                              <button
                                className="btn primary"
                                onClick={() => {
                                  const targetDeviceId = activeStripView.deviceId
                                  const res = configureTerminalStrip(doc, activeStripView.tag, specDraft)
                                  if (res.ok) {
                                    commitDoc(res.document)
                                    setSpecError(null)
                                    setSpecOkMsg(res.message)
                                    setStatusMsg(res.message)
                                    setTimeout(() => {
                                      const graph = graphRef.current
                                      if (!graph) return
                                      const cell = graph.getCellById(targetDeviceId)
                                      if (!cell || !cell.isNode()) return
                                      const area = graph.getGraphArea()
                                      const bbox = cell.getBBox().inflate(24)
                                      if (!area.containsRect(bbox)) {
                                        graph.zoomToFit({ padding: 48, maxScale: 1 })
                                      }
                                    }, 60)
                                  } else {
                                    setSpecOkMsg('')
                                    setSpecError({ message: res.message, blockedPorts: res.blockedPorts })
                                    setStatusMsg(res.message)
                                  }
                                }}
                              >
                                应用参数
                              </button>
                            </div>
                            {specError && (
                              <div className="term-config-error">
                                <div className="term-config-error-title">{specError.message}</div>
                                {specError.blockedPorts && specError.blockedPorts.length > 0 && (
                                  <ul>
                                    {specError.blockedPorts.map((bp) => (
                                      <li key={bp.portId}>
                                        <code>{bp.portId}</code>：{bp.wireLabels.join('、')}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                            {specOkMsg && <div className="term-config-ok">{specOkMsg}</div>}
                          </details>
                        )}

                        <div
                          ref={terminalSvgBoxRef}
                          className="terminal-svg-box"
                          onClick={(e) => {
                            const row = (e.target as Element | null)?.closest('.term-unit-row')
                            if (!row) return
                            const stripDeviceId = row.getAttribute('data-strip-device-id')
                            const unitNumber = row.getAttribute('data-unit-number')
                            const portIds = (row.getAttribute('data-port-ids') ?? '')
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean)
                            if (!stripDeviceId || !unitNumber) return
                            if (
                              highlightedTerminalUnit?.stripDeviceId === stripDeviceId &&
                              highlightedTerminalUnit.unitNumber === unitNumber
                            ) {
                              setHighlightedTerminalUnit(null)
                              setStatusMsg(`已取消高亮端子 ${activeStripView.tag}:${unitNumber}`)
                              return
                            }
                            setHighlightedTerminalUnit({ stripDeviceId, unitNumber, portIds })
                            setSelectedId(stripDeviceId)
                            setStatusMsg(
                              `已联动高亮端子 ${activeStripView.tag}:${unitNumber}（孔位：${portIds.join('、')}）`,
                            )
                            const graph = graphRef.current
                            if (graph) {
                              const cell = graph.getCellById(stripDeviceId)
                              if (cell && cell.isNode()) {
                                const area = graph.getGraphArea()
                                const bbox = cell.getBBox().inflate(24)
                                if (!area.containsRect(bbox)) {
                                  graph.centerCell(cell)
                                }
                              }
                            }
                          }}
                          dangerouslySetInnerHTML={{
                            __html: renderTerminalStripSvg(activeStripView, {
                              highlightedUnitNumber:
                                highlightedTerminalUnit?.stripDeviceId === activeStripView.deviceId
                                  ? highlightedTerminalUnit.unitNumber
                                  : undefined,
                            }),
                          }}
                        />
                        <div className="btn-row" style={{ marginBottom: 10 }}>
                          <button
                            className="btn"
                            onClick={() =>
                              downloadText(
                                `${doc.id}-${activeStripView.tag}.svg`,
                                renderTerminalStripSvg(activeStripView),
                                'image/svg+xml;charset=utf-8',
                              )
                            }
                          >
                            <Download size={12} /> SVG 图
                          </button>
                          <button
                            className="btn"
                            onClick={() =>
                              downloadText(
                                `${doc.id}-${activeStripView.tag}.html`,
                                renderTerminalStripHtml(activeStripView),
                                'text/html;charset=utf-8',
                              )
                            }
                          >
                            <Download size={12} /> 打印卡 HTML
                          </button>
                          <button
                            className="btn"
                            onClick={() =>
                              downloadText(`${doc.id}-${activeStripView.tag}.csv`, renderTerminalStripCsv(activeStripView))
                            }
                          >
                            <Download size={12} /> CSV 表
                          </button>
                        </div>

                        <div className="field">
                          <label>端子排专项校核（{terminalIssues.length}）</label>
                          {terminalIssues.length === 0 ? (
                            <div className="hint-box">
                              <CheckCircle2 size={13} color="#16a34a" style={{ verticalAlign: -2, marginRight: 4 }} />
                              端子排 {activeStripView.tag} 校核通过（无单侧悬空 / 过压接 / 混接网络 / CT 端子类型异常）。
                            </div>
                          ) : (
                            terminalIssues.map((ti) => (
                              <div
                                key={ti.id}
                                className={`erc-item ${ti.severity}`}
                                onClick={() => focusIssue([ti.stripDeviceId], [])}
                              >
                                <div className="erc-code">{ti.code}</div>
                                <div className="erc-msg">{ti.message}</div>
                                <div className="erc-sug">建议：{ti.suggestion}</div>
                              </div>
                            ))
                          )}
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === 'ai' && (
              <div>
                <div className="hint-box" style={{ marginBottom: 10 }}>
                  <strong>AI 结构化补丁 (Patch + Diff 预览)</strong>
                  <br />
                  在 <code>dsh</code> 中 Agent 调用 <code>elecanvs_apply_patch</code> 会生成如下 JSON 操作。先点击「预览 Diff」在画布上高亮审阅，再决定是否应用。
                </div>
                <div className="btn-row" style={{ marginBottom: 8 }}>
                  {DEFAULT_PATCH_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      className="btn"
                      onClick={() => {
                        setPatchJson(JSON.stringify(p.ops, null, 2))
                        setPatchMsg('')
                      }}
                    >
                      <Plus size={12} /> {p.label}
                    </button>
                  ))}
                </div>
                <div className="field">
                  <label>PatchOperation[] JSON</label>
                  <textarea rows={9} value={patchJson} onChange={(e) => setPatchJson(e.target.value)} />
                </div>
                <div className="btn-row" style={{ marginBottom: 10 }}>
                  <button className="btn primary" onClick={handlePreviewPatch}>
                    <Sparkles size={13} /> 预览 Diff
                  </button>
                  {previewDoc && (
                    <>
                      <button className="btn primary" style={{ background: '#16a34a', borderColor: '#16a34a' }} onClick={handleApplyPreview}>
                        确认应用
                      </button>
                      <button className="btn" onClick={handleRejectPreview}>
                        放弃
                      </button>
                    </>
                  )}
                </div>
                {patchMsg && <div className="hint-box" style={{ whiteSpace: 'pre-wrap' }}>{patchMsg}</div>}
              </div>
            )}

            {activeTab === 'io' && (
              <div>
                <div className="btn-row" style={{ marginBottom: 8 }}>
                  {(['wireviz', 'bom', 'wirelist', 'terminal', 'dxf', 'json'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      className={`btn ${ioFormat === fmt ? 'primary' : ''}`}
                      onClick={() => setIoFormat(fmt)}
                    >
                      {fmt === 'wireviz'
                        ? 'WireViz YAML'
                        : fmt === 'bom'
                          ? 'BOM CSV'
                          : fmt === 'wirelist'
                            ? '接线表 CSV'
                            : fmt === 'terminal'
                              ? '端子排 CSV'
                              : fmt === 'dxf'
                                ? 'DXF R12'
                                : 'IR JSON'}
                    </button>
                  ))}
                </div>
                <div className="code-preview" style={{ marginBottom: 10 }}>{exportContent}</div>
                <div className="btn-row">
                  <button
                    className="btn primary"
                    onClick={() => {
                      const ext =
                        ioFormat === 'json'
                          ? 'elecanvs.json'
                          : ioFormat === 'wireviz'
                            ? 'yml'
                            : ioFormat === 'dxf'
                              ? 'dxf'
                              : 'csv'
                      downloadText(`${doc.id}.${ext}`, exportContent)
                    }}
                  >
                    <Download size={13} /> 下载当前文件
                  </button>
                  <label className="btn" style={{ cursor: 'pointer' }}>
                    导入 JSON / YAML / QET
                    <input
                      type="file"
                      accept=".json,.yml,.yaml,.qet,.xml"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        const text = await file.text()
                        const lower = file.name.toLowerCase()
                        try {
                          let imported: ElecanvsDocument
                          if (lower.endsWith('.yml') || lower.endsWith('.yaml')) {
                            imported = importWireVizYaml(text)
                          } else if (lower.endsWith('.qet') || lower.endsWith('.xml')) {
                            imported = importQetXml(text)
                          } else {
                            const res = validateDocument(JSON.parse(text))
                            if (!res.valid || !res.document) {
                              setStatusMsg(`导入失败：${res.issues.map((i) => i.message).join('; ')}`)
                              return
                            }
                            imported = res.document
                          }
                          commitDoc(imported)
                          setActiveSheetId(getDefaultSheetId(imported))
                          setEditingSheetId(null)
                          setEditingSheetName('')
                          pendingFocusIdRef.current = null
                          setTraceResult(null)
                          setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
                          setStatusMsg(`已导入图纸：${imported.title}（${imported.devices.length} 设备 / ${imported.wires.length} 导线）`)
                        } catch (err) {
                          setStatusMsg(`导入失败：${(err as Error).message}`)
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      <footer className="statusbar">
        <span>{statusMsg}</span>
        <span>
          {effectiveDoc.standard} · 设备 {summary.deviceCount} · 导线 {summary.wireCount} · ERC{' '}
          {ercErrorCount > 0 ? `${ercErrorCount} 错误 / ` : ''}
          {ercWarnCount} 告警
        </span>
      </footer>
    </div>
  )
}
