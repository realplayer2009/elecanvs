import { afterEach, describe, expect, it, vi } from 'vitest'
import { afterNextPaint } from './idleSchedule.js'

describe('afterNextPaint', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('uses requestIdleCallback when available and runs the callback once', () => {
    let pending: (() => void) | undefined
    const cancelIdle = vi.fn()
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      pending = cb
      return 7
    })
    vi.stubGlobal('cancelIdleCallback', cancelIdle)
    const ran = vi.fn()
    const dispose = afterNextPaint(ran)
    expect(ran).not.toHaveBeenCalled()
    pending?.()
    expect(ran).toHaveBeenCalledTimes(1)
    dispose()
    expect(cancelIdle).toHaveBeenCalledWith(7)
  })

  it('does not run a callback cancelled before the idle slot fires', () => {
    let pending: (() => void) | undefined
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      pending = cb
      return 1
    })
    vi.stubGlobal('cancelIdleCallback', vi.fn())
    const ran = vi.fn()
    const dispose = afterNextPaint(ran)
    dispose()
    pending?.()
    expect(ran).not.toHaveBeenCalled()
  })

  it('falls back to requestAnimationFrame + timeout without requestIdleCallback', () => {
    vi.stubGlobal('requestIdleCallback', undefined)
    let frame: (() => void) | undefined
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      frame = cb
      return 11
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.useFakeTimers()
    const ran = vi.fn()
    afterNextPaint(ran)
    frame?.()
    expect(ran).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(ran).toHaveBeenCalledTimes(1)
  })

  it('cancels the pending animation frame in the fallback path', () => {
    vi.stubGlobal('requestIdleCallback', undefined)
    const cancelFrame = vi.fn()
    vi.stubGlobal('requestAnimationFrame', () => 12)
    vi.stubGlobal('cancelAnimationFrame', cancelFrame)
    const ran = vi.fn()
    const dispose = afterNextPaint(ran)
    dispose()
    expect(cancelFrame).toHaveBeenCalledWith(12)
  })
})
