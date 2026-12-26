import { createElement } from 'react'
import type { MutableRefObject } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { SAMPLE_CABINET_WIRING, getDefaultSheetId } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import type { Graph } from '@antv/x6'
import { createSymbolRegistry } from '@elecanvs/symbols'
import { useCanvasCommands, type UseCanvasCommandsOptions } from './useCanvasCommands'
import type { ClipboardPayload } from '../clipboardOps'
import type { LocalizeFn, TranslateFn } from '../i18n'

/**
 * The hook is a bag of useCallback closures over refs; it needs no DOM. A
 * one-shot server render gives us the returned handlers so each command can be
 * exercised in Node with spy callbacks.
 */
function renderHook<T>(hook: () => T): T {
  let value!: T
  function Probe() {
    value = hook()
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  return value
}

function makeHarness(overrides: Partial<UseCanvasCommandsOptions> = {}) {
  const doc = overrides.doc ?? structuredClone(SAMPLE_CABINET_WIRING)
  const sheetId = getDefaultSheetId(doc)
  const baseDocRef = { current: doc } as MutableRefObject<ElecanvsDocument>
  const activeSheetIdRef = { current: sheetId }
  const graphRef = { current: null } as MutableRefObject<Graph | null>
  const symbolRegistryRef = { current: createSymbolRegistry() }
  const selectedIdRef = { current: null as string | null }
  const selectedNodeIdsRef = { current: [] as string[] }
  const selectedCellIdsRef = { current: [] as string[] }
  const showGridRef = { current: false }
  const clipboardRef = { current: null as ClipboardPayload | null }
  const setHasClipboard = vi.fn()
  const setSelectedId = vi.fn()
  const setSelectedNodeIds = vi.fn()
  const setActiveTab = vi.fn()
  const setStatusMsg = vi.fn()
  const commitDoc = vi.fn((_next: ElecanvsDocument, _recordHistory?: boolean) => true)
  const blockPreviewMutation = vi.fn(() => false)
  const t = ((key: string) => key) as unknown as TranslateFn
  const localize = ((zh: string) => zh) as unknown as LocalizeFn

  const options: UseCanvasCommandsOptions = {
    doc,
    sheetDoc: doc,
    sheets: doc.sheets ?? [],
    baseDocRef,
    activeSheetIdRef,
    graphRef,
    symbolRegistryRef,
    selectedId: null,
    selectedIdRef,
    selectedNodeIdsRef,
    selectedCellIdsRef,
    showGridRef,
    resolvedActiveSheetId: sheetId,
    blockPreviewMutation,
    commitDoc,
    clipboardRef,
    setHasClipboard,
    setSelectedId,
    setSelectedNodeIds,
    setActiveTab,
    setStatusMsg,
    lang: 'zh',
    t,
    localize,
    ...overrides,
  }
  const commands = renderHook(() => useCanvasCommands(options))
  return {
    commands,
    doc,
    sheetId,
    baseDocRef,
    activeSheetIdRef,
    graphRef,
    selectedIdRef,
    selectedNodeIdsRef,
    showGridRef,
    clipboardRef,
    setHasClipboard,
    setSelectedId,
    setSelectedNodeIds,
    setActiveTab,
    setStatusMsg,
    commitDoc,
    blockPreviewMutation,
    t,
    localize,
  }
}

function fakeCell(id: string, x: number, y: number, width = 60, height = 40) {
  return {
    id,
    isNode: () => true,
    getPosition: () => ({ x, y }),
    getSize: () => ({ width, height }),
  }
}

function fakeGraph(cells: Record<string, ReturnType<typeof fakeCell>>): Graph {
  return { getCellById: (id: string) => cells[id] ?? null } as unknown as Graph
}

describe('useCanvasCommands clipboard', () => {
  it('copies multi-selection devices and reports the Chinese summary', () => {
    const h = makeHarness()
    h.selectedNodeIdsRef.current = ['x1']
    h.commands.handleCopySelection()
    expect(h.clipboardRef.current?.devices.map((d) => d.id)).toEqual(['x1'])
    expect(h.setHasClipboard).toHaveBeenCalledWith(true)
    expect(h.setStatusMsg).toHaveBeenCalledWith(expect.stringContaining('已复制'))
  })

  it('falls back to the single selection and uses the English summary', () => {
    const h = makeHarness({ lang: 'en' })
    h.selectedIdRef.current = 'x1'
    h.commands.handleCopySelection()
    expect(h.clipboardRef.current?.devices).toHaveLength(1)
    expect(h.setStatusMsg).toHaveBeenCalledWith(expect.stringContaining('Copied'))
  })

  it('does nothing when there is no selection', () => {
    const h = makeHarness()
    h.commands.handleCopySelection()
    expect(h.clipboardRef.current).toBeNull()
    expect(h.setHasClipboard).not.toHaveBeenCalled()
  })

  it('pastes a copied device and selects the pasted ids', () => {
    const h = makeHarness()
    h.selectedNodeIdsRef.current = ['x1']
    h.commands.handleCopySelection()
    h.commands.handlePasteSelection()
    expect(h.commitDoc).toHaveBeenCalledTimes(1)
    const next = h.commitDoc.mock.calls[0]?.[0] as ElecanvsDocument
    expect(next.devices.length).toBe(h.doc.devices.length + 1)
    expect(h.setSelectedId).toHaveBeenCalled()
    expect(h.setSelectedNodeIds).toHaveBeenCalledWith(expect.arrayContaining([expect.any(String)]))
    expect(h.setStatusMsg).toHaveBeenCalledWith(expect.stringContaining('已粘贴'))
  })

  it('pastes with English status, and skips paste when the clipboard is empty', () => {
    const h = makeHarness({ lang: 'en' })
    h.commands.handlePasteSelection()
    expect(h.commitDoc).not.toHaveBeenCalled()
    h.selectedIdRef.current = 'x1'
    h.commands.handleCopySelection()
    h.commands.handlePasteSelection()
    expect(h.commitDoc).toHaveBeenCalledTimes(1)
    expect(h.setStatusMsg).toHaveBeenCalledWith(expect.stringContaining('Pasted'))
  })

  it('does not paste while a preview blocks mutations', () => {
    const h = makeHarness()
    h.selectedNodeIdsRef.current = ['x1']
    h.commands.handleCopySelection()
    h.blockPreviewMutation.mockReturnValue(true)
    h.commands.handlePasteSelection()
    expect(h.commitDoc).not.toHaveBeenCalled()
  })

  it('duplicates the selection and reports the English summary', () => {
    const h = makeHarness({ lang: 'en' })
    h.selectedIdRef.current = 'x1'
    h.commands.handleDuplicateSelection()
    expect(h.commitDoc).toHaveBeenCalledTimes(1)
    expect(h.setStatusMsg).toHaveBeenCalledWith(expect.stringContaining('Duplicated'))
  })

  it('duplicates a multi-selection and skips when nothing is selected', () => {
    const h = makeHarness()
    h.commands.handleDuplicateSelection()
    expect(h.commitDoc).not.toHaveBeenCalled()
    h.selectedNodeIdsRef.current = ['x1']
    h.commands.handleDuplicateSelection()
    expect(h.commitDoc).toHaveBeenCalledTimes(1)
    expect(h.setStatusMsg).toHaveBeenCalledWith(expect.stringContaining('已再制'))
  })
})

describe('useCanvasCommands add commands', () => {
  it('adds a group box, reference and power bus at the given coordinates', () => {
    const h = makeHarness()
    h.commands.handleAddSymbol('group_box', 33, 47)
    let next = h.commitDoc.mock.calls[0]?.[0] as ElecanvsDocument
    expect(next.groups?.at(-1)).toMatchObject({ x: 30, y: 50, sheetId: h.sheetId })

    h.commands.handleAddSymbol('cross_sheet_reference', 100, 200)
    next = h.commitDoc.mock.calls[1]?.[0] as ElecanvsDocument
    expect(next.references?.at(-1)).toMatchObject({ x: 100, y: 200, signal: 'A411' })

    h.commands.handleAddSymbol('power_bus')
    next = h.commitDoc.mock.calls[2]?.[0] as ElecanvsDocument
    expect(next.powerBuses?.at(-1)?.tag).toMatch(/^WB\d+$/)
    expect(h.setActiveTab).toHaveBeenCalledWith('props')
  })

  it('adds a regular device via the registry and picks a default grid position', () => {
    const h = makeHarness()
    h.commands.handleAddSymbol('coil')
    const next = h.commitDoc.mock.calls[0]?.[0] as ElecanvsDocument
    const device = next.devices.at(-1)
    expect(device?.symbolId).toBe('coil')
    expect(device?.x).toBe(220 + (h.doc.devices.length % 5) * 24)
    expect(h.setSelectedId).toHaveBeenCalledWith(device?.id)
  })

  it('adds a text annotation and a note point with annotation metadata', () => {
    const h = makeHarness()
    h.commands.handleAddText()
    const afterText = h.commitDoc.mock.calls[0]?.[0] as ElecanvsDocument
    expect(afterText.devices.at(-1)).toMatchObject({
      symbolId: 'text_annotation',
      itemKind: 'annotation',
    })

    h.commands.handleAddNotePoint()
    const afterNote = h.commitDoc.mock.calls[1]?.[0] as ElecanvsDocument
    expect(afterNote.devices.at(-1)).toMatchObject({
      symbolId: 'note_point',
      itemKind: 'annotation',
    })
    expect(h.setStatusMsg).toHaveBeenCalledWith(expect.stringContaining('说明点'))
  })

  it('blocks every add command while previewing a mutation', () => {
    const h = makeHarness()
    h.blockPreviewMutation.mockReturnValue(true)
    h.commands.handleAddSymbol('coil')
    h.commands.handleAddText()
    h.commands.handleAddNotePoint()
    expect(h.commitDoc).not.toHaveBeenCalled()
  })
})

describe('useCanvasCommands delete command', () => {
  it('deletes the selected unlocked device and clears the selection', () => {
    const h = makeHarness()
    h.selectedIdRef.current = 'x1'
    const h2 = makeHarness({ selectedId: 'x1' })
    h2.commands.handleDeleteSelected()
    expect(h2.commitDoc).toHaveBeenCalledTimes(1)
    const next = h2.commitDoc.mock.calls[0]?.[0] as ElecanvsDocument
    expect(next.devices.some((d) => d.id === 'x1')).toBe(false)
    expect(h2.setSelectedId).toHaveBeenCalledWith(null)
    expect(h.commitDoc).not.toHaveBeenCalled()
  })

  it('does nothing without a selection', () => {
    const h = makeHarness()
    h.commands.handleDeleteSelected()
    expect(h.commitDoc).not.toHaveBeenCalled()
  })

  it('protects a locked device', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const target = doc.devices[0]!
    target.meta = { ...(target.meta ?? {}), locked: true }
    const h = makeHarness({ doc, selectedId: target.id })
    h.commands.handleDeleteSelected()
    expect(h.commitDoc).not.toHaveBeenCalled()
    expect(h.setStatusMsg).toHaveBeenCalledWith(expect.stringContaining('锁定'))
  })

  it('does nothing while previewing a mutation', () => {
    const h = makeHarness({ selectedId: 'x1' })
    h.blockPreviewMutation.mockReturnValue(true)
    h.commands.handleDeleteSelected()
    expect(h.commitDoc).not.toHaveBeenCalled()
  })
})

describe('useCanvasCommands geometry commands', () => {
  it('nudges the selected nodes through the graph positions', () => {
    const h = makeHarness()
    h.selectedNodeIdsRef.current = ['x1']
    h.graphRef.current = fakeGraph({ x1: fakeCell('x1', 10, 20) })
    expect(h.commands.nudgeSelected(5, -5)).toBe(true)
    const next = h.commitDoc.mock.calls[0]?.[0] as ElecanvsDocument
    expect(next.devices.find((d) => d.id === 'x1')).toMatchObject({ x: 15, y: 15 })
    expect(h.setStatusMsg).toHaveBeenCalledWith('statusbar.nudged')
  })

  it('returns false for missing graph, empty selection or unchanged positions', () => {
    const h = makeHarness()
    expect(h.commands.nudgeSelected(1, 1)).toBe(false)
    h.graphRef.current = fakeGraph({ x1: fakeCell('x1', 10, 20) })
    expect(h.commands.nudgeSelected(1, 1)).toBe(false)
    h.selectedNodeIdsRef.current = ['missing']
    expect(h.commands.nudgeSelected(1, 1)).toBe(false)
  })

  it('skips locked devices while nudging', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const target = doc.devices.find((d) => d.id === 'x1')!
    target.meta = { ...(target.meta ?? {}), locked: true }
    const h = makeHarness({ doc })
    h.selectedNodeIdsRef.current = ['x1']
    h.graphRef.current = fakeGraph({ x1: fakeCell('x1', 10, 20) })
    expect(h.commands.nudgeSelected(5, 5)).toBe(false)
    expect(h.commitDoc).not.toHaveBeenCalled()
  })

  it('aligns and distributes selected node rectangles', () => {
    const h = makeHarness()
    h.selectedNodeIdsRef.current = ['x1', 'u1', 'u2']
    h.graphRef.current = fakeGraph({
      x1: fakeCell('x1', 0, 0),
      u1: fakeCell('u1', 50, 30),
      u2: fakeCell('u2', 300, 90),
    })
    h.commands.handleAlign('left')
    expect(h.commitDoc).toHaveBeenCalledTimes(1)
    h.commands.handleDistribute('h')
    expect(h.commitDoc).toHaveBeenCalledTimes(2)
  })

  it('asks for more selection before align or distribute', () => {
    const h = makeHarness()
    h.graphRef.current = fakeGraph({ x1: fakeCell('x1', 0, 0) })
    h.selectedNodeIdsRef.current = ['x1']
    h.commands.handleAlign('left')
    expect(h.setStatusMsg).toHaveBeenCalledWith('statusbar.needMulti')
    h.selectedNodeIdsRef.current = ['x1', 'u1']
    h.graphRef.current = fakeGraph({ x1: fakeCell('x1', 0, 0), u1: fakeCell('u1', 10, 10) })
    h.commands.handleDistribute('v')
    expect(h.commitDoc).not.toHaveBeenCalled()
  })

  it('skips locked nodes and non-node cells when collecting rectangles', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const locked = doc.devices.find((d) => d.id === 'u1')!
    locked.meta = { ...(locked.meta ?? {}), locked: true }
    const h = makeHarness({ doc })
    h.selectedNodeIdsRef.current = ['x1', 'u1', 'w-1']
    const graph = {
      getCellById: (id: string) => {
        if (id === 'w-1') return { isNode: () => false }
        if (id === 'x1') return fakeCell('x1', 0, 0)
        return fakeCell('u1', 10, 10)
      },
    } as unknown as Graph
    h.graphRef.current = graph
    h.commands.handleAlign('left')
    expect(h.setStatusMsg).toHaveBeenCalledWith('statusbar.needMulti')
    expect(h.commitDoc).not.toHaveBeenCalled()
  })
})
