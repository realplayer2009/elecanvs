import { useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import {
  filterDocumentBySheet,
  findIncomingReferences,
  getDefaultSheetId,
  getDocumentSheets,
  resolveItemSheetId,
  runErc,
} from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import {
  checkTerminalStrips,
  inspectTerminalStrip,
  listTerminalStrips,
} from '@elecanvs/terminal-plugin'
import { listRelayStrips } from '../relayStrip.js'
import {
  estimateFitScale,
  overviewScaleThreshold,
  resolveViewportLodLevel,
} from '../viewportLod.js'

interface UseDocumentDerivedStateOptions {
  doc: ElecanvsDocument
  effectiveDoc: ElecanvsDocument
  previewDoc: ElecanvsDocument | null
  activeSheetId: string
  selectedId: string | null
  selectedStripTag: string
  setSelectedStripTag: Dispatch<SetStateAction<string>>
  zoomScale: number
  fitPending: boolean
  canvasSize: { width: number; height: number }
  documentEpochRef: MutableRefObject<number>
  activeSheetIdRef: MutableRefObject<string>
}

export function useDocumentDerivedState({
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
}: UseDocumentDerivedStateOptions) {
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
  const zoomPercent = Math.round(zoomScale * 100)
  // Viewport-aware LOD: large diagrams render the cheap overview while zoomed
  // far out and restore full port labels / wire pills once the user zooms in.
  const [lastRenderLod, setLastRenderLod] = useState<'full' | 'overview'>('full')
  const renderLod = useMemo(() => {
    let resolved = resolveViewportLodLevel(zoomScale, sheetDoc, lastRenderLod)
    if (resolved === 'full' && fitPending && canvasSize.width > 0 && canvasSize.height > 0) {
      const estimate = estimateFitScale(sheetDoc, canvasSize)
      if (estimate !== null && estimate < overviewScaleThreshold(sheetDoc.devices.length)) {
        resolved = 'overview'
      }
    }
    return resolved
  }, [zoomScale, sheetDoc, fitPending, canvasSize, lastRenderLod])
  useEffect(() => {
    // 仅在 LOD 实际变化时更新；滞后带靠它记住上一级别。相等时不调用 setState，
    // 否则 React 会为了确认 bailout 再渲染一次整个 EditorApp。
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hysteresis caches the previous resolved LOD level only when it changed.
    if (lastRenderLod !== renderLod) setLastRenderLod(renderLod)
  }, [renderLod, lastRenderLod])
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
  }, [resolvedActiveSheetId, activeSheetIdRef])

  // Monotonic epoch for async commands such as ELK layout. It advances after
  // every document, preview or sheet change, including preview open + reject.
  useEffect(() => {
    documentEpochRef.current += 1
  }, [doc, previewDoc, activeSheetId, documentEpochRef])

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
  // Keep the active strip in sync with the canvas selection: clicking a terminal strip opens its
  // settings, selecting anything else clears it so no stale strip lingers on the right.
  useEffect(() => {
    if (!selectedId) {
      if (selectedStripTag !== '') setSelectedStripTag('')
      return
    }
    const dev = effectiveDoc.devices.find((d) => d.id === selectedId)
    const isStrip = dev && (dev.symbolId === 'terminal_block' || dev.symbolId === 'terminal_strip')
    const next = isStrip ? dev.tag : ''
    if (next !== selectedStripTag) setSelectedStripTag(next)
  }, [selectedId, effectiveDoc.devices, selectedStripTag, setSelectedStripTag])
  const activeStripTag = terminalStrips.some((s) => s.tag === selectedStripTag)
    ? selectedStripTag
    : ''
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
  const relayStrips = useMemo(() => listRelayStrips(effectiveDoc), [effectiveDoc])

  return {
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
  }
}
