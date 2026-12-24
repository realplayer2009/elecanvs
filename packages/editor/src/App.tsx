import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Graph } from '@antv/x6'
import {
  SAMPLE_CABINET_WIRING,
  addSheet,
  applyPatch,
  filterDocumentBySheet,
  findIncomingReferences,
  getDefaultSheetId,
  getDocumentSheets,
  removeSheet,
  resolveItemSheetId,
  runErc,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
  updateSheet,
} from '@elecanvs/ir'
import type {
  CrossSheetReference,
  Device,
  DocumentDiff,
  ElecanvsDocument,
  GroupBox,
  PatchOperation,
  PowerBus,
  Sheet,
  TraceResult,
  Wire,
} from '@elecanvs/ir'
import { getSymbol, instantiateDeviceFromSymbol } from '@elecanvs/symbols'
import { GitCompareArrows, Route } from 'lucide-react'
import {
  checkTerminalStrips,
  inspectTerminalStrip,
  listTerminalStrips,
} from '@elecanvs/terminal-plugin'
import {
  applyHighlights,
  labelPositionsEqual,
  pointsEqual,
  renderDocumentToGraph,
} from './x6Adapter.js'
import { runElkAutoLayout } from './elkLayout.js'
import { DEFAULT_PATCH_PRESETS, SAMPLE_DOCS, createBlankDocument } from './constants.js'
import type {
  DocumentSourceKey,
  HighlightedTerminalUnit,
  RouteMode,
  SampleKey,
  TabKey,
} from './constants.js'
import { exportGraphPng, exportGraphSvg } from './exportImage.js'
import { SymbolPalette } from './components/SymbolPalette.js'
import { SheetTabs } from './components/SheetTabs.js'
import { TopBar } from './components/TopBar.js'
import { Inspector } from './components/Inspector.js'
import { useElecanvsGraph } from './hooks/useElecanvsGraph.js'
import { useDshBridge } from './hooks/useDshBridge.js'

export default function App() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const minimapRef = useRef<HTMLDivElement | null>(null)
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
  const jumpToSheetRef = useRef<
    ((targetSheetId: string, opts?: { focusCellId?: string; status?: string }) => boolean) | null
  >(null)
  const isDraggingEdgeToolRef = useRef(false)
  const dirtyLabelEdgesRef = useRef<Set<string>>(new Set())
  const attachEdgeToolsRef = useRef<
    ((edge: ReturnType<Graph['getCellById']>, mode: 'hover' | 'selected') => void) | null
  >(null)

  const [sampleKey, setSampleKey] = useState<DocumentSourceKey>('cabinet')
  const [doc, setDoc] = useState<ElecanvsDocument>(() => structuredClone(SAMPLE_CABINET_WIRING))
  const [activeSheetId, setActiveSheetId] = useState<string>(() =>
    getDefaultSheetId(SAMPLE_CABINET_WIRING),
  )
  const [sheetEditingResetKey, setSheetEditingResetKey] = useState(0)
  const [past, setPast] = useState<ElecanvsDocument[]>([])
  const [future, setFuture] = useState<ElecanvsDocument[]>([])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<TabKey>('erc')
  const [selectedStripTag, setSelectedStripTag] = useState<string>('1D')
  const [highlightedTerminalUnit, setHighlightedTerminalUnit] =
    useState<HighlightedTerminalUnit | null>(null)
  const [routeMode, setRouteMode] = useState<RouteMode>('manhattan')

  // Trace state
  const [traceFrom, setTraceFrom] = useState('')
  const [traceTo, setTraceTo] = useState('')
  const [traceResult, setTraceResult] = useState<TraceResult | null>(null)

  // AI Patch preview / diff state
  const [patchJson, setPatchJson] = useState(() =>
    JSON.stringify(DEFAULT_PATCH_PRESETS[0].ops, null, 2),
  )
  const [previewDiff, setPreviewDiff] = useState<DocumentDiff | null>(null)
  const [previewDoc, setPreviewDoc] = useState<ElecanvsDocument | null>(null)
  const [patchMsg, setPatchMsg] = useState('')

  const [statusMsg, setStatusMsg] = useState(
    '就绪：点击或拖拽左侧符号到画布，拖拽蓝点端口可直接正交接线。',
  )

  const effectiveDoc = previewDoc ?? doc
  docRef.current = effectiveDoc
  baseDocRef.current = doc
  previewDocRef.current = previewDoc
  selectedIdRef.current = selectedId

  const sheets = useMemo(() => getDocumentSheets(effectiveDoc), [effectiveDoc])
  const resolvedActiveSheetId = sheets.some((s) => s.id === activeSheetId)
    ? activeSheetId
    : sheets[0].id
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
    : (terminalStrips[0]?.tag ?? '')
  const activeStripView = useMemo(
    () => (activeStripTag ? inspectTerminalStrip(effectiveDoc, activeStripTag) : null),
    [effectiveDoc, activeStripTag],
  )
  const activeStripDevice = useMemo(
    () =>
      activeStripView
        ? effectiveDoc.devices.find((d) => d.id === activeStripView.deviceId)
        : undefined,
    [effectiveDoc.devices, activeStripView],
  )
  const terminalIssues = useMemo(
    () => checkTerminalStrips(effectiveDoc, activeStripTag || undefined),
    [effectiveDoc, activeStripTag],
  )

  const bumpSheetEditingReset = useCallback(() => {
    setSheetEditingResetKey((k) => k + 1)
  }, [])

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

  const updateBaseDoc = useCallback(
    (updater: (current: ElecanvsDocument) => ElecanvsDocument) => {
      commitDoc(updater(baseDocRef.current))
    },
    [commitDoc],
  )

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

  useElecanvsGraph({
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
    commitDoc,
    commitWirePatchFromCanvas,
    setSelectedId,
    setActiveTab,
    setSelectedStripTag,
    setHighlightedTerminalUnit,
    setStatusMsg,
  })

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
        const timer = setTimeout(
          () => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }),
          30,
        )
        return () => clearTimeout(timer)
      }
    }
  }, [resolvedActiveSheetId, sheetDoc, isSheetEmpty])

  // Keep browser tab title synchronized with the active document title
  useEffect(() => {
    document.title = `${doc.title || '未命名电气图'} — elecanvs`
  }, [doc.title])

  // Initial fit on mount and sample change
  useEffect(() => {
    if (sampleKey === 'custom') return
    const timer = setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 50)
    return () => clearTimeout(timer)
  }, [sampleKey])

  const handleBridgeDocumentLoaded = useCallback(() => {
    setSampleKey('custom')
  }, [])

  useDshBridge({
    graphRef,
    docRef,
    baseDocRef,
    previewDocRef,
    bridgeSessionRef,
    bridgeRevisionRef,
    pendingFocusIdRef,
    commitDoc,
    setDoc,
    setActiveSheetId,
    onDocumentLoaded: handleBridgeDocumentLoaded,
    bumpSheetEditingReset,
    setPreviewDoc,
    setPreviewDiff,
    setPatchJson,
    setPatchMsg,
    setTraceFrom,
    setTraceTo,
    setTraceResult,
    setActiveTab,
    setStatusMsg,
  })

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
      } else if (
        mod &&
        ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')
      ) {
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
  }, [
    effectiveDoc,
    sheetDoc,
    routeMode,
    selectedId,
    traceResult,
    ercIssues,
    previewDiff,
    highlightedTerminalUnit,
  ])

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

  const handleSelectSheet = (sheet: Sheet) => {
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setActiveSheetId(sheet.id)
    setStatusMsg(`已切换到图纸页：${sheet.id} · ${sheet.name}`)
  }

  const handleAddSheet = () => {
    const res = addSheet(doc)
    commitDoc(res.document)
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    bumpSheetEditingReset()
    setActiveSheetId(res.sheet.id)
    setStatusMsg(`已新建图纸页：${res.sheet.id} · ${res.sheet.name}`)
  }

  const handleRenameSheet = (sheetId: string, nextName: string) => {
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
          : (remaining[0]?.id ?? getDefaultSheetId(res.document))
        : remaining.some((s) => s.id === resolvedActiveSheetId)
          ? resolvedActiveSheetId
          : (remaining[0]?.id ?? getDefaultSheetId(res.document))
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    bumpSheetEditingReset()
    setActiveSheetId(nextActiveId)
    setStatusMsg(res.message)
  }

  const handleNewCanvas = () => {
    const blank = createBlankDocument()
    setSampleKey('custom')
    baseDocRef.current = blank
    docRef.current = blank
    previewDocRef.current = null
    bridgeRevisionRef.current += 1
    setDoc(blank)
    setActiveSheetId('S1')
    bumpSheetEditingReset()
    pendingFocusIdRef.current = null
    setPast([])
    setFuture([])
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setTraceResult(null)
    setTraceFrom('')
    setTraceTo('')
    setPreviewDoc(null)
    setPreviewDiff(null)
    setPatchMsg('')
    setStatusMsg(`已新建空白画布：${blank.title}`)
  }

  const handleRenameDocument = (nextTitle: string) => {
    const trimmed = nextTitle.trim()
    if (!trimmed || trimmed === baseDocRef.current.title) return
    commitDoc({
      ...baseDocRef.current,
      title: trimmed,
      metadata: {
        ...baseDocRef.current.metadata,
        updatedAt: new Date().toISOString(),
      },
    })
    setStatusMsg(`已将图纸重命名为：${trimmed}`)
  }

  const switchSample = (key: SampleKey) => {
    const next = structuredClone(SAMPLE_DOCS[key])
    setSampleKey(key)
    setDoc(next)
    setActiveSheetId(getDefaultSheetId(next))
    bumpSheetEditingReset()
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

  const handleExportSvg = async () => {
    const graph = graphRef.current
    if (!graph) return
    const result = await exportGraphSvg(graph, doc.title || doc.id)
    setStatusMsg(result.message)
  }

  const handleExportPng = async () => {
    const graph = graphRef.current
    if (!graph) return
    const result = await exportGraphPng(graph, doc.title || doc.id)
    setStatusMsg(result.message)
  }

  const handleDeleteSelected = () => {
    if (!selectedId) return
    commitDoc({
      ...doc,
      devices: doc.devices.filter((d) => d.id !== selectedId),
      groups: doc.groups?.filter((g) => g.id !== selectedId),
      references: doc.references?.filter((r) => r.id !== selectedId),
      powerBuses: doc.powerBuses?.filter((b) => b.id !== selectedId),
      wires: doc.wires.filter(
        (w) =>
          w.id !== selectedId &&
          w.source.deviceId !== selectedId &&
          w.target.deviceId !== selectedId,
      ),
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

  const handleImportDocument = (imported: ElecanvsDocument) => {
    setSampleKey('custom')
    commitDoc(imported)
    setActiveSheetId(getDefaultSheetId(imported))
    bumpSheetEditingReset()
    pendingFocusIdRef.current = null
    setTraceResult(null)
    setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
    setStatusMsg(
      `已导入图纸：${imported.title}（${imported.devices.length} 设备 / ${imported.wires.length} 导线）`,
    )
  }

  const ensureNodeVisible = (stripDeviceId: string) => {
    const graph = graphRef.current
    if (!graph) return
    const cell = graph.getCellById(stripDeviceId)
    if (cell && cell.isNode()) {
      const area = graph.getGraphArea()
      const bbox = cell.getBBox().inflate(24)
      if (!area.containsRect(bbox)) {
        graph.centerCell(cell)
      }
    }
  }

  const ensureNodeInArea = (targetDeviceId: string) => {
    const graph = graphRef.current
    if (!graph) return
    const cell = graph.getCellById(targetDeviceId)
    if (!cell || !cell.isNode()) return
    const area = graph.getGraphArea()
    const bbox = cell.getBBox().inflate(24)
    if (!area.containsRect(bbox)) {
      graph.zoomToFit({ padding: 48, maxScale: 1 })
    }
  }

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

  const selectedDevice: Device | undefined = effectiveDoc.devices.find((d) => d.id === selectedId)
  const selectedWire: Wire | undefined = effectiveDoc.wires.find((w) => w.id === selectedId)
  const selectedGroup: GroupBox | undefined = effectiveDoc.groups?.find((g) => g.id === selectedId)
  const selectedReference: CrossSheetReference | undefined = effectiveDoc.references?.find(
    (r) => r.id === selectedId,
  )
  const selectedPowerBus: PowerBus | undefined = effectiveDoc.powerBuses?.find(
    (b) => b.id === selectedId,
  )

  const summary = useMemo(() => summarizeDocument(effectiveDoc), [effectiveDoc])

  return (
    <div className="app-shell">
      <TopBar
        sampleKey={sampleKey}
        docTitle={doc.title}
        routeMode={routeMode}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onNewCanvas={handleNewCanvas}
        onRenameDocument={handleRenameDocument}
        onSwitchSample={switchSample}
        onChangeRouteMode={setRouteMode}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onAutoLayout={handleAutoLayout}
        onZoomIn={() => graphRef.current?.zoom(0.15)}
        onZoomOut={() => graphRef.current?.zoom(-0.15)}
        onZoomToFit={() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 })}
        onExportSvg={handleExportSvg}
        onExportPng={handleExportPng}
      />

      <div className="workspace">
        <SymbolPalette onAddSymbol={(symbolId) => handleAddSymbol(symbolId)} />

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
                当前图纸页（{activeSheet.id} · {activeSheet.name}
                ）为空，可从左侧符号库点击或拖拽图元到此页
              </div>
            )}
            <div className="canvas-overlay">
              {traceResult && (
                <div className="pill info">
                  <Route size={13} />
                  <span>
                    追踪高亮：{traceResult.deviceIds.length} 设备 / {traceResult.wireIds.length}{' '}
                    导线
                  </span>
                  <button onClick={() => setTraceResult(null)} title="清除高亮">
                    ×
                  </button>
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
          <SheetTabs
            doc={effectiveDoc}
            sheets={sheets}
            activeSheetId={resolvedActiveSheetId}
            editingResetKey={sheetEditingResetKey}
            onSelectSheet={handleSelectSheet}
            onAddSheet={handleAddSheet}
            onRenameSheet={handleRenameSheet}
            onRemoveSheet={handleRemoveSheet}
          />
        </main>

        <Inspector
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          doc={doc}
          effectiveDoc={effectiveDoc}
          sheets={sheets}
          summary={summary}
          routeMode={routeMode}
          selectedDevice={selectedDevice}
          selectedGroup={selectedGroup}
          selectedReference={selectedReference}
          selectedPowerBus={selectedPowerBus}
          selectedWire={selectedWire}
          ercIssues={ercIssues}
          ercErrorCount={ercErrorCount}
          ercWarnCount={ercWarnCount}
          terminalStrips={terminalStrips}
          activeStripTag={activeStripTag}
          activeStripView={activeStripView}
          activeStripDevice={activeStripDevice}
          terminalIssues={terminalIssues}
          highlightedTerminalUnit={highlightedTerminalUnit}
          traceFrom={traceFrom}
          traceTo={traceTo}
          traceResult={traceResult}
          patchJson={patchJson}
          patchMsg={patchMsg}
          previewDoc={previewDoc}
          onCommitDoc={commitDoc}
          onUpdateBaseDoc={updateBaseDoc}
          onDeleteSelected={handleDeleteSelected}
          onTraceFromDevice={(device) => {
            setTraceFrom(device.tag)
            setTraceTo('')
            setTraceResult(traceConnectedComponent(effectiveDoc, device.id))
            setActiveTab('trace')
          }}
          onJumpToSheet={jumpToSheet}
          onChangeTraceFrom={setTraceFrom}
          onChangeTraceTo={setTraceTo}
          onRunTrace={handleRunTrace}
          onClearTrace={() => setTraceResult(null)}
          onFocusIssue={focusIssue}
          onSelectStripTag={setSelectedStripTag}
          onHighlightUnit={setHighlightedTerminalUnit}
          onSelectNode={setSelectedId}
          onEnsureNodeVisible={ensureNodeVisible}
          onEnsureNodeInArea={ensureNodeInArea}
          onChangePatchJson={setPatchJson}
          onChangePatchMsg={setPatchMsg}
          onPreviewPatch={handlePreviewPatch}
          onApplyPreview={handleApplyPreview}
          onRejectPreview={handleRejectPreview}
          onImportDocument={handleImportDocument}
          onStatusMsg={setStatusMsg}
        />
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
