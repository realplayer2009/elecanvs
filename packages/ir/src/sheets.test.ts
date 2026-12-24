import { describe, expect, it } from 'vitest'
import {
  SAMPLE_CABINET_WIRING,
  addSheet,
  applyPatch,
  countSheetItems,
  countSheetReferences,
  duplicateSheet,
  findBrokenReferences,
  findIncomingReferences,
  getDocumentSheets,
  moveSheet,
  reorderSheet,
  updateSheet,
  validateDocument,
} from './index.js'

const clone = () => structuredClone(SAMPLE_CABINET_WIRING)

describe('sheet properties (paper size, scale, standard)', () => {
  it('updates name, folio number, paper size, scale and standard', () => {
    const next = updateSheet(clone(), 'S1', {
      name: '  柜内接线总图  ',
      folioNumber: '  E-01 ',
      description: '主柜',
      paperSize: 'A1',
      scale: '1:10',
      standard: 'IEC 60617',
    })
    const sheet = next.sheets?.find((s) => s.id === 'S1')
    expect(sheet).toMatchObject({
      name: '柜内接线总图',
      folioNumber: 'E-01',
      description: '主柜',
      paperSize: 'A1',
      scale: '1:10',
      standard: 'IEC 60617',
    })
    expect(validateDocument(next).valid).toBe(true)
  })

  it('ignores invalid paper size, scale and standard values', () => {
    const next = updateSheet(clone(), 'S1', {
      paperSize: 'B5' as never,
      scale: '1:0:2',
      standard: 'DIN' as never,
    })
    const sheet = next.sheets?.find((s) => s.id === 'S1')
    expect(sheet?.paperSize).toBeUndefined()
    expect(sheet?.scale).toBeUndefined()
    expect(sheet?.standard).toBeUndefined()
    expect(validateDocument(next).valid).toBe(true)
  })

  it('addSheet accepts the new properties and add/update patches keep them', () => {
    const { document, sheet } = addSheet(clone(), {
      name: '辅助电源',
      paperSize: 'A4',
      scale: '1:5',
      standard: 'GB/T 4728',
    })
    expect(sheet.paperSize).toBe('A4')
    expect(sheet.scale).toBe('1:5')
    expect(sheet.standard).toBe('GB/T 4728')

    const patched = applyPatch(clone(), [
      { op: 'add_sheet', sheet: { id: 'S9', name: '新页', paperSize: 'A2', scale: '2:1' } },
      {
        op: 'update_sheet',
        id: 'S9',
        changes: { paperSize: 'A0', scale: '1:20', standard: 'CUSTOM' },
      },
    ])
    expect(patched.errors).toEqual([])
    const s9 = patched.document.sheets?.find((s) => s.id === 'S9')
    expect(s9).toMatchObject({ paperSize: 'A0', scale: '1:20', standard: 'CUSTOM' })
    expect(validateDocument(patched.document).valid).toBe(true)
    expect(getDocumentSheets(document).map((s) => s.id)).toEqual(['S1', 'S2', 'S3'])
  })
})

describe('duplicateSheet', () => {
  it('duplicates sheet items and internal wires with fresh ids, leaving the source intact', () => {
    const original = clone()
    const snapshot = structuredClone(original)
    const res = duplicateSheet(original, 'S1')
    expect(res.ok).toBe(true)
    expect(res.sheet?.id).toBe('S3')
    expect(res.sheet?.name).toBe('柜内接线图 副本')
    // The sample sheets have no explicit folio numbers, so the copy gets the first free one.
    expect(res.sheet?.folioNumber).toBe('01')
    expect(original).toEqual(snapshot)

    const doc = res.document
    expect(getDocumentSheets(doc).map((s) => s.id)).toEqual(['S1', 'S2', 'S3'])
    const sourceDevices = doc.devices.filter((d) => d.sheetId === 'S1' || d.sheetId === undefined)
    const copiedDevices = doc.devices.filter((d) => d.sheetId === 'S3')
    expect(copiedDevices.length).toBeGreaterThan(0)
    expect(copiedDevices.length).toBeLessThanOrEqual(sourceDevices.length)
    expect(new Set(doc.devices.map((d) => d.id)).size).toBe(doc.devices.length)

    const sourceWireIds = new Set(snapshot.wires.map((w) => w.id))
    const copiedWires = doc.wires.filter((w) => !sourceWireIds.has(w.id))
    expect(copiedWires.length).toBeGreaterThan(0)
    const copiedDeviceIds = new Set(copiedDevices.map((d) => d.id))
    for (const wire of copiedWires) {
      expect(copiedDeviceIds.has(wire.source.deviceId)).toBe(true)
      expect(copiedDeviceIds.has(wire.target.deviceId)).toBe(true)
    }
    // Original wires are untouched.
    for (const wire of snapshot.wires) {
      expect(doc.wires.find((w) => w.id === wire.id)).toEqual(wire)
    }
    expect(validateDocument(doc).valid).toBe(true)
  })

  it('returns a new id even when the sheet list has gaps and keeps outgoing references valid', () => {
    const doc = clone()
    doc.sheets = doc.sheets?.map((s) => (s.id === 'S2' ? { ...s, id: 'S5' } : s))
    doc.devices = doc.devices.map((d) => (d.sheetId === 'S2' ? { ...d, sheetId: 'S5' } : d))
    doc.references = doc.references?.map((r) =>
      r.sheetId === 'S2'
        ? { ...r, sheetId: 'S5' }
        : r.targetSheetId === 'S2'
          ? { ...r, targetSheetId: 'S5' }
          : r,
    )
    const res = duplicateSheet(doc, 'S5')
    expect(res.ok).toBe(true)
    // S3 is the first free id (S1 and S5 exist) and must not collide.
    expect(res.sheet?.id).toBe('S3')
    expect(new Set(res.document.sheets?.map((s) => s.id)).size).toBe(3)
    expect(validateDocument(res.document).valid).toBe(true)
  })

  it('reports an unknown sheet without changing the document', () => {
    const doc = clone()
    const res = duplicateSheet(doc, 'nope')
    expect(res.ok).toBe(false)
    expect(res.document).toBe(doc)
    expect(res.message).toContain('nope')
  })
})

describe('reorderSheet / moveSheet', () => {
  it('reorders sheets while pinning legacy item ownership to the old default sheet', () => {
    const doc = clone()
    const moved = reorderSheet(doc, 'S2', 0)
    expect(moved.ok).toBe(true)
    expect(getDocumentSheets(moved.document).map((s) => s.id)).toEqual(['S2', 'S1'])
    // Legacy items (no explicit sheetId) stay on S1 instead of silently
    // following the new first tab after the drag.
    expect(moved.document.devices.every((d) => d.sheetId === 'S1')).toBe(true)
    expect(countSheetItems(moved.document, 'S1').total).toBe(countSheetItems(doc, 'S1').total)
    expect(countSheetItems(moved.document, 'S2').total).toBe(0)
    // Source document is untouched.
    expect(doc.devices.every((d) => d.sheetId === undefined)).toBe(true)
    expect(findIncomingReferences(moved.document, 'S1')).toHaveLength(
      findIncomingReferences(doc, 'S1').length,
    )
  })

  it('moves one step and clamps at the edges', () => {
    const doc = clone()
    expect(getDocumentSheets(moveSheet(doc, 'S1', 1).document).map((s) => s.id)).toEqual([
      'S2',
      'S1',
    ])
    expect(getDocumentSheets(moveSheet(doc, 'S1', -1).document).map((s) => s.id)).toEqual([
      'S1',
      'S2',
    ])
    expect(getDocumentSheets(moveSheet(doc, 'S2', 5).document).map((s) => s.id)).toEqual([
      'S1',
      'S2',
    ])
    expect(moveSheet(doc, 'missing', 1).ok).toBe(false)
    expect(reorderSheet(doc, 'S1', 0).ok).toBe(true)
  })
})

describe('broken reference detection', () => {
  it('finds references whose target sheet was removed', () => {
    const doc = clone()
    expect(findBrokenReferences(doc)).toEqual([])
    doc.references = [
      ...(doc.references ?? []),
      { ...doc.references![0], id: 'broken_ref', targetSheetId: 'S404' },
    ]
    const broken = findBrokenReferences(doc)
    expect(broken.map((b) => b.reference.id)).toEqual(['broken_ref'])
    expect(broken[0]?.sourceSheetId).toBeTruthy()
    const counts = countSheetReferences(doc, 'S1')
    expect(counts.outgoing).toBeGreaterThan(0)
    expect(counts.broken).toBeGreaterThanOrEqual(0)
  })
})
