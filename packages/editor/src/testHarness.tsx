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
import { createBlankDocument } from './constants.js'
import type { HighlightedTerminalUnit, TabKey } from './constants.js'
import type { ContextMenuState } from './components/CanvasContextMenu.js'
import { useElecanvsGraph } from './hooks/useElecanvsGraph.js'
import { renderDocumentToGraph } from './x6Adapter.js'
import type { RenderLodLevel } from './viewportLod.js'
import './styles/tokens.css'
import './styles.css'
import './styles/redesign.css'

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
}

declare global {
  interface Window {
    __elecanvsHarness?: GraphHarnessApi
  }
}

const graphIds = new WeakMap<object, number>()
let nextGraphId = 0
let root: Root | null = null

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
      renderDocumentToGraph(graph, doc, { lod })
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
