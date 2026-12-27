import { useCallback } from 'react'
import type { MutableRefObject } from 'react'
import type { Graph } from '@antv/x6'
import {
  addChildSheet,
  addSheet,
  duplicateSheet,
  ensureSubdiagramInterfaceDevices,
  getDefaultSheetId,
  getDocumentSheets,
  removeSheetCascade,
  removeSheetPromoteChildren,
  removeSheetSubtree,
  reorderSheet,
  setSheetParent,
  updateSheet,
  wrapDevicesAsSubdiagram,
} from '@elecanvs/ir'
import type { ElecanvsDocument, Sheet } from '@elecanvs/ir'
import type { HighlightedTerminalUnit } from '../constants.js'
import type { Lang, LocalizeFn, TranslateFn } from '../i18n.js'
import { convertSubsheetViewToComponent, createSubsheetView } from '../subsheetView.js'

export type JumpToSheet = (
  targetSheetId: string,
  opts?: { focusCellId?: string; status?: string },
) => boolean

export interface UseSheetNavigationOptions {
  doc: ElecanvsDocument
  docRef: MutableRefObject<ElecanvsDocument>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  activeSheetIdRef: MutableRefObject<string>
  graphRef: MutableRefObject<Graph | null>
  resolvedActiveSheetId: string
  blockPreviewMutation: () => boolean
  commitDoc: (next: ElecanvsDocument, recordHistory?: boolean) => boolean
  setActiveSheetId: (id: string) => void
  setSelectedId: (id: string | null) => void
  setSelectedNodeIds: (ids: string[]) => void
  setHighlightedTerminalUnit: (unit: HighlightedTerminalUnit | null) => void
  pendingFocusIdRef: MutableRefObject<string | null>
  selectedIdRef: MutableRefObject<string | null>
  selectedNodeIdsRef: MutableRefObject<string[]>
  bumpSheetEditingReset: () => void
  setStatusMsg: (msg: string) => void
  lang: Lang
  t: TranslateFn
  localize: LocalizeFn
}

export function useSheetNavigation({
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
}: UseSheetNavigationOptions) {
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
    [
      docRef,
      setStatusMsg,
      localize,
      activeSheetIdRef,
      pendingFocusIdRef,
      setSelectedId,
      graphRef,
      setHighlightedTerminalUnit,
      setActiveSheetId,
    ],
  )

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

  const handleCreateSubsheetView = (deviceId?: string) => {
    if (blockPreviewMutation()) return
    const targetId = deviceId ?? selectedIdRef.current ?? selectedNodeIdsRef.current[0] ?? null
    const device = targetId
      ? baseDocRef.current.devices.find((item) => item.id === targetId)
      : undefined
    if (!device) {
      setStatusMsg(
        lang === 'en'
          ? 'Select a module with an internal sub-sheet first.'
          : '请先选中一个带内部子图的模块。',
      )
      return
    }
    // Compute the graph-coordinate rectangle of the visible canvas area so the new
    // view can be auto-placed where the user can actually see and click it.
    // X6 naming: `graphToLocal` maps client/screen coordinates into model/graph space.
    let visibleArea: { x: number; y: number; width: number; height: number } | undefined
    const graph = graphRef.current
    if (graph?.container) {
      const rect = graph.container.getBoundingClientRect()
      // `graphToLocal` expects container-relative coordinates (the canvas container
      // does not start at the browser window origin).
      const left = 12
      const top = 12
      const width = rect.width - 24
      const height = rect.height - 24
      if (width > 160 && height > 160) {
        const area = graph.graphToLocal({ x: left, y: top, width, height })
        visibleArea = { x: area.x, y: area.y, width: area.width, height: area.height }
      }
    }
    const res = createSubsheetView(baseDocRef.current, device.id, { visibleArea })
    if (!res.ok || !res.viewDevice) {
      setStatusMsg(res.message)
      return
    }
    commitDoc(res.document)
    setSelectedId(res.viewDevice.id)
    setSelectedNodeIds([res.viewDevice.id])
    setStatusMsg(res.message)
  }

  const handleConvertSubsheetViewToComponent = (deviceId?: string) => {
    if (blockPreviewMutation()) return
    const targetId = deviceId ?? selectedIdRef.current ?? selectedNodeIdsRef.current[0] ?? null
    if (!targetId) return
    const res = convertSubsheetViewToComponent(baseDocRef.current, targetId)
    if (!res.ok || !res.device) {
      setStatusMsg(res.message)
      return
    }
    commitDoc(res.document)
    setSelectedId(res.device.id)
    setSelectedNodeIds([res.device.id])
    setStatusMsg(res.message)
  }

  const handleEnsureSubsheetInterfaces = (deviceId?: string) => {
    if (blockPreviewMutation()) return
    const targetId = deviceId ?? selectedIdRef.current ?? selectedNodeIdsRef.current[0] ?? null
    const device = targetId
      ? baseDocRef.current.devices.find((item) => item.id === targetId)
      : undefined
    if (!device) {
      setStatusMsg(
        lang === 'en'
          ? 'Select a module with an internal sub-sheet first.'
          : '请先选中一个带内部子图的模块。',
      )
      return
    }
    const res = ensureSubdiagramInterfaceDevices(baseDocRef.current, device.id)
    if (!res.ok) {
      setStatusMsg(res.message)
      return
    }
    if (res.created.length > 0) {
      commitDoc(res.document)
      setStatusMsg(res.message)
    } else {
      setStatusMsg(
        lang === 'en'
          ? 'All module ports already have interface nodes.'
          : '该模块的所有端口都已有接口节点，无需补齐。',
      )
    }
  }

  return {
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
  }
}
