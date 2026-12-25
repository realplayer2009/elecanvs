import { describe, expect, it } from 'vitest'
import { getDocumentSheets, SAMPLE_CABINET_WIRING } from '@elecanvs/ir'
import type { ElecanvsDocument, TraceResult } from '@elecanvs/ir'
import { reconcileEditorTransientUiState } from './editorStateReconcile'

function sampleDoc(): ElecanvsDocument {
  return structuredClone(SAMPLE_CABINET_WIRING)
}

function traceResult(doc: ElecanvsDocument): TraceResult {
  return {
    startKind: 'device',
    startId: doc.devices[0].id,
    startTag: doc.devices[0].tag,
    startDeviceId: doc.devices[0].id,
    deviceIds: [doc.devices[0].id],
    powerBusIds: [],
    endpointIds: [],
    wireIds: [],
    netIds: [],
    hops: [],
    summary: 'stale trace',
  }
}

describe('reconcileEditorTransientUiState', () => {
  it('keeps a valid active sheet and falls back when the sheet no longer exists', () => {
    const doc = sampleDoc()
    const sheetId = getDocumentSheets(doc)[0].id
    const base = {
      activeSheetId: sheetId,
      selectedId: null,
      selectedNodeIds: [],
      traceFrom: '',
      traceTo: '',
      traceResult: null,
      highlightedTerminalUnit: null,
    }

    expect(reconcileEditorTransientUiState(doc, base).activeSheetId).toBe(sheetId)
    expect(
      reconcileEditorTransientUiState(doc, { ...base, activeSheetId: 'deleted-sheet' })
        .activeSheetId,
    ).toBe(sheetId)
  })

  it('drops dangling primary and multi selections while keeping existing entities', () => {
    const doc = sampleDoc()
    const deviceId = doc.devices[0].id
    const wireId = doc.wires[0].id
    const state = {
      activeSheetId: getDocumentSheets(doc)[0].id,
      selectedId: 'deleted-device',
      selectedNodeIds: [deviceId, 'deleted-device'],
      traceFrom: '',
      traceTo: '',
      traceResult: null,
      highlightedTerminalUnit: null,
    }

    const dropped = reconcileEditorTransientUiState(doc, state)
    expect(dropped.selectedId).toBeNull()
    expect(dropped.selectedNodeIds).toEqual([deviceId])

    const kept = reconcileEditorTransientUiState(doc, {
      ...state,
      selectedId: wireId,
      selectedNodeIds: [deviceId],
    })
    expect(kept.selectedId).toBe(wireId)
    expect(kept.selectedNodeIds).toEqual([deviceId])
  })

  it('prunes trace endpoints that are no longer device tags and clears the trace result', () => {
    const doc = sampleDoc()
    const tag = doc.devices[0].tag
    const state = {
      activeSheetId: getDocumentSheets(doc)[0].id,
      selectedId: null,
      selectedNodeIds: [],
      traceFrom: tag,
      traceTo: 'DELETED-TAG',
      traceResult: traceResult(doc),
      highlightedTerminalUnit: { stripDeviceId: 'deleted', unitNumber: '1', portIds: [] },
    }

    const next = reconcileEditorTransientUiState(doc, state)
    expect(next.traceFrom).toBe(tag)
    expect(next.traceTo).toBe('')
    expect(next.traceResult).toBeNull()
    expect(next.highlightedTerminalUnit).toBeNull()
  })

  it('always clears a previous trace result and terminal highlight after history changes', () => {
    const doc = sampleDoc()
    const state = {
      activeSheetId: getDocumentSheets(doc)[0].id,
      selectedId: doc.devices[0].id,
      selectedNodeIds: [doc.devices[0].id],
      traceFrom: doc.devices[0].tag,
      traceTo: '',
      traceResult: traceResult(doc),
      highlightedTerminalUnit: { stripDeviceId: 'x', unitNumber: '1', portIds: ['a'] },
    }

    const next = reconcileEditorTransientUiState(doc, state)
    expect(next.traceResult).toBeNull()
    expect(next.highlightedTerminalUnit).toBeNull()
    expect(next.traceFrom).toBe(doc.devices[0].tag)
  })
})
