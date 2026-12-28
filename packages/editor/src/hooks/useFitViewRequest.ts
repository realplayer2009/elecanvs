import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Graph } from '@antv/x6'
import { isChunkedRenderActive } from '../chunkedRender.js'

export interface CanvasSize {
  width: number
  height: number
}

/**
 * 大图首屏 LOD 预判与 zoomToFit 请求：文档载入后、zoomToFit 的 scale 事件到来前，
 * 用画布宿主尺寸预估适配比例决定首次渲染的 LOD，避免「先 full 渲染一遍、再
 * overview 重渲一遍」。`fitPending` 为 true 期间由调用方用 `estimateFitScale` 预判。
 */
export function useFitViewRequest(
  containerRef: RefObject<HTMLDivElement | null>,
  graphRef: RefObject<Graph | null>,
) {
  const [fitPending, setFitPending] = useState(false)
  const fitPendingRef = useRef(false)
  /** Clear the pending-fit flag only when it is actually set (same-value setState would re-render). */
  const clearFitPending = useCallback(() => {
    if (!fitPendingRef.current) return
    fitPendingRef.current = false
    setFitPending(false)
  }, [])
  // 画布宿主尺寸（供首屏 LOD 预判估算适配比例；不读 ref，避免渲染期访问 ref）。
  const [canvasSize, setCanvasSize] = useState<CanvasSize>({ width: 0, height: 0 })
  useEffect(() => {
    const host = containerRef.current
    if (!host) return
    const update = () => {
      const width = host.clientWidth
      const height = host.clientHeight
      setCanvasSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      )
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(host)
    return () => observer.disconnect()
  }, [containerRef])
  const fitRequestSeqRef = useRef(0)
  const fitTimersRef = useRef<number[]>([])
  const fitDoneTimerRef = useRef<number | null>(null)
  const cancelFitTimers = useCallback(() => {
    for (const timer of fitTimersRef.current) window.clearTimeout(timer)
    fitTimersRef.current = []
    if (fitDoneTimerRef.current !== null) {
      window.clearTimeout(fitDoneTimerRef.current)
      fitDoneTimerRef.current = null
    }
  }, [])
  useEffect(() => {
    if (typeof window === 'undefined') return cancelFitTimers
    const onUserInteract = () => {
      // 用户一开始交互就接管视图：取消还没触发的 zoomToFit（含延迟重试）。
      // 不能在 pointerdown 里同步补 fit，否则坐标在 pointerup/click 前被改掉，点击会落空。
      cancelFitTimers()
      clearFitPending()
    }
    // 监听整窗（捕获阶段）：小地图、右侧面板等画布外的交互同样算用户接管视图，
    // 否则延迟的 zoomToFit 重试会在拖小地图/改属性时把视图拉回去。
    window.addEventListener('pointerdown', onUserInteract, true)
    window.addEventListener('wheel', onUserInteract, { capture: true, passive: true })
    return () => {
      window.removeEventListener('pointerdown', onUserInteract, true)
      window.removeEventListener('wheel', onUserInteract, true)
      cancelFitTimers()
    }
  }, [graphRef, cancelFitTimers, clearFitPending])
  const requestFitView = useCallback(
    (delayMs = 0) => {
      fitPendingRef.current = true
      setFitPending(true)
      const seq = ++fitRequestSeqRef.current
      cancelFitTimers()
      const fit = (isFirst: boolean) => {
        const graph = graphRef.current
        if (!graph) return
        // 分批渲染进行中：图里只有前几批 cell，这时 fit 会框到半成品，等渲染完成后再 fit。
        if (isChunkedRenderActive()) return
        // Empty documents (e.g. a newly created blank canvas) have nothing to fit;
        // cancel retries so symbols added right afterwards never jump under the cursor.
        if (graph.getCells().length === 0) {
          if (isFirst) {
            cancelFitTimers()
            if (fitRequestSeqRef.current === seq) clearFitPending()
          }
          return
        }
        graph.zoomToFit({ padding: 48, maxScale: 1 })
      }
      // Document swaps can commit before React/X6 finishes rendering a large
      // sheet. Fit immediately and twice more so the final viewport always
      // matches the newly rendered cells instead of the previous document.
      fitTimersRef.current = [0, 120, 280].map((offset, idx) =>
        window.setTimeout(() => fit(idx === 0), delayMs + offset),
      )
      // 安全兜底：比例未变化时 zoomToFit 可能不触发 scale 事件，过期后清除标记。
      fitDoneTimerRef.current = window.setTimeout(() => {
        fitDoneTimerRef.current = null
        if (fitRequestSeqRef.current === seq) clearFitPending()
      }, delayMs + 400)
    },
    [graphRef, cancelFitTimers, clearFitPending],
  )
  return { fitPending, setFitPending, clearFitPending, canvasSize, requestFitView }
}
