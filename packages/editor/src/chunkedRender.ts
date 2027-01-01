import type { ElecanvsDocument } from '@elecanvs/ir'
import type { Graph } from '@antv/x6'
import {
  renderDocumentToGraph,
  resetRenderedCellCache,
  type RenderSymbolOptions,
} from './x6Adapter.js'

/** 超过这个图元数（设备 + 导线）的整图替换改走分批渲染，避免一次同步渲染形成长任务。 */
export const CHUNKED_RENDER_MIN_ENTITIES = 300
/** 每批最多渲染的设备数（每台设备还会带 位号 / 名称 两个标签节点）。 */
export const CHUNKED_RENDER_DEVICES_PER_BATCH = 120
/** 每批最多渲染的导线数（obstacle-aware fast-orth 路由按 140 条切片可将单批长任务控制在 ~80 ms 内）。 */
export const CHUNKED_RENDER_WIRES_PER_BATCH = 140

export interface ChunkedRenderHandle {
  cancel: () => void
}

let activeChunkedRenders = 0

/** 当前是否有分批渲染在进行（zoomToFit 等要等它完成后再做，否则会按半成品图框选）。 */
export function isChunkedRenderActive(): boolean {
  return activeChunkedRenders > 0
}

/**
 * 整图替换（导入 / 切换图纸 / 应用模板）是否需要分批渲染：
 * 只有「大部分设备都是新面孔」且图元数达到阈值时才切分；拖动、微调、改属性等
 * 增量编辑仍走原来的同步 diff（增量渲染本身很快，不能延迟一帧）。
 */
export function shouldChunkDocumentRender(
  previous: ElecanvsDocument | null,
  next: ElecanvsDocument,
): boolean {
  if (next.devices.length + next.wires.length < CHUNKED_RENDER_MIN_ENTITIES) return false
  if (!previous || previous.devices.length === 0) return true
  if (next.devices.length > previous.devices.length * 2 + 16) return true
  const previousIds = new Set(previous.devices.map((device) => device.id))
  let common = 0
  for (const device of next.devices) if (previousIds.has(device.id)) common += 1
  return common < next.devices.length * 0.5
}

/** 让出主线程：优先 scheduler.yield，其次 setTimeout(0)。 */
function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  if (scheduler?.yield) return scheduler.yield()
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * 把一次整图渲染拆成「设备批 → 导线批」多个任务：每批仍调用原来的
 * `renderDocumentToGraph`（增量 diff 会跳过已渲染的 cell），批与批之间让出主线程。
 * 新的一轮渲染开始前调用 `cancel()`，已取消的批次不会再改图。
 */
export function renderDocumentToGraphChunked(
  graph: Graph,
  doc: ElecanvsDocument,
  options: RenderSymbolOptions | undefined,
  onDone: () => void,
): ChunkedRenderHandle {
  let cancelled = false
  let settled = false
  let devices = 0
  let wires = 0
  activeChunkedRenders += 1
  const finish = () => {
    if (settled) return
    settled = true
    activeChunkedRenders = Math.max(0, activeChunkedRenders - 1)
  }
  const run = async () => {
    try {
      graph.clearCells()
      resetRenderedCellCache(graph)
      let previousDevices = 0
      let previousWires = 0
      for (;;) {
        if (cancelled) return
        if (devices < doc.devices.length) {
          devices = Math.min(doc.devices.length, devices + CHUNKED_RENDER_DEVICES_PER_BATCH)
        } else {
          wires = Math.min(doc.wires.length, wires + CHUNKED_RENDER_WIRES_PER_BATCH)
        }
        renderDocumentToGraph(graph, doc, options, {
          deviceStart: previousDevices,
          deviceEnd: devices,
          wireStart: previousWires,
          wireEnd: wires,
        })
        previousDevices = devices
        previousWires = wires
        if (devices >= doc.devices.length && wires >= doc.wires.length) {
          finish()
          onDone()
          return
        }
        await yieldToMain()
      }
    } catch (error) {
      finish()
      console.error('[elecanvs] chunked render failed', error)
    }
  }
  void run()
  return {
    cancel: () => {
      cancelled = true
      finish()
    },
  }
}
