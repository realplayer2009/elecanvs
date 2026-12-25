import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '@elecanvs/ir'
import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
} from '@elecanvs/ir'
import { applyEditorDocumentCommand } from './editorCommands'

function cloneDoc(overrides: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return { ...structuredClone(SAMPLE_CABINET_WIRING), ...overrides }
}

describe('editor document commands', () => {
  it('adds a device without mutating the input document', () => {
    const doc = cloneDoc()
    const device = { ...doc.devices[0], id: 'new-device', tag: 'NEW1' } as Device
    const next = applyEditorDocumentCommand(doc, { type: 'add-device', device })

    expect(next).not.toBe(doc)
    expect(next.devices).toHaveLength(doc.devices.length + 1)
    expect(next.devices.at(-1)).toBe(device)
    expect(doc.devices).toHaveLength(doc.devices.length)
    expect(doc.devices.some((item) => item.id === 'new-device')).toBe(false)
  })

  it('adds groups, references and power buses even when the arrays are missing', () => {
    const doc = cloneDoc({ groups: undefined, references: undefined, powerBuses: undefined })
    const group = { id: 'grp-new', label: 'G' } as GroupBox
    const reference = { id: 'ref-new', signal: 'A1' } as CrossSheetReference
    const bus = { id: 'bus-new', tag: 'WB1' } as PowerBus

    const withGroup = applyEditorDocumentCommand(doc, { type: 'add-group', group })
    expect(withGroup.groups).toEqual([group])
    expect(doc.groups).toBeUndefined()

    const withReference = applyEditorDocumentCommand(doc, { type: 'add-reference', reference })
    expect(withReference.references).toEqual([reference])

    const withBus = applyEditorDocumentCommand(doc, { type: 'add-power-bus', bus })
    expect(withBus.powerBuses).toEqual([bus])
  })

  it('updates a device in place by id and ignores unknown ids', () => {
    const doc = cloneDoc()
    const original = doc.devices[0]
    const updated = { ...original, name: 'Renamed' } as Device
    const next = applyEditorDocumentCommand(doc, { type: 'update-device', device: updated })

    expect(next.devices[0]).toBe(updated)
    expect(next.devices).toHaveLength(doc.devices.length)
    expect(doc.devices[0]).toBe(original)

    const missing = { ...updated, id: 'missing-device' } as Device
    expect(applyEditorDocumentCommand(doc, { type: 'update-device', device: missing })).toBe(doc)
  })

  it('deletes a device together with its attached wires only', () => {
    const doc = cloneDoc()
    const target = doc.devices[0]
    const attached = doc.wires.filter(
      (wire) => wire.source.deviceId === target.id || wire.target.deviceId === target.id,
    )
    const untouched = doc.wires.filter(
      (wire) => wire.source.deviceId !== target.id && wire.target.deviceId !== target.id,
    )
    expect(attached.length).toBeGreaterThan(0)
    expect(untouched.length).toBeGreaterThan(0)

    const next = applyEditorDocumentCommand(doc, { type: 'delete-entity', id: target.id })
    expect(next.devices.some((device) => device.id === target.id)).toBe(false)
    expect(next.wires.map((wire) => wire.id)).toEqual(untouched.map((wire) => wire.id))
    expect(doc.devices.some((device) => device.id === target.id)).toBe(true)
  })

  it('deletes a wire, group, reference or power bus by id', () => {
    const doc = cloneDoc()
    const wire = doc.wires[0]
    const withoutWire = applyEditorDocumentCommand(doc, { type: 'delete-entity', id: wire.id })
    expect(withoutWire.wires).toHaveLength(doc.wires.length - 1)
    expect(withoutWire.devices).toHaveLength(doc.devices.length)

    const group = { id: 'grp-1', label: 'G' } as GroupBox
    const reference = { id: 'ref-1', signal: 'A1' } as CrossSheetReference
    const bus = { id: 'bus-1', tag: 'WB1' } as PowerBus
    const withExtras = { ...doc, groups: [group], references: [reference], powerBuses: [bus] }
    for (const id of [group.id, reference.id, bus.id]) {
      const next = applyEditorDocumentCommand(withExtras, { type: 'delete-entity', id })
      expect(next.groups).toEqual(id === group.id ? [] : [group])
      expect(next.references).toEqual(id === reference.id ? [] : [reference])
      expect(next.powerBuses).toEqual(id === bus.id ? [] : [bus])
      expect(next.devices).toHaveLength(doc.devices.length)
      expect(next.wires).toHaveLength(doc.wires.length)
    }
  })
})
