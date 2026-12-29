import { useCallback, useEffect, useRef } from 'react'
import type { MutableRefObject } from 'react'
import type { Graph } from '@antv/x6'
import { createId } from '@elecanvs/ir'
import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
  Sheet,
} from '@elecanvs/ir'
import type { SymbolRegistry } from '@elecanvs/symbols'
import type { TabKey } from '../constants.js'
import { isDeviceLocked } from '../deviceLock.js'
import { clearAutoRoutedWiresForDevices } from '../elkAutoRoute.js'
import { alignRects, distributeRects } from '../canvasOps.js'
import { applyEditorDocumentCommand } from '../editorCommands.js'
import type { AlignMode, DistributeAxis, RectLike } from '../canvasOps.js'
import { CANVAS_SNAP_GRID_SIZE } from '../grid.js'
import { resizeTextAnnotationDevice } from '../textAnnotation.js'
import {
  NOTE_POINT_DEFAULT_COLOR,
  NOTE_POINT_DEFAULT_FONT_SIZE,
  NOTE_POINT_DEFAULT_WIDTH,
  NOTE_POINT_SYMBOL_ID,
  resizeNotePointDevice,
} from '../notePoint.js'
import {
  copySelectionToClipboard,
  duplicateSelectionInDocument,
  getCenteredPasteOffset,
  pasteClipboardIntoDocument,
} from '../clipboardOps.js'
import type { ClipboardPayload } from '../clipboardOps.js'
import type { Lang, LocalizeFn, MessageKey, TranslateFn } from '../i18n.js'
import { findComboForCell, isComboGroup } from '../deviceCombo.js'

export interface UseCanvasCommandsOptions {
  doc: ElecanvsDocument
  sheetDoc: ElecanvsDocument
  sheets: Sheet[]
  baseDocRef: MutableRefObject<ElecanvsDocument>
  activeSheetIdRef: MutableRefObject<string>
  graphRef: MutableRefObject<Graph | null>
  symbolRegistryRef: MutableRefObject<SymbolRegistry>
  selectedId: string | null
  selectedIdRef: MutableRefObject<string | null>
  selectedNodeIdsRef: MutableRefObject<string[]>
  selectedCellIdsRef: MutableRefObject<string[]>
  showGridRef: MutableRefObject<boolean>
  resolvedActiveSheetId: string
  blockPreviewMutation: () => boolean
  commitDoc: (next: ElecanvsDocument, recordHistory?: boolean) => boolean
  clipboardRef: MutableRefObject<ClipboardPayload | null>
  setHasClipboard: (value: boolean) => void
  setSelectedId: (id: string | null) => void
  setSelectedNodeIds: (ids: string[]) => void
  setActiveTab: (tab: TabKey) => void
  setStatusMsg: (msg: string) => void
  lang: Lang
  t: TranslateFn
  localize: LocalizeFn
}

export function useCanvasCommands({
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
}: UseCanvasCommandsOptions) {
  const getSelectionIds = useCallback((): string[] => {
    const ids = new Set<string>()
    for (const id of selectedNodeIdsRef.current) ids.add(id)
    for (const id of selectedCellIdsRef.current) ids.add(id)
    if (ids.size === 0 && selectedIdRef.current) ids.add(selectedIdRef.current)
    return [...ids]
  }, [selectedCellIdsRef, selectedIdRef, selectedNodeIdsRef])

  // Last pointer position in client coordinates, so keyboard paste can place
  // the pasted selection under the cursor.
  const pointerClientRef = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const trackPointer = (event: PointerEvent) => {
      pointerClientRef.current = { x: event.clientX, y: event.clientY }
    }
    window.addEventListener('pointermove', trackPointer, true)
    window.addEventListener('pointerdown', trackPointer, true)
    return () => {
      window.removeEventListener('pointermove', trackPointer, true)
      window.removeEventListener('pointerdown', trackPointer, true)
    }
  }, [])

  const resolvePasteCenter = useCallback(
    (clientPoint?: { x: number; y: number }): { x: number; y: number } | null => {
      const graph = graphRef.current
      if (!graph) return null
      const rect = graph.container.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null
      const pointer = clientPoint ?? pointerClientRef.current
      const overCanvas =
        pointer !== null &&
        pointer.x >= rect.left &&
        pointer.x <= rect.right &&
        pointer.y >= rect.top &&
        pointer.y <= rect.bottom
      // Centre the pasted selection on the cursor; when the cursor is outside
      // the canvas (e.g. over a side panel) use the centre of the visible canvas.
      const clientX = overCanvas ? pointer.x : rect.left + rect.width / 2
      const clientY = overCanvas ? pointer.y : rect.top + rect.height / 2
      const local = graph.clientToLocal(clientX, clientY)
      return { x: local.x, y: local.y }
    },
    [graphRef],
  )

  const handleCopySelection = useCallback(() => {
    const ids = getSelectionIds()
    const payload = copySelectionToClipboard(baseDocRef.current, ids)
    if (!payload) return
    clipboardRef.current = payload
    setHasClipboard(true)
    setStatusMsg(
      lang === 'en'
        ? `Copied ${payload.devices.length} device(s) and ${payload.wires.length} wire(s).`
        : `已复制 ${payload.devices.length} 个设备、${payload.wires.length} 条内部导线。`,
    )
  }, [baseDocRef, clipboardRef, getSelectionIds, lang, setHasClipboard, setStatusMsg])

  const handlePasteSelection = useCallback(
    (clientPoint?: { x: number; y: number }) => {
      if (blockPreviewMutation()) return
      const payload = clipboardRef.current
      if (!payload) return
      const center = resolvePasteCenter(clientPoint)
      const centeredOffset = center ? getCenteredPasteOffset(payload, center) : null
      const res = pasteClipboardIntoDocument(baseDocRef.current, payload, {
        sheetId: activeSheetIdRef.current,
        ...(centeredOffset ?? {}),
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
    },
    [
      baseDocRef,
      activeSheetIdRef,
      blockPreviewMutation,
      commitDoc,
      clipboardRef,
      resolvePasteCenter,
      setSelectedId,
      setSelectedNodeIds,
      setStatusMsg,
      lang,
    ],
  )

  const handleDuplicateSelection = useCallback(() => {
    if (blockPreviewMutation()) return
    const ids = getSelectionIds()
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
  }, [
    baseDocRef,
    activeSheetIdRef,
    blockPreviewMutation,
    commitDoc,
    getSelectionIds,
    setSelectedId,
    setSelectedNodeIds,
    setStatusMsg,
    lang,
  ])

  const handleAddSymbol = (symbolId: string, x?: number, y?: number) => {
    if (blockPreviewMutation()) return
    const sym = symbolRegistryRef.current.resolve(symbolId)
    const px = x !== undefined ? Math.round(x / 10) * 10 : 220 + (sheetDoc.devices.length % 5) * 24
    const py = y !== undefined ? Math.round(y / 10) * 10 : 180 + (sheetDoc.devices.length % 5) * 24
    if (symbolId === 'group_box') {
      const group: GroupBox = {
        id: createId('grp'),
        label: sym?.name ?? localize('功能分组'),
        description: localize('虚线框内的设备属于同一功能单元'),
        x: px,
        y: py,
        width: sym?.width ?? 320,
        height: sym?.height ?? 180,
        color: '#2563eb',
        sheetId: resolvedActiveSheetId,
      }
      commitDoc(applyEditorDocumentCommand(doc, { type: 'add-group', group }))
      setSelectedId(group.id)
      setActiveTab('props')
      setStatusMsg(localize('已添加功能分组框 {label}', { label: group.label }))
      return
    }
    if (symbolId === 'cross_sheet_reference') {
      const otherSheet = sheets.find((s) => s.id !== resolvedActiveSheetId)
      const reference: CrossSheetReference = {
        id: createId('ref'),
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
      commitDoc(applyEditorDocumentCommand(doc, { type: 'add-reference', reference }))
      setSelectedId(reference.id)
      setActiveTab('props')
      setStatusMsg(localize('已添加跨图引用，可在属性中修改目标图纸和信号。'))
      return
    }
    if (symbolId === 'power_bus') {
      const bus: PowerBus = {
        id: createId('bus'),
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
      commitDoc(applyEditorDocumentCommand(doc, { type: 'add-power-bus', bus }))
      setSelectedId(bus.id)
      setActiveTab('props')
      setStatusMsg(localize('已添加电源母线 {tag}', { tag: bus.tag }))
      return
    }
    const idx = doc.devices.filter((d) => d.symbolId === symbolId).length + 1
    const device = {
      ...symbolRegistryRef.current.instantiateDevice(symbolId, idx, px, py, lang),
      sheetId: resolvedActiveSheetId,
    }
    commitDoc(applyEditorDocumentCommand(doc, { type: 'add-device', device }))
    setSelectedId(device.id)
    setActiveTab('props')
    setStatusMsg(localize('已添加符号：{tag} ({name})', { tag: device.tag, name: device.name }))
  }

  const handleAddText = () => {
    if (blockPreviewMutation()) return
    const textCount =
      doc.devices.filter((device) => device.symbolId === 'text_annotation').length + 1
    const device = resizeTextAnnotationDevice({
      id: createId('txt'),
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
    })
    commitDoc(applyEditorDocumentCommand(doc, { type: 'add-device', device }))
    setSelectedId(device.id)
    setActiveTab('props')
    setStatusMsg(localize('已添加文字注释，可在右侧属性中修改内容、字号和颜色。'))
  }

  const handleAddNotePoint = () => {
    if (blockPreviewMutation()) return
    const noteCount =
      doc.devices.filter((device) => device.symbolId === NOTE_POINT_SYMBOL_ID).length + 1
    const base: Device = {
      id: createId('note'),
      tag: `NOTE${noteCount}`,
      symbolId: NOTE_POINT_SYMBOL_ID,
      name: localize('说明文字'),
      category: localize('文字标注'),
      location: localize('图纸标注'),
      spec: '',
      x: 240 + (sheetDoc.devices.length % 5) * 24,
      y: 180 + (sheetDoc.devices.length % 5) * 24,
      width: NOTE_POINT_DEFAULT_WIDTH,
      height: 30,
      ports: [],
      itemKind: 'annotation',
      meta: {
        dotStyle: 'hollow',
        fontSize: NOTE_POINT_DEFAULT_FONT_SIZE,
        color: NOTE_POINT_DEFAULT_COLOR,
      },
      sheetId: resolvedActiveSheetId,
    }
    const device = resizeNotePointDevice(base)
    commitDoc(applyEditorDocumentCommand(doc, { type: 'add-device', device }))
    setSelectedId(device.id)
    setActiveTab('props')
    setStatusMsg(localize('已添加说明点，可在右侧属性中修改说明文字、圆点样式、字号和颜色。'))
  }

  const handleDeleteSelected = () => {
    if (blockPreviewMutation()) return
    if (!selectedId) return
    // Locked devices are protected from every delete entry point (button, context menu, shortcut).
    const currentDoc = baseDocRef.current
    const comboCandidate =
      findComboForCell(currentDoc, selectedId) ??
      (currentDoc.groups ?? []).find((group) => group.id === selectedId && isComboGroup(group))
    if (comboCandidate && isComboGroup(comboCandidate)) {
      const memberIds = new Set(comboCandidate.memberIds)
      const lockedCount = currentDoc.devices.filter(
        (device) => memberIds.has(device.id) && isDeviceLocked(device),
      ).length
      if (lockedCount > 0) {
        setStatusMsg(localize('组合中有 {n} 个锁定元件，请先解锁后再删除。', { n: lockedCount }))
        return
      }
      commitDoc({
        ...currentDoc,
        devices: currentDoc.devices.filter((device) => !memberIds.has(device.id)),
        wires: currentDoc.wires.filter((wire) => !memberIds.has(wire.id)),
        groups: (currentDoc.groups ?? []).filter((group) => group.id !== comboCandidate.id),
      })
      setSelectedId(null)
      setStatusMsg(localize('已删除组合「{label}」及其全部成员。', { label: comboCandidate.label }))
      return
    }
    if (currentDoc.devices.some((d) => d.id === selectedId && isDeviceLocked(d))) {
      setStatusMsg(localize('元件已锁定，请先解锁后再删除。'))
      return
    }
    commitDoc(applyEditorDocumentCommand(doc, { type: 'delete-entity', id: selectedId }))
    setSelectedId(null)
  }

  function getSelectedRects(): RectLike[] {
    const graph = graphRef.current
    const rects: RectLike[] = []
    if (!graph) return rects
    const lockedDeviceIds = new Set(
      baseDocRef.current.devices.filter(isDeviceLocked).map((device) => device.id),
    )
    const comboMemberIds = new Set<string>()
    for (const group of baseDocRef.current.groups ?? []) {
      if (isComboGroup(group)) for (const id of group.memberIds) comboMemberIds.add(id)
    }
    for (const id of selectedNodeIdsRef.current) {
      if (lockedDeviceIds.has(id)) continue
      if (comboMemberIds.has(id)) continue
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
    if (blockPreviewMutation()) return false
    const currentDoc = baseDocRef.current
    const byId = new Map(positions.map((p) => [p.id, p]))
    const lockedDeviceIds = new Set(
      currentDoc.devices.filter(isDeviceLocked).map((device) => device.id),
    )
    let changed = false
    const movedIds = new Set<string>()
    function move<T extends { id: string; x: number; y: number }>(item: T): T {
      const p = byId.get(item.id)
      if (!p || lockedDeviceIds.has(item.id) || (item.x === p.x && item.y === p.y)) return item
      changed = true
      movedIds.add(item.id)
      return { ...item, x: p.x, y: p.y }
    }
    const nextDevices = currentDoc.devices.map(move)
    const nextGroups = currentDoc.groups?.map(move)
    const nextReferences = currentDoc.references?.map(move)
    const nextBuses = currentDoc.powerBuses?.map(move)
    const next: ElecanvsDocument = {
      ...currentDoc,
      devices: nextDevices,
      groups: nextGroups,
      references: nextReferences,
      powerBuses: nextBuses,
      wires: clearAutoRoutedWiresForDevices(currentDoc.wires, movedIds),
    }
    if (!changed) return false
    const committed = commitDoc(next)
    if (committed) setStatusMsg(message)
    return committed
  }

  function nudgeSelected(dx: number, dy: number) {
    const graph = graphRef.current
    if (!graph) return false
    const currentDoc = baseDocRef.current
    // A combo moves as one unit: if any member is locked the whole nudge is blocked.
    const touchedCombos = new Map<string, ReturnType<typeof findComboForCell>>()
    for (const id of selectedNodeIdsRef.current) {
      const combo = findComboForCell(currentDoc, id)
      if (combo) touchedCombos.set(combo.id, combo)
    }
    for (const combo of touchedCombos.values()) {
      if (!combo) continue
      const lockedCount = currentDoc.devices.filter(
        (device) => combo.memberIds.includes(device.id) && isDeviceLocked(device),
      ).length
      if (lockedCount > 0) {
        setStatusMsg(localize('组合中有 {n} 个锁定元件，请先解锁后再移动。', { n: lockedCount }))
        return false
      }
    }
    const positions: RectLike[] = []
    const lockedDeviceIds = new Set(
      currentDoc.devices.filter(isDeviceLocked).map((device) => device.id),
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
    if (positions.length === 0) return false
    const wireIds = new Set<string>()
    for (const id of selectedCellIdsRef.current) {
      if (currentDoc.wires.some((wire) => wire.id === id)) wireIds.add(id)
    }
    for (const combo of touchedCombos.values()) {
      if (!combo) continue
      for (const id of combo.memberIds) {
        if (currentDoc.wires.some((wire) => wire.id === id)) wireIds.add(id)
      }
    }
    const byId = new Map(positions.map((position) => [position.id, position]))
    let changed = false
    const movedIds = new Set<string>()
    function move<T extends { id: string; x: number; y: number }>(item: T): T {
      const p = byId.get(item.id)
      if (!p || lockedDeviceIds.has(item.id) || (item.x === p.x && item.y === p.y)) return item
      changed = true
      movedIds.add(item.id)
      return { ...item, x: p.x, y: p.y }
    }
    const nextDevices = currentDoc.devices.map(move)
    const nextGroups = currentDoc.groups?.map(move)
    const nextReferences = currentDoc.references?.map(move)
    const nextBuses = currentDoc.powerBuses?.map(move)
    const translatedWires = currentDoc.wires.map((wire) => {
      if (!wireIds.has(wire.id) || !wire.vertices?.length) return wire
      changed = true
      return {
        ...wire,
        vertices: wire.vertices.map((point) => ({ x: point.x + dx, y: point.y + dy })),
        ...(wire.autoRouted ? { autoRouted: true } : { manualRoute: true }),
      }
    })
    const next: ElecanvsDocument = {
      ...currentDoc,
      devices: nextDevices,
      groups: nextGroups,
      references: nextReferences,
      powerBuses: nextBuses,
      wires: clearAutoRoutedWiresForDevices(translatedWires, movedIds, {
        preservePairsWhereBothMoved: true,
      }),
    }
    if (!changed) return false
    const committed = commitDoc(next)
    if (committed) setStatusMsg(t('statusbar.nudged'))
    return committed
  }

  const handleAlign = (mode: AlignMode) => {
    const rects = getSelectedRects()
    if (rects.length < 2) {
      setStatusMsg(t('statusbar.needMulti'))
      return
    }
    const after = alignRects(rects, mode, showGridRef.current ? CANVAS_SNAP_GRID_SIZE : 0)
    applyNodePositions(
      after,
      t('statusbar.aligned', { n: rects.length, mode: t(`align.${mode}` as MessageKey) }),
    )
  }

  const handleDistribute = (axis: DistributeAxis) => {
    const rects = getSelectedRects()
    if (rects.length < 3) {
      setStatusMsg(t('statusbar.needMulti'))
      return
    }
    const after = distributeRects(rects, axis, showGridRef.current ? CANVAS_SNAP_GRID_SIZE : 0)
    applyNodePositions(
      after,
      t('statusbar.distributed', {
        n: rects.length,
        mode: t(axis === 'h' ? 'align.distributeH' : 'align.distributeV'),
      }),
    )
  }

  return {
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
  }
}
