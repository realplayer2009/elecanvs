import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING, getDefaultSheetId } from '@elecanvs/ir'
import type { DocumentDiff, ElecanvsDocument } from '@elecanvs/ir'
import {
  createEditorWorkspaceState,
  editorWorkspaceReducer,
  reconcileEditorWorkspacePointers,
  sameStringList,
} from './editorStore'
import type { EditorWorkspaceAction, EditorWorkspaceState } from './editorStore'

function cloneDoc(overrides: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return { ...structuredClone(SAMPLE_CABINET_WIRING), ...overrides }
}

function diffWithSummary(summary: string): DocumentDiff {
  return {
    addedDeviceIds: [],
    modifiedDeviceIds: [],
    removedDeviceIds: [],
    addedWireIds: [],
    modifiedWireIds: [],
    removedWireIds: [],
    addedGroupIds: [],
    modifiedGroupIds: [],
    removedGroupIds: [],
    addedReferenceIds: [],
    modifiedReferenceIds: [],
    removedReferenceIds: [],
    addedPowerBusIds: [],
    modifiedPowerBusIds: [],
    removedPowerBusIds: [],
    addedSheetIds: [],
    modifiedSheetIds: [],
    removedSheetIds: [],
    addedHarnessIds: [],
    modifiedHarnessIds: [],
    removedHarnessIds: [],
    summary,
  }
}

function reduce(
  state: EditorWorkspaceState,
  ...actions: EditorWorkspaceAction[]
): EditorWorkspaceState {
  return actions.reduce(editorWorkspaceReducer, state)
}

describe('editor workspace reducer', () => {
  it('starts from the default sheet with an empty selection', () => {
    const doc = cloneDoc()
    const state = createEditorWorkspaceState(doc)

    expect(state.activeSheetId).toBe(getDefaultSheetId(doc))
    expect(state.activeSheetId).toBe('S1')
    expect(state.selectedId).toBeNull()
    expect(state.selectedNodeIds).toEqual([])
    expect(state.document.doc).not.toBe(doc)
  })

  it('updates pointers without touching the document and keeps identity for no-ops', () => {
    const state = createEditorWorkspaceState(cloneDoc())

    const selected = editorWorkspaceReducer(state, { type: 'select', id: 'u1' })
    expect(selected.selectedId).toBe('u1')
    expect(selected.document).toBe(state.document)
    expect(editorWorkspaceReducer(selected, { type: 'select', id: 'u1' })).toBe(selected)

    const multi = editorWorkspaceReducer(selected, { type: 'select-nodes', ids: ['u1', 'w1'] })
    expect(multi.selectedNodeIds).toEqual(['u1', 'w1'])
    expect(editorWorkspaceReducer(multi, { type: 'select-nodes', ids: ['u1', 'w1'] })).toBe(multi)

    const sheet = editorWorkspaceReducer(multi, { type: 'set-active-sheet', sheetId: 'S2' })
    expect(sheet.activeSheetId).toBe('S2')
    expect(editorWorkspaceReducer(sheet, { type: 'set-active-sheet', sheetId: 'S2' })).toBe(sheet)
    expect(sheet.selectedId).toBe('u1')
  })

  it('keeps valid pointers across a commit', () => {
    const doc = cloneDoc()
    const state = reduce(
      createEditorWorkspaceState(doc),
      { type: 'select', id: 'u1' },
      { type: 'select-nodes', ids: ['u1', 'w1'] },
      { type: 'set-active-sheet', sheetId: 'S2' },
    )
    const nextDoc = cloneDoc({ title: 'edited' })
    const committed = reduce(state, {
      type: 'document',
      action: { type: 'commit', next: nextDoc, recordHistory: true },
    })

    expect(committed.document.doc).toBe(nextDoc)
    expect(committed.selectedId).toBe('u1')
    expect(committed.selectedNodeIds).toEqual(['u1', 'w1'])
    expect(committed.activeSheetId).toBe('S2')
    expect(committed.document.past).toHaveLength(1)
  })

  it('drops dangling pointers when a commit removes their targets', () => {
    const doc = cloneDoc()
    const state = reduce(
      createEditorWorkspaceState(doc),
      { type: 'select', id: 'u1' },
      { type: 'select-nodes', ids: ['u1', 'w1', 'x1'] },
      { type: 'set-active-sheet', sheetId: 'S2' },
    )
    const nextDoc = cloneDoc({
      devices: doc.devices.filter((device) => device.id !== 'u1'),
      wires: doc.wires.filter((wire) => wire.id !== 'w1'),
      sheets: (doc.sheets ?? []).filter((sheet) => sheet.id !== 'S2'),
    })
    const committed = reduce(state, {
      type: 'document',
      action: { type: 'commit', next: nextDoc, recordHistory: true },
    })

    expect(committed.selectedId).toBeNull()
    expect(committed.selectedNodeIds).toEqual(['x1'])
    expect(committed.activeSheetId).toBe('S1')
  })

  it('reconciles pointers against the document restored by undo and redo', () => {
    const doc = cloneDoc()
    let state = reduce(
      createEditorWorkspaceState(doc),
      { type: 'select', id: 'u1' },
      { type: 'select-nodes', ids: ['u1', 'w1'] },
    )
    const withoutU1 = cloneDoc({
      devices: doc.devices.filter((device) => device.id !== 'u1'),
    })
    state = reduce(state, {
      type: 'document',
      action: { type: 'commit', next: withoutU1, recordHistory: true },
    })
    expect(state.selectedId).toBeNull()
    expect(state.selectedNodeIds).toEqual(['w1'])

    const undone = reduce(state, { type: 'document', action: { type: 'undo' } })
    expect(undone.document.doc.devices.some((device) => device.id === 'u1')).toBe(true)
    // A dropped pointer is not resurrected by undo: the user explicitly lost it.
    expect(undone.selectedId).toBeNull()
    expect(undone.selectedNodeIds).toEqual(['w1'])

    const redone = reduce(undone, { type: 'document', action: { type: 'redo' } })
    expect(redone.document.doc).toEqual(withoutU1)
    expect(redone.selectedNodeIds).toEqual(['w1'])
  })

  it('returns the same state for undo/redo with empty stacks', () => {
    const state = createEditorWorkspaceState(cloneDoc())
    expect(editorWorkspaceReducer(state, { type: 'document', action: { type: 'undo' } })).toBe(
      state,
    )
    expect(editorWorkspaceReducer(state, { type: 'document', action: { type: 'redo' } })).toBe(
      state,
    )
  })

  it('reconciles pointers against a preview without touching doc or history', () => {
    const doc = cloneDoc()
    const initial = createEditorWorkspaceState(doc)
    const baseDoc = initial.document.doc
    let state = reduce(
      initial,
      { type: 'select', id: 'u1' },
      { type: 'select-nodes', ids: ['u1', 'x1'] },
    )
    const previewDoc = cloneDoc({
      devices: doc.devices.filter((device) => device.id !== 'u1'),
    })
    state = reduce(state, {
      type: 'document',
      action: { type: 'preview', next: previewDoc, diff: diffWithSummary('remove u1') },
    })

    expect(state.document.doc).toBe(baseDoc)
    expect(state.document.previewDoc).toBe(previewDoc)
    expect(state.document.past).toHaveLength(0)
    expect(state.selectedId).toBeNull()
    expect(state.selectedNodeIds).toEqual(['x1'])

    const cleared = reduce(state, { type: 'document', action: { type: 'clear-preview' } })
    expect(cleared.document.previewDoc).toBeNull()
    expect(cleared.document.doc).toBe(baseDoc)
    expect(cleared.selectedId).toBeNull()
    expect(cleared.selectedNodeIds).toEqual(['x1'])
  })

  it('reconciles pointers when a document is replaced', () => {
    const state = reduce(
      createEditorWorkspaceState(cloneDoc()),
      { type: 'select', id: 'u1' },
      { type: 'set-active-sheet', sheetId: 'S2' },
    )
    const fresh = cloneDoc({
      id: 'fresh',
      devices: [],
      wires: [],
      sheets: [{ id: 'SA', name: 'A' }],
    })
    const replaced = reduce(state, {
      type: 'document',
      action: { type: 'replace', next: fresh, hasUserEdited: false },
    })

    expect(replaced.document.doc).toBe(fresh)
    expect(replaced.document.past).toHaveLength(0)
    expect(replaced.selectedId).toBeNull()
    expect(replaced.activeSheetId).toBe('SA')
  })

  it('applies a preview as one undoable history step', () => {
    const initial = createEditorWorkspaceState(cloneDoc())
    let state = reduce(
      initial,
      { type: 'select', id: 'x1' },
      { type: 'select-nodes', ids: ['x1', 'w1'] },
    )
    const previewDoc = cloneDoc({ title: 'previewed' })
    state = reduce(state, {
      type: 'document',
      action: { type: 'preview', next: previewDoc, diff: diffWithSummary('rename') },
    })

    const applied = reduce(state, { type: 'document', action: { type: 'apply-preview' } })
    expect(applied.document.doc).toBe(previewDoc)
    expect(applied.document.previewDoc).toBeNull()
    expect(applied.document.previewDiff).toBeNull()
    expect(applied.document.past).toHaveLength(1)
    expect(applied.document.future).toHaveLength(0)
    expect(applied.document.hasUserEdited).toBe(true)
    expect(applied.selectedId).toBe('x1')
    expect(applied.selectedNodeIds).toEqual(['x1', 'w1'])

    const undone = reduce(applied, { type: 'document', action: { type: 'undo' } })
    expect(undone.document.doc).toEqual(initial.document.doc)
    const redone = reduce(undone, { type: 'document', action: { type: 'redo' } })
    expect(redone.document.doc).toEqual(previewDoc)
  })

  it('ignores apply-preview when no preview is pending', () => {
    const state = createEditorWorkspaceState(cloneDoc())
    expect(
      editorWorkspaceReducer(state, { type: 'document', action: { type: 'apply-preview' } }),
    ).toBe(state)
  })
})

describe('editor workspace pointer reconciliation', () => {
  it('returns the same object when nothing dangles', () => {
    const pointers = { activeSheetId: 'S1', selectedId: 'u1', selectedNodeIds: ['u1', 'w1'] }
    expect(reconcileEditorWorkspacePointers(cloneDoc(), pointers)).toBe(pointers)
  })

  it('filters both selections and falls back to the first sheet', () => {
    const pointers = {
      activeSheetId: 'missing',
      selectedId: 'gone',
      selectedNodeIds: ['u1', 'gone', 'w1'],
    }
    expect(reconcileEditorWorkspacePointers(cloneDoc(), pointers)).toEqual({
      activeSheetId: 'S1',
      selectedId: null,
      selectedNodeIds: ['u1', 'w1'],
    })
  })

  it('compares string lists by value', () => {
    expect(sameStringList(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(sameStringList(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(sameStringList(['a'], ['a', 'b'])).toBe(false)
    expect(sameStringList([], [])).toBe(true)
  })
})
