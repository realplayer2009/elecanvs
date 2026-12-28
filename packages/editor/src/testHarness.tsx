/**
 * DOM integration harness for useElecanvsGraph + x6Adapter.
 *
 * Built as a second Vite entry (`harness.html`) and driven by
 * `e2e/graph-harness.spec.ts`: it mounts the real hook with a real AntV X6
 * graph and exposes a tiny window API so tests can render documents, switch
 * LOD, unmount/remount and inspect the graph instance.
 */
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Graph } from '@antv/x6'
import type { ElecanvsDocument, Wire } from '@elecanvs/ir'
import { createSymbolRegistry } from '@elecanvs/symbols'
import { createBlankDocument } from './constants.js'
import type { HighlightedTerminalUnit, TabKey } from './constants.js'
import type { ContextMenuState } from './components/CanvasContextMenu.js'
import { installMissingExtensionSymbols } from './extensionPackInstall.js'
import { useElecanvsGraph } from './hooks/useElecanvsGraph.js'
import { renderDocumentToGraph } from './x6Adapter.js'
import type { RenderLodLevel } from './viewportLod.js'
import './styles/tokens.css'
import './styles.css'
import './styles/redesign.css'

export interface HarnessPoint {
  x: number
  y: number
}

export interface HarnessRoute {
  id: string
  source: { cell: string; port: string } | null
  target: { cell: string; port: string } | null
  /** Configured router name (e.g. manhattan / orth). */
  router: string
  /** Points returned by the router, including the start/end grid points. */
  routePoints: HarnessPoint[]
  /** Drawn start/end points on the port element boundary. */
  sourcePoint: HarnessPoint | null
  targetPoint: HarnessPoint | null
  /** Port anchors used as routing endpoints. */
  sourceAnchor: HarnessPoint | null
  targetAnchor: HarnessPoint | null
  vertices: HarnessPoint[]
}

export interface HarnessDeviceBox {
  id: string
  x: number
  y: number
  width: number
  height: number
  symbolId: string | null
}

export interface GraphHarnessApi {
  /** Render a document through the real adapter; `lod` overrides auto detection. */
  render: (doc: ElecanvsDocument, options?: { lod?: RenderLodLevel }) => void
  /** Unmount the React tree; the hook's cleanup must dispose the graph. */
  unmount: () => void
  /** Mount a fresh tree after `unmount()`. */
  mount: () => void
  /** Stable id per live graph instance (null while unmounted). */
  graphId: () => number | null
  counts: () => { nodes: number; edges: number }
  /** Number of renderDocumentToGraph calls the sync effect has made. */
  syncCount: () => number
  /** Routed edge geometry as computed by the real X6 edge views. */
  routes: () => HarnessRoute[]
  /** Rendered electrical device boxes in document coordinates. */
  devices: () => HarnessDeviceBox[]
}

declare global {
  interface Window {
    __elecanvsHarness?: GraphHarnessApi
  }
}

const graphIds = new WeakMap<object, number>()
let nextGraphId = 0
let root: Root | null = null
// Built-in + extension-pack symbols, so the harness can render every library symbol.
const harnessSymbolRegistry = createSymbolRegistry()
installMissingExtensionSymbols(harnessSymbolRegistry)

function toPoint(point?: { x: number; y: number } | null): HarnessPoint | null {
  return point ? { x: point.x, y: point.y } : null
}

function mountHarness(): void {
  const host = document.getElementById('harness-root')
  if (!host) throw new Error('harness-root missing')
  root?.unmount()
  root = createRoot(host)
  root.render(
    <StrictMode>
      <HarnessApp />
    </StrictMode>,
  )
}

function HarnessApp() {
  const [doc, setDoc] = useState<ElecanvsDocument>(() => createBlankDocument('harness'))
  const [lod, setLod] = useState<RenderLodLevel | undefined>(undefined)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const minimapRef = useRef<HTMLDivElement | null>(null)
  const graphRef = useRef<Graph | null>(null)
  const isSyncingRef = useRef(false)
  const docRef = useRef(doc)
  const baseDocRef = useRef(doc)
  const previewDocRef = useRef<ElecanvsDocument | null>(null)
  const selectedIdRef = useRef<string | null>(null)
  const jumpToSheetRef = useRef<
    ((targetSheetId: string, opts?: { focusCellId?: string; status?: string }) => boolean) | null
  >(null)
  const isDraggingEdgeToolRef = useRef(false)
  const dirtyLabelEdgesRef = useRef<Set<string>>(new Set())
  const attachEdgeToolsRef = useRef<
    ((edge: ReturnType<Graph['getCellById']>, mode: 'hover' | 'selected') => void) | null
  >(null)
  const snapGridRef = useRef(false)
  const onContextMenuRef = useRef<((state: ContextMenuState) => void) | null>(null)
  const syncCountRef = useRef(0)

  // Keep the refs the hook reads in sync with state (after commit, before the
  // hook's own effects run because this effect is declared first).
  useEffect(() => {
    docRef.current = doc
    baseDocRef.current = doc
  }, [doc])

  const commitDoc = useCallback((next: ElecanvsDocument) => setDoc(next), [])
  const commitWirePatchFromCanvas = useCallback(
    (wireId: string, changes: Partial<Omit<Wire, 'id'>>) => {
      setDoc((previous) => ({
        ...previous,
        wires: previous.wires.map((wire) => (wire.id === wireId ? { ...wire, ...changes } : wire)),
      }))
    },
    [],
  )
  const setSelectedId = useCallback((id: string | null) => {
    selectedIdRef.current = id
  }, [])
  const setActiveTab = useCallback((_tab: TabKey) => {}, [])
  const setSelectedStripTag = useCallback((_tag: string) => {}, [])
  const setHighlightedTerminalUnit = useCallback((_unit: HighlightedTerminalUnit | null) => {}, [])
  const setStatusMsg = useCallback((_msg: string) => {}, [])

  useElecanvsGraph({
    containerRef,
    minimapRef,
    graphRef,
    isSyncingRef,
    docRef,
    baseDocRef,
    previewDocRef,
    selectedIdRef,
    jumpToSheetRef,
    isDraggingEdgeToolRef,
    dirtyLabelEdgesRef,
    attachEdgeToolsRef,
    snapGridRef,
    commitDoc,
    commitWirePatchFromCanvas,
    setSelectedId,
    setActiveTab,
    setSelectedStripTag,
    setHighlightedTerminalUnit,
    setStatusMsg,
    onContextMenuRef,
  })

  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return
    syncCountRef.current += 1
    isSyncingRef.current = true
    try {
      renderDocumentToGraph(graph, doc, {
        lod,
        resolveSymbol: (id) => harnessSymbolRegistry.resolve(id),
      })
    } finally {
      isSyncingRef.current = false
    }
  }, [doc, lod])

  useEffect(() => {
    window.__elecanvsHarness = {
      render: (next, options) => {
        setLod(options?.lod)
        setDoc(next)
      },
      unmount: () => {
        root?.unmount()
        root = null
      },
      mount: () => mountHarness(),
      graphId: () => {
        const graph = graphRef.current
        if (!graph) return null
        let id = graphIds.get(graph)
        if (id === undefined) {
          id = ++nextGraphId
          graphIds.set(graph, id)
        }
        return id
      },
      counts: () => ({
        nodes: graphRef.current?.getNodes().length ?? 0,
        edges: graphRef.current?.getEdges().length ?? 0,
      }),
      syncCount: () => syncCountRef.current,
      routes: () => {
        const graph = graphRef.current
        if (!graph) return []
        return graph.getEdges().map((edge) => {
          const view = graph.findViewByCell(edge) as unknown as
            | {
                routePoints?: Array<{ x: number; y: number }>
                sourcePoint?: { x: number; y: number }
                targetPoint?: { x: number; y: number }
                sourceAnchor?: { x: number; y: number }
                targetAnchor?: { x: number; y: number }
              }
            | null
            | undefined
          const source = edge.getSource() as { cell?: unknown; port?: unknown } | null | undefined
          const target = edge.getTarget() as { cell?: unknown; port?: unknown } | null | undefined
          const router = edge.getRouter()
          const routerName =
            typeof router === 'string'
              ? router
              : typeof router?.name === 'string'
                ? router.name
                : ''
          return {
            id: edge.id,
            source:
              source?.cell && source?.port
                ? { cell: String(source.cell), port: String(source.port) }
                : null,
            target:
              target?.cell && target?.port
                ? { cell: String(target.cell), port: String(target.port) }
                : null,
            router: routerName,
            routePoints: (view?.routePoints ?? []).map((point) => ({ x: point.x, y: point.y })),
            sourcePoint: toPoint(view?.sourcePoint),
            targetPoint: toPoint(view?.targetPoint),
            sourceAnchor: toPoint(view?.sourceAnchor),
            targetAnchor: toPoint(view?.targetAnchor),
            vertices: (edge.getVertices() ?? []).map((point) => ({ x: point.x, y: point.y })),
          }
        })
      },
      devices: () => {
        const graph = graphRef.current
        if (!graph) return []
        const boxes: HarnessDeviceBox[] = []
        for (const node of graph.getNodes()) {
          const data = node.getData() as { kind?: string; symbolId?: string } | undefined
          if (data?.kind !== 'device') continue
          const position = node.position()
          const size = node.size()
          boxes.push({
            id: node.id,
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
            symbolId: data.symbolId ?? null,
          })
        }
        return boxes
      },
    }
  }, [])

  return (
    <div style={{ padding: 16 }}>
      <div
        ref={containerRef}
        data-testid="harness-canvas"
        style={{ width: 1200, height: 760, border: '1px solid #cbd5e1' }}
      />
      <div ref={minimapRef} style={{ width: 200, height: 120 }} />
    </div>
  )
}

mountHarness()
