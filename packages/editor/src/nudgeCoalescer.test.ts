import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNudgeCoalescer } from './nudgeCoalescer.js'

function stubFrames() {
  let nextId = 1
  const callbacks = new Map<number, FrameRequestCallback>()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextId++
    callbacks.set(id, callback)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    callbacks.delete(id)
  })
  return {
    callbacks,
    flushAll: () => {
      const pending = [...callbacks.values()]
      callbacks.clear()
      for (const callback of pending) callback(16)
    },
  }
}

describe('createNudgeCoalescer', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('coalesces repeated enqueues into one animation-frame nudge', () => {
    const frames = stubFrames()
    const runs: Array<[number, number]> = []
    const coalescer = createNudgeCoalescer((dx, dy) => runs.push([dx, dy]))
    coalescer.enqueue(1, 0)
    coalescer.enqueue(1, 0)
    coalescer.enqueue(0, -1)
    expect(runs).toEqual([])
    expect(frames.callbacks.size).toBe(1)
    frames.flushAll()
    expect(runs).toEqual([[2, -1]])
    // The next burst starts from zero and schedules a fresh frame.
    coalescer.enqueue(-1, 0)
    expect(frames.callbacks.size).toBe(1)
    frames.flushAll()
    expect(runs).toEqual([
      [2, -1],
      [-1, 0],
    ])
  })

  it('drops a pending nudge when cancelled', () => {
    const frames = stubFrames()
    const runs: Array<[number, number]> = []
    const coalescer = createNudgeCoalescer((dx, dy) => runs.push([dx, dy]))
    coalescer.enqueue(1, 1)
    coalescer.cancel()
    expect(frames.callbacks.size).toBe(0)
    frames.flushAll()
    expect(runs).toEqual([])
    // Cancelling again is a no-op and the coalescer stays usable.
    coalescer.cancel()
    coalescer.enqueue(0, 1)
    frames.flushAll()
    expect(runs).toEqual([[0, 1]])
  })

  it('does not run when the accumulated delta is zero', () => {
    const frames = stubFrames()
    const run = vi.fn()
    const coalescer = createNudgeCoalescer(run)
    coalescer.enqueue(0, 0)
    frames.flushAll()
    expect(run).not.toHaveBeenCalled()
  })
})
