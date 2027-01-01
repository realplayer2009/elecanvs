import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { runElkAutoLayout } from '../elkLayout.js'
import { normalizeElkLayoutSettings, type ElkLayoutSettings } from '../elkLayoutSettings.js'
import { captureLayoutToken, isLayoutTokenCurrent, runGuardedLayout } from '../layoutGuard.js'
import { localize } from '../i18n.js'
import { tidyLaidOutDocument } from '../wireTidy.js'
import { afterNextPaint } from '../idleSchedule.js'
import { applyElkLayoutSettingsAndRelayout } from '../components/LayoutSettingsDialog.js'

interface UseElkLayoutOptions {
  baseDocRef: MutableRefObject<ElecanvsDocument>
  previewDocRef: MutableRefObject<ElecanvsDocument | null>
  activeSheetIdRef: MutableRefObject<string>
  documentEpochRef: MutableRefObject<number>
  pendingLabelAvoidRef: MutableRefObject<boolean>
  commitDoc: (next: ElecanvsDocument, recordHistory?: boolean) => boolean
  requestFitView: (padding: number) => void
  setStatusMsg: (message: string) => void
}

/** Owns ELK layout state, persisted settings and the guarded relayout flow. */
export function useElkLayout({
  baseDocRef,
  previewDocRef,
  activeSheetIdRef,
  documentEpochRef,
  pendingLabelAvoidRef,
  commitDoc,
  requestFitView,
  setStatusMsg,
}: UseElkLayoutOptions) {
  const [layoutBusy, setLayoutBusy] = useState(false)
  const layoutBusyRef = useRef(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const pendingRelayoutRef = useRef<(() => void) | null>(null)

  useEffect(() => () => pendingRelayoutRef.current?.(), [])

  const handleAutoLayout = async () => {
    if (layoutBusyRef.current) return
    if (previewDocRef.current) {
      setStatusMsg(localize('请先应用或取消 AI 补丁预览，再执行自动布局。'))
      return
    }
    layoutBusyRef.current = true
    setLayoutBusy(true)
    // Settings are persisted before this callback runs. Reusing the exact
    // committed object is required by the identity-based layout token guard.
    const sourceDoc = baseDocRef.current
    const sourcePreview = previewDocRef.current
    const sourceSheetId = activeSheetIdRef.current
    const sourceEpoch = documentEpochRef.current
    let tidyStats: ReturnType<typeof tidyLaidOutDocument>['stats'] = null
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
        layout: async (document) => {
          const laidOut = await runElkAutoLayout(document)
          const tidy = tidyLaidOutDocument(
            laidOut,
            normalizeElkLayoutSettings(laidOut.metadata.elkLayout).tidyWires,
          )
          tidyStats = tidy.stats
          return tidy.document
        },
        apply: (laidOut) => {
          pendingLabelAvoidRef.current = true
          commitDoc(laidOut)
          requestFitView(50)
          setStatusMsg(
            tidyStats && tidyStats.movedSegments > 0
              ? localize('已整理 {n} 段导线，剩余重叠 {m} 处。', {
                  n: tidyStats.movedSegments,
                  m: tidyStats.remainingOverlaps,
                })
              : localize('ELK 自动正交布局完成。'),
          )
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

  const handleOpenLayoutSettings = () => {
    if (!layoutBusyRef.current) setSettingsOpen(true)
  }

  const handleApplyLayoutSettings = (value: ElkLayoutSettings) => {
    // Save preferences first (without a separate history entry). A failed or
    // stale layout must not lose the user's chosen settings.
    if (
      !applyElkLayoutSettingsAndRelayout(baseDocRef.current, value, commitDoc, () => {
        pendingRelayoutRef.current?.()
        pendingRelayoutRef.current = afterNextPaint(() => {
          pendingRelayoutRef.current = null
          void handleAutoLayout()
        })
      })
    ) {
      return
    }
    setSettingsOpen(false)
  }

  return {
    layoutBusy,
    layoutBusyRef,
    setLayoutBusy,
    settingsOpen,
    setSettingsOpen,
    handleAutoLayout,
    handleOpenLayoutSettings,
    handleApplyLayoutSettings,
  }
}
