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
  addChildSheet,
  addSheet,
  applyPatchAtomic,
  createProjectPackage,
  createVersionSnapshot,
  duplicateSheet,
  filterDocumentBySheet,
  findIncomingReferences,
  getDefaultSheetId,
  getDocumentSheets,
  getProjectCustomSymbols,
  parseProjectPackage,
  removeSheetCascade,
  removeSheetPromoteChildren,
  removeSheetSubtree,
  reorderSheet,
  resolveItemSheetId,
  restoreVersionSnapshot,
  runErc,
  serializeProjectPackage,
  setSheetParent,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
  updateSheet,
  validateDocument,
  validateDocumentIntegrity,
  wrapDevicesAsSubdiagram,
} from '@elecanvs/ir'
import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  ElecanvsProjectPackage,
  GroupBox,
  PatchOperation,
  PowerBus,
  Sheet,
  TraceResult,
  VersionSnapshot,
  Wire,
} from '@elecanvs/ir'
import {
  getCustomSymbols,
  instantiateDeviceFromSymbol,
  registerCustomSymbol,
  resolveSymbol,
  unregisterCustomSymbol,
} from '@elecanvs/symbols'
import type { SymbolDefinition } from '@elecanvs/symbols'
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
import { captureLayoutToken, isLayoutTokenCurrent, runGuardedLayout } from './layoutGuard.js'
import { reconcileEditorTransientUiState } from './editorStateReconcile.js'
import { isDeviceLocked } from './deviceLock.js'
import type { TemplateKey } from './templates.js'
import { DEFAULT_PATCH_PRESETS, SAMPLE_DOCS, downloadText } from './constants.js'
import type {
  DocumentSourceKey,
  HighlightedTerminalUnit,
  RouteMode,
  SampleKey,
  TabKey,
} from './constants.js'
import {
  exportGraphPdf,
  exportGraphPng,
  exportGraphSvg,
  generateGraphSvg,
  sanitizeFileName,
} from './exportImage.js'
import {
  assertLocalProjectSaveAllowed,
  createLocalProjectBinding,
  isLocalFolderAccessSupported,
  LocalProjectBindingError,
  pickLocalProjectDirectory,
  readLocalProjectDirectory,
  writeLocalProjectDirectory,
} from './localProject.js'
import type { LocalProjectBinding } from './localProject.js'
import packageJson from '../package.json'
import { HistoryDrawer } from './components/HistoryDrawer.js'
import { listSnapshots, putSnapshot } from './historyStore.js'
import { exportBookletPdf } from './exportBookletPdf.js'
import { SymbolPalette } from './components/SymbolPalette.js'
import { SheetTabs } from './components/SheetTabs.js'
import { SheetTree } from './components/SheetTree.js'
import { SheetBreadcrumb } from './components/SheetBreadcrumb.js'
import { NewCanvasDialog } from './components/NewCanvasDialog.js'
import { UnsavedChangesDialog } from './components/UnsavedChangesDialog.js'
import { CanvasContextMenu } from './components/CanvasContextMenu.js'
import type { ContextMenuState } from './components/CanvasContextMenu.js'
import {
  copySelectionToClipboard,
  duplicateSelectionInDocument,
  pasteClipboardIntoDocument,
} from './clipboardOps.js'
import type { ClipboardPayload } from './clipboardOps.js'
import { clearDraft, isMeaningfulDraft, listDrafts, saveDraft } from './draftStore.js'
import type { SavedDraft } from './draftStore.js'
import { loadCustomSymbolsFromDB, saveCustomSymbolsToDB } from './customSymbolStore.js'
import { TopBar } from './components/TopBar.js'
import { Inspector } from './components/Inspector.js'
import { useElecanvsGraph } from './hooks/useElecanvsGraph.js'
import { useDshBridge } from './hooks/useDshBridge.js'
import { I18nProvider, localize, useI18n } from './i18n.js'
import type { MessageKey } from './i18n.js'
import { alignRects, distributeRects } from './canvasOps.js'
import type { AlignMode, DistributeAxis, RectLike } from './canvasOps.js'
import { CanvasToolbar } from './components/CanvasToolbar.js'
import { ShortcutsDialog } from './components/ShortcutsDialog.js'
import { createSymbolFromGenericComponent } from './genericComponent.js'
import { CommandPalette, type CommandPaletteItem } from './components/CommandPalette.js'
import { useTheme } from './theme.js'
import { useEditorDocumentStore } from './editorStore.js'
import './Shell.css'

const CUSTOM_SYMBOLS_KEY = 'elecanvs.customSymbols'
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

interface PendingReplacement {
  label: string
  run: () => void | Promise<void>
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

function loadCustomSymbols(): SymbolDefinition[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_SYMBOLS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (Array.isArray(parsed)) {
      for (const item of parsed) registerCustomSymbol(item)
    }
    return getCustomSymbols()
  } catch {
    return []
  }
}

async function persistCustomSymbols(
  symbols: SymbolDefinition[] = getCustomSymbols(),
): Promise<boolean> {
  // Mirror synchronously so reloads and legacy readers never depend on IndexedDB timing.
  try {
    window.localStorage.setItem(CUSTOM_SYMBOLS_KEY, JSON.stringify(symbols))
  } catch {
    // IndexedDB remains the source of truth; failure is reported by the return value.
  }
  let savedToIndexedDb: boolean
  try {
    savedToIndexedDb = await saveCustomSymbolsToDB(symbols)
  } catch {
    savedToIndexedDb = false
  }
  return savedToIndexedDb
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
    undo: undoDocument,
    redo: redoDocument,
  } = useEditorDocumentStore(SAMPLE_CABINET_WIRING)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const minimapRef = useRef<HTMLDivElement | null>(null)
  const graphRef = useRef<Graph | null>(null)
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
  const showGridRef = useRef(true)
  const handleAlignRef = useRef<((mode: AlignMode) => void) | null>(null)
  const nudgeSelectedRef = useRef<((dx: number, dy: number) => void) | null>(null)
  const onContextMenuRef = useRef<((state: ContextMenuState) => void) | null>(null)
  const clipboardRef = useRef<ClipboardPayload | null>(null)
  const copySelectionRef = useRef<(() => void) | null>(null)
  const pasteSelectionRef = useRef<(() => void) | null>(null)
  const duplicateSelectionRef = useRef<(() => void) | null>(null)
  const savedDocSnapshotRef = useRef<string | null>(JSON.stringify(SAMPLE_CABINET_WIRING))
  const undoRef = useRef<(() => void) | null>(null)
  const redoRef = useRef<(() => void) | null>(null)
  const saveProjectRef = useRef<(() => void) | null>(null)
  const projectFileInputRef = useRef<HTMLInputElement>(null)
  const localProjectBindingRef = useRef<LocalProjectBinding | null>(null)
  const projectIdentityRef = useRef<{ id?: string; createdAt?: string }>({})

  const [sampleKey, setSampleKey] = useState<DocumentSourceKey>('cabinet')
  const [activeSheetId, setActiveSheetId] = useState<string>(() =>
    getDefaultSheetId(SAMPLE_CABINET_WIRING),
  )
  const [sheetEditingResetKey, setSheetEditingResetKey] = useState(0)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<TabKey>('erc')
  const [selectedStripTag, setSelectedStripTag] = useState<string>('1D')
  const [highlightedTerminalUnit, setHighlightedTerminalUnit] =
    useState<HighlightedTerminalUnit | null>(null)
  const [routeMode, setRouteMode] = useState<RouteMode>('manhattan')
  const [showGrid, setShowGrid] = useState(true)
  const [zoomPercent, setZoomPercent] = useState(100)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([])
  const [customSymbols, setCustomSymbols] = useState<SymbolDefinition[]>(() => loadCustomSymbols())
  const persistSymbols = () => {
    void persistCustomSymbols().then((ok) => {
      if (!ok) setPersistenceWarning(true)
    })
  }
  const [localProjectDirName, setLocalProjectDirName] = useState('')
  const [localProjectDirDocumentId, setLocalProjectDirDocumentId] = useState('')
  const [localProjectBusy, setLocalProjectBusy] = useState(false)
  const clearLocalProjectBinding = () => {
    localProjectBindingRef.current = null
    setLocalProjectDirName('')
    setLocalProjectDirDocumentId('')
  }
  const [localFolderSupported] = useState(() => isLocalFolderAccessSupported())
  const [layoutBusy, setLayoutBusy] = useState(false)
  const layoutBusyRef = useRef(false)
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
  const [pendingDraft, setPendingDraft] = useState<SavedDraft | null>(null)
  const [persistenceWarning, setPersistenceWarning] = useState(false)
  const [pendingReplacement, setPendingReplacement] = useState<PendingReplacement | null>(null)
  const [replacementBusy, setReplacementBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0)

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
    selectedIdRef.current = selectedId
  }, [showGrid, selectedNodeIds, selectedId])

  const sheets = useMemo(() => getDocumentSheets(effectiveDoc), [effectiveDoc])
  const resolvedActiveSheetId = sheets.some((s) => s.id === activeSheetId)
    ? activeSheetId
    : sheets[0].id
  const activeSheet = sheets.find((s) => s.id === resolvedActiveSheetId) ?? sheets[0]
  const sheetDoc = useMemo(
    () =>
      filterDocumentBySheet(effectiveDoc, resolvedActiveSheetId, {
        includeCrossSheetBoundary: false,
      }),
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
  useEffect(() => {
    activeSheetIdRef.current = resolvedActiveSheetId
  }, [resolvedActiveSheetId])

  // Monotonic epoch for async commands such as ELK layout. It advances after
  // every document, preview or sheet change, including preview open + reject.
  useEffect(() => {
    documentEpochRef.current += 1
  }, [doc, previewDoc, activeSheetId])

  const prevSheetIdRef = useRef<string>(resolvedActiveSheetId)

  const ercIssues = useMemo(() => runErc(effectiveDoc), [effectiveDoc])
  const ercErrorCount = ercIssues.filter((i) => i.severity === 'error').length
  const ercWarnCount = ercIssues.filter((i) => i.severity === 'warning').length
  const ercCountBySheet = useMemo(() => {
    const counts: Record<string, number> = {}
    const defaultId = getDefaultSheetId(effectiveDoc)
    const devSheet = new Map(
      effectiveDoc.devices.map((d) => [d.id, resolveItemSheetId(d.sheetId, defaultId)]),
    )
    const wireSheet = new Map<string, string>()
    for (const w of effectiveDoc.wires) {
      const s = devSheet.get(w.source.deviceId) ?? devSheet.get(w.target.deviceId)
      if (s) wireSheet.set(w.id, s)
    }
    for (const issue of ercIssues) {
      if (issue.severity !== 'error' && issue.severity !== 'warning') continue
      const hitSheets = new Set<string>()
      for (const did of issue.deviceIds) {
        const s = devSheet.get(did)
        if (s) hitSheets.add(s)
      }
      for (const wid of issue.wireIds) {
        const s = wireSheet.get(wid)
        if (s) hitSheets.add(s)
      }
      for (const sid of hitSheets) {
        counts[sid] = (counts[sid] ?? 0) + 1
      }
    }
    return counts
  }, [effectiveDoc, ercIssues])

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
    setTraceFrom('')
    setTraceTo('')
    setTraceResult(null)
    setHighlightedTerminalUnit(null)
  }, [setContextMenu])

  const commitDoc = useCallback(
    (next: ElecanvsDocument, recordHistory = true): boolean => {
      if (blockPreviewMutation()) return false
      commitDocument(next, recordHistory)
      bridgeRevisionRef.current += 1
      return true
    },
    [blockPreviewMutation, commitDocument],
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
      commitDoc({
        ...currentDoc,
        wires: currentDoc.wires.map((w) => (w.id === wireId ? { ...w, ...changes } : w)),
      })
      if (message) setStatusMsg(message)
    },
    [baseDocRef, commitDoc, previewDocRef],
  )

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
    onContextMenuRef,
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
    document.title = `${doc.title || localize('未命名电气图')} — elecanvs`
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
  })

  // Track multi-selection of nodes in the graph for align / distribute / nudge
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    const sync = () => {
      const ids = graph
        .getSelectedCells()
        .filter((c) => {
          if (!c.isNode()) return false
          return (c.getData() as { kind?: string } | undefined)?.kind !== 'device_label'
        })
        .map((c) => c.id)
      setSelectedNodeIds((prev) =>
        prev.length === ids.length && prev.every((id, i) => id === ids[i]) ? prev : ids,
      )
    }
    graph.on('selection:changed', sync)
    sync()
    return () => {
      graph.off('selection:changed', sync)
    }
  }, [])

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
    const updateZoom = () => setZoomPercent(Math.round(graph.zoom() * 100))
    updateZoom()
    graph.on('scale:change', updateZoom)
    return () => {
      graph.off('scale:change', updateZoom)
    }
  }, [])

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
      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undoRef.current?.()
      } else if (mod && ((key === 'z' && e.shiftKey) || key === 'y')) {
        e.preventDefault()
        redoRef.current?.()
      } else if (mod && key === 'c') {
        if (selectedNodeIdsRef.current.length === 0 && !selectedIdRef.current) return
        e.preventDefault()
        copySelectionRef.current?.()
      } else if (mod && key === 'v') {
        if (!clipboardRef.current) return
        e.preventDefault()
        pasteSelectionRef.current?.()
      } else if (mod && key === 'd') {
        if (selectedNodeIdsRef.current.length === 0 && !selectedIdRef.current) return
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
                  (node.getData() as { kind?: string } | undefined)?.kind !== 'device_label',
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
        const step = showGridRef.current ? 10 : 1
        nudgeSelectedRef.current?.(dx * step, dy * step)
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
  }, [baseDocRef, t, lang, shortcutsOpen, commandPaletteOpen, toggleFocusMode])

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

  const jumpToSheet = useCallback(
    (targetSheetId: string, opts?: { focusCellId?: string; status?: string }): boolean => {
      const targetSheets = getDocumentSheets(docRef.current)
      const targetSheet = targetSheets.find((s) => s.id === targetSheetId)
      if (!targetSheet) {
        setStatusMsg(localize('未找到目标图纸页：{id}', { id: targetSheetId }))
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
      setStatusMsg(
        opts?.status ??
          localize('已切换到图纸页：{id} · {name}', { id: targetSheet.id, name: targetSheet.name }),
      )
      return true
    },
    [docRef],
  )
  useEffect(() => {
    jumpToSheetRef.current = jumpToSheet
  }, [jumpToSheet])

  const handleSelectSheet = (sheet: Sheet) => {
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setActiveSheetId(sheet.id)
    setStatusMsg(localize('已切换到图纸页：{id} · {name}', { id: sheet.id, name: sheet.name }))
  }

  const handleAddSheet = () => {
    if (blockPreviewMutation()) return
    const res = addSheet(doc)
    commitDoc(res.document)
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    bumpSheetEditingReset()
    setActiveSheetId(res.sheet.id)
    setStatusMsg(
      localize('已新建图纸页：{id} · {name}', { id: res.sheet.id, name: res.sheet.name }),
    )
  }

  const handleRenameSheet = (sheetId: string, nextName: string) => {
    if (blockPreviewMutation()) return
    commitDoc(updateSheet(doc, sheetId, { name: nextName }))
    setStatusMsg(localize('已重命名图纸页 {id} 为：{name}', { id: sheetId, name: nextName }))
  }

  const handleRemoveSheet = (sheetId: string) => {
    if (blockPreviewMutation()) return
    const prevSheets = getDocumentSheets(doc)
    const idx = prevSheets.findIndex((s) => s.id === sheetId)
    const res = removeSheetCascade(doc, sheetId)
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

  const handleDuplicateSheet = (sheetId: string) => {
    if (blockPreviewMutation()) return
    const res = duplicateSheet(baseDocRef.current, sheetId)
    if (!res.ok || !res.sheet) {
      setStatusMsg(res.message)
      return
    }
    commitDoc(res.document)
    bumpSheetEditingReset()
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setSelectedNodeIds([])
    setActiveSheetId(res.sheet.id)
    setStatusMsg(t('statusbar.sheetDuplicated', { id: sheetId, newId: res.sheet.id }))
  }

  const handleReorderSheet = (sheetId: string, toIndex: number) => {
    if (blockPreviewMutation()) return
    const res = reorderSheet(baseDocRef.current, sheetId, toIndex)
    if (!res.ok) {
      setStatusMsg(res.message)
      return
    }
    if (res.document !== baseDocRef.current) {
      commitDoc(res.document)
      bumpSheetEditingReset()
    }
    setStatusMsg(t('statusbar.sheetOrderSaved'))
  }

  const handleImportCustomSymbols = (inputs: unknown[]) => {
    const added: string[] = []
    const errors: string[] = []
    for (const input of inputs) {
      const res = registerCustomSymbol(input)
      if (res.valid && res.symbol) added.push(res.symbol.name)
      else
        errors.push(res.issues.map((i) => `${i.path}: ${i.message}`).join('; ') || 'invalid symbol')
    }
    if (added.length > 0) {
      persistSymbols()
      setCustomSymbols(getCustomSymbols())
    }
    if (added.length === 1 && errors.length === 0) {
      setStatusMsg(t('palette.importOk', { name: added[0] }))
    } else if (added.length > 0) {
      setStatusMsg(t('palette.importMany', { n: added.length }))
    }
    if (errors.length > 0) {
      setStatusMsg(t('palette.importError', { reason: errors.join(' | ') }))
    }
  }

  const handleRemoveCustomSymbol = (id: string) => {
    const inUseCount = docRef.current.devices.filter((device) => device.symbolId === id).length
    if (inUseCount > 0) {
      setStatusMsg(t('palette.removeCustomInUse', { n: inUseCount }))
      return
    }
    if (!unregisterCustomSymbol(id)) return
    persistSymbols()
    setCustomSymbols(getCustomSymbols())
    setStatusMsg(localize('已移除自定义符号：{id}', { id }))
  }

  const handleSaveGenericComponent = (device: Device) => {
    if (device.ports.length === 0) {
      setStatusMsg(t('generic.saveNeedsPort'))
      return
    }
    const result = registerCustomSymbol(createSymbolFromGenericComponent(device))
    if (!result.valid || !result.symbol) {
      const reason =
        result.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ') ||
        'invalid symbol'
      setStatusMsg(t('generic.saveToLibraryFailed', { reason }))
      return
    }
    persistSymbols()
    setCustomSymbols(getCustomSymbols())
    setStatusMsg(t('generic.savedToLibrary', { name: result.symbol.name }))
  }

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

  const isDocumentDirty = () => {
    const baseline = savedDocSnapshotRef.current
    return baseline === null || baseline !== JSON.stringify(baseDocRef.current)
  }

  const requestReplacement = (label: string, run: () => void | Promise<void>) => {
    if (blockPreviewMutation()) return
    if (!isDocumentDirty()) {
      void run()
      return
    }
    setPendingReplacement({ label, run })
  }

  const flushBeforeReplacement = async () => {
    const current = structuredClone(baseDocRef.current)
    try {
      const ok = await saveDraft({ doc: current, sampleKey, customSymbols })
      if (!ok) setPersistenceWarning(true)
    } catch {
      setPersistenceWarning(true)
    }
    try {
      const snapshot = createVersionSnapshot(current, {
        reason: 'before-replace',
        label: localize('替换前自动快照'),
      })
      const removed = await putSnapshot(snapshot)
      if (removed !== null) setHistoryRefreshToken((value) => value + 1)
    } catch {
      // IndexedDB may be unavailable; the user still chose to continue explicitly.
    }
  }

  const handleReplacementSaveAndContinue = async () => {
    if (!pendingReplacement || replacementBusy) return
    setReplacementBusy(true)
    try {
      const saved = localProjectBindingRef.current
        ? await handleSaveLocalFolder()
        : handleSaveProject()
      if (!saved) return
      await flushBeforeReplacement()
      const action = pendingReplacement
      setPendingReplacement(null)
      await action.run()
    } catch (err) {
      setStatusMsg(localize('替换图纸失败：{msg}', { msg: (err as Error).message }))
    } finally {
      setReplacementBusy(false)
    }
  }

  const handleReplacementDiscardAndContinue = async () => {
    if (!pendingReplacement || replacementBusy) return
    const action = pendingReplacement
    setReplacementBusy(true)
    try {
      await flushBeforeReplacement()
      setPendingReplacement(null)
      await action.run()
    } catch (err) {
      setStatusMsg(localize('替换图纸失败：{msg}', { msg: (err as Error).message }))
    } finally {
      setReplacementBusy(false)
    }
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
    setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
  }

  const switchSample = (key: DocumentSourceKey) => {
    if (key === 'custom') return
    const next = SAMPLE_DOCS[key]
    requestReplacement(localize('示例：{title}', { title: next.title }), () => applySample(key))
  }

  // Load saved IndexedDB draft once on startup (prompt user, never clobber sample)
  useEffect(() => {
    let active = true
    listDrafts().then((drafts) => {
      const draft = drafts.find((item) => isMeaningfulDraft(item.doc))
      if (active && draft) setPendingDraft(draft)
    })
    return () => {
      active = false
    }
  }, [])

  // Custom symbols now live in IndexedDB; migrate the pre-R-14 localStorage copy once.
  useEffect(() => {
    let active = true
    void loadCustomSymbolsFromDB()
      .then((stored) => {
        if (!active) return
        if (stored === null) {
          const legacy = getCustomSymbols()
          if (legacy.length > 0) {
            void saveCustomSymbolsToDB(legacy).then((ok) => {
              if (!ok && active) setPersistenceWarning(true)
            })
          }
          return
        }
        for (const symbol of getCustomSymbols()) unregisterCustomSymbol(symbol.id)
        for (const item of stored) {
          try {
            registerCustomSymbol(item)
          } catch {
            // Skip malformed entries; the rest of the symbol library still loads.
          }
        }
        setCustomSymbols(getCustomSymbols())
      })
      .catch(() => {
        if (active) setPersistenceWarning(true)
      })
    return () => {
      active = false
    }
  }, [])

  // Debounced IndexedDB auto-save after user edits (custom symbols travel with the draft, 6.1)
  useEffect(() => {
    if (!hasUserEditedRef.current) return
    const timer = window.setTimeout(() => {
      void saveDraft({ doc, sampleKey, customSymbols }).then((ok) => setPersistenceWarning(!ok))
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [doc, hasUserEditedRef, sampleKey, customSymbols])

  // Best-effort final flush when the tab is hidden or unloaded (covers closing inside the 1.2 s debounce).
  useEffect(() => {
    const flush = () => {
      if (!hasUserEditedRef.current) return
      void saveDraft({ doc: baseDocRef.current, sampleKey, customSymbols }).then((ok) => {
        if (!ok) setPersistenceWarning(true)
      })
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [baseDocRef, hasUserEditedRef, sampleKey, customSymbols])

  // Idle auto snapshot (6.2): after ~20 s without edits, store a version snapshot (max 30 per doc)
  useEffect(() => {
    if (!hasUserEditedRef.current) return
    const timer = window.setTimeout(() => {
      void (async () => {
        const current = baseDocRef.current
        const existing = await listSnapshots(current.id)
        const latest = existing[0]
        if (latest && JSON.stringify(latest.doc) === JSON.stringify(current)) return
        const snapshot = createVersionSnapshot(current, { reason: 'auto' })
        const removed = await putSnapshot(snapshot)
        if (removed !== null) setHistoryRefreshToken((value) => value + 1)
      })()
    }, 20000)
    return () => window.clearTimeout(timer)
  }, [baseDocRef, doc, hasUserEditedRef])

  const handleRestoreDraft = () => {
    if (blockPreviewMutation()) return
    if (!pendingDraft) return
    const restored = structuredClone(pendingDraft.doc)
    setPendingDraft(null)
    if (Array.isArray(pendingDraft.customSymbols)) {
      for (const item of pendingDraft.customSymbols) {
        try {
          registerCustomSymbol(item)
        } catch {
          // Skip malformed symbols from older drafts.
        }
      }
      persistSymbols()
      setCustomSymbols(getCustomSymbols())
    }
    setSampleKey(pendingDraft.sampleKey || 'custom')
    replaceDocument(restored, { hasUserEdited: true })
    bridgeRevisionRef.current += 1
    setActiveSheetId(getDefaultSheetId(restored))
    bumpSheetEditingReset()
    setSelectedId(null)
    setSelectedNodeIds([])
    setHighlightedTerminalUnit(null)
    setTraceResult(null)
    savedDocSnapshotRef.current = null
    setStatusMsg(localize('已恢复上次未保存草稿：{title}', { title: restored.title }))
    setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
  }

  const handleDismissDraft = () => {
    const draft = pendingDraft
    setPendingDraft(null)
    if (draft) void clearDraft(draft.doc.id)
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
    setShortcutsOpen(false)
    setHighlightedTerminalUnit(null)
    setTraceResult(null)
    setTraceFrom(nextDoc.devices[0]?.tag ?? '')
    setTraceTo('')
    setPatchMsg('')
    savedDocSnapshotRef.current = JSON.stringify(nextDoc)
    setStatusMsg(localize('已从模板创建：{title}', { title: nextDoc.title }))
    setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
  }

  const handleCreateFromTemplate = (nextDoc: ElecanvsDocument, templateKey: TemplateKey | null) => {
    setTemplatesOpen(false)
    requestReplacement(localize('模板：{title}', { title: nextDoc.title }), () =>
      applyTemplate(nextDoc, templateKey),
    )
  }

  const handleAddChildSheet = (parentSheetId: string | null) => {
    if (blockPreviewMutation()) return
    const res = addChildSheet(baseDocRef.current, parentSheetId, {
      sheetKind: parentSheetId ? 'subdiagram' : 'overview',
    })
    if (!res.ok || !res.sheet) {
      setStatusMsg(res.message)
      return
    }
    commitDoc(res.document)
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    bumpSheetEditingReset()
    setActiveSheetId(res.sheet.id)
    setStatusMsg(res.message)
  }

  const handleSetSheetParent = (sheetId: string, parentSheetId: string | null) => {
    if (blockPreviewMutation()) return
    const res = setSheetParent(baseDocRef.current, sheetId, parentSheetId)
    if (!res.ok) {
      setStatusMsg(res.message)
      return
    }
    commitDoc(res.document)
    setStatusMsg(res.message)
  }

  const handleDeleteSheetHierarchical = (sheetId: string, mode: 'subtree' | 'promote') => {
    if (blockPreviewMutation()) return
    const res =
      mode === 'subtree'
        ? removeSheetSubtree(baseDocRef.current, sheetId)
        : removeSheetPromoteChildren(baseDocRef.current, sheetId)
    if (!res.ok) {
      setStatusMsg(res.message)
      return
    }
    const nextSheets = getDocumentSheets(res.document)
    const nextActive = nextSheets.some((s) => s.id === resolvedActiveSheetId)
      ? resolvedActiveSheetId
      : nextSheets[0].id
    commitDoc(res.document)
    bumpSheetEditingReset()
    pendingFocusIdRef.current = null
    setSelectedId(null)
    setHighlightedTerminalUnit(null)
    setActiveSheetId(nextActive)
    setStatusMsg(res.message)
  }

  const handleEnterSubdiagram = (targetSheetId: string) => {
    jumpToSheet(targetSheetId, {
      status: localize('已下钻进入子图：{id}', { id: targetSheetId }),
    })
  }

  const handleWrapAsSubdiagram = (deviceId?: string) => {
    if (blockPreviewMutation()) return
    const ids =
      selectedNodeIdsRef.current.length > 0
        ? selectedNodeIdsRef.current
        : deviceId
          ? [deviceId]
          : selectedIdRef.current
            ? [selectedIdRef.current]
            : []
    const deviceIds = ids.filter((id) => baseDocRef.current.devices.some((d) => d.id === id))
    if (deviceIds.length === 0) {
      setStatusMsg(lang === 'en' ? 'Select at least one device to wrap.' : '请先选中至少一个设备。')
      return
    }
    const res = wrapDevicesAsSubdiagram(baseDocRef.current, deviceIds, {})
    if (!res.ok) {
      setStatusMsg(res.message)
      return
    }
    commitDoc(res.document)
    if (res.parentDeviceId) setSelectedId(res.parentDeviceId)
    setSelectedNodeIds(res.parentDeviceId ? [res.parentDeviceId] : [])
    setStatusMsg(res.message)
  }

  const handleCopySelection = useCallback(() => {
    const ids =
      selectedNodeIdsRef.current.length > 0
        ? selectedNodeIdsRef.current
        : selectedIdRef.current
          ? [selectedIdRef.current]
          : []
    const payload = copySelectionToClipboard(baseDocRef.current, ids)
    if (!payload) return
    clipboardRef.current = payload
    setHasClipboard(true)
    setStatusMsg(
      lang === 'en'
        ? `Copied ${payload.devices.length} device(s) and ${payload.wires.length} wire(s).`
        : `已复制 ${payload.devices.length} 个设备、${payload.wires.length} 条内部导线。`,
    )
  }, [baseDocRef, lang, setHasClipboard])

  const handlePasteSelection = useCallback(() => {
    if (blockPreviewMutation()) return
    const payload = clipboardRef.current
    if (!payload) return
    const res = pasteClipboardIntoDocument(baseDocRef.current, payload, {
      sheetId: activeSheetIdRef.current,
    })
    if (res.pastedIds.length === 0) return
    commitDoc(res.document)
    setSelectedId(res.pastedDeviceIds[0] ?? res.pastedIds[0] ?? null)
    setSelectedNodeIds(res.pastedDeviceIds)
    setStatusMsg(
      lang === 'en'
        ? `Pasted ${res.pastedDeviceIds.length} device(s).`
        : `已粘贴 ${res.pastedDeviceIds.length} 个设备。`,
    )
  }, [baseDocRef, blockPreviewMutation, commitDoc, lang])

  const handleDuplicateSelection = useCallback(() => {
    if (blockPreviewMutation()) return
    const ids =
      selectedNodeIdsRef.current.length > 0
        ? selectedNodeIdsRef.current
        : selectedIdRef.current
          ? [selectedIdRef.current]
          : []
    const res = duplicateSelectionInDocument(baseDocRef.current, ids, {
      sheetId: activeSheetIdRef.current,
    })
    if (!res || res.pastedIds.length === 0) return
    commitDoc(res.document)
    setSelectedId(res.pastedDeviceIds[0] ?? res.pastedIds[0] ?? null)
    setSelectedNodeIds(res.pastedDeviceIds)
    setStatusMsg(
      lang === 'en'
        ? `Duplicated ${res.pastedDeviceIds.length} device(s).`
        : `已再制 ${res.pastedDeviceIds.length} 个设备。`,
    )
  }, [baseDocRef, blockPreviewMutation, commitDoc, lang])

  useEffect(() => {
    copySelectionRef.current = handleCopySelection
    pasteSelectionRef.current = handlePasteSelection
    duplicateSelectionRef.current = handleDuplicateSelection
    onContextMenuRef.current = (state) => {
      setContextMenu(state)
    }
  }, [handleCopySelection, handlePasteSelection, handleDuplicateSelection])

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
          renderDocumentToGraph(tempGraph!, {
            ...single,
            wires: single.wires.map((w) => ({
              ...w,
              routeMode: w.manualRoute && w.vertices?.length ? 'orth' : routeMode,
            })),
          })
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

  const handleAddSymbol = (symbolId: string, x?: number, y?: number) => {
    if (blockPreviewMutation()) return
    const sym = resolveSymbol(symbolId)
    const px = x !== undefined ? Math.round(x / 10) * 10 : 220 + (sheetDoc.devices.length % 5) * 24
    const py = y !== undefined ? Math.round(y / 10) * 10 : 180 + (sheetDoc.devices.length % 5) * 24
    if (symbolId === 'group_box') {
      const group: GroupBox = {
        id: `grp_${Date.now()}`,
        label: sym?.name ?? localize('功能分组'),
        description: localize('虚线框内的设备属于同一功能单元'),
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
      setStatusMsg(localize('已添加功能分组框 {label}', { label: group.label }))
      return
    }
    if (symbolId === 'cross_sheet_reference') {
      const otherSheet = sheets.find((s) => s.id !== resolvedActiveSheetId)
      const reference: CrossSheetReference = {
        id: `ref_${Date.now()}`,
        targetSheetId: otherSheet?.id ?? resolvedActiveSheetId,
        signal: 'A411',
        targetRef: localize('端子排/设备'),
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
      setStatusMsg(localize('已添加跨图引用，可在属性中修改目标图纸和信号。'))
      return
    }
    if (symbolId === 'power_bus') {
      const bus: PowerBus = {
        id: `bus_${Date.now()}`,
        tag: `WB${(doc.powerBuses?.length ?? 0) + 1}`,
        name: sym?.name ?? localize('交流电源母线'),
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
      setStatusMsg(localize('已添加电源母线 {tag}', { tag: bus.tag }))
      return
    }
    const idx = doc.devices.filter((d) => d.symbolId === symbolId).length + 1
    const device = {
      ...instantiateDeviceFromSymbol(symbolId, idx, px, py, lang),
      sheetId: resolvedActiveSheetId,
    }
    commitDoc({ ...doc, devices: [...doc.devices, device] })
    setSelectedId(device.id)
    setActiveTab('props')
    setStatusMsg(localize('已添加符号：{tag} ({name})', { tag: device.tag, name: device.name }))
  }

  const handleAddText = () => {
    if (blockPreviewMutation()) return
    const textCount =
      doc.devices.filter((device) => device.symbolId === 'text_annotation').length + 1
    const device: Device = {
      id: `txt_${Date.now()}`,
      tag: `TXT${textCount}`,
      symbolId: 'text_annotation',
      name: localize('文字注释'),
      category: localize('文字标注'),
      location: localize('图纸标注'),
      spec: '',
      x: 240 + (sheetDoc.devices.length % 5) * 24,
      y: 180 + (sheetDoc.devices.length % 5) * 24,
      width: 240,
      height: 60,
      ports: [],
      itemKind: 'annotation',
      meta: { fontSize: 14, color: '#334155' },
      sheetId: resolvedActiveSheetId,
    }
    commitDoc({ ...doc, devices: [...doc.devices, device] })
    setSelectedId(device.id)
    setActiveTab('props')
    setStatusMsg(localize('已添加文字注释，可在右侧属性中修改内容、字号和颜色。'))
  }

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
          commitDoc(laidOut)
          setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 50)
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

  const handleDeleteSelected = () => {
    if (blockPreviewMutation()) return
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
      setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 60)
    } catch (e) {
      setPatchMsg(localize('JSON 解析失败：{msg}', { msg: (e as Error).message }))
    }
  }

  const handleApplyPreview = () => {
    const preview = previewDocRef.current
    if (!preview) return
    commitDocument(preview, true)
    bridgeRevisionRef.current += 1
    clearDocumentPreview()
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

  const validateImportedDocument = (imported: ElecanvsDocument): boolean => {
    const validation = validateDocument(imported)
    if (!validation.valid) {
      setStatusMsg(
        localize('导入失败：{msg}', {
          msg: validation.issues.map((issue) => `${issue.path} ${issue.message}`).join('; '),
        }),
      )
      return false
    }
    const integrity = validateDocumentIntegrity(imported)
    if (!integrity.valid) {
      setStatusMsg(
        localize('导入失败：{msg}', {
          msg: integrity.issues.map((issue) => `${issue.path} ${issue.message}`).join('; '),
        }),
      )
      return false
    }
    return true
  }

  const applyImportDocument = (imported: ElecanvsDocument): boolean => {
    if (blockPreviewMutation()) return false
    if (!validateImportedDocument(imported)) return false
    clearLocalProjectBinding()
    setSampleKey('custom')
    commitDoc(imported)
    savedDocSnapshotRef.current = JSON.stringify(imported)
    setActiveSheetId(getDefaultSheetId(imported))
    bumpSheetEditingReset()
    pendingFocusIdRef.current = null
    setTraceResult(null)
    setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
    setStatusMsg(
      localize('已导入图纸：{title}（{devices} 设备 / {wires} 导线）', {
        title: imported.title,
        devices: imported.devices.length,
        wires: imported.wires.length,
      }),
    )
    const initial = createVersionSnapshot(imported, { reason: 'import' })
    void putSnapshot(initial).then((removed) => {
      if (removed !== null) setHistoryRefreshToken((value) => value + 1)
    })
    return true
  }

  const handleImportDocument = (imported: ElecanvsDocument) => {
    if (!validateImportedDocument(imported)) return
    requestReplacement(localize('导入图纸：{title}', { title: imported.title }), () => {
      applyImportDocument(imported)
    })
  }

  const createCurrentProjectPackage = () => {
    const base = baseDocRef.current
    const pkg = createProjectPackage({
      document: base,
      name: base.title || base.id,
      appVersion: packageJson.version,
      ...(projectIdentityRef.current.id ? { id: projectIdentityRef.current.id } : {}),
      ...(projectIdentityRef.current.createdAt
        ? { createdAt: projectIdentityRef.current.createdAt }
        : {}),
      ...(customSymbols.length > 0 ? { customSymbols } : {}),
    })
    projectIdentityRef.current = {
      id: pkg.manifest.id,
      createdAt: pkg.manifest.createdAt,
    }
    return pkg
  }

  const handleDownloadCurrentIr = () => {
    const current = baseDocRef.current
    const safeTitle = (current.title || current.id || 'elecanvs').replace(/[\\/:*?"<>|]+/g, '_')
    const filename = `${safeTitle}.elecanvs.json`
    downloadText(filename, JSON.stringify(current, null, 2), 'application/json')
    setStatusMsg(localize('已下载当前图纸：{file}', { file: filename }))
  }

  const handleSaveProject = (): boolean => {
    try {
      const savedSnapshot = JSON.stringify(baseDocRef.current)
      const pkg = createCurrentProjectPackage()
      const text = serializeProjectPackage(pkg)
      const filename = `${sanitizeFileName(pkg.manifest.name || pkg.document.id)}.elecanvs`
      downloadText(filename, text, 'application/json')
      savedDocSnapshotRef.current = savedSnapshot
      setStatusMsg(localize('已保存项目：{name}', { name: filename }))
      return true
    } catch (err) {
      setStatusMsg(localize('保存项目失败：{msg}', { msg: (err as Error).message }))
      return false
    }
  }
  useEffect(() => {
    saveProjectRef.current = handleSaveProject
  })

  const applyImportProject = (project: ElecanvsProjectPackage): boolean => {
    if (blockPreviewMutation()) return false
    if (!validateImportedDocument(project.document)) return false
    clearLocalProjectBinding()
    projectIdentityRef.current = {
      id: project.manifest.id,
      createdAt: project.manifest.createdAt,
    }
    let added = 0
    for (const item of getProjectCustomSymbols(project) ?? []) {
      try {
        registerCustomSymbol(item)
        added++
      } catch {
        // Invalid custom symbols are ignored; the IR document is still imported.
      }
    }
    if (added > 0) {
      persistSymbols()
      setCustomSymbols(getCustomSymbols())
    }
    if (!applyImportDocument(project.document)) return false
    setStatusMsg(
      localize('已打开项目：{title}（{devices} 设备 / {wires} 导线，自定义符号 {n} 个）', {
        title: project.document.title,
        devices: project.document.devices.length,
        wires: project.document.wires.length,
        n: added,
      }),
    )
    return true
  }

  const handleImportProject = (project: ElecanvsProjectPackage) => {
    requestReplacement(localize('打开项目：{title}', { title: project.document.title }), () => {
      applyImportProject(project)
    })
  }

  const openLocalFolderNow = async () => {
    if (!localFolderSupported) {
      setStatusMsg(localize('当前浏览器不支持本地文件夹访问，请使用 Chrome / Edge 或桌面版。'))
      return
    }
    setLocalProjectBusy(true)
    try {
      const directory = await pickLocalProjectDirectory('read')
      if (!directory) return
      const source = await readLocalProjectDirectory(directory)
      let applied = false
      if (source.project) {
        applied = applyImportProject(source.project)
      } else {
        projectIdentityRef.current = {}
        let added = 0
        for (const item of source.customSymbols ?? []) {
          try {
            registerCustomSymbol(item)
            added++
          } catch {
            // Invalid custom symbols are ignored; the IR document is still imported.
          }
        }
        if (added > 0) {
          persistSymbols()
          setCustomSymbols(getCustomSymbols())
        }
        applied = applyImportDocument(source.document)
      }
      if (!applied) return
      localProjectBindingRef.current = createLocalProjectBinding(directory, source)
      setLocalProjectDirName(directory.name)
      setLocalProjectDirDocumentId(source.document.id)
      setStatusMsg(
        localize('已打开本地文件夹：{name}（{file}）', {
          name: directory.name,
          file: source.fileName,
        }),
      )
    } catch (err) {
      setStatusMsg(localize('打开本地文件夹失败：{msg}', { msg: (err as Error).message }))
    } finally {
      setLocalProjectBusy(false)
    }
  }

  const handleOpenLocalFolder = () => {
    if (!localFolderSupported) {
      setStatusMsg(localize('当前浏览器不支持本地文件夹访问，请使用 Chrome / Edge 或桌面版。'))
      return
    }
    requestReplacement(localize('打开本地文件夹'), () => openLocalFolderNow())
  }

  const handleSaveLocalFolder = async (): Promise<boolean> => {
    if (!localFolderSupported) {
      setStatusMsg(localize('当前浏览器不支持本地文件夹写入，请使用 Chrome / Edge 或桌面版。'))
      return false
    }
    setLocalProjectBusy(true)
    try {
      let binding = localProjectBindingRef.current
      if (!binding) {
        const directory = await pickLocalProjectDirectory('readwrite')
        if (!directory) return false
        binding = {
          directory,
          documentId: baseDocRef.current.id,
          ...(projectIdentityRef.current.id ? { projectId: projectIdentityRef.current.id } : {}),
        }
        localProjectBindingRef.current = binding
        setLocalProjectDirName(directory.name)
        setLocalProjectDirDocumentId(baseDocRef.current.id)
      }
      const savedSnapshot = JSON.stringify(baseDocRef.current)
      const pkg = createCurrentProjectPackage()
      assertLocalProjectSaveAllowed(binding, {
        documentId: pkg.document.id,
        projectId: pkg.manifest.id,
      })
      const files = await writeLocalProjectDirectory(binding.directory, pkg)
      localProjectBindingRef.current = {
        ...binding,
        documentId: pkg.document.id,
        projectId: pkg.manifest.id,
      }
      setLocalProjectDirDocumentId(pkg.document.id)
      savedDocSnapshotRef.current = savedSnapshot
      setStatusMsg(
        localize('已保存到本地文件夹：{name}（{files}）', {
          name: binding.directory.name,
          files: files.join(', '),
        }),
      )
      return true
    } catch (err) {
      if (err instanceof LocalProjectBindingError) {
        // A rejected binding must not be reused for a second blind write.
        localProjectBindingRef.current = null
        setLocalProjectDirName('')
        setLocalProjectDirDocumentId('')
      }
      setStatusMsg(localize('保存到本地文件夹失败：{msg}', { msg: (err as Error).message }))
      return false
    } finally {
      setLocalProjectBusy(false)
    }
  }

  const handleProjectFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    try {
      const file = input.files?.[0]
      if (!file) return
      const result = parseProjectPackage(await file.text())
      if (!result.ok) {
        setStatusMsg(
          localize('导入失败：{msg}', {
            msg: result.issues.map((issue) => `[${issue.code}] ${issue.message}`).join('; '),
          }),
        )
        return
      }
      handleImportProject(result.project)
    } catch (err) {
      setStatusMsg(localize('导入失败：{msg}', { msg: (err as Error).message }))
    } finally {
      input.value = ''
    }
  }

  const handleRestoreSnapshot = (snapshot: VersionSnapshot) => {
    if (previewDocRef.current) {
      setStatusMsg(localize('请先应用或取消 AI 补丁预览，再回退版本。'))
      return
    }
    const base = baseDocRef.current
    const beforeSnap = createVersionSnapshot(base, {
      reason: 'auto',
      label: localize('回退前快照：{label}', { label: snapshot.label }),
    })
    const result = restoreVersionSnapshot(base, snapshot)
    if (!result.ok) {
      setStatusMsg(
        localize('回退失败：{msg}', {
          msg: result.issues.map((issue) => issue.message).join('; '),
        }),
      )
      return
    }
    if (result.applied > 0) {
      // Keep the pre-restore state recoverable from the history drawer as well.
      void putSnapshot(beforeSnap)
    }
    commitDoc(result.document)
    setSelectedId(null)
    setSelectedNodeIds([])
    setHighlightedTerminalUnit(null)
    setTraceResult(null)
    pendingFocusIdRef.current = null
    const nextSheets = getDocumentSheets(result.document)
    if (!nextSheets.some((sheet) => sheet.id === activeSheetIdRef.current)) {
      setActiveSheetId(getDefaultSheetId(result.document))
    }
    bumpSheetEditingReset()
    setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
    const restoredSnap = createVersionSnapshot(result.document, {
      reason: 'restore',
      label: localize('回退到：{label}', { label: snapshot.label }),
    })
    void putSnapshot(restoredSnap).then((removed) => {
      if (removed !== null) setHistoryRefreshToken((value) => value + 1)
    })
    setStatusMsg(
      localize('已回退到版本：{label}（已作为新版本应用，可用撤销恢复）', {
        label: snapshot.label,
      }),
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
        status: localize('已切换到图纸页 {id} 并定位目标图元', { id: targetSheetId }),
      })
      return
    }
    setSelectedId(targetId)
    const cell = graphRef.current?.getCellById(targetId)
    if (cell) graphRef.current?.centerCell(cell)
  }

  function getSelectedRects(): RectLike[] {
    const graph = graphRef.current
    const rects: RectLike[] = []
    if (!graph) return rects
    const lockedDeviceIds = new Set(
      baseDocRef.current.devices.filter(isDeviceLocked).map((device) => device.id),
    )
    for (const id of selectedNodeIdsRef.current) {
      if (lockedDeviceIds.has(id)) continue
      const cell = graph.getCellById(id)
      if (cell && cell.isNode()) {
        const p = cell.getPosition()
        const s = cell.getSize()
        rects.push({ id, x: p.x, y: p.y, width: s.width, height: s.height })
      }
    }
    return rects
  }

  function applyNodePositions(positions: RectLike[], message: string) {
    if (blockPreviewMutation()) return
    const currentDoc = baseDocRef.current
    const byId = new Map(positions.map((p) => [p.id, p]))
    const lockedDeviceIds = new Set(
      currentDoc.devices.filter(isDeviceLocked).map((device) => device.id),
    )
    let changed = false
    function move<T extends { id: string; x: number; y: number }>(item: T): T {
      const p = byId.get(item.id)
      if (!p || lockedDeviceIds.has(item.id) || (item.x === p.x && item.y === p.y)) return item
      changed = true
      return { ...item, x: p.x, y: p.y }
    }
    const next: ElecanvsDocument = {
      ...currentDoc,
      devices: currentDoc.devices.map(move),
      groups: currentDoc.groups?.map(move),
      references: currentDoc.references?.map(move),
      powerBuses: currentDoc.powerBuses?.map(move),
    }
    if (!changed) return
    commitDoc(next)
    setStatusMsg(message)
  }

  function nudgeSelected(dx: number, dy: number) {
    const graph = graphRef.current
    if (!graph) return
    const positions: RectLike[] = []
    const lockedDeviceIds = new Set(
      baseDocRef.current.devices.filter(isDeviceLocked).map((device) => device.id),
    )
    for (const id of selectedNodeIdsRef.current) {
      if (lockedDeviceIds.has(id)) continue
      const cell = graph.getCellById(id)
      if (cell && cell.isNode()) {
        const p = cell.getPosition()
        const s = cell.getSize()
        positions.push({ id, x: p.x + dx, y: p.y + dy, width: s.width, height: s.height })
      }
    }
    if (positions.length === 0) return
    applyNodePositions(positions, t('statusbar.nudged'))
  }

  const handleAlign = (mode: AlignMode) => {
    const rects = getSelectedRects()
    if (rects.length < 2) {
      setStatusMsg(t('statusbar.needMulti'))
      return
    }
    const after = alignRects(rects, mode, showGridRef.current ? 10 : 0)
    applyNodePositions(
      after,
      t('statusbar.aligned', { n: rects.length, mode: t(`align.${mode}` as MessageKey) }),
    )
  }
  useEffect(() => {
    handleAlignRef.current = handleAlign
    nudgeSelectedRef.current = nudgeSelected
  })

  const handleDistribute = (axis: DistributeAxis) => {
    const rects = getSelectedRects()
    if (rects.length < 3) {
      setStatusMsg(t('statusbar.needMulti'))
      return
    }
    const after = distributeRects(rects, axis, showGridRef.current ? 10 : 0)
    applyNodePositions(
      after,
      t('statusbar.distributed', {
        n: rects.length,
        mode: t(axis === 'h' ? 'align.distributeH' : 'align.distributeV'),
      }),
    )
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
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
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
              onAlign={handleAlign}
              onDistribute={handleDistribute}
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
            onDuplicateSheet={handleDuplicateSheet}
            onReorderSheet={handleReorderSheet}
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
            onSaveGenericComponent={handleSaveGenericComponent}
            onEnterSubdiagram={handleEnterSubdiagram}
            onWrapAsSubdiagram={(deviceId) => handleWrapAsSubdiagram(deviceId)}
            onExportBookletPdf={handleExportBookletPdf}
            onImportProject={handleImportProject}
            onSaveProject={handleSaveProject}
            onOpenLocalFolder={() => void handleOpenLocalFolder()}
            onSaveLocalFolder={() => void handleSaveLocalFolder()}
            localProjectDirName={localProjectDirDocumentId === doc.id ? localProjectDirName : ''}
            localProjectBusy={localProjectBusy}
            localFolderSupported={localFolderSupported}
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
