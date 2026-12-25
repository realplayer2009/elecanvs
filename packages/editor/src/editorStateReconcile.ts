import { getDocumentSheets } from '@elecanvs/ir'
import type { ElecanvsDocument, TraceResult } from '@elecanvs/ir'
import type { HighlightedTerminalUnit } from './constants'

/**
 * UI state that points at document entities and must not survive a document
 * history transition with dangling references.
 */
export interface EditorTransientUiState {
  activeSheetId: string
  selectedId: string | null
  selectedNodeIds: string[]
  traceFrom: string
  traceTo: string
  traceResult: TraceResult | null
  highlightedTerminalUnit: HighlightedTerminalUnit | null
}

/**
 * Entity ids a selection may point at: devices, wires, groups, references and
 * power buses. Kept in one place so the workspace reducer and the history
 * reconciliation agree on what a valid selection target is.
 */
export function collectEditorCellIds(doc: ElecanvsDocument): Set<string> {
  return new Set<string>([
    ...doc.devices.map((device) => device.id),
    ...doc.wires.map((wire) => wire.id),
    ...(doc.groups ?? []).map((group) => group.id),
    ...(doc.references ?? []).map((reference) => reference.id),
    ...(doc.powerBuses ?? []).map((powerBus) => powerBus.id),
  ])
}

/**
 * Reconcile transient editor UI state with the document produced by undo/redo.
 * Valid selections and trace endpoints are kept; dangling ones are dropped.
 * A previous trace result is always cleared because the wiring may have
 * changed even when all referenced IDs still exist.
 */
export function reconcileEditorTransientUiState(
  doc: ElecanvsDocument,
  state: EditorTransientUiState,
): EditorTransientUiState {
  const sheets = getDocumentSheets(doc)
  const sheetIds = new Set(sheets.map((sheet) => sheet.id))
  const activeSheetId = sheetIds.has(state.activeSheetId)
    ? state.activeSheetId
    : (sheets[0]?.id ?? 'S1')

  const cellIds = collectEditorCellIds(doc)
  const deviceTags = new Set(doc.devices.map((device) => device.tag))

  return {
    activeSheetId,
    selectedId: state.selectedId && cellIds.has(state.selectedId) ? state.selectedId : null,
    selectedNodeIds: state.selectedNodeIds.filter((id) => cellIds.has(id)),
    traceFrom: state.traceFrom && deviceTags.has(state.traceFrom) ? state.traceFrom : '',
    traceTo: state.traceTo && deviceTags.has(state.traceTo) ? state.traceTo : '',
    traceResult: null,
    highlightedTerminalUnit: null,
  }
}
