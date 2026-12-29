import { useCallback, useReducer, useRef } from 'react'
import type { MutableRefObject } from 'react'
import { getDefaultSheetId, getDocumentSheets } from '@elecanvs/ir'
import type { DocumentDiff, ElecanvsDocument } from '@elecanvs/ir'
import { collectEditorCellIds } from './editorStateReconcile.js'
import { normalizeRelayStripDocument } from './relayStrip.js'
import { normalizeTextAnnotationDocument } from './textAnnotation.js'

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
  | { type: 'apply-preview' }
  | { type: 'undo' }
  | { type: 'redo' }

/** Normalize derived device geometry (relay strip ports, text annotation boxes). */
function normalizeEditorDocument(doc: ElecanvsDocument): ElecanvsDocument {
  return normalizeTextAnnotationDocument(normalizeRelayStripDocument(doc))
}

export function createEditorDocumentState(doc: ElecanvsDocument): EditorDocumentState {
  return {
    doc: normalizeEditorDocument(structuredClone(doc)),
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
        doc: normalizeEditorDocument(action.next),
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
        doc: normalizeEditorDocument(action.next),
        past: [],
        future: [],
        previewDoc: null,
        previewDiff: null,
        hasUserEdited: action.hasUserEdited ?? state.hasUserEdited,
      }
    case 'preview':
      return {
        ...state,
        previewDoc: normalizeEditorDocument(action.next),
        previewDiff: action.diff,
      }
    case 'clear-preview':
      if (state.previewDoc === null && state.previewDiff === null) return state
      return { ...state, previewDoc: null, previewDiff: null }
    case 'apply-preview': {
      if (state.previewDoc === null) return state
      const past = [...state.past.slice(-(EDITOR_HISTORY_LIMIT - 1)), structuredClone(state.doc)]
      return {
        ...state,
        doc: state.previewDoc,
        past,
        future: [],
        previewDoc: null,
        previewDiff: null,
        hasUserEdited: true,
      }
    }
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

/** UI pointers that live in the same state owner as the document history. */
export interface EditorWorkspacePointers {
  activeSheetId: string
  selectedId: string | null
  selectedNodeIds: string[]
}

export interface EditorWorkspaceState extends EditorWorkspacePointers {
  document: EditorDocumentState
}

export type EditorWorkspaceAction =
  | { type: 'document'; action: EditorDocumentAction }
  | { type: 'select'; id: string | null }
  | { type: 'select-nodes'; ids: string[] }
  | { type: 'set-active-sheet'; sheetId: string }

export function createEditorWorkspaceState(doc: ElecanvsDocument): EditorWorkspaceState {
  return {
    document: createEditorDocumentState(doc),
    activeSheetId: getDefaultSheetId(doc),
    selectedId: null,
    selectedNodeIds: [],
  }
}

export function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/**
 * Drop pointers that no longer resolve against the document that is now shown
 * (committed or preview). Returns the input object when nothing changed so
 * reducers can keep referential identity for memoised consumers.
 */
export function reconcileEditorWorkspacePointers(
  doc: ElecanvsDocument,
  pointers: EditorWorkspacePointers,
): EditorWorkspacePointers {
  const sheets = getDocumentSheets(doc)
  const sheetIds = new Set(sheets.map((sheet) => sheet.id))
  const cellIds = collectEditorCellIds(doc)
  const activeSheetId = sheetIds.has(pointers.activeSheetId)
    ? pointers.activeSheetId
    : (sheets[0]?.id ?? 'S1')
  const selectedId =
    pointers.selectedId && cellIds.has(pointers.selectedId) ? pointers.selectedId : null
  const selectedNodeIds = pointers.selectedNodeIds.filter((id) => cellIds.has(id))
  if (
    activeSheetId === pointers.activeSheetId &&
    selectedId === pointers.selectedId &&
    sameStringList(selectedNodeIds, pointers.selectedNodeIds)
  ) {
    return pointers
  }
  return { activeSheetId, selectedId, selectedNodeIds }
}

/**
 * One pure reducer for document history plus the pointers that must never
 * dangle: active sheet, single selection and multi-selection. Every document
 * action (commit, replace, preview, clear-preview, undo, redo) reconciles the
 * pointers against the document that becomes visible.
 */
export function editorWorkspaceReducer(
  state: EditorWorkspaceState,
  action: EditorWorkspaceAction,
): EditorWorkspaceState {
  switch (action.type) {
    case 'select':
      return state.selectedId === action.id ? state : { ...state, selectedId: action.id }
    case 'select-nodes':
      return sameStringList(state.selectedNodeIds, action.ids)
        ? state
        : { ...state, selectedNodeIds: action.ids }
    case 'set-active-sheet':
      return state.activeSheetId === action.sheetId
        ? state
        : { ...state, activeSheetId: action.sheetId }
    case 'document': {
      const document = editorDocumentReducer(state.document, action.action)
      if (document === state.document) return state
      const pointers = reconcileEditorWorkspacePointers(selectEffectiveDocument(document), state)
      return { ...state, ...pointers, document }
    }
  }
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
  /** Commit the pending preview as one history step; null when there is none. */
  applyPreview: () => EditorDocumentState | null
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

export interface EditorWorkspaceStore
  extends Omit<EditorDocumentStore, 'stateRef'>, EditorWorkspacePointers {
  stateRef: MutableRefObject<EditorWorkspaceState>
  /** Select a single cell (device / wire / group …); null clears it. */
  select: (id: string | null) => void
  /** Replace the multi-selection; an equal array keeps the previous state object. */
  selectNodes: (ids: string[]) => void
  setActiveSheet: (sheetId: string) => void
}

/**
 * React binding for the pure workspace reducer. Action helpers compute the
 * next state synchronously before dispatching, so refs used by the X6 canvas
 * and the dsh bridge stay in lockstep with the React state even inside one
 * handler.
 */
export function useEditorWorkspaceStore(initialDoc: ElecanvsDocument): EditorWorkspaceStore {
  const [state, dispatch] = useReducer(
    editorWorkspaceReducer,
    initialDoc,
    createEditorWorkspaceState,
  )
  const stateRef = useRef(state)
  const docRef = useRef<ElecanvsDocument>(selectEffectiveDocument(state.document))
  const baseDocRef = useRef(state.document.doc)
  const previewDocRef = useRef<ElecanvsDocument | null>(state.document.previewDoc)
  const hasUserEditedRef = useRef(state.document.hasUserEdited)

  const apply = useCallback((action: EditorWorkspaceAction): EditorWorkspaceState => {
    const next = editorWorkspaceReducer(stateRef.current, action)
    stateRef.current = next
    docRef.current = selectEffectiveDocument(next.document)
    baseDocRef.current = next.document.doc
    previewDocRef.current = next.document.previewDoc
    hasUserEditedRef.current = next.document.hasUserEdited
    dispatch(action)
    return next
  }, [])

  const commit = useCallback(
    (next: ElecanvsDocument, recordHistory = true) =>
      apply({ type: 'document', action: { type: 'commit', next, recordHistory } }).document,
    [apply],
  )
  const replace = useCallback(
    (next: ElecanvsDocument, options?: { hasUserEdited?: boolean }) =>
      apply({
        type: 'document',
        action: { type: 'replace', next, hasUserEdited: options?.hasUserEdited },
      }).document,
    [apply],
  )
  const preview = useCallback(
    (next: ElecanvsDocument, diff: DocumentDiff) =>
      apply({ type: 'document', action: { type: 'preview', next, diff } }).document,
    [apply],
  )
  const clearPreview = useCallback(
    () => apply({ type: 'document', action: { type: 'clear-preview' } }).document,
    [apply],
  )
  const applyPreview = useCallback((): EditorDocumentState | null => {
    if (stateRef.current.document.previewDoc === null) return null
    return apply({ type: 'document', action: { type: 'apply-preview' } }).document
  }, [apply])
  const undo = useCallback((): EditorDocumentState | null => {
    if (stateRef.current.document.past.length === 0) return null
    return apply({ type: 'document', action: { type: 'undo' } }).document
  }, [apply])
  const redo = useCallback((): EditorDocumentState | null => {
    if (stateRef.current.document.future.length === 0) return null
    return apply({ type: 'document', action: { type: 'redo' } }).document
  }, [apply])
  const select = useCallback((id: string | null) => apply({ type: 'select', id }), [apply])
  const selectNodes = useCallback((ids: string[]) => apply({ type: 'select-nodes', ids }), [apply])
  const setActiveSheet = useCallback(
    (sheetId: string) => apply({ type: 'set-active-sheet', sheetId }),
    [apply],
  )

  return {
    ...state.document,
    activeSheetId: state.activeSheetId,
    selectedId: state.selectedId,
    selectedNodeIds: state.selectedNodeIds,
    commit,
    replace,
    preview,
    clearPreview,
    applyPreview,
    undo,
    redo,
    select,
    selectNodes,
    setActiveSheet,
    stateRef,
    docRef,
    baseDocRef,
    previewDocRef,
    hasUserEditedRef,
  }
}
