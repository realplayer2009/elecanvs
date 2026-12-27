/// <reference lib="webworker" />
import ELK from 'elkjs/lib/elk.bundled.js'

// ELK runs in a dedicated worker so large layouts never block typing, dragging or panning.
const elk = new ELK()

interface ElkWorkerRequest {
  id: number
  graph: Record<string, unknown>
}

self.onmessage = async (event: MessageEvent<ElkWorkerRequest>) => {
  const { id, graph } = event.data
  try {
    const laidOut = await elk.layout(graph as never)
    ;(self as unknown as { postMessage: (message: unknown) => void }).postMessage({
      id,
      ok: true,
      children: laidOut.children ?? [],
      edges: laidOut.edges ?? [],
    })
  } catch (error) {
    ;(self as unknown as { postMessage: (message: unknown) => void }).postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
