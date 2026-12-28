import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '@elecanvs/ir'
import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
} from '@elecanvs/ir'
import { createTerminalStrip } from '@elecanvs/terminal-plugin'
import { createRelayStrip } from './relayStrip'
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

  it('keeps locked tags stable while names and parameters remain editable', () => {
    const base = cloneDoc()
    const original = base.devices[0]
    const doc = {
      ...base,
      devices: base.devices.map((device) =>
        device.id === original.id
          ? { ...device, meta: { ...(device.meta ?? {}), tagLocked: true } }
          : device,
      ),
    }

    const renamed = applyEditorDocumentCommand(doc, {
      type: 'patch-device',
      id: original.id,
      patch: { tag: 'IGNORED', name: '新名称', spec: 'DC48V', meta: { note: 'x' } },
    })
    expect(renamed.devices[0]).toMatchObject({
      tag: original.tag,
      name: '新名称',
      spec: 'DC48V',
      meta: { tagLocked: true, note: 'x' },
    })

    const updated = applyEditorDocumentCommand(renamed, {
      type: 'update-device',
      device: { ...renamed.devices[0], tag: 'IGNORED_AGAIN', name: '第二名称' },
    })
    expect(updated.devices[0].tag).toBe(original.tag)
    expect(updated.devices[0].name).toBe('第二名称')
    expect(updated.devices[0].meta?.tagLocked).toBe(true)

    const unlocked = applyEditorDocumentCommand(updated, {
      type: 'patch-device-meta',
      id: original.id,
      meta: { tagLocked: false },
    })
    const changed = applyEditorDocumentCommand(unlocked, {
      type: 'patch-device',
      id: original.id,
      patch: { tag: 'NEW_TAG' },
    })
    expect(changed.devices[0].tag).toBe('NEW_TAG')
    expect(changed.devices[0].name).toBe('第二名称')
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

  it('patches document fields and merges metadata without losing existing keys', () => {
    const doc = cloneDoc({
      metadata: { ...SAMPLE_CABINET_WIRING.metadata, project: 'old', revision: 'v1' },
    })
    const next = applyEditorDocumentCommand(doc, {
      type: 'patch-document',
      patch: { title: '新图纸', metadata: { project: 'new' } },
    })

    expect(next.title).toBe('新图纸')
    expect(next.metadata.project).toBe('new')
    expect(next.metadata.revision).toBe('v1')
    expect(next.metadata.updatedAt).not.toBe(doc.metadata.updatedAt)
    expect(doc.metadata.project).toBe('old')
  })

  it('applies a sheet patch and clears optional sheet fields', () => {
    const doc = cloneDoc({
      sheets: [
        { id: 'S1', name: '主图', folioNumber: '01', paperSize: 'A3', standard: 'IEC 60617' },
      ],
    })
    const renamed = applyEditorDocumentCommand(doc, {
      type: 'patch-sheet',
      id: 'S1',
      patch: { name: '新主图' },
    })
    expect(renamed.sheets?.[0].name).toBe('新主图')
    expect(renamed.sheets?.[0].paperSize).toBe('A3')

    const cleared = applyEditorDocumentCommand(doc, {
      type: 'patch-sheet',
      id: 'S1',
      patch: {},
      clear: ['paperSize', 'standard'],
    })
    expect(cleared.sheets?.[0].paperSize).toBeUndefined()
    expect(cleared.sheets?.[0].standard).toBeUndefined()
    expect(applyEditorDocumentCommand(doc, { type: 'patch-sheet', id: 'missing', patch: {} })).toBe(
      doc,
    )
  })

  it('patches wire style fields and removes keys set to undefined', () => {
    const doc = cloneDoc()
    const wire = doc.wires[0]
    const styled = applyEditorDocumentCommand(doc, {
      type: 'patch-wire',
      id: wire.id,
      patch: { arrowStart: true, color: '#dc2626' },
    })
    expect(styled.wires[0].arrowStart).toBe(true)
    expect(styled.wires[0].color).toBe('#dc2626')
    expect(doc.wires[0].arrowStart).toBeUndefined()

    const cleared = applyEditorDocumentCommand(styled, {
      type: 'patch-wire',
      id: wire.id,
      patch: { color: undefined },
    })
    expect(cleared.wires[0].color).toBeUndefined()
    expect(applyEditorDocumentCommand(doc, { type: 'patch-wire', id: 'missing', patch: {} })).toBe(
      doc,
    )
  })

  it('patches device meta and removes undefined keys', () => {
    const doc = cloneDoc()
    const device = doc.devices[0]
    const next = applyEditorDocumentCommand(doc, {
      type: 'patch-device-meta',
      id: device.id,
      meta: { tagLabelHidden: true, note: 'x' },
    })
    expect(next.devices[0].meta?.tagLabelHidden).toBe(true)
    expect(next.devices[0].meta?.note).toBe('x')

    const cleared = applyEditorDocumentCommand(next, {
      type: 'patch-device-meta',
      id: device.id,
      meta: { note: undefined },
    })
    expect(cleared.devices[0].meta?.note).toBeUndefined()
    expect(cleared.devices[0].meta?.tagLabelHidden).toBe(true)
    expect(
      applyEditorDocumentCommand(doc, { type: 'patch-device-meta', id: 'missing', meta: {} }),
    ).toBe(doc)
  })

  it('routes terminal strip commands through the terminal engine', () => {
    const base = cloneDoc()
    const created = createTerminalStrip(base, { tag: 'X9', unitCount: 4 })
    const doc = created.document
    const strip = created.stripDevice
    const configured = applyEditorDocumentCommand(doc, {
      type: 'terminal-configure',
      tag: strip.tag,
      patch: { fontSize: 18 },
    })
    expect(configured).not.toBe(doc)
    const spec = configured.devices.find((device) => device.id === strip.id)
    expect(spec?.meta?.term_fontSize).toBe(18)
    // unknown tag is a no-op rather than throwing
    expect(
      applyEditorDocumentCommand(doc, { type: 'terminal-configure', tag: 'NOPE', patch: {} }),
    ).toBe(doc)

    const appended = applyEditorDocumentCommand(doc, {
      type: 'terminal-append',
      tag: strip.tag,
      count: 1,
    })
    expect(
      appended.devices.find((device) => device.id === strip.id)?.ports.length ?? 0,
    ).toBeGreaterThan(strip.ports.length)
  })

  it('routes relay strip configure commands through the relay engine', () => {
    const doc = cloneDoc()
    const relay = doc.devices.find((device) => device.symbolId === 'relay_strip')
    if (!relay) return
    const next = applyEditorDocumentCommand(doc, {
      type: 'relay-configure',
      deviceId: relay.id,
      patch: { unitPitch: 80 },
    })
    expect(next).not.toBe(doc)
    expect(
      applyEditorDocumentCommand(doc, { type: 'relay-configure', deviceId: 'missing', patch: {} }),
    ).toBe(doc)
  })

  it('routes relay strip configure commands through the relay engine', () => {
    const base = cloneDoc()
    const created = createRelayStrip(base, { tag: 'KA9', unitCount: 2 })
    const doc = created.document
    const next = applyEditorDocumentCommand(doc, {
      type: 'relay-configure',
      deviceId: created.relayDevice.id,
      patch: { unitPitch: 80 },
    })
    expect(next).not.toBe(doc)
    expect(
      applyEditorDocumentCommand(doc, { type: 'relay-configure', deviceId: 'missing', patch: {} }),
    ).toBe(doc)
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
