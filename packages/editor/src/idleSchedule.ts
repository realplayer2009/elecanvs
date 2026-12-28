/**
 * 把非关键的主线程工作（高亮/ERC 着色等）推迟到首帧之后再跑：
 * 优先 requestIdleCallback，退而求其次用 requestAnimationFrame + setTimeout。
 * 返回取消函数，供 useEffect 清理。
 */
export function afterNextPaint(callback: () => void): () => void {
  let cancelled = false
  const run = () => {
    if (cancelled) return
    cancelled = true
    callback()
  }
  const idle = (
    globalThis as {
      requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
  ).requestIdleCallback
  if (idle) {
    const id = idle(run, { timeout: 300 })
    return () => {
      cancelled = true
      ;(globalThis as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id)
    }
  }
  const frame = requestAnimationFrame(() => {
    setTimeout(run, 0)
  })
  return () => {
    cancelled = true
    cancelAnimationFrame(frame)
  }
}
