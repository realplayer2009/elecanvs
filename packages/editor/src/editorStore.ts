import { useCallback, useReducer, useRef } from 'react'
import type { MutableRefObject } from 'react'
import type { DocumentDiff, ElecanvsDocument } from '@elecanvs/ir'

/**
 * Maximum number of undo steps kept for the active document.
 * The oldest snapshot is dropped once the limit is reached.
 */
export const EDITOR_HISTORY_LIMIT = 30

export interface EditorDocumentState {
  /** Last committed document. Never contains a patch preview. */
  doc: ElecanvsDocument
  /** Undo stack, oldest first. */
  past: ElecanvsDocument[]
  /** Redo stack, next snapshot first. */
  future: ElecanvsDocument[]
  /** Document currently shown while an AI patch preview is active. */
  previewDoc: ElecanvsDocument | null
  previewDiff: DocumentDiff | null
  /** Whether the current document should be persisted as a user draft. */
  hasUserEdited: boolean
}

export type EditorDocumentAction =
  | { type: 'commit'; next: ElecanvsDocument; recordHistory: boolean }
  | { type: 'replace'; next: ElecanvsDocument; hasUserEdited?: boolean }
  | { type: 'preview'; next: ElecanvsDocument; diff: DocumentDiff }
  | { type: 'clear-preview' }
  | { type: 'undo' }
  | { type: 'redo' }

export function createEditorDocumentState(doc: ElecanvsDocument): EditorDocumentState {
  return {
    doc: structuredClone(doc),
    past: [],
    future: [],
    previewDoc: null,
    previewDiff: null,
    hasUserEdited: false,
  }
}

/**
 * Pure document-history reducer. The preview document is deliberately kept
 * outside `doc` so applying/rejecting a preview never pollutes undo history.
 */
export function editorDocumentReducer(
  state: EditorDocumentState,
  action: EditorDocumentAction,
): EditorDocumentState {
  switch (action.type) {
    case 'commit': {
      const past = action.recordHistory
        ? [...state.past.slice(-(EDITOR_HISTORY_LIMIT - 1)), structuredClone(state.doc)]
        : state.past
      return {
        ...state,
        doc: action.next,
        past,
        future: action.recordHistory ? [] : state.future,
        previewDoc: null,
        previewDiff: null,
        hasUserEdited: action.recordHistory ? true : state.hasUserEdited,
      }
    }
    case 'replace':
      return {
        ...state,
        doc: action.next,
        past: [],
        future: [],
        previewDoc: null,
        previewDiff: null,
        hasUserEdited: action.hasUserEdited ?? state.hasUserEdited,
      }
    case 'preview':
      return { ...state, previewDoc: action.next, previewDiff: action.diff }
    case 'clear-preview':
      if (state.previewDoc === null && state.previewDiff === null) return state
      return { ...state, previewDoc: null, previewDiff: null }
    case 'undo': {
      if (state.past.length === 0) return state
      const previous = state.past[state.past.length - 1]
      return {
        ...state,
        doc: previous,
        past: state.past.slice(0, -1),
        future: [structuredClone(state.doc), ...state.future],
        previewDoc: null,
        previewDiff: null,
      }
    }
    case 'redo': {
      if (state.future.length === 0) return state
      const next = state.future[0]
      return {
        ...state,
        doc: next,
        past: [...state.past, structuredClone(state.doc)],
        future: state.future.slice(1),
        previewDoc: null,
        previewDiff: null,
      }
    }
  }
}

export function selectEffectiveDocument(state: EditorDocumentState): ElecanvsDocument {
  return state.previewDoc ?? state.doc
}

export interface EditorDocumentStore extends EditorDocumentState {
  /** Commit a document edit, optionally recording an undo snapshot. */
  commit: (next: ElecanvsDocument, recordHistory?: boolean) => EditorDocumentState
  /** Replace the whole document and reset history (sample/draft/template/import). */
  replace: (next: ElecanvsDocument, options?: { hasUserEdited?: boolean }) => EditorDocumentState
  /** Enter patch-preview mode without touching `doc` or history. */
  preview: (next: ElecanvsDocument, diff: DocumentDiff) => EditorDocumentState
  /** Leave patch-preview mode, keeping the committed document untouched. */
  clearPreview: () => EditorDocumentState
  /** Undo one step; returns null when there is nothing to undo. */
  undo: () => EditorDocumentState | null
  /** Redo one step; returns null when there is nothing to redo. */
  redo: () => EditorDocumentState | null
  /** Synchronous mirror of the latest state, for event callbacks and refs. */
  stateRef: MutableRefObject<EditorDocumentState>
  docRef: MutableRefObject<ElecanvsDocument>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  previewDocRef: MutableRefObject<ElecanvsDocument | null>
  hasUserEditedRef: MutableRefObject<boolean>
}

/**
 * React binding for the pure document reducer. Action helpers compute the next
 * state synchronously before dispatching, so refs used by the X6 canvas and
 * the dsh bridge stay in lockstep with the React state even inside one handler.
 */
export function useEditorDocumentStore(initialDoc: ElecanvsDocument): EditorDocumentStore {
  const [state, dispatch] = useReducer(editorDocumentReducer, initialDoc, createEditorDocumentState)
  const stateRef = useRef(state)
  const docRef = useRef<ElecanvsDocument>(state.previewDoc ?? state.doc)
  const baseDocRef = useRef(state.doc)
  const previewDocRef = useRef<ElecanvsDocument | null>(state.previewDoc)
  const hasUserEditedRef = useRef(state.hasUserEdited)

  const apply = useCallback((action: EditorDocumentAction): EditorDocumentState => {
    const next = editorDocumentReducer(stateRef.current, action)
    stateRef.current = next
    docRef.current = next.previewDoc ?? next.doc
    baseDocRef.current = next.doc
    previewDocRef.current = next.previewDoc
    hasUserEditedRef.current = next.hasUserEdited
    dispatch(action)
    return next
  }, [])

  const commit = useCallback(
    (next: ElecanvsDocument, recordHistory = true) =>
      apply({ type: 'commit', next, recordHistory }),
    [apply],
  )
  const replace = useCallback(
    (next: ElecanvsDocument, options?: { hasUserEdited?: boolean }) =>
      apply({ type: 'replace', next, hasUserEdited: options?.hasUserEdited }),
    [apply],
  )
  const preview = useCallback(
    (next: ElecanvsDocument, diff: DocumentDiff) => apply({ type: 'preview', next, diff }),
    [apply],
  )
  const clearPreview = useCallback(() => apply({ type: 'clear-preview' }), [apply])
  const undo = useCallback((): EditorDocumentState | null => {
    if (stateRef.current.past.length === 0) return null
    return apply({ type: 'undo' })
  }, [apply])
  const redo = useCallback((): EditorDocumentState | null => {
    if (stateRef.current.future.length === 0) return null
    return apply({ type: 'redo' })
  }, [apply])

  return {
    ...state,
    commit,
    replace,
    preview,
    clearPreview,
    undo,
    redo,
    stateRef,
    docRef,
    baseDocRef,
    previewDocRef,
    hasUserEditedRef,
  }
}
