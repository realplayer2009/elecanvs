import { useEffect } from 'react'
import type { MutableRefObject } from 'react'
import type { Graph } from '@antv/x6'
import { getDefaultSheetId, resolveItemSheetId } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { isRelayStripDevice } from '../relayStrip.js'
import type { LocalizeFn } from '../i18n.js'
import type { JumpToSheet } from './useSheetNavigation.js'

interface UseCanvasNavigationOptions {
  graphRef: MutableRefObject<Graph | null>
  effectiveDoc: ElecanvsDocument
  selectedId: string | null
  resolvedActiveSheetId: string
  jumpToSheet: JumpToSheet
  setSelectedId: (id: string | null) => void
  localize: LocalizeFn
}

export function useCanvasNavigation({
  graphRef,
  effectiveDoc,
  selectedId,
  resolvedActiveSheetId,
  jumpToSheet,
  setSelectedId,
  localize,
}: UseCanvasNavigationOptions) {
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

  // Newly created or clicked relay banks should come into view even when the sheet is panned away.
  useEffect(() => {
    if (!selectedId) return
    const dev = effectiveDoc.devices.find((d) => d.id === selectedId)
    if (dev && isRelayStripDevice(dev)) ensureNodeVisible(dev.id)
    // Only react to selection changes; dragging the strip must never re-center it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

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

  return { ensureNodeVisible, ensureNodeInArea, focusIssue }
}
