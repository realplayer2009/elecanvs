export interface NudgeCoalescer {
  /** Queue a keyboard nudge; applied on the next animation frame. */
  enqueue(dx: number, dy: number): void
  /** Drop any pending nudge (e.g. when the keyboard listener unmounts). */
  cancel(): void
}

/**
 * Coalesce held-key arrow repeats into at most one nudge per animation frame.
 * A nudge re-syncs the document and redraws affected wires, so running it
 * synchronously for every repeat event lets a busy main thread queue repeats
 * that keep moving the selection after the key is released.
 */
export function createNudgeCoalescer(run: (dx: number, dy: number) => void): NudgeCoalescer {
  let dx = 0
  let dy = 0
  let frame = 0
  const flush = () => {
    const stepX = dx
    const stepY = dy
    dx = 0
    dy = 0
    frame = 0
    if (stepX !== 0 || stepY !== 0) run(stepX, stepY)
  }
  return {
    enqueue(nextDx, nextDy) {
      dx += nextDx
      dy += nextDy
      if (frame === 0) frame = requestAnimationFrame(flush)
    },
    cancel() {
      if (frame === 0) return
      cancelAnimationFrame(frame)
      frame = 0
      dx = 0
      dy = 0
    },
  }
}
