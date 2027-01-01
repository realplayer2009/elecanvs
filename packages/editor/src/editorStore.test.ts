import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '@elecanvs/ir'
import type { DocumentDiff, ElecanvsDocument } from '@elecanvs/ir'
import {
  EDITOR_HISTORY_LIMIT,
  createEditorDocumentState,
  editorDocumentReducer,
  selectEffectiveDocument,
} from './editorStore'
import type { EditorDocumentState } from './editorStore'
import { RELAY_STRIP_GROUND_PORT_ID, createRelayStrip } from './relayStrip'

function documentWithId(id: string): ElecanvsDocument {
  return { ...structuredClone(SAMPLE_CABINET_WIRING), id, title: `Document ${id}` }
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

function committed(
  state: EditorDocumentState,
  id: string,
  recordHistory = true,
): EditorDocumentState {
  return editorDocumentReducer(state, {
    type: 'commit',
    next: documentWithId(id),
    recordHistory,
  })
}

describe('editor document store', () => {
  it('clones the initial document and starts with an empty history', () => {
    const initial = documentWithId('initial')
    const state = createEditorDocumentState(initial)

    expect(state.doc).not.toBe(initial)
    expect(state.doc).toEqual(initial)
    expect(state.past).toEqual([])
    expect(state.future).toEqual([])
    expect(state.previewDoc).toBeNull()
    expect(state.previewDiff).toBeNull()
    expect(state.hasUserEdited).toBe(false)
    expect(selectEffectiveDocument(state)).toBe(state.doc)
  })

  it('normalizes legacy relay banks when a document enters the workspace', () => {
    const created = createRelayStrip(documentWithId('relay-legacy'), {
      tag: 'KA1',
      unitCount: 1,
    })
    const legacy = {
      ...created.document,
      devices: created.document.devices.map((device) =>
        device.id === created.relayDevice.id
          ? {
              ...device,
              ports: device.ports.filter((port) => port.id !== RELAY_STRIP_GROUND_PORT_ID),
            }
          : device,
      ),
    }

    const initial = createEditorDocumentState(legacy)
    expect(initial.doc.devices.find((d) => d.id === created.relayDevice.id)?.ports.at(-1)?.id).toBe(
      RELAY_STRIP_GROUND_PORT_ID,
    )

    const replaced = editorDocumentReducer(initial, {
      type: 'replace',
      next: legacy,
      hasUserEdited: true,
    })
    expect(
      replaced.doc.devices.find((d) => d.id === created.relayDevice.id)?.ports.at(-1)?.id,
    ).toBe(RELAY_STRIP_GROUND_PORT_ID)
  })

  it('records the previous document, clears redo and marks the draft as edited', () => {
    const initial = createEditorDocumentState(documentWithId('v0'))
    const undone = committed(
      editorDocumentReducer(initial, {
        type: 'commit',
        next: documentWithId('v1'),
        recordHistory: true,
      }),
      'v2',
    )
    const withFuture = editorDocumentReducer(undone, { type: 'undo' })
    expect(withFuture.future).toHaveLength(1)

    const state = editorDocumentReducer(withFuture, {
      type: 'commit',
      next: documentWithId('v3'),
      recordHistory: true,
    })

    expect(state.doc.id).toBe('v3')
    expect(state.past.map((doc) => doc.id)).toEqual(['v0', 'v1'])
    expect(state.past[0]).not.toBe(initial.doc)
    expect(state.future).toEqual([])
    expect(state.hasUserEdited).toBe(true)
    expect(state.previewDoc).toBeNull()
    expect(state.previewDiff).toBeNull()
  })

  it('keeps undo history and redo stack for a non-recording commit', () => {
    const initial = createEditorDocumentState(documentWithId('v0'))
    const first = committed(initial, 'v1')
    const undone = editorDocumentReducer(first, { type: 'undo' })
    expect(undone.future).toHaveLength(1)

    const state = editorDocumentReducer(undone, {
      type: 'commit',
      next: documentWithId('v2'),
      recordHistory: false,
    })

    expect(state.doc.id).toBe('v2')
    expect(state.past.map((doc) => doc.id)).toEqual([])
    expect(state.future.map((doc) => doc.id)).toEqual(['v1'])
    expect(state.hasUserEdited).toBe(true)
  })

  it('marks an initially unedited document as edited after a non-recording commit', () => {
    const initial = createEditorDocumentState(documentWithId('v0'))
    expect(initial.hasUserEdited).toBe(false)

    const state = committed(initial, 'layout-settings', false)

    expect(state.doc.id).toBe('layout-settings')
    expect(state.past).toEqual([])
    expect(state.future).toEqual([])
    expect(state.hasUserEdited).toBe(true)
  })

  it('caps the undo stack and drops the oldest snapshot', () => {
    let state = createEditorDocumentState(documentWithId('v0'))
    for (let index = 1; index <= EDITOR_HISTORY_LIMIT + 5; index += 1) {
      state = committed(state, `v${index}`)
    }

    expect(state.past).toHaveLength(EDITOR_HISTORY_LIMIT)
    expect(state.past[0].id).toBe('v5')
    expect(state.past[state.past.length - 1].id).toBe(`v${EDITOR_HISTORY_LIMIT + 4}`)
    expect(state.doc.id).toBe(`v${EDITOR_HISTORY_LIMIT + 5}`)
  })

  it('previews a document without changing the committed document or history', () => {
    const initial = createEditorDocumentState(documentWithId('v0'))
    const first = committed(initial, 'v1')
    const previewDoc = documentWithId('preview')
    const previewDiff = diffWithSummary('preview diff')

    const previewed = editorDocumentReducer(first, {
      type: 'preview',
      next: previewDoc,
      diff: previewDiff,
    })

    expect(previewed.doc.id).toBe('v1')
    expect(previewed.past.map((doc) => doc.id)).toEqual(['v0'])
    expect(previewed.future).toEqual([])
    expect(previewed.previewDoc).toBe(previewDoc)
    expect(previewed.previewDiff).toBe(previewDiff)
    expect(selectEffectiveDocument(previewed)).toBe(previewDoc)

    const cleared = editorDocumentReducer(previewed, { type: 'clear-preview' })
    expect(cleared.doc.id).toBe('v1')
    expect(cleared.past).toEqual(previewed.past)
    expect(cleared.previewDoc).toBeNull()
    expect(cleared.previewDiff).toBeNull()
    expect(selectEffectiveDocument(cleared)).toBe(cleared.doc)
  })

  it('does not create a new state when clearing an inactive preview', () => {
    const state = createEditorDocumentState(documentWithId('v0'))
    expect(editorDocumentReducer(state, { type: 'clear-preview' })).toBe(state)
  })

  it('undoes and redoes in order, clearing any active preview', () => {
    let state = createEditorDocumentState(documentWithId('v0'))
    state = committed(state, 'v1')
    state = committed(state, 'v2')
    state = editorDocumentReducer(state, {
      type: 'preview',
      next: documentWithId('preview'),
      diff: diffWithSummary('preview diff'),
    })

    const undone = editorDocumentReducer(state, { type: 'undo' })
    expect(undone.doc.id).toBe('v1')
    expect(undone.past.map((doc) => doc.id)).toEqual(['v0'])
    expect(undone.future.map((doc) => doc.id)).toEqual(['v2'])
    expect(undone.previewDoc).toBeNull()
    expect(undone.previewDiff).toBeNull()

    const undoneAgain = editorDocumentReducer(undone, { type: 'undo' })
    expect(undoneAgain.doc.id).toBe('v0')
    expect(undoneAgain.past).toEqual([])
    expect(undoneAgain.future.map((doc) => doc.id)).toEqual(['v1', 'v2'])

    const redone = editorDocumentReducer(undoneAgain, { type: 'redo' })
    expect(redone.doc.id).toBe('v1')
    expect(redone.past.map((doc) => doc.id)).toEqual(['v0'])
    expect(redone.future.map((doc) => doc.id)).toEqual(['v2'])

    const redoneAgain = editorDocumentReducer(redone, { type: 'redo' })
    expect(redoneAgain.doc.id).toBe('v2')
    expect(redoneAgain.future).toEqual([])
  })

  it('leaves state untouched when undo or redo has nothing to do', () => {
    const state = createEditorDocumentState(documentWithId('v0'))
    expect(editorDocumentReducer(state, { type: 'undo' })).toBe(state)
    expect(editorDocumentReducer(state, { type: 'redo' })).toBe(state)
  })

  it('replaces the document, clears history and optionally updates the edited flag', () => {
    let state = createEditorDocumentState(documentWithId('v0'))
    state = committed(state, 'v1')
    state = editorDocumentReducer(state, {
      type: 'preview',
      next: documentWithId('preview'),
      diff: diffWithSummary('preview diff'),
    })

    const replaced = editorDocumentReducer(state, {
      type: 'replace',
      next: documentWithId('draft'),
      hasUserEdited: true,
    })

    expect(replaced.doc.id).toBe('draft')
    expect(replaced.past).toEqual([])
    expect(replaced.future).toEqual([])
    expect(replaced.previewDoc).toBeNull()
    expect(replaced.previewDiff).toBeNull()
    expect(replaced.hasUserEdited).toBe(true)

    const preserving = editorDocumentReducer(state, {
      type: 'replace',
      next: documentWithId('sample'),
    })
    expect(preserving.hasUserEdited).toBe(true)

    const fresh = createEditorDocumentState(documentWithId('fresh'))
    const freshReplaced = editorDocumentReducer(fresh, {
      type: 'replace',
      next: documentWithId('sample'),
    })
    expect(freshReplaced.hasUserEdited).toBe(false)
  })

  it('undo snapshots are independent clones of the committed document', () => {
    const initial = createEditorDocumentState(documentWithId('v0'))
    const first = committed(initial, 'v1')
    const next = documentWithId('v2')
    const second = editorDocumentReducer(first, {
      type: 'commit',
      next,
      recordHistory: true,
    })
    next.title = 'mutated after commit'

    expect(second.doc.title).toBe('mutated after commit')
    expect(second.past[1].title).toBe('Document v1')
    expect(second.past[0].title).toBe('Document v0')
  })
})
