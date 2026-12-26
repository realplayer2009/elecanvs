import { describe, expect, it, vi } from 'vitest'
import type { Graph } from '@antv/x6'
import { getRenderJobQueue, withDeferredRender } from './deferredRender.js'

function fakeGraph(initialAsync: boolean | undefined, withQueue = true) {
  const queue = {
    clearJobs: vi.fn(),
    flushJobsSync: vi.fn(),
    cancelScheduleJob: vi.fn(),
  }
  const options: { async?: boolean } = { async: initialAsync }
  const graph = {
    options,
    renderer: withQueue ? { schedule: { queue } } : {},
  } as unknown as Graph
  return { graph, queue, options }
}

describe('withDeferredRender', () => {
  it('defers while fn runs and drains the queue once afterwards', () => {
    const { graph, queue, options } = fakeGraph(false)
    const seen: Array<boolean | undefined> = []
    const result = withDeferredRender(graph, () => {
      seen.push(options.async)
      return 'done'
    })
    expect(result).toBe('done')
    expect(seen).toEqual([true])
    expect(options.async).toBe(false)
    expect(queue.flushJobsSync).toHaveBeenCalledTimes(1)
    expect(queue.cancelScheduleJob).toHaveBeenCalledTimes(1)
  })

  it('keeps the async flag and drains once even when fn throws', () => {
    const { graph, queue, options } = fakeGraph(false)
    expect(() =>
      withDeferredRender(graph, () => {
        expect(options.async).toBe(true)
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(options.async).toBe(false)
    expect(queue.flushJobsSync).toHaveBeenCalledTimes(1)
    expect(queue.cancelScheduleJob).toHaveBeenCalledTimes(1)
  })

  it('nests without double-flushing when already deferred', () => {
    const { graph, queue, options } = fakeGraph(false)
    const inner = withDeferredRender(graph, () => {
      expect(options.async).toBe(true)
      return withDeferredRender(graph, () => 'inner')
    })
    expect(inner).toBe('inner')
    expect(options.async).toBe(false)
    expect(queue.flushJobsSync).toHaveBeenCalledTimes(1)
  })

  it('runs directly for graphs without a renderer job queue', () => {
    const { graph } = fakeGraph(false, false)
    expect(getRenderJobQueue(graph)).toBeUndefined()
    expect(withDeferredRender(graph, () => 42)).toBe(42)
  })

  it('runs directly when the graph already renders async', () => {
    const { graph, queue, options } = fakeGraph(true)
    expect(withDeferredRender(graph, () => options.async)).toBe(true)
    expect(queue.flushJobsSync).not.toHaveBeenCalled()
  })
})
