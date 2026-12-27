import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { Export, Graph } from '@antv/x6'
import {
  SAMPLE_CABINET_WIRING,
  applyPatchAtomic,
  filterDocumentBySheet,
  getDefaultSheetId,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
} from '@elecanvs/ir'
import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  GroupBox,
  PatchOperation,
  PowerBus,
  TraceResult,
  Wire,
} from '@elecanvs/ir'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  Focus,
  FolderOpen,
  FolderTree,
  GitCompareArrows,
  Grid3X3,
  History,
  Image as ImageIcon,
  Keyboard,
  Languages,
  LayoutGrid,
  LayoutTemplate,
  Map as MapIcon,
  Maximize2,
  Minus,
  Moon,
  Package,
  PanelLeftOpen,
  PanelRightOpen,
  Plus,
  Redo2,
  Route,
  Shapes,
  Sun,
  Undo2,
} from 'lucide-react'
import { inspectTerminalStrip } from '@elecanvs/terminal-plugin'
import {
  applyHighlights,
  labelPositionsEqual,
  pointsEqual,
  renderDocumentToGraph,
} from './x6Adapter.js'
import {
  createComboGroup,
  expandComboSelectionIds,
  isComboGroup,
  removeComboGroup,
  syncComboGeometry,
} from './deviceCombo.js'
import type { ComboGroup } from './deviceCombo.js'
import { runElkAutoLayout } from './elkLayout.js'
import { applyLabelAvoidanceToDoc, resolveLabelAvoidance } from './labelAvoidance.js'
import { collectGraphRoutes } from './graphRoutes.js'
import { captureLayoutToken, isLayoutTokenCurrent, runGuardedLayout } from './layoutGuard.js'
import { reconcileEditorTransientUiState } from './editorStateReconcile.js'
import { applyEditorDocumentCommand } from './editorCommands.js'
import type { EditorDocumentCommand } from './editorCommands.js'
import type { TemplateKey } from './templates.js'
import { DEFAULT_PATCH_PRESETS, SAMPLE_DOCS, downloadText } from './constants.js'
import type {
  DocumentSourceKey,
  HighlightedTerminalUnit,
  RouteMode,
  SampleKey,
  TabKey,
} from './constants.js'
import { exportGraphPdf, exportGraphPng, exportGraphSvg, generateGraphSvg } from './exportImage.js'
import { HistoryDrawer } from './components/HistoryDrawer.js'
import { exportBookletPdf } from './exportBookletPdf.js'
import { SymbolPalette } from './components/SymbolPalette.js'
import { SheetTabs } from './components/SheetTabs.js'
import { SheetTree } from './components/SheetTree.js'
import { SheetBreadcrumb } from './components/SheetBreadcrumb.js'
import { NewCanvasDialog } from './components/NewCanvasDialog.js'
import { UnsavedChangesDialog } from './components/UnsavedChangesDialog.js'
import { CanvasContextMenu } from './components/CanvasContextMenu.js'
import type { ContextMenuState } from './components/CanvasContextMenu.js'
import type { ClipboardPayload } from './clipboardOps.js'
import { TopBar } from './components/TopBar.js'
import {
  MAX_WIRE_CLEARANCE,
  MAX_WIRE_SPACING,
  MAX_WIRE_STROKE_WIDTH,
  MIN_WIRE_CLEARANCE,
  MIN_WIRE_SPACING,
  MIN_WIRE_STROKE_WIDTH,
  getWireClearance,
  getWireSpacing,
  getDefaultWireStrokeWidth,
} from './wireStyle.js'
import { Inspector } from './components/Inspector.js'
import { useElecanvsGraph } from './hooks/useElecanvsGraph.js'
import { useDocumentDerivedState } from './hooks/useDocumentDerivedState.js'
import { useCanvasNavigation } from './hooks/useCanvasNavigation.js'
import { useFitViewRequest } from './hooks/useFitViewRequest.js'
import { useDshBridge } from './hooks/useDshBridge.js'
import { useSheetNavigation } from './hooks/useSheetNavigation.js'
import { useCanvasCommands } from './hooks/useCanvasCommands.js'
import { isDeviceLocked } from './deviceLock.js'
import { isRelayStripDevice } from './relayStrip.js'
import { useProjectIO } from './hooks/useProjectIO.js'
import { I18nProvider, localize, useI18n } from './i18n.js'
import type { AlignMode } from './canvasOps.js'
import { CanvasToolbar } from './components/CanvasToolbar.js'
import { ShortcutsDialog } from './components/ShortcutsDialog.js'
import { CommandPalette, type CommandPaletteItem } from './components/CommandPalette.js'
import { useTheme } from './theme.js'
import { useEditorWorkspaceStore } from './editorStore.js'
import './Shell.css'

const SHELL_LEFT_WIDTH_KEY = 'elecanvs.shell.leftWidth'
const SHELL_RIGHT_WIDTH_KEY = 'elecanvs.shell.rightWidth'
const SHELL_LEFT_COLLAPSED_KEY = 'elecanvs.shell.leftCollapsed'
const SHELL_RIGHT_COLLAPSED_KEY = 'elecanvs.shell.rightCollapsed'

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function readShellNumber(key: string, fallback: number, min: number, max: number) {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback
  } catch {
    return fallback
  }
}

function readShellBoolean(key: string, fallback = false) {
  try {
    const stored = window.localStorage.getItem(key)
    return stored === null ? fallback : stored === 'true'
  } catch {
    return fallback
  }
}

interface SidebarResizeHandleProps {
  side: 'left' | 'right'
  value: number
  min: number
  max: number
  label: string
  onChange: (value: number) => void
}

function SidebarResizeHandle({ side, value, min, max, label, onChange }: SidebarResizeHandleProps) {
  const [dragging, setDragging] = useState(false)
  const draggingRef = useRef(false)

  const stopDragging = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <div
      className={`shell-resize-handle shell-resize-${side}${dragging ? ' is-dragging' : ''}`}
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault()
        draggingRef.current = true
        setDragging(true)
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current) return
        const workspace = event.currentTarget.closest('.workspace')?.getBoundingClientRect()
        if (!workspace) return
        const next =
          side === 'left' ? event.clientX - workspace.left : workspace.right - event.clientX
        onChange(clamp(next, min, max))
      }}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onLostPointerCapture={() => {
        draggingRef.current = false
        setDragging(false)
      }}
      onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
        const previous = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
        if (previous !== 0) {
          event.preventDefault()
          onChange(clamp(value + (side === 'left' ? previous : -previous), min, max))
        } else if (event.key === 'Home') {
          event.preventDefault()
          onChange(min)
        } else if (event.key === 'End') {
          event.preventDefault()
          onChange(max)
        }
      }}
    />
  )
}

function EditorApp() {
  const { t, lang, toggleLang } = useI18n()
  const { theme, toggleTheme } = useTheme()
  const {
    doc,
    past,
    future,
    previewDoc,
    previewDiff,
    docRef,
    baseDocRef,
    previewDocRef,
    hasUserEditedRef,
    commit: commitDocument,
    replace: replaceDocument,
    preview: previewDocument,
    clearPreview: clearDocumentPreview,
    applyPreview: applyPreviewDocument,
    undo: undoDocument,
    redo: redoDocument,
    activeSheetId,
    selectedId,
    selectedNodeIds,
    select: setSelectedId,
    selectNodes: setSelectedNodeIds,
    setActiveSheet: setActiveSheetId,
  } = useEditorWorkspaceStore(SAMPLE_CABINET_WIRING)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const minimapRef = useRef<HTMLDivElement | null>(null)
  const graphRef = useRef<Graph | null>(null)
  const { fitPending, setFitPending, canvasSize, requestFitView } = useFitViewRequest(
    containerRef,
    graphRef,
  )
  const isSyncingRef = useRef(false)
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
  const snapGridRef = useRef(true)
  const selectedNodeIdsRef = useRef<string[]>([])
  const selectedCellIdsRef = useRef<string[]>([])
  const showGridRef = useRef(true)
  const handleAlignRef = useRef<((mode: AlignMode) => void) | null>(null)
  const nudgeSelectedRef = useRef<((dx: number, dy: number) => void) | null>(null)
  const preserveSelectionOnSyncRef = useRef(false)
  const lastSyncedDocRef = useRef<ElecanvsDocument | null>(null)
  const onContextMenuRef = useRef<((state: ContextMenuState) => void) | null>(null)
  const deleteSelectionRef = useRef<(() => void) | null>(null)
  const clipboardRef = useRef<ClipboardPayload | null>(null)
  const copySelectionRef = useRef<(() => void) | null>(null)
  const pasteSelectionRef = useRef<(() => void) | null>(null)
  const duplicateSelectionRef = useRef<(() => void) | null>(null)
  const undoRef = useRef<(() => void) | null>(null)
  const redoRef = useRef<(() => void) | null>(null)
  const projectFileInputRef = useRef<HTMLInputElement>(null)
  const [sampleKey, setSampleKey] = useState<DocumentSourceKey>('cabinet')
  const [sheetEditingResetKey, setSheetEditingResetKey] = useState(0)
  const [selectedCellIds, setSelectedCellIds] = useState<string[]>([])
  const [activeTab, setActiveTab] = useState<TabKey>('erc')
  // Terminal-strip settings are selection driven: '' until the user clicks a strip.
  const [selectedStripTag, setSelectedStripTag] = useState<string>('')
  const [highlightedTerminalUnit, setHighlightedTerminalUnit] =
    useState<HighlightedTerminalUnit | null>(null)
  const [routeMode, setRouteMode] = useState<RouteMode>('manhattan')
  const [showGrid, setShowGrid] = useState(true)
  const [zoomScale, setZoomScale] = useState(1)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [layoutBusy, setLayoutBusy] = useState(false)
  const [canvasRefreshToken, setCanvasRefreshToken] = useState(0)
  const layoutBusyRef = useRef(false)
  // Set right before an ELK layout is committed; the next document sync then
  // nudges device labels off the freshly routed wires.
  const pendingLabelAvoidRef = useRef(false)
  const documentEpochRef = useRef(0)
  const [leftTab, setLeftTab] = useState<'symbols' | 'sheets'>('symbols')
  const [leftWidth, setLeftWidth] = useState(() =>
    readShellNumber(SHELL_LEFT_WIDTH_KEY, 216, 200, 320),
  )
  const [rightWidth, setRightWidth] = useState(() =>
    readShellNumber(SHELL_RIGHT_WIDTH_KEY, 272, 240, 360),
  )
  const [leftCollapsed, setLeftCollapsed] = useState(() =>
    readShellBoolean(SHELL_LEFT_COLLAPSED_KEY, window.innerWidth <= 1024),
  )
  const [rightCollapsed, setRightCollapsed] = useState(() =>
    readShellBoolean(SHELL_RIGHT_COLLAPSED_KEY, window.innerWidth <= 1024),
  )
  const [focusMode, setFocusMode] = useState(false)
  const [minimapOpen, setMinimapOpen] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const focusSnapshotRef = useRef<{ left: boolean; right: boolean } | null>(null)
  const sheetTreeOpen = !leftCollapsed && leftTab === 'sheets'
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null)
  const [hasClipboard, setHasClipboard] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  // Trace state
  const [traceFrom, setTraceFrom] = useState('')
  const [traceTo, setTraceTo] = useState('')
  const [traceResult, setTraceResult] = useState<TraceResult | null>(null)
  // AI Patch preview / diff state
  const [patchJson, setPatchJson] = useState(() =>
    JSON.stringify(DEFAULT_PATCH_PRESETS[0].ops, null, 2),
  )
  const [patchMsg, setPatchMsg] = useState('')
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  useEffect(() => {
    try {
      window.localStorage.setItem(SHELL_LEFT_WIDTH_KEY, String(leftWidth))
      window.localStorage.setItem(SHELL_RIGHT_WIDTH_KEY, String(rightWidth))
      window.localStorage.setItem(SHELL_LEFT_COLLAPSED_KEY, String(leftCollapsed))
      window.localStorage.setItem(SHELL_RIGHT_COLLAPSED_KEY, String(rightCollapsed))
    } catch {
      // Ignore persistence failures in private/sandboxed contexts.
    }
  }, [leftWidth, rightWidth, leftCollapsed, rightCollapsed])
  const showLeftSidebar = useCallback(
    (tab: 'symbols' | 'sheets') => {
      setLeftTab(tab)
      setLeftCollapsed(false)
      setFocusMode(false)
      focusSnapshotRef.current = null
    },
    [setLeftTab, setLeftCollapsed, setFocusMode],
  )

  const toggleLeftSidebar = useCallback(() => {
    setLeftCollapsed((value) => !value)
    setFocusMode(false)
    focusSnapshotRef.current = null
  }, [setLeftCollapsed, setFocusMode])

  const toggleRightSidebar = useCallback(() => {
    setRightCollapsed((value) => !value)
    setFocusMode(false)
    focusSnapshotRef.current = null
  }, [setRightCollapsed, setFocusMode])

  const openRightSidebar = useCallback(
    (tab?: TabKey) => {
      if (tab) setActiveTab(tab)
      setRightCollapsed(false)
      setFocusMode(false)
      focusSnapshotRef.current = null
    },
    [setRightCollapsed, setFocusMode],
  )

  const toggleTreeSidebar = useCallback(() => {
    if (focusMode || leftCollapsed) {
      showLeftSidebar('sheets')
      return
    }
    if (leftTab === 'sheets') setLeftCollapsed(true)
    else setLeftTab('sheets')
  }, [focusMode, leftCollapsed, leftTab, showLeftSidebar, setLeftCollapsed, setLeftTab])

  const toggleFocusMode = useCallback(() => {
    if (focusMode) {
      const snapshot = focusSnapshotRef.current
      if (snapshot) {
        setLeftCollapsed(snapshot.left)
        setRightCollapsed(snapshot.right)
      }
      focusSnapshotRef.current = null
    } else {
      focusSnapshotRef.current = { left: leftCollapsed, right: rightCollapsed }
      setLeftCollapsed(true)
      setRightCollapsed(true)
    }
    setFocusMode((value) => !value)
  }, [focusMode, leftCollapsed, rightCollapsed, setLeftCollapsed, setRightCollapsed, setFocusMode])

  const effectiveDoc = previewDoc ?? doc
  useEffect(() => {
    snapGridRef.current = showGrid
    showGridRef.current = showGrid
    selectedNodeIdsRef.current = selectedNodeIds
    selectedCellIdsRef.current = selectedCellIds
    selectedIdRef.current = selectedId
  }, [showGrid, selectedNodeIds, selectedCellIds, selectedId])

  const {
    sheets,
    resolvedActiveSheetId,
    activeSheet,
    sheetDoc,
    zoomPercent,
    renderLod,
    incomingRefs,
    isSheetEmpty,
    prevSheetIdRef,
    ercIssues,
    ercErrorCount,
    ercWarnCount,
    ercCountBySheet,
    terminalStrips,
    activeStripTag,
    activeStripView,
    activeStripDevice,
    terminalIssues,
    relayStrips,
  } = useDocumentDerivedState({
    doc,
    effectiveDoc,
    previewDoc,
    activeSheetId,
    selectedId,
    selectedStripTag,
    setSelectedStripTag,
    zoomScale,
    fitPending,
    canvasSize,
    documentEpochRef,
    activeSheetIdRef,
  })

  const bumpSheetEditingReset = useCallback(() => {
    setSheetEditingResetKey((k) => k + 1)
  }, [])

  const blockPreviewMutation = useCallback(() => {
    if (!previewDocRef.current) return false
    setStatusMsg(localize('Diff 预览中，请先应用或取消补丁后再编辑。'))
    return true
  }, [previewDocRef])

  const clearPreviewUiState = useCallback(() => {
    pendingFocusIdRef.current = null
    setContextMenu(null)
    setSelectedId(null)
    setSelectedNodeIds([])
    setSelectedCellIds([])
    setTraceFrom('')
    setTraceTo('')
    setTraceResult(null)
    setHighlightedTerminalUnit(null)
  }, [setContextMenu, setSelectedId, setSelectedNodeIds])

  const commitDoc = useCallback(
    (next: ElecanvsDocument, recordHistory = true): boolean => {
      if (blockPreviewMutation()) return false
      commitDocument(syncComboGeometry(next), recordHistory)
      bridgeRevisionRef.current += 1
      return true
    },
    [blockPreviewMutation, commitDocument],
  )

  const commitCommand = useCallback(
    (command: EditorDocumentCommand, recordHistory = true) =>
      commitDoc(applyEditorDocumentCommand(baseDocRef.current, command), recordHistory),
    [baseDocRef, commitDoc],
  )

  const updateBaseDoc = useCallback(
    (updater: (current: ElecanvsDocument) => ElecanvsDocument) => {
      if (blockPreviewMutation()) return
      commitDoc(updater(baseDocRef.current))
    },
    [baseDocRef, blockPreviewMutation, commitDoc],
  )

  const commitWirePatchFromCanvas = useCallback(
    (wireId: string, changes: Partial<Omit<Wire, 'id'>>, message?: string) => {
      if (previewDocRef.current) {
        setStatusMsg(localize('Diff 预览中，请先应用或取消补丁后再调整导线。'))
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
      preserveSelectionOnSyncRef.current = true
      commitDoc({
        ...currentDoc,
        wires: currentDoc.wires.map((w) => (w.id === wireId ? { ...w, ...changes } : w)),
      })
      if (message) setStatusMsg(message)
    },
    [baseDocRef, commitDoc, previewDocRef],
  )

  const handleBridgeDocumentLoaded = useCallback(() => {
    setSampleKey('custom')
  }, [])

  const { requestHostLocalProject, hostLocalProjectSupported } = useDshBridge({
    graphRef,
    docRef,
    baseDocRef,
    previewDocRef,
    bridgeSessionRef,
    bridgeRevisionRef,
    pendingFocusIdRef,
    commitDoc,
    replaceDoc: replaceDocument,
    setActiveSheetId,
    onDocumentLoaded: handleBridgeDocumentLoaded,
    bumpSheetEditingReset,
    previewPatch: previewDocument,
    clearPreview: clearDocumentPreview,
    setPatchJson,
    setPatchMsg,
    setTraceFrom,
    setTraceTo,
    setTraceResult,
    setActiveTab,
    setStatusMsg,
    requestFitView,
  })

  const {
    symbolRegistryRef,
    customSymbols,
    savedDocSnapshotRef,
    saveProjectRef,
    clearLocalProjectBinding,
    localProjectDirName,
    localProjectDirDocumentId,
    localProjectBusy,
    localFolderSupported,
    desktopLibrary,
    desktopLibraryAvailable,
    handleOpenDesktopProject,
    handleRefreshDesktopLibrary,
    pendingDraft,
    setPendingDraft,
    persistenceWarning,
    setPersistenceWarning,
    pendingReplacement,
    setPendingReplacement,
    replacementBusy,
    historyRefreshToken,
    requestReplacement,
    handleImportCustomSymbols,
    handleRemoveCustomSymbol,
    handleSaveGenericComponent,
    handleReplacementSaveAndContinue,
    handleReplacementDiscardAndContinue,
    handleRestoreDraft,
    handleDismissDraft,
    handleImportDocument,
    handleDownloadCurrentIr,
    handleSaveProject,
    handleImportProject,
    handleOpenLocalFolder,
    handleSaveLocalFolder,
    handleProjectFileChange,
    handleRestoreSnapshot,
  } = useProjectIO({
    doc,
    sampleKey,
    docRef,
    baseDocRef,
    previewDocRef,
    hasUserEditedRef,
    graphRef,
    activeSheetIdRef,
    pendingFocusIdRef,
    bridgeRevisionRef,
    blockPreviewMutation,
    commitDoc,
    replaceDocument,
    bumpSheetEditingReset,
    setSampleKey,
    setActiveSheetId,
    setSelectedId,
    setSelectedNodeIds,
    setHighlightedTerminalUnit,
    setTraceResult,
    setStatusMsg,
    t,
    localize,
    hostLocalProjectSupported,
    requestHostLocalProject,
    requestFitView,
  })

  const handleQuickSave = () => {
    if (desktopLibraryAvailable || localFolderSupported) {
      void handleSaveLocalFolder()
      return
    }
    handleSaveProject()
  }

  const handleRefreshDrawing = useCallback(() => {
    graphRef.current?.cleanSelection()
    setSelectedId(null)
    setSelectedNodeIds([])
    setSelectedCellIds([])
    setContextMenu(null)
    setHighlightedTerminalUnit(null)
    setCanvasRefreshToken((value) => value + 1)
    setStatusMsg(localize('图纸已刷新'))
  }, [setSelectedId, setSelectedNodeIds])

  useElecanvsGraph({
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
  })

  // Sync current sheet IR document -> X6 canvas
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    isSyncingRef.current = true
    const normalizedSheetDoc = syncComboGeometry(sheetDoc)
    const docWithMode: ElecanvsDocument = {
      ...normalizedSheetDoc,
      wires: normalizedSheetDoc.wires.map((w) => ({
        ...w,
        routeMode: w.manualRoute && w.vertices?.length ? 'orth' : routeMode,
      })),
    }
    try {
      const docUnchanged = lastSyncedDocRef.current === normalizedSheetDoc
      lastSyncedDocRef.current = normalizedSheetDoc
      // A zoom-driven LOD swap (same document, different detail level) must
      // not clear the current selection.
      const preserveSelection = preserveSelectionOnSyncRef.current || docUnchanged
      preserveSelectionOnSyncRef.current = false
      renderDocumentToGraph(graph, docWithMode, {
        resolveSymbol: (id) => symbolRegistryRef.current.resolve(id),
        preserveSelection,
        lod: renderLod,
        sourceDoc: doc,
      })
    } finally {
      isSyncingRef.current = false
    }
    if (pendingLabelAvoidRef.current) {
      pendingLabelAvoidRef.current = false
      // ELK only places devices; nudge labels off the freshly routed X6 polylines.
      const outcome = resolveLabelAvoidance(normalizedSheetDoc, collectGraphRoutes(graph))
      if (outcome.moved > 0) {
        commitDoc(applyLabelAvoidanceToDoc(baseDocRef.current, outcome.devices))
        setStatusMsg(
          localize('ELK 自动正交布局完成。已自动调整 {n} 个标签位置避开导线。', {
            n: outcome.moved,
          }),
        )
      }
    }
  }, [
    doc,
    sheetDoc,
    routeMode,
    symbolRegistryRef,
    canvasRefreshToken,
    renderLod,
    baseDocRef,
    commitDoc,
  ])

  useEffect(() => {
    if (canvasRefreshToken === 0) return
    const frame = requestAnimationFrame(() => requestFitView())
    return () => cancelAnimationFrame(frame)
  }, [canvasRefreshToken, requestFitView])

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
        const timer = setTimeout(() => requestFitView(), 30)
        return () => clearTimeout(timer)
      }
    }
  }, [resolvedActiveSheetId, sheetDoc, isSheetEmpty, requestFitView, setSelectedId, prevSheetIdRef])

  // Keep browser tab title synchronized with the active document title
  useEffect(() => {
    document.title = `${doc.title || localize('未命名电气图')} — elecanvs`
  }, [doc.title])

  // Initial fit on mount and sample change
  useEffect(() => {
    if (sampleKey === 'custom') return
    const timer = setTimeout(() => requestFitView(), 50)
    return () => clearTimeout(timer)
  }, [sampleKey, requestFitView])

  // Track multi-selection of nodes in the graph for align / distribute / nudge
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    const sync = () => {
      const cells = graph.getSelectedCells()
      const rawIds = cells.map((cell) => cell.id)
      // Touching any member of a combo (or its frame) selects the whole combo,
      // so moving / deleting / grouping operates on the complete unit.
      const expanded = expandComboSelectionIds(baseDocRef.current, rawIds)
      if (expanded !== rawIds) {
        graph.resetSelection(expanded)
        return
      }
      const ids = cells
        .filter((c) => {
          if (!c.isNode()) return false
          const kind = (c.getData() as { kind?: string } | undefined)?.kind
          return kind !== 'device_label' && kind !== 'group_label'
        })
        .map((c) => c.id)
      setSelectedNodeIds(ids)
      setSelectedCellIds(rawIds)
    }
    graph.on('selection:changed', sync)
    sync()
    return () => {
      graph.off('selection:changed', sync)
    }
  }, [baseDocRef, setSelectedNodeIds])

  // Toggle the background grid together with snapping
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    if (showGrid) graph.showGrid()
    else graph.hideGrid()
  }, [showGrid, sampleKey])

  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    const updateZoom = () => {
      setFitPending(false)
      setZoomScale(graph.zoom())
    }
    updateZoom()
    // X6 emits `scale` (not `scale:change`) whenever zoom/zoomToFit changes the transform.
    graph.on('scale', updateZoom)
    return () => {
      graph.off('scale', updateZoom)
    }
  }, [setFitPending])

  // Keyboard shortcuts: undo/redo, zoom, nudge, align, grid, help
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      // Save / find work even while typing inside an input.
      if (mod && e.shiftKey && key === 's') {
        e.preventDefault()
        saveProjectRef.current?.()
        return
      }
      if (mod && key === 's') {
        e.preventDefault()
        const current = baseDocRef.current
        const safeTitle = (current.title || current.id || 'elecanvs').replace(/[\\/:*?"<>|]+/g, '_')
        const filename = `${safeTitle}.elecanvs.json`
        downloadText(filename, JSON.stringify(current, null, 2), 'application/json')
        setStatusMsg(localize('已保存当前图纸：{file}', { file: filename }))
        return
      }
      if (mod && key === 'f') {
        e.preventDefault()
        const input = document.querySelector<HTMLInputElement>('.sidebar-search')
        input?.focus()
        input?.select()
        return
      }
      if (mod && key === 'k') {
        const openModal = document.querySelector('[aria-modal="true"]')
        if (openModal && !openModal.classList.contains('command-palette')) return
        e.preventDefault()
        setCommandPaletteOpen((open) => !open)
        return
      }
      if (mod && e.key === '\\') {
        e.preventDefault()
        toggleFocusMode()
        return
      }
      const target = e.target as HTMLElement | null
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      )
        return
      if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        // X6's keyboard plugin only fires when the graph container is focused.
        // After clicking toolbar / inspector buttons focus stays on the button,
        // so route Delete/Backspace to the same handler from the window instead.
        if (document.querySelector('[aria-modal="true"]')) return
        if (document.activeElement === graphRef.current?.container) return
        e.preventDefault()
        deleteSelectionRef.current?.()
        return
      }
      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undoRef.current?.()
      } else if (mod && ((key === 'z' && e.shiftKey) || key === 'y')) {
        e.preventDefault()
        redoRef.current?.()
      } else if (mod && key === 'c') {
        if (
          selectedNodeIdsRef.current.length === 0 &&
          selectedCellIdsRef.current.length === 0 &&
          !selectedIdRef.current
        )
          return
        e.preventDefault()
        copySelectionRef.current?.()
      } else if (mod && key === 'v') {
        if (!clipboardRef.current) return
        e.preventDefault()
        pasteSelectionRef.current?.()
      } else if (mod && key === 'd') {
        if (
          selectedNodeIdsRef.current.length === 0 &&
          selectedCellIdsRef.current.length === 0 &&
          !selectedIdRef.current
        )
          return
        e.preventDefault()
        duplicateSelectionRef.current?.()
      } else if (mod && e.key === '0') {
        e.preventDefault()
        graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 })
      } else if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        graphRef.current?.zoom(0.15)
      } else if (mod && e.key === '-') {
        e.preventDefault()
        graphRef.current?.zoom(-0.15)
      } else if (mod && key === 'a') {
        e.preventDefault()
        const graph = graphRef.current
        if (graph) {
          graph.select(
            graph
              .getNodes()
              .filter(
                (node) =>
                  !['device_label', 'group_label'].includes(
                    (node.getData() as { kind?: string } | undefined)?.kind ?? '',
                  ),
              ),
          )
        }
      } else if (e.altKey && key === 'a') {
        e.preventDefault()
        handleAlignRef.current?.('left')
      } else if (
        !mod &&
        !e.altKey &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      ) {
        if (selectedNodeIdsRef.current.length === 0) return
        e.preventDefault()
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
        nudgeSelectedRef.current?.(dx, dy)
      } else if (!mod && !e.altKey && e.key === '?') {
        e.preventDefault()
        setShortcutsOpen((v) => !v)
      } else if (!mod && !e.altKey && key === 'g') {
        e.preventDefault()
        const next = !showGridRef.current
        showGridRef.current = next
        setShowGrid(next)
        setStatusMsg(next ? t('statusbar.gridOn') : t('statusbar.gridOff'))
      } else if (e.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false)
          return
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false)
          return
        }
        graphRef.current?.cleanSelection()
        setSelectedId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    baseDocRef,
    saveProjectRef,
    t,
    lang,
    shortcutsOpen,
    commandPaletteOpen,
    toggleFocusMode,
    setSelectedId,
    deleteSelectionRef,
  ])

  // Validate highlighted terminal unit when doc or active strip changes
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 仅在端口列表实际变化时返回新值，未变化返回 prev 不触发渲染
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

  const {
    jumpToSheet,
    handleSelectSheet,
    handleAddSheet,
    handleRenameSheet,
    handleRemoveSheet,
    handleDuplicateSheet,
    handleReorderSheet,
    handleAddChildSheet,
    handleSetSheetParent,
    handleDeleteSheetHierarchical,
    handleEnterSubdiagram,
    handleWrapAsSubdiagram,
    handleCreateSubsheetView,
    handleEnsureSubsheetInterfaces,
    handleConvertSubsheetViewToComponent,
  } = useSheetNavigation({
    doc,
    docRef,
    baseDocRef,
    activeSheetIdRef,
    graphRef,
    resolvedActiveSheetId,
    blockPreviewMutation,
    commitDoc,
    setActiveSheetId,
    setSelectedId,
    setSelectedNodeIds,
    setHighlightedTerminalUnit,
    pendingFocusIdRef,
    selectedIdRef,
    selectedNodeIdsRef,
    bumpSheetEditingReset,
    setStatusMsg,
    lang,
    t,
    localize,
  })
  useEffect(() => {
    jumpToSheetRef.current = jumpToSheet
  }, [jumpToSheet])

  const handleToggleGrid = () => {
    const next = !showGrid
    setShowGrid(next)
    setStatusMsg(next ? t('statusbar.gridOn') : t('statusbar.gridOff'))
  }

  const handleRenameDocument = (nextTitle: string) => {
    if (blockPreviewMutation()) return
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
    setStatusMsg(localize('已将图纸重命名为：{title}', { title: trimmed }))
  }

  const handleWireSettingsChange = (patch: {
    wireClearance?: number
    wireSpacing?: number
    wireStrokeWidth?: number | null
  }) => {
    if (blockPreviewMutation()) return
    const current = baseDocRef.current
    const metadata = { ...current.metadata }
    const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
    if ('wireClearance' in patch) {
      if (patch.wireClearance === undefined) delete metadata.wireClearance
      else
        metadata.wireClearance = clamp(patch.wireClearance, MIN_WIRE_CLEARANCE, MAX_WIRE_CLEARANCE)
    }
    if ('wireSpacing' in patch) {
      if (patch.wireSpacing === undefined) delete metadata.wireSpacing
      else metadata.wireSpacing = clamp(patch.wireSpacing, MIN_WIRE_SPACING, MAX_WIRE_SPACING)
    }
    if ('wireStrokeWidth' in patch) {
      if (patch.wireStrokeWidth === undefined || patch.wireStrokeWidth === null) {
        delete metadata.wireStrokeWidth
      } else {
        metadata.wireStrokeWidth = clamp(
          patch.wireStrokeWidth,
          MIN_WIRE_STROKE_WIDTH,
          MAX_WIRE_STROKE_WIDTH,
        )
      }
    }
    metadata.updatedAt = new Date().toISOString()
    preserveSelectionOnSyncRef.current = true
    commitDoc({ ...current, metadata })
    setStatusMsg(localize('走线设置已更新。'))
  }

  const applySample = (key: SampleKey) => {
    if (blockPreviewMutation()) return
    const next = structuredClone(SAMPLE_DOCS[key])
    clearLocalProjectBinding()
    setSampleKey(key)
    replaceDocument(next)
    setActiveSheetId(getDefaultSheetId(next))
    bumpSheetEditingReset()
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setTraceResult(null)
    setPatchMsg('')
    setTraceFrom(next.devices[0]?.tag ?? '')
    setTraceTo('')
    savedDocSnapshotRef.current = JSON.stringify(next)
    const preset = DEFAULT_PATCH_PRESETS.find((p) => p.domain === key)
    if (preset) setPatchJson(JSON.stringify(preset.ops, null, 2))
    setStatusMsg(localize('已加载示例：{title}', { title: next.title }))
    requestFitView(40)
  }

  const switchSample = (key: DocumentSourceKey) => {
    if (key === 'custom') return
    const next = SAMPLE_DOCS[key]
    requestReplacement(localize('示例：{title}', { title: next.title }), () => applySample(key))
  }

  const applyTemplate = (nextDoc: ElecanvsDocument, _templateKey: TemplateKey | null) => {
    if (blockPreviewMutation()) return
    setTemplatesOpen(false)
    setPendingDraft(null)
    clearLocalProjectBinding()
    setSampleKey('custom')
    replaceDocument(nextDoc, { hasUserEdited: true })
    bridgeRevisionRef.current += 1
    setActiveSheetId(getDefaultSheetId(nextDoc))
    bumpSheetEditingReset()
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setSelectedNodeIds([])
    setSelectedCellIds([])
    setShortcutsOpen(false)
    setHighlightedTerminalUnit(null)
    setTraceResult(null)
    setTraceFrom(nextDoc.devices[0]?.tag ?? '')
    setTraceTo('')
    setPatchMsg('')
    savedDocSnapshotRef.current = JSON.stringify(nextDoc)
    setStatusMsg(localize('已从模板创建：{title}', { title: nextDoc.title }))
    requestFitView(40)
  }

  const handleCreateFromTemplate = (nextDoc: ElecanvsDocument, templateKey: TemplateKey | null) => {
    setTemplatesOpen(false)
    requestReplacement(localize('模板：{title}', { title: nextDoc.title }), () =>
      applyTemplate(nextDoc, templateKey),
    )
  }

  const {
    handleCopySelection,
    handlePasteSelection,
    handleDuplicateSelection,
    handleAddSymbol,
    handleAddText,
    handleAddNotePoint,
    handleDeleteSelected,
    handleAlign,
    handleDistribute,
    nudgeSelected,
  } = useCanvasCommands({
    doc,
    sheetDoc,
    sheets,
    baseDocRef,
    activeSheetIdRef,
    graphRef,
    symbolRegistryRef,
    selectedId,
    selectedIdRef,
    selectedNodeIdsRef,
    selectedCellIdsRef,
    showGridRef,
    resolvedActiveSheetId,
    blockPreviewMutation,
    commitDoc,
    clipboardRef,
    setHasClipboard,
    setSelectedId,
    setSelectedNodeIds,
    setActiveTab,
    setStatusMsg,
    lang,
    t,
    localize,
  })

  useEffect(() => {
    copySelectionRef.current = handleCopySelection
    pasteSelectionRef.current = handlePasteSelection
    duplicateSelectionRef.current = handleDuplicateSelection
    onContextMenuRef.current = (state) => {
      setContextMenu(state)
    }
  }, [handleCopySelection, handlePasteSelection, handleDuplicateSelection])

  const handleCreateCombo = useCallback(() => {
    const cells = graphRef.current?.getSelectedCells() ?? []
    const result = createComboGroup(
      baseDocRef.current,
      cells.map((cell) => cell.id),
    )
    if (!result.group) {
      setStatusMsg(
        localize(
          result.reason === 'already-grouped'
            ? '选中的对象已属于某个组合；请先取消组合'
            : '请至少选择 2 个元件或导线再创建组合',
        ),
      )
      return
    }
    preserveSelectionOnSyncRef.current = true
    commitDoc(result.doc)
    setStatusMsg(
      localize('已创建组合「{label}」：{n} 个成员', {
        label: result.group.label,
        n: result.group.memberIds.length,
      }),
    )
  }, [baseDocRef, commitDoc])

  const handleDetachCombo = useCallback(() => {
    const current = baseDocRef.current
    const selected = new Set(selectedCellIds)
    const combos = (current.groups ?? []).filter(
      (group): group is ComboGroup =>
        isComboGroup(group) && group.memberIds.some((id) => selected.has(id)),
    )
    if (combos.length === 0) return
    let next = current
    let count = 0
    for (const combo of combos) {
      next = removeComboGroup(next, combo.id)
      count += combo.memberIds.length
    }
    preserveSelectionOnSyncRef.current = true
    commitDoc(next)
    setStatusMsg(localize('已取消组合：{n} 个成员已保留', { n: count }))
  }, [baseDocRef, commitDoc, selectedCellIds])

  const handleExportBookletPdf = async () => {
    setStatusMsg(lang === 'en' ? 'Generating PDF booklet...' : '正在生成整本矢量 PDF...')
    const currentDoc = effectiveDoc
    const host = document.createElement('div')
    host.style.position = 'fixed'
    host.style.left = '-10000px'
    host.style.top = '-10000px'
    host.style.width = '1200px'
    host.style.height = '800px'
    host.style.opacity = '0'
    host.style.pointerEvents = 'none'
    document.body.appendChild(host)
    let tempGraph: Graph | null = null
    try {
      tempGraph = new Graph({
        container: host,
        width: 1200,
        height: 800,
        async: false,
        background: { color: '#ffffff' },
      })
      tempGraph.use(new Export())
      const result = await exportBookletPdf(
        currentDoc,
        async (sheetId) => {
          const single = filterDocumentBySheet(currentDoc, sheetId, {
            includeCrossSheetBoundary: false,
          })
          if (
            single.devices.length === 0 &&
            !single.groups?.length &&
            !single.references?.length &&
            !single.powerBuses?.length
          ) {
            return null
          }
          renderDocumentToGraph(
            tempGraph!,
            {
              ...single,
              wires: single.wires.map((w) => ({
                ...w,
                routeMode: w.manualRoute && w.vertices?.length ? 'orth' : routeMode,
              })),
            },
            { resolveSymbol: (id) => symbolRegistryRef.current.resolve(id) },
          )
          return generateGraphSvg(tempGraph!)
        },
        doc.title || doc.id,
      )
      setStatusMsg(result.message)
    } catch (err) {
      setStatusMsg(
        localize('导出 PDF 失败：{msg}', {
          msg: err instanceof Error ? err.message : String(err),
        }),
      )
    } finally {
      tempGraph?.dispose()
      host.remove()
    }
  }

  const reconcileUiAfterHistory = (nextDoc: ElecanvsDocument) => {
    const nextUi = reconcileEditorTransientUiState(nextDoc, {
      activeSheetId: resolvedActiveSheetId,
      selectedId,
      selectedNodeIds,
      traceFrom,
      traceTo,
      traceResult,
      highlightedTerminalUnit,
    })
    const sheetChanged = nextUi.activeSheetId !== resolvedActiveSheetId
    const selectionInvalidated =
      sheetChanged ||
      nextUi.selectedId !== selectedId ||
      nextUi.selectedNodeIds.length !== selectedNodeIds.length ||
      nextUi.selectedNodeIds.some((id, index) => id !== selectedNodeIds[index])

    if (sheetChanged) setActiveSheetId(nextUi.activeSheetId)
    activeSheetIdRef.current = nextUi.activeSheetId
    pendingFocusIdRef.current = null
    setContextMenu(null)
    setTraceFrom(nextUi.traceFrom)
    setTraceTo(nextUi.traceTo)
    setTraceResult(null)
    setHighlightedTerminalUnit(null)
    bumpSheetEditingReset()

    if (selectionInvalidated) {
      setSelectedId(null)
      setSelectedNodeIds([])
      setSelectedCellIds([])
      selectedIdRef.current = null
      selectedNodeIdsRef.current = []
      graphRef.current?.cleanSelection()
    }
  }

  const handleUndo = () => {
    if (blockPreviewMutation()) return
    const next = undoDocument()
    if (!next) return
    reconcileUiAfterHistory(next.doc)
    bridgeRevisionRef.current += 1
  }

  const handleRedo = () => {
    if (blockPreviewMutation()) return
    const next = redoDocument()
    if (!next) return
    reconcileUiAfterHistory(next.doc)
    bridgeRevisionRef.current += 1
  }
  useEffect(() => {
    undoRef.current = handleUndo
    redoRef.current = handleRedo
  })

  const handleAutoLayout = async () => {
    if (layoutBusyRef.current) return
    if (previewDocRef.current) {
      setStatusMsg(localize('请先应用或取消 AI 补丁预览，再执行自动布局。'))
      return
    }
    layoutBusyRef.current = true
    setLayoutBusy(true)
    const sourceDoc = baseDocRef.current
    const sourcePreview = previewDocRef.current
    const sourceSheetId = activeSheetIdRef.current
    const sourceEpoch = documentEpochRef.current
    try {
      setStatusMsg(localize('正在使用 ELK (elkjs) 计算正交布局...'))
      const token = captureLayoutToken({
        baseDoc: sourceDoc,
        previewDoc: sourcePreview,
        activeSheetId: sourceSheetId,
        epoch: sourceEpoch,
      })
      await runGuardedLayout({
        token,
        isCurrent: (candidate) =>
          isLayoutTokenCurrent(candidate, {
            baseDoc: baseDocRef.current,
            previewDoc: previewDocRef.current,
            activeSheetId: activeSheetIdRef.current,
            epoch: documentEpochRef.current,
          }),
        layout: runElkAutoLayout,
        apply: (laidOut) => {
          pendingLabelAvoidRef.current = true
          commitDoc(laidOut)
          requestFitView(50)
          setStatusMsg(localize('ELK 自动正交布局完成。'))
        },
        onStale: () => {
          setStatusMsg(localize('文档已变化，已丢弃过期的自动布局结果。'))
        },
      })
    } catch (error) {
      setStatusMsg(
        localize('ELK 自动布局失败：{msg}', {
          msg: error instanceof Error ? error.message : String(error),
        }),
      )
    } finally {
      layoutBusyRef.current = false
      setLayoutBusy(false)
    }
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

  const handleExportPdf = async () => {
    const graph = graphRef.current
    if (!graph) return
    setStatusMsg(localize('正在生成 PDF...'))
    const result = await exportGraphPdf(graph, doc.title || doc.id)
    setStatusMsg(result.message)
  }

  const handleRunTrace = () => {
    if (!traceFrom) return
    if (traceTo.trim()) {
      const path = tracePath(effectiveDoc, traceFrom, traceTo.trim())
      setTraceResult(path)
      setStatusMsg(
        path
          ? path.summary
          : localize('未找到从 {from} 到 {to} 的电气通路', { from: traceFrom, to: traceTo }),
      )
    } else {
      const res = traceConnectedComponent(effectiveDoc, traceFrom)
      setTraceResult(res)
      setStatusMsg(res.summary)
    }
  }

  const handlePreviewPatch = () => {
    if (previewDocRef.current) {
      setPatchMsg(localize('请先应用或取消当前 AI 补丁预览，再生成新的预览。'))
      setStatusMsg(localize('Diff 预览中，请先应用或取消补丁后再编辑。'))
      return
    }
    try {
      const ops = JSON.parse(patchJson) as PatchOperation[]
      const res = applyPatchAtomic(doc, ops)
      if (res.errors.length > 0) {
        setPatchMsg(localize('补丁存在错误：\n{errors}', { errors: res.errors.join('\n') }))
        return
      }
      previewDocument(res.document, res.diff)
      setPatchMsg(
        localize('预览成功：{summary}（绿色为新增，琥珀色为修改）。', {
          summary: res.diff.summary,
        }),
      )
      setStatusMsg(localize('AI 补丁 Diff 预览中：{summary}', { summary: res.diff.summary }))
      requestFitView(60)
    } catch (e) {
      setPatchMsg(localize('JSON 解析失败：{msg}', { msg: (e as Error).message }))
    }
  }

  const handleApplyPreview = () => {
    if (!previewDocRef.current) return
    applyPreviewDocument()
    bridgeRevisionRef.current += 1
    clearPreviewUiState()
    setPatchMsg(localize('已应用 AI 补丁并写入当前图纸历史记录。'))
    setStatusMsg(localize('已应用 AI 补丁，ERC 规则已自动重新校核。'))
  }

  const handleRejectPreview = () => {
    if (!previewDocRef.current) return
    clearDocumentPreview()
    clearPreviewUiState()
    setPatchMsg(localize('已放弃 Diff 预览，恢复原图纸。'))
    setStatusMsg(localize('已取消 AI 补丁预览。'))
  }

  const { ensureNodeVisible, ensureNodeInArea, focusIssue } = useCanvasNavigation({
    graphRef,
    effectiveDoc,
    selectedId,
    resolvedActiveSheetId,
    jumpToSheet,
    setSelectedId,
    localize,
  })

  useEffect(() => {
    handleAlignRef.current = handleAlign
    nudgeSelectedRef.current = (dx, dy) => {
      if (nudgeSelected(dx, dy)) preserveSelectionOnSyncRef.current = true
    }
  })

  const selectedDevice: Device | undefined = effectiveDoc.devices.find((d) => d.id === selectedId)
  const activeRelayDevice = isRelayStripDevice(selectedDevice) ? selectedDevice : undefined
  const selectedWire: Wire | undefined = effectiveDoc.wires.find((w) => w.id === selectedId)
  const selectedGroup: GroupBox | undefined = effectiveDoc.groups?.find((g) => g.id === selectedId)
  const selectedReference: CrossSheetReference | undefined = effectiveDoc.references?.find(
    (r) => r.id === selectedId,
  )
  const selectedPowerBus: PowerBus | undefined = effectiveDoc.powerBuses?.find(
    (b) => b.id === selectedId,
  )

  const summary = useMemo(() => summarizeDocument(effectiveDoc), [effectiveDoc])

  const selectedCellSet = new Set(selectedCellIds)
  const comboGroupsForSelection = (doc.groups ?? []).filter(
    (group): group is ComboGroup =>
      isComboGroup(group) && group.memberIds.some((id) => selectedCellSet.has(id)),
  )
  const groupedMemberIds = new Set(comboGroupsForSelection.flatMap((group) => group.memberIds))
  const selectedDeviceWireIds = selectedCellIds.filter(
    (id) =>
      doc.devices.some((device) => device.id === id) || doc.wires.some((wire) => wire.id === id),
  )
  const canCreateCombo =
    selectedDeviceWireIds.length >= 2 &&
    selectedDeviceWireIds.length === selectedCellIds.length &&
    selectedDeviceWireIds.every((id) => !groupedMemberIds.has(id))

  const commandItems: CommandPaletteItem[] = [
    {
      id: 'new-drawing',
      label: t('topbar.newCanvas'),
      description: t('topbar.newCanvasTitle'),
      group: 'file',
      keywords: '新建 图纸 create new drawing blank',
      icon: <FilePlus2 size={15} aria-hidden="true" />,
      onSelect: () => setTemplatesOpen(true),
    },
    {
      id: 'templates',
      label: t('topbar.templates'),
      description: t('topbar.templatesTitle'),
      group: 'file',
      keywords: '模板 示例 template gallery',
      icon: <LayoutTemplate size={15} aria-hidden="true" />,
      onSelect: () => setTemplatesOpen(true),
    },
    {
      id: 'open-project',
      label: lang === 'zh' ? '打开项目包' : 'Open project package',
      description: lang === 'zh' ? '导入 .elecanvs 项目文件' : 'Import an .elecanvs project file',
      group: 'file',
      keywords: '导入 打开 项目 import open project elecanvs',
      icon: <FolderOpen size={15} aria-hidden="true" />,
      onSelect: () => projectFileInputRef.current?.click(),
    },
    {
      id: 'save-project',
      label: t('topbar.saveProject'),
      description: t('topbar.saveProjectTitle'),
      group: 'file',
      shortcut: '⇧⌘S',
      keywords: '保存 项目 包 save project package',
      icon: <Package size={15} aria-hidden="true" />,
      onSelect: handleSaveProject,
    },
    {
      id: 'export-svg',
      label: t('topbar.exportSvg'),
      group: 'file',
      keywords: '导出 svg export vector',
      icon: <FileCode2 size={15} aria-hidden="true" />,
      onSelect: handleExportSvg,
    },
    {
      id: 'export-png',
      label: t('topbar.exportPng'),
      group: 'file',
      keywords: '导出 png export image',
      icon: <ImageIcon size={15} aria-hidden="true" />,
      onSelect: handleExportPng,
    },
    {
      id: 'export-pdf',
      label: t('topbar.exportPdf'),
      group: 'file',
      keywords: '导出 pdf export document',
      icon: <FileText size={15} aria-hidden="true" />,
      onSelect: handleExportPdf,
    },
    {
      id: 'sample-10kv',
      label: t('topbar.sample10kv'),
      group: 'examples',
      keywords: '10kv 示例 example 高压',
      onSelect: () => switchSample('10kv'),
    },
    {
      id: 'sample-cabinet',
      label: t('topbar.sampleCabinet'),
      group: 'examples',
      keywords: 'cabinet 示例 example 柜内',
      onSelect: () => switchSample('cabinet'),
    },
    {
      id: 'sample-robotics',
      label: t('topbar.sampleRobotics'),
      group: 'examples',
      keywords: 'robot robotics 机器人 示例 example',
      onSelect: () => switchSample('robotics'),
    },
    {
      id: 'sample-nested',
      label: lang === 'zh' ? '示例：层级柜内端子接线图' : 'Sample: nested cabinet terminal wiring',
      group: 'examples',
      keywords: 'nested 层级 子图 示例 example',
      onSelect: () => switchSample('nested-cabinet'),
    },
    {
      id: 'zoom-in',
      label: t('topbar.zoomIn'),
      shortcut: '⌘+',
      group: 'view',
      keywords: '放大 视图 zoom in',
      icon: <Plus size={15} aria-hidden="true" />,
      onSelect: () => graphRef.current?.zoom(0.15),
    },
    {
      id: 'zoom-out',
      label: t('topbar.zoomOut'),
      shortcut: '⌘-',
      group: 'view',
      keywords: '缩小 视图 zoom out',
      icon: <Minus size={15} aria-hidden="true" />,
      onSelect: () => graphRef.current?.zoom(-0.15),
    },
    {
      id: 'zoom-fit',
      label: t('topbar.zoomFit'),
      shortcut: '⌘0',
      group: 'view',
      keywords: '适应 画布 视图 fit view',
      icon: <Maximize2 size={15} aria-hidden="true" />,
      onSelect: () => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }),
    },
    {
      id: 'toggle-grid',
      label: t('topbar.gridTitle'),
      shortcut: 'G',
      group: 'view',
      keywords: '网格 吸附 grid snap',
      icon: <Grid3X3 size={15} aria-hidden="true" />,
      active: showGrid,
      onSelect: handleToggleGrid,
    },
    {
      id: 'toggle-minimap',
      label: minimapOpen ? t('canvas.minimapHide') : t('canvas.minimapShow'),
      group: 'view',
      keywords: '小地图 minimap map',
      icon: <MapIcon size={15} aria-hidden="true" />,
      active: minimapOpen,
      onSelect: () => setMinimapOpen((open) => !open),
    },
    {
      id: 'show-symbols',
      label: t('shell.symbols'),
      group: 'panels',
      keywords: '符号 元件 库 symbols palette library',
      icon: <Shapes size={15} aria-hidden="true" />,
      active: !leftCollapsed && leftTab === 'symbols',
      onSelect: () => showLeftSidebar('symbols'),
    },
    {
      id: 'show-sheets',
      label: t('shell.sheets'),
      group: 'panels',
      keywords: '目录 图纸 树 sheets tree',
      icon: <FolderTree size={15} aria-hidden="true" />,
      active: sheetTreeOpen,
      onSelect: () => showLeftSidebar('sheets'),
    },
    {
      id: 'toggle-left',
      label: t('shell.toggleLeft'),
      group: 'panels',
      keywords: '折叠 左侧栏 left sidebar collapse',
      icon: <PanelLeftOpen size={15} aria-hidden="true" />,
      onSelect: toggleLeftSidebar,
    },
    {
      id: 'toggle-right',
      label: t('shell.toggleRight'),
      group: 'panels',
      keywords: '折叠 右侧栏 属性 inspector right sidebar collapse',
      icon: <PanelRightOpen size={15} aria-hidden="true" />,
      onSelect: toggleRightSidebar,
    },
    {
      id: 'inspector',
      label: t('shell.inspector'),
      group: 'panels',
      keywords: '属性 追踪 erc 端子排 inspector',
      icon: <LayoutGrid size={15} aria-hidden="true" />,
      onSelect: () => openRightSidebar(),
    },
    {
      id: 'import-export',
      label: t('topbar.importExport'),
      group: 'panels',
      keywords: '导入 导出 import export io',
      icon: <Download size={15} aria-hidden="true" />,
      onSelect: () => openRightSidebar('io'),
    },
    {
      id: 'history',
      label: t('topbar.history'),
      group: 'history',
      keywords: '历史 版本 快照 history versions',
      icon: <History size={15} aria-hidden="true" />,
      onSelect: () => setHistoryOpen(true),
    },
    {
      id: 'undo',
      label: t('topbar.undo'),
      shortcut: '⌘Z',
      group: 'history',
      keywords: '撤销 undo',
      icon: <Undo2 size={15} aria-hidden="true" />,
      onSelect: handleUndo,
    },
    {
      id: 'redo',
      label: t('topbar.redo'),
      shortcut: '⇧⌘Z',
      group: 'history',
      keywords: '重做 redo',
      icon: <Redo2 size={15} aria-hidden="true" />,
      onSelect: handleRedo,
    },
    {
      id: 'language',
      label: lang === 'zh' ? 'Switch to English' : '切换到中文',
      group: 'settings',
      keywords: '语言 中文 英文 language english chinese',
      icon: <Languages size={15} aria-hidden="true" />,
      onSelect: toggleLang,
    },
    {
      id: 'theme',
      label: theme === 'light' ? t('topbar.themeToDark') : t('topbar.themeToLight'),
      group: 'settings',
      keywords: '主题 深色 浅色 theme dark light',
      icon:
        theme === 'light' ? (
          <Moon size={15} aria-hidden="true" />
        ) : (
          <Sun size={15} aria-hidden="true" />
        ),
      onSelect: toggleTheme,
    },
    {
      id: 'focus-mode',
      label: t('topbar.focusMode'),
      shortcut: '⌘\\',
      group: 'settings',
      keywords: '专注 模式 focus mode',
      icon: <Focus size={15} aria-hidden="true" />,
      active: focusMode,
      onSelect: toggleFocusMode,
    },
    {
      id: 'shortcuts',
      label: t('topbar.shortcuts'),
      shortcut: '?',
      group: 'settings',
      keywords: '快捷键 帮助 keyboard shortcuts help',
      icon: <Keyboard size={15} aria-hidden="true" />,
      onSelect: () => setShortcutsOpen(true),
    },
  ]

  return (
    <div
      className="app-shell"
      style={
        {
          '--shell-left-width': `${leftWidth}px`,
          '--shell-right-width': `${rightWidth}px`,
        } as CSSProperties
      }
    >
      <input
        ref={projectFileInputRef}
        id="project-file-input"
        type="file"
        accept=".elecanvs,application/json"
        hidden
        data-testid="project-file-input"
        onChange={(event) => void handleProjectFileChange(event)}
      />
      <TopBar
        title={doc.title}
        onTitleChange={handleRenameDocument}
        sample={sampleKey}
        onSampleChange={switchSample}
        routeMode={routeMode}
        onRouteModeChange={setRouteMode}
        wireClearance={getWireClearance(doc.metadata)}
        wireSpacing={getWireSpacing(doc.metadata)}
        wireStrokeWidth={getDefaultWireStrokeWidth(doc.metadata)}
        onWireSettingsChange={handleWireSettingsChange}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onAddText={handleAddText}
        onLayout={handleAutoLayout}
        layoutBusy={layoutBusy}
        onNewCanvas={() => setTemplatesOpen(true)}
        onOpenTemplates={() => setTemplatesOpen(true)}
        onOpenImportExport={() => openRightSidebar('io')}
        onOpenCommands={() => setCommandPaletteOpen(true)}
        onToggleFocusMode={toggleFocusMode}
        focusMode={focusMode}
        theme={theme}
        onToggleTheme={toggleTheme}
        onExportSvg={handleExportSvg}
        onExportPng={handleExportPng}
        onExportPdf={handleExportPdf}
        historyOpen={historyOpen}
        onToggleHistory={() => setHistoryOpen((open) => !open)}
        onSaveProject={handleSaveProject}
        onQuickSave={handleQuickSave}
        saveBusy={localProjectBusy}
        onRefreshDrawing={handleRefreshDrawing}
        onToggleLanguage={toggleLang}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <div
        className={`workspace${leftCollapsed ? ' shell-left-collapsed' : ''}${rightCollapsed ? ' shell-right-collapsed' : ''}${sheetTreeOpen ? ' with-sheet-tree' : ''}`}
      >
        <aside
          id="left-sidebar"
          className="sidebar shell-left-sidebar"
          aria-label={t('shell.leftSidebar')}
        >
          {leftCollapsed ? (
            <div className="sidebar-collapsed-content">
              <button
                type="button"
                className="tb-btn icon-only"
                onClick={() => showLeftSidebar('symbols')}
                title={t('shell.expandLeft')}
                aria-label={t('shell.symbols')}
              >
                <Shapes size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="tb-btn icon-only"
                onClick={() => showLeftSidebar('sheets')}
                title={t('shell.sheets')}
                aria-label={t('shell.sheets')}
              >
                <FolderTree size={17} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              <div className="sidebar-tabs" role="tablist" aria-label={t('shell.leftSidebar')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={leftTab === 'symbols'}
                  className={`sidebar-tab${leftTab === 'symbols' ? ' is-active' : ''}`}
                  onClick={() => setLeftTab('symbols')}
                >
                  <Shapes size={14} aria-hidden="true" />
                  <span>{t('shell.symbols')}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={leftTab === 'sheets'}
                  className={`sidebar-tab${leftTab === 'sheets' ? ' is-active' : ''}`}
                  onClick={() => setLeftTab('sheets')}
                >
                  <FolderTree size={14} aria-hidden="true" />
                  <span>{t('shell.sheets')}</span>
                </button>
              </div>
              <div className="sidebar-body">
                {leftTab === 'symbols' ? (
                  <div className="symbol-sidebar">
                    <SymbolPalette
                      customSymbols={customSymbols}
                      onAddSymbol={(symbolId) => handleAddSymbol(symbolId)}
                      onAddText={handleAddText}
                      onAddNotePoint={handleAddNotePoint}
                      onImportCustomSymbols={handleImportCustomSymbols}
                      onRemoveCustomSymbol={handleRemoveCustomSymbol}
                    />
                  </div>
                ) : (
                  <SheetTree
                    open
                    doc={effectiveDoc}
                    activeSheetId={resolvedActiveSheetId}
                    ercCountBySheet={ercCountBySheet}
                    onSelectSheet={(sheetId) => jumpToSheet(sheetId)}
                    onAddChildSheet={handleAddChildSheet}
                    onRenameSheet={handleRenameSheet}
                    onSetSheetParent={handleSetSheetParent}
                    onDeleteSheet={handleDeleteSheetHierarchical}
                    onClose={() => setLeftCollapsed(true)}
                  />
                )}
              </div>
              <button
                type="button"
                className="sidebar-collapse"
                onClick={toggleLeftSidebar}
                title={t('shell.collapseLeft')}
                aria-label={t('shell.collapseLeft')}
              >
                <PanelLeftOpen size={15} aria-hidden="true" />
                <span className="sidebar-collapse-label">{t('shell.collapseLeft')}</span>
              </button>
            </>
          )}
        </aside>
        <SidebarResizeHandle
          side="left"
          value={leftWidth}
          min={200}
          max={320}
          label={t('shell.resizeLeft')}
          onChange={setLeftWidth}
        />
        <button
          type="button"
          className="sidebar-edge-toggle"
          onClick={toggleLeftSidebar}
          title={leftCollapsed ? t('shell.expandLeft') : t('shell.collapseLeft')}
          aria-label={leftCollapsed ? t('shell.expandLeft') : t('shell.collapseLeft')}
          aria-expanded={!leftCollapsed}
          aria-controls="left-sidebar"
          data-testid="left-sidebar-edge-toggle"
        >
          {leftCollapsed ? (
            <ChevronRight size={15} aria-hidden="true" />
          ) : (
            <ChevronLeft size={15} aria-hidden="true" />
          )}
        </button>

        <main className="canvas-wrap">
          <SheetBreadcrumb
            doc={effectiveDoc}
            activeSheetId={resolvedActiveSheetId}
            treeOpen={sheetTreeOpen}
            onSelectSheet={(sheetId) => {
              jumpToSheet(sheetId)
            }}
            onJumpToParentBlock={(parentSheetId, deviceId) => {
              jumpToSheet(parentSheetId, { focusCellId: deviceId })
            }}
            onToggleTree={toggleTreeSidebar}
          />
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
            <CanvasToolbar
              selectedCount={selectedNodeIds.length}
              selectionCount={selectedCellIds.length}
              canCreateCombo={canCreateCombo}
              comboCount={comboGroupsForSelection.length}
              onAlign={handleAlign}
              onDistribute={handleDistribute}
              onCreateCombo={handleCreateCombo}
              onDetachCombo={handleDetachCombo}
            />
            {isSheetEmpty && (
              <div className="empty-sheet-hint">
                {t('canvas.empty', { id: activeSheet.id, name: activeSheet.name })}
              </div>
            )}
            <div className="canvas-overlay">
              {pendingDraft && (
                <div className="pill info" role="status">
                  <span>
                    {lang === 'en'
                      ? `Unsaved draft found: ${pendingDraft.doc.title} (${new Date(pendingDraft.savedAt).toLocaleString('en-US')})`
                      : `发现上次未保存草稿：${pendingDraft.doc.title}（${new Date(pendingDraft.savedAt).toLocaleString('zh-CN')}）`}
                  </span>
                  <button type="button" onClick={handleRestoreDraft}>
                    {lang === 'en' ? 'Restore' : '恢复草稿'}
                  </button>
                  <button type="button" onClick={handleDismissDraft}>
                    {lang === 'en' ? 'Dismiss' : '忽略'}
                  </button>
                </div>
              )}
              {persistenceWarning && (
                <div className="pill warning" role="alert">
                  <span>
                    {lang === 'en'
                      ? 'Auto-save failed (browser storage unavailable or full). Download the IR backup now.'
                      : '自动保存失败（浏览器存储不可用或空间不足），请立即下载 IR 备份。'}
                  </span>
                  <button type="button" onClick={handleDownloadCurrentIr}>
                    {lang === 'en' ? 'Download IR' : '下载 IR'}
                  </button>
                  <button type="button" onClick={() => setPersistenceWarning(false)}>
                    {lang === 'en' ? 'Dismiss' : '知道了'}
                  </button>
                </div>
              )}
              {traceResult && (
                <div className="pill info">
                  <Route size={13} />
                  <span>
                    {t('canvas.traceHighlight', {
                      devices: traceResult.deviceIds.length,
                      wires: traceResult.wireIds.length,
                    })}
                  </span>
                  <button onClick={() => setTraceResult(null)} title={t('canvas.clearHighlight')}>
                    ×
                  </button>
                </div>
              )}
              {previewDiff && (
                <div className="pill diff">
                  <GitCompareArrows size={13} />
                  <span>{t('canvas.diffPreview', { summary: previewDiff.summary })}</span>
                  <button onClick={handleApplyPreview}>{t('canvas.apply')}</button>
                  <button onClick={handleRejectPreview}>{t('canvas.cancel')}</button>
                </div>
              )}
              {incomingRefs.map((r) => (
                <div key={r.id} className="pill ref-incoming">
                  <span>
                    {t('canvas.incoming', { source: r.sourceSheetId, signal: r.signal })}
                    {r.targetRef ? `（${r.targetRef}）` : ''}
                  </span>
                  <button
                    type="button"
                    className="pill-action"
                    onClick={() =>
                      jumpToSheet(r.sourceSheetId, {
                        focusCellId: r.id,
                        status: localize('已返回图纸页 {id} 并定位跨图引用 {signal}', {
                          id: r.sourceSheetId,
                          signal: r.signal,
                        }),
                      })
                    }
                  >
                    {t('canvas.backTo', { source: r.sourceSheetId })}
                  </button>
                </div>
              ))}
            </div>
            <div className="canvas-minimap">
              <div
                ref={minimapRef}
                className={`minimap-box${minimapOpen ? '' : ' is-hidden'}`}
                aria-hidden={!minimapOpen}
              />
              <button
                type="button"
                className="minimap-toggle"
                onClick={() => setMinimapOpen((open) => !open)}
                aria-expanded={minimapOpen}
                title={minimapOpen ? t('canvas.minimapHide') : t('canvas.minimapShow')}
              >
                <MapIcon size={13} aria-hidden="true" />
                <span>{minimapOpen ? t('canvas.minimapHide') : t('canvas.minimapShow')}</span>
              </button>
            </div>
            <div
              className="canvas-view-controls"
              role="toolbar"
              aria-label={t('canvas.viewControls')}
            >
              <button
                type="button"
                onClick={() => graphRef.current?.zoom(-0.15)}
                title={t('topbar.zoomOut')}
                aria-label={t('topbar.zoomOut')}
              >
                <Minus size={13} aria-hidden="true" />
              </button>
              <span className="zoom-level" aria-live="polite">
                {zoomPercent}%
              </span>
              <button
                type="button"
                onClick={() => graphRef.current?.zoom(0.15)}
                title={t('topbar.zoomIn')}
                aria-label={t('topbar.zoomIn')}
              >
                <Plus size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 })}
                title={t('topbar.zoomFit')}
                aria-label={t('topbar.zoomFit')}
              >
                <Maximize2 size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={showGrid ? 'is-active' : undefined}
                onClick={handleToggleGrid}
                aria-pressed={showGrid}
                title={t('topbar.gridTitle')}
                aria-label={t('topbar.gridTitle')}
              >
                <Grid3X3 size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
          <SheetTabs
            doc={effectiveDoc}
            sheets={sheets}
            activeSheetId={resolvedActiveSheetId}
            editingResetKey={sheetEditingResetKey}
            onSelectSheet={handleSelectSheet}
            onAddSheet={handleAddSheet}
            onRenameSheet={handleRenameSheet}
            onRemoveSheet={handleRemoveSheet}
            onDuplicateSheet={handleDuplicateSheet}
            onReorderSheet={handleReorderSheet}
          />
        </main>

        <SidebarResizeHandle
          side="right"
          value={rightWidth}
          min={240}
          max={360}
          label={t('shell.resizeRight')}
          onChange={setRightWidth}
        />
        {rightCollapsed ? (
          <aside className="inspector shell-right-sidebar" aria-label={t('shell.rightSidebar')}>
            <button
              type="button"
              className="sidebar-collapse"
              onClick={toggleRightSidebar}
              title={t('shell.expandRight')}
              aria-label={t('shell.expandRight')}
            >
              <PanelRightOpen size={17} aria-hidden="true" />
              <span className="sidebar-collapse-label">{t('shell.inspector')}</span>
            </button>
          </aside>
        ) : (
          <Inspector
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            doc={doc}
            effectiveDoc={effectiveDoc}
            sheets={sheets}
            activeSheetId={resolvedActiveSheetId}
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
            relayStrips={relayStrips}
            activeRelayDevice={activeRelayDevice}
            onSelectRelayTag={(tag) => {
              const strip = relayStrips.find((d) => d.tag === tag)
              if (strip) {
                setSelectedId(strip.id)
                setSelectedNodeIds([strip.id])
                setActiveTab('relay')
              }
            }}
            terminalIssues={terminalIssues}
            highlightedTerminalUnit={highlightedTerminalUnit}
            traceFrom={traceFrom}
            traceTo={traceTo}
            traceResult={traceResult}
            patchJson={patchJson}
            patchMsg={patchMsg}
            previewDoc={previewDoc}
            onCommand={commitCommand}
            onDeleteSelected={handleDeleteSelected}
            onTraceFromDevice={(device) => {
              setTraceFrom(device.tag)
              setTraceTo('')
              setTraceResult(traceConnectedComponent(effectiveDoc, device.id))
              setActiveTab('trace')
            }}
            onJumpToSheet={jumpToSheet}
            onDuplicateSheet={handleDuplicateSheet}
            onReorderSheet={handleReorderSheet}
            onChangeTraceFrom={setTraceFrom}
            onChangeTraceTo={setTraceTo}
            onRunTrace={handleRunTrace}
            onClearTrace={() => setTraceResult(null)}
            onFocusIssue={focusIssue}
            onSelectStripTag={(tag) => {
              setSelectedStripTag(tag)
              const strip = terminalStrips.find((s) => s.tag === tag)
              if (strip) {
                setSelectedId(strip.deviceId)
                setSelectedNodeIds([strip.deviceId])
              }
            }}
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
            onSaveGenericComponent={handleSaveGenericComponent}
            onEnterSubdiagram={handleEnterSubdiagram}
            onWrapAsSubdiagram={(deviceId) => handleWrapAsSubdiagram(deviceId)}
            onCreateSubsheetView={(deviceId) => handleCreateSubsheetView(deviceId)}
            onEnsureSubsheetInterfaces={(deviceId) => handleEnsureSubsheetInterfaces(deviceId)}
            onConvertSubsheetViewToComponent={(deviceId) =>
              handleConvertSubsheetViewToComponent(deviceId)
            }
            onExportBookletPdf={handleExportBookletPdf}
            onImportProject={handleImportProject}
            onSaveProject={handleSaveProject}
            onOpenLocalFolder={() => void handleOpenLocalFolder()}
            onSaveLocalFolder={() => void handleSaveLocalFolder()}
            localProjectDirName={localProjectDirDocumentId === doc.id ? localProjectDirName : ''}
            localProjectBusy={localProjectBusy}
            localFolderSupported={localFolderSupported}
            desktopLibrary={desktopLibrary}
            onOpenDesktopProject={(folder) => void handleOpenDesktopProject(folder)}
            onRefreshDesktopLibrary={() => void handleRefreshDesktopLibrary()}
          />
        )}
      </div>

      <footer className="statusbar">
        {previewDoc && (
          <span className="statusbar-preview-readonly" data-testid="preview-readonly-status">
            {localize('Diff 预览只读：请先确认应用或放弃后再编辑。')}
          </span>
        )}
        <span>{statusMsg ?? t('statusbar.ready')}</span>
        <span>{showGrid ? t('statusbar.gridOn') : t('statusbar.gridOff')}</span>
        <span>
          {t('statusbar.counts', {
            standard: effectiveDoc.standard,
            devices: summary.deviceCount,
            wires: summary.wireCount,
            errors: ercErrorCount > 0 ? t('statusbar.errors', { n: ercErrorCount }) : '',
            warnings: ercWarnCount,
          })}
        </span>
      </footer>

      <HistoryDrawer
        open={historyOpen}
        doc={doc}
        refreshToken={historyRefreshToken}
        onClose={() => setHistoryOpen(false)}
        onRestore={handleRestoreSnapshot}
        onStatusMsg={setStatusMsg}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      {templatesOpen && (
        <NewCanvasDialog
          defaultSheetId={getDefaultSheetId(effectiveDoc)}
          onClose={() => setTemplatesOpen(false)}
          onCreate={handleCreateFromTemplate}
        />
      )}
      {pendingReplacement && (
        <UnsavedChangesDialog
          label={pendingReplacement.label}
          busy={replacementBusy}
          onCancel={() => {
            if (!replacementBusy) setPendingReplacement(null)
          }}
          onSaveAndContinue={() => void handleReplacementSaveAndContinue()}
          onDiscardAndContinue={() => void handleReplacementDiscardAndContinue()}
        />
      )}
      {commandPaletteOpen && (
        <CommandPalette items={commandItems} onClose={() => setCommandPaletteOpen(false)} />
      )}
      <CanvasContextMenu
        menu={contextMenu}
        canPaste={hasClipboard}
        hasSubdiagram={Boolean(
          contextMenu?.targetKind === 'device' &&
          contextMenu.targetId &&
          effectiveDoc.devices.find((d) => d.id === contextMenu.targetId)?.childSheetId,
        )}
        onCopy={handleCopySelection}
        onPaste={handlePasteSelection}
        onDuplicate={handleDuplicateSelection}
        onRotateCW={() => {
          const targetId = contextMenu?.targetId
          if (!targetId) return
          updateBaseDoc((curr) => ({
            ...curr,
            devices: curr.devices.map((d) =>
              d.id === targetId ? { ...d, rotation: ((d.rotation ?? 0) + 90) % 360 } : d,
            ),
          }))
        }}
        onDelete={handleDeleteSelected}
        deleteDisabled={
          contextMenu?.targetKind === 'device' &&
          isDeviceLocked(effectiveDoc.devices.find((d) => d.id === contextMenu.targetId))
        }
        onResetWire={() => {
          const targetId = contextMenu?.targetId
          if (!targetId) return
          commitWirePatchFromCanvas(
            targetId,
            { vertices: undefined, manualRoute: false, labelPosition: undefined },
            lang === 'en' ? 'Wire route reset.' : '已重置导线走线。',
          )
        }}
        onFitView={() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 })}
        onAddSheet={handleAddSheet}
        onEnterSubdiagram={() => {
          const targetId = contextMenu?.targetId
          const childId = effectiveDoc.devices.find((d) => d.id === targetId)?.childSheetId
          if (childId) handleEnterSubdiagram(childId)
        }}
        onWrapAsSubdiagram={() => handleWrapAsSubdiagram(contextMenu?.targetId)}
        onCreateSubsheetView={() => handleCreateSubsheetView(contextMenu?.targetId)}
        onClose={() => setContextMenu(null)}
      />
    </div>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <EditorApp />
    </I18nProvider>
  )
}
