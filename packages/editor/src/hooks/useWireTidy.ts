import { useCallback, type MutableRefObject } from 'react'
import type { Graph } from '@antv/x6'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { localize } from '../i18n.js'
import { captureLayoutToken, isLayoutTokenCurrent, runGuardedLayout } from '../layoutGuard.js'
import { tidyWireDocument } from '../wireTidy.js'

interface UseWireTidyOptions {
  graphRef: MutableRefObject<Graph | null>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  previewDocRef: MutableRefObject<ElecanvsDocument | null>
  activeSheetIdRef: MutableRefObject<string>
  documentEpochRef: MutableRefObject<number>
  layoutBusyRef: MutableRefObject<boolean>
  pendingLabelAvoidRef: MutableRefObject<boolean>
  setLayoutBusy: (busy: boolean) => void
  setStatusMsg: (message: string) => void
  commitDoc: (document: ElecanvsDocument) => void
}

export function useWireTidy({
  graphRef,
  baseDocRef,
  previewDocRef,
  activeSheetIdRef,
  documentEpochRef,
  layoutBusyRef,
  pendingLabelAvoidRef,
  setLayoutBusy,
  setStatusMsg,
  commitDoc,
}: UseWireTidyOptions): () => Promise<void> {
  return useCallback(async () => {
    if (layoutBusyRef.current) return
    if (previewDocRef.current) {
      setStatusMsg(localize('请先应用或取消 AI 补丁预览，再整理导线。'))
      return
    }
    layoutBusyRef.current = true
    setLayoutBusy(true)
    const sourceDoc = baseDocRef.current
    const sourcePreview = previewDocRef.current
    const sourceSheetId = activeSheetIdRef.current
    const sourceEpoch = documentEpochRef.current
    let movedSegments = 0
    let remainingOverlaps = 0
    try {
      setStatusMsg(localize('正在分析导线重叠并分配通道…'))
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
        layout: async (document) => {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
          const result = tidyWireDocument(document, graphRef.current)
          movedSegments = result.stats.movedSegments
          remainingOverlaps = result.stats.remainingOverlaps
          return { ...document, wires: result.wires }
        },
        apply: (tidied) => {
          if (movedSegments === 0) {
            setStatusMsg(localize('未发现需要整理的导线重叠。'))
            return
          }
          pendingLabelAvoidRef.current = true
          commitDoc(tidied)
          setStatusMsg(
            localize('已整理 {n} 段导线，剩余重叠 {m} 处。', {
              n: movedSegments,
              m: remainingOverlaps,
            }),
          )
        },
        onStale: () => {
          setStatusMsg(localize('文档已变化，已丢弃过期的导线整理结果。'))
        },
      })
    } catch (error) {
      setStatusMsg(
        localize('整理导线失败：{msg}', {
          msg: error instanceof Error ? error.message : String(error),
        }),
      )
    } finally {
      layoutBusyRef.current = false
      setLayoutBusy(false)
    }
  }, [
    graphRef,
    baseDocRef,
    previewDocRef,
    activeSheetIdRef,
    documentEpochRef,
    layoutBusyRef,
    pendingLabelAvoidRef,
    setLayoutBusy,
    setStatusMsg,
    commitDoc,
  ])
}
