import type { Graph } from '@antv/x6'
import { withFastOrthObstacleScope } from './fastOrthScope.js'

/** The subset of X6's internal JobQueue that we drive directly. */
export interface RenderJobQueue {
  clearJobs(): void
  flushJobsSync(): void
  cancelScheduleJob?: () => void
}

export function getRenderJobQueue(graph: Graph): RenderJobQueue | undefined {
  const schedule = (graph as unknown as { renderer?: { schedule?: { queue?: RenderJobQueue } } })
    .renderer?.schedule
  return schedule?.queue
}

/**
 * Run a bulk cell mutation with X6's view updates deferred, then drain the
 * queue once.
 *
 * The editor creates its Graph with `async: false`, so every `setProp` / `attr`
 * / `setPortProp` flushes the renderer synchronously: X6 re-renders that cell
 * and re-routes every edge attached to its terminals. Applying highlights to a
 * 45-device sheet touches hundreds of props one by one, which used to trigger
 * ~10k manhattan routes for a single sample switch. With the async queue those
 * updates coalesce by cell id (jobs are deduped by id) and are flushed once at
 * the end.
 */
export function withDeferredRender<T>(graph: Graph, fn: () => T): T {
  const queue = getRenderJobQueue(graph)
  const options = (graph as unknown as { options?: { async?: boolean } }).options
  if (!queue || !options || options.async) return fn()
  const previous = options.async
  options.async = true
  try {
    return fn()
  } finally {
    options.async = previous
    withFastOrthObstacleScope(graph, () => {
      queue.flushJobsSync()
    })
    queue.cancelScheduleJob?.()
  }
}
