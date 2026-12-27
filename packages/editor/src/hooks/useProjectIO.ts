import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, MutableRefObject } from 'react'
import type { Graph } from '@antv/x6'
import {
  SAMPLE_CABINET_WIRING,
  createProjectPackage,
  createVersionSnapshot,
  getDefaultSheetId,
  getDocumentSheets,
  getProjectCustomSymbols,
  parseProjectPackage,
  restoreVersionSnapshot,
  serializeProjectPackage,
  validateDocument,
  validateDocumentIntegrity,
} from '@elecanvs/ir'
import type {
  Device,
  ElecanvsDocument,
  ElecanvsProjectPackage,
  TraceResult,
  VersionSnapshot,
} from '@elecanvs/ir'
import type {
  BridgeLocalProjectRequestPayload,
  BridgeLocalProjectResultPayload,
} from '@elecanvs/bridge-protocol'
import { LocalProjectNotFoundError } from '@elecanvs/bridge-protocol/local-project'
import { createSymbolRegistry } from '@elecanvs/symbols'
import type { SymbolDefinition, SymbolRegistry } from '@elecanvs/symbols'
import packageJson from '../../package.json'
import { downloadText } from '../constants.js'
import type { DocumentSourceKey, HighlightedTerminalUnit } from '../constants.js'
import {
  assertLocalProjectSaveAllowed,
  buildLocalProjectFiles,
  createLocalProjectBinding,
  createVersionedProjectFileName,
  isLocalFolderAccessSupported,
  LocalProjectBindingError,
  parseLocalProjectRawSource,
  pickLocalProjectDirectory,
  readLocalProjectDirectory,
  writeLocalProjectDirectory,
} from '../localProject.js'
import type { LocalProjectBinding, LocalProjectSource } from '../localProject.js'
import {
  openDesktopLibraryProject,
  probeDesktopLibrary,
  refreshDesktopLibrary,
  saveDesktopLibraryProject,
} from '../desktopLibrary.js'
import type { DesktopLibraryInfo } from '../desktopLibrary.js'
import { listSnapshots, putSnapshot } from '../historyStore.js'
import { clearDraft, isMeaningfulDraft, listDrafts, saveDraft } from '../draftStore.js'
import type { SavedDraft } from '../draftStore.js'
import { loadCustomSymbolsFromDB, saveCustomSymbolsToDB } from '../customSymbolStore.js'
import { createSymbolFromGenericComponent } from '../genericComponent.js'
import { installMissingExtensionSymbols } from '../extensionPackInstall.js'
import { isExtensionSymbolId } from '../symbolLibraryState.js'
import type { LocalizeFn, TranslateFn } from '../i18n.js'

const CUSTOM_SYMBOLS_KEY = 'elecanvs.customSymbols'

interface PendingReplacement {
  label: string
  run: () => void | Promise<void>
}

function loadCustomSymbols(registry: SymbolRegistry): SymbolDefinition[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_SYMBOLS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (Array.isArray(parsed)) {
      registry.replace(parsed)
    }
    return registry.getCustomSymbols()
  } catch {
    return []
  }
}

async function persistCustomSymbols(symbols: SymbolDefinition[]): Promise<boolean> {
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

export interface UseProjectIOOptions {
  doc: ElecanvsDocument
  sampleKey: DocumentSourceKey
  docRef: MutableRefObject<ElecanvsDocument>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  previewDocRef: MutableRefObject<ElecanvsDocument | null>
  hasUserEditedRef: MutableRefObject<boolean>
  graphRef: MutableRefObject<Graph | null>
  activeSheetIdRef: MutableRefObject<string>
  pendingFocusIdRef: MutableRefObject<string | null>
  bridgeRevisionRef: MutableRefObject<number>
  blockPreviewMutation: () => boolean
  commitDoc: (next: ElecanvsDocument, recordHistory?: boolean) => boolean
  replaceDocument: (next: ElecanvsDocument, options?: { hasUserEdited?: boolean }) => unknown
  bumpSheetEditingReset: () => void
  setSampleKey: (key: DocumentSourceKey) => void
  setActiveSheetId: (id: string) => void
  setSelectedId: (id: string | null) => void
  setSelectedNodeIds: (ids: string[]) => void
  setHighlightedTerminalUnit: (unit: HighlightedTerminalUnit | null) => void
  setTraceResult: (result: TraceResult | null) => void
  setStatusMsg: (msg: string) => void
  t: TranslateFn
  localize: LocalizeFn
  hostLocalProjectSupported?: boolean
  requestHostLocalProject?: (
    payload: BridgeLocalProjectRequestPayload,
  ) => Promise<BridgeLocalProjectResultPayload> | null
  /** Schedule a fit-to-view after a document load (sets the first-render LOD hint). */
  requestFitView?: (delayMs?: number) => void
}

export function useProjectIO({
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
  hostLocalProjectSupported = false,
  requestHostLocalProject,
  requestFitView,
}: UseProjectIOOptions) {
  const savedDocSnapshotRef = useRef<string | null>(JSON.stringify(SAMPLE_CABINET_WIRING))
  const saveProjectRef = useRef<(() => void) | null>(null)
  const localProjectBindingRef = useRef<LocalProjectBinding | null>(null)
  const projectIdentityRef = useRef<{ id?: string; createdAt?: string }>({})

  const [symbolRegistry] = useState<SymbolRegistry>(() => createSymbolRegistry())
  const symbolRegistryRef = useRef(symbolRegistry)
  const [customSymbols, setCustomSymbols] = useState<SymbolDefinition[]>(() =>
    loadCustomSymbols(symbolRegistry),
  )
  const [localProjectDirName, setLocalProjectDirName] = useState('')
  const [localProjectDirDocumentId, setLocalProjectDirDocumentId] = useState('')
  const [localProjectBusy, setLocalProjectBusy] = useState(false)
  const [localFolderSupported] = useState(
    () => hostLocalProjectSupported || isLocalFolderAccessSupported(),
  )
  const [pendingDraft, setPendingDraft] = useState<SavedDraft | null>(null)
  const [persistenceWarning, setPersistenceWarning] = useState(false)
  const [pendingReplacement, setPendingReplacement] = useState<PendingReplacement | null>(null)
  const [replacementBusy, setReplacementBusy] = useState(false)
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0)
  const desktopLibraryRef = useRef<DesktopLibraryInfo | null>(null)
  const [desktopLibrary, setDesktopLibrary] = useState<DesktopLibraryInfo | null>(null)

  useEffect(() => {
    let cancelled = false
    void probeDesktopLibrary().then((info) => {
      if (cancelled || !info) return
      desktopLibraryRef.current = info
      setDesktopLibrary(info)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const persistSymbols = () => {
    void persistCustomSymbols(symbolRegistryRef.current.getCustomSymbols()).then((ok) => {
      if (!ok) setPersistenceWarning(true)
    })
  }
  const ensureDefaultExtensionPacks = useCallback(() => {
    const added = installMissingExtensionSymbols(symbolRegistryRef.current)
    if (added === 0) return
    void persistCustomSymbols(symbolRegistryRef.current.getCustomSymbols()).then((ok) => {
      if (!ok) setPersistenceWarning(true)
    })
    setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
  }, [])
  const clearLocalProjectBinding = (clearHost = true) => {
    localProjectBindingRef.current = null
    setLocalProjectDirName('')
    setLocalProjectDirDocumentId('')
    if (clearHost && requestHostLocalProject) {
      const request = requestHostLocalProject({ operation: 'clear' })
      if (request) void request.catch(() => undefined)
    }
  }

  const handleImportCustomSymbols = (inputs: unknown[]) => {
    const added: string[] = []
    const errors: string[] = []
    for (const input of inputs) {
      const res = symbolRegistryRef.current.register(input)
      if (res.valid && res.symbol) added.push(res.symbol.name)
      else
        errors.push(res.issues.map((i) => `${i.path}: ${i.message}`).join('; ') || 'invalid symbol')
    }
    if (added.length > 0) {
      persistSymbols()
      setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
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
    if (!symbolRegistryRef.current.unregister(id)) return
    persistSymbols()
    setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
    setStatusMsg(localize('已移除自定义符号：{id}', { id }))
  }

  const handleSaveGenericComponent = (device: Device) => {
    if (device.ports.length === 0) {
      setStatusMsg(t('generic.saveNeedsPort'))
      return
    }
    const result = symbolRegistryRef.current.register(createSymbolFromGenericComponent(device))
    if (!result.valid || !result.symbol) {
      const reason =
        result.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ') ||
        'invalid symbol'
      setStatusMsg(t('generic.saveToLibraryFailed', { reason }))
      return
    }
    persistSymbols()
    setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
    setStatusMsg(t('generic.savedToLibrary', { name: result.symbol.name }))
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
      const saved =
        desktopLibraryRef.current || localProjectBindingRef.current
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
          const legacy = symbolRegistryRef.current.getCustomSymbols()
          if (legacy.length > 0) {
            void saveCustomSymbolsToDB(legacy).then((ok) => {
              if (!ok && active) setPersistenceWarning(true)
            })
          }
          ensureDefaultExtensionPacks()
          return
        }
        symbolRegistryRef.current.replace(stored)
        ensureDefaultExtensionPacks()
        setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
      })
      .catch(() => {
        if (active) setPersistenceWarning(true)
      })
    return () => {
      active = false
    }
  }, [ensureDefaultExtensionPacks])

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
      symbolRegistryRef.current.replace(pendingDraft.customSymbols)
      ensureDefaultExtensionPacks()
      persistSymbols()
      setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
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
    if (requestFitView) requestFitView(40)
    else setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
  }

  const handleDismissDraft = () => {
    const draft = pendingDraft
    setPendingDraft(null)
    if (draft) void clearDraft(draft.doc.id)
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

  const applyImportDocument = (
    imported: ElecanvsDocument,
    options?: { clearHost?: boolean },
  ): boolean => {
    if (blockPreviewMutation()) return false
    if (!validateImportedDocument(imported)) return false
    clearLocalProjectBinding(options?.clearHost ?? true)
    setSampleKey('custom')
    commitDoc(imported)
    savedDocSnapshotRef.current = JSON.stringify(imported)
    setActiveSheetId(getDefaultSheetId(imported))
    bumpSheetEditingReset()
    pendingFocusIdRef.current = null
    setTraceResult(null)
    if (requestFitView) requestFitView(40)
    else setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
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
    const projectCustomSymbols = symbolRegistryRef.current.getCustomSymbols()
    const pkg = createProjectPackage({
      document: base,
      name: base.title || base.id,
      appVersion: packageJson.version,
      ...(projectIdentityRef.current.id ? { id: projectIdentityRef.current.id } : {}),
      ...(projectIdentityRef.current.createdAt
        ? { createdAt: projectIdentityRef.current.createdAt }
        : {}),
      ...(projectCustomSymbols.length > 0 ? { customSymbols: projectCustomSymbols } : {}),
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

  const saveToDesktopLibrary = async (): Promise<boolean> => {
    setLocalProjectBusy(true)
    try {
      const savedSnapshot = JSON.stringify(baseDocRef.current)
      const pkg = createCurrentProjectPackage()
      const identity = { documentId: pkg.document.id, projectId: pkg.manifest.id }
      const binding = localProjectBindingRef.current
      const folder = binding?.desktopFolder
      if (binding && folder) assertLocalProjectSaveAllowed(binding, identity)
      const result = await saveDesktopLibraryProject({
        ...(folder ? { folder } : {}),
        identity,
        files: buildLocalProjectFiles(pkg),
      })
      localProjectBindingRef.current = {
        ...(localProjectBindingRef.current ?? {}),
        desktopFolder: result.folder,
        directoryName: result.folder,
        ...identity,
      }
      setLocalProjectDirDocumentId(pkg.document.id)
      setLocalProjectDirName(result.folder)
      savedDocSnapshotRef.current = savedSnapshot
      try {
        const info = await refreshDesktopLibrary()
        desktopLibraryRef.current = info
        setDesktopLibrary(info)
      } catch {
        // The drawing is on disk already; a stale list is not fatal.
      }
      setStatusMsg(
        result.created
          ? localize('已保存到文档图纸库：{name}', { name: result.folder })
          : localize('已保存到 {name}（已覆盖当前图纸）', { name: result.folder }),
      )
      return true
    } catch (err) {
      if ((err as { code?: string }).code === 'IDENTITY_CONFLICT') clearLocalProjectBinding()
      setStatusMsg(localize('保存到文档图纸库失败：{msg}', { msg: (err as Error).message }))
      return false
    } finally {
      setLocalProjectBusy(false)
    }
  }

  const handleSaveProject = (): boolean => {
    if (desktopLibraryRef.current) {
      void saveToDesktopLibrary()
      return true
    }
    try {
      const savedSnapshot = JSON.stringify(baseDocRef.current)
      const pkg = createCurrentProjectPackage()
      const text = serializeProjectPackage(pkg)
      const filename = createVersionedProjectFileName(pkg.manifest.name || pkg.document.id)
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

  const applyImportProject = (
    project: ElecanvsProjectPackage,
    options?: { clearHost?: boolean },
  ): boolean => {
    if (blockPreviewMutation()) return false
    if (!validateImportedDocument(project.document)) return false
    const previousCustomSymbols = symbolRegistryRef.current.getCustomSymbols()
    const previousIdentity = projectIdentityRef.current
    clearLocalProjectBinding(options?.clearHost ?? true)
    projectIdentityRef.current = {
      id: project.manifest.id,
      createdAt: project.manifest.createdAt,
    }
    const { added, issues } = symbolRegistryRef.current.replace(
      getProjectCustomSymbols(project) ?? [],
    )
    if (!applyImportDocument(project.document, { clearHost: false })) {
      symbolRegistryRef.current.replace(previousCustomSymbols)
      projectIdentityRef.current = previousIdentity
      return false
    }
    ensureDefaultExtensionPacks()
    persistSymbols()
    setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
    const warning =
      issues.length > 0
        ? localize('；部分自定义符号无效已跳过：{reason}', {
            reason: issues.map((i) => `${i.path}: ${i.message}`).join('; '),
          })
        : ''
    setStatusMsg(
      localize('已打开项目：{title}（{devices} 设备 / {wires} 导线，自定义符号 {n} 个）{warning}', {
        title: project.document.title,
        devices: project.document.devices.length,
        wires: project.document.wires.length,
        n: added.filter((symbol) => !isExtensionSymbolId(symbol.id)).length,
        warning,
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
      const hostRequest = requestHostLocalProject?.({ operation: 'open' })
      let source: LocalProjectSource
      let directoryName: string
      let binding: LocalProjectBinding
      if (hostRequest) {
        const result = await hostRequest
        if (result.operation !== 'open') throw new Error('宿主返回了错误的本地项目打开结果')
        source = parseLocalProjectRawSource(result.source)
        directoryName = result.directoryName
        binding = {
          directoryName,
          documentId: source.document.id,
          ...(source.project?.manifest.id ? { projectId: source.project.manifest.id } : {}),
        }
      } else {
        const directory = await pickLocalProjectDirectory('read')
        if (!directory) return
        source = await readLocalProjectDirectory(directory)
        directoryName = directory.name
        binding = createLocalProjectBinding(directory, source)
      }
      let applied = false
      if (source.project) {
        applied = applyImportProject(source.project, { clearHost: !hostRequest })
      } else {
        const previousCustomSymbols = symbolRegistryRef.current.getCustomSymbols()
        const previousIdentity = projectIdentityRef.current
        projectIdentityRef.current = {}
        symbolRegistryRef.current.replace(source.customSymbols ?? [])
        applied = applyImportDocument(source.document, { clearHost: !hostRequest })
        if (!applied) {
          symbolRegistryRef.current.replace(previousCustomSymbols)
          projectIdentityRef.current = previousIdentity
        } else {
          ensureDefaultExtensionPacks()
          persistSymbols()
          setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
        }
      }
      if (!applied) return
      localProjectBindingRef.current = binding
      setLocalProjectDirName(directoryName)
      setLocalProjectDirDocumentId(source.document.id)
      setStatusMsg(
        localize('已打开本地文件夹：{name}（{file}）', {
          name: directoryName,
          file: source.fileName,
        }),
      )
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      setStatusMsg(localize('打开本地文件夹失败：{msg}', { msg: (err as Error).message }))
    } finally {
      setLocalProjectBusy(false)
    }
  }

  const openDesktopLibraryProjectNow = async (folder: string): Promise<boolean> => {
    setLocalProjectBusy(true)
    try {
      const opened = await openDesktopLibraryProject(folder)
      const source = parseLocalProjectRawSource(opened.source)
      let applied = false
      if (source.project) {
        applied = applyImportProject(source.project)
      } else {
        const previousCustomSymbols = symbolRegistryRef.current.getCustomSymbols()
        const previousIdentity = projectIdentityRef.current
        projectIdentityRef.current = {}
        symbolRegistryRef.current.replace(source.customSymbols ?? [])
        applied = applyImportDocument(source.document)
        if (!applied) {
          symbolRegistryRef.current.replace(previousCustomSymbols)
          projectIdentityRef.current = previousIdentity
        } else {
          ensureDefaultExtensionPacks()
          persistSymbols()
          setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
        }
      }
      if (!applied) return false
      localProjectBindingRef.current = {
        desktopFolder: folder,
        directoryName: folder,
        documentId: source.document.id,
        ...(source.project?.manifest.id ? { projectId: source.project.manifest.id } : {}),
      }
      setLocalProjectDirName(folder)
      setLocalProjectDirDocumentId(source.document.id)
      setStatusMsg(
        localize('已打开文档图纸：{name}（{file}）', { name: folder, file: source.fileName }),
      )
      return true
    } catch (err) {
      setStatusMsg(localize('打开文档图纸失败：{msg}', { msg: (err as Error).message }))
      return false
    } finally {
      setLocalProjectBusy(false)
    }
  }

  const handleOpenDesktopProject = (folder: string) => {
    requestReplacement(localize('打开文档图纸：{name}', { name: folder }), () => {
      void openDesktopLibraryProjectNow(folder)
    })
  }

  const handleRefreshDesktopLibrary = async () => {
    try {
      const info = await refreshDesktopLibrary()
      desktopLibraryRef.current = info
      setDesktopLibrary(info)
    } catch (err) {
      setStatusMsg(localize('刷新文档图纸库失败：{msg}', { msg: (err as Error).message }))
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
    if (desktopLibraryRef.current) return saveToDesktopLibrary()
    if (!localFolderSupported) {
      setStatusMsg(localize('当前浏览器不支持本地文件夹写入，请使用 Chrome / Edge 或桌面版。'))
      return false
    }
    setLocalProjectBusy(true)
    try {
      const savedSnapshot = JSON.stringify(baseDocRef.current)
      const pkg = createCurrentProjectPackage()
      const identity = {
        documentId: pkg.document.id,
        projectId: pkg.manifest.id,
      }
      const hostRequest = requestHostLocalProject?.({
        operation: 'save',
        identity,
        files: buildLocalProjectFiles(pkg),
      })
      let directoryName: string
      let writtenPaths: string[]
      if (hostRequest) {
        const result = await hostRequest
        if (result.operation !== 'save') throw new Error('宿主返回了错误的本地项目保存结果')
        directoryName = result.directoryName
        writtenPaths = result.writtenPaths
      } else {
        let binding = localProjectBindingRef.current
        if (!binding) {
          const directory = await pickLocalProjectDirectory('readwrite')
          if (!directory) return false
          let existing: LocalProjectSource | null = null
          try {
            existing = await readLocalProjectDirectory(directory)
          } catch (error) {
            if (!(error instanceof LocalProjectNotFoundError)) throw error
          }
          if (existing) {
            const existingProjectId = existing.project?.manifest.id
            if (
              existing.document.id !== identity.documentId ||
              (existingProjectId && identity.projectId && existingProjectId !== identity.projectId)
            ) {
              throw new LocalProjectBindingError(
                '目标文件夹已有不同项目，已拒绝覆盖。请选择空文件夹或重新打开目标项目。',
              )
            }
          }
          binding = { directory, directoryName: directory.name, ...identity }
        }
        assertLocalProjectSaveAllowed(binding, identity)
        writtenPaths = await writeLocalProjectDirectory(binding.directory!, pkg)
        directoryName = binding.directoryName ?? binding.directory!.name
        localProjectBindingRef.current = { ...binding, directoryName, ...identity }
      }
      localProjectBindingRef.current = {
        ...(localProjectBindingRef.current ?? {}),
        directoryName,
        ...identity,
      }
      setLocalProjectDirDocumentId(pkg.document.id)
      setLocalProjectDirName(directoryName)
      savedDocSnapshotRef.current = savedSnapshot
      setStatusMsg(
        localize('已保存到本地文件夹：{name}（{files}）', {
          name: directoryName,
          files: writtenPaths.join(', '),
        }),
      )
      return true
    } catch (err) {
      if (err instanceof LocalProjectBindingError || (err as Error).name === 'IDENTITY_CONFLICT') {
        // A rejected binding must not be reused for a second blind write.
        clearLocalProjectBinding()
      }
      setStatusMsg(localize('保存到本地文件夹失败：{msg}', { msg: (err as Error).message }))
      return false
    } finally {
      setLocalProjectBusy(false)
    }
  }

  const handleProjectFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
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
    clearLocalProjectBinding()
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
    if (requestFitView) requestFitView(40)
    else setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
    const restoredSnap = createVersionSnapshot(result.document, {
      reason: 'restore',
      label: localize('回退到：{label}', { label: snapshot.label }),
    })
    void putSnapshot(restoredSnap).then((removed) => {
      if (removed !== null) setHistoryRefreshToken((value) => value + 1)
    })
    setStatusMsg(
      localize('已回退到版本：{label}（本地文件夹绑定已清除，可用撤销恢复）', {
        label: snapshot.label,
      }),
    )
  }

  return {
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
    desktopLibraryAvailable: desktopLibrary !== null,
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
  }
}
