import { describe, expect, it } from 'vitest'
import { ELECANVS_SCHEMA_VERSION } from '@elecanvs/ir'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import {
  copySelectionToClipboard,
  getCenteredPasteOffset,
  getClipboardPayloadBounds,
  pasteClipboardIntoDocument,
} from './clipboardOps'
import type { ClipboardPayload } from './clipboardOps'

function device(id: string, overrides: Partial<Device> = {}): Device {
  return {
    id,
    tag: id.toUpperCase(),
    symbolId: 'generic_component',
    name: id,
    category: 'test',
    x: 100,
    y: 100,
    width: 80,
    height: 40,
    ports: [],
    ...overrides,
  }
}

function doc(partial: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: 'doc-test',
    title: 'clipboard test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices: [],
    wires: [],
    nets: [],
    harnesses: [],
    ...partial,
  }
}

describe('clipboard payload bounds', () => {
  it('unions device bodies with rotation, group frames, references, buses and wire vertices', () => {
    const payload: ClipboardPayload = {
      devices: [
        // 80x40 rotated 90 degrees around (140, 120) -> 40x80 visual box at (120, 80)
        device('rotated', { x: 100, y: 100, rotation: 90 }),
      ],
      groups: [{ id: 'g1', label: '区域', x: 40, y: 60, width: 20, height: 10 }],
      references: [
        {
          id: 'r1',
          targetSheetId: 'sheet-2',
          signal: 'A411',
          x: 200,
          y: 150,
          width: 30,
          height: 20,
        },
      ],
      powerBuses: [
        {
          id: 'b1',
          tag: '24V',
          name: '24V',
          conductors: ['24V'],
          signalType: 'power_24v',
          x: 10,
          y: 20,
          width: 50,
          height: 8,
        },
      ],
      wires: [
        {
          id: 'w1',
          label: 'w1',
          source: { deviceId: 'rotated', portId: 'L' },
          target: { deviceId: 'rotated', portId: 'R' },
          signalType: 'dc_control',
          vertices: [{ x: 300, y: 260 }],
        },
      ],
    }
    expect(getClipboardPayloadBounds(payload)).toEqual({
      x: 10,
      y: 20,
      width: 290,
      height: 240,
    })
  })

  it('returns null when the payload has no geometry', () => {
    expect(
      getClipboardPayloadBounds({
        devices: [],
        wires: [],
        groups: [],
        references: [],
        powerBuses: [],
      }),
    ).toBeNull()
  })
})

describe('centred paste offset', () => {
  it('returns a whole-pixel offset that puts the selection centre on the target', () => {
    const payload: ClipboardPayload = {
      devices: [
        device('a', { x: 100, y: 100, width: 80, height: 40 }),
        device('b', { x: 220, y: 160, width: 60, height: 30 }),
      ],
      wires: [],
      groups: [],
      references: [],
      powerBuses: [],
    }
    // Union box: x 100..280 (centre 190), y 100..190 (centre 145)
    expect(getCenteredPasteOffset(payload, { x: 500, y: 400 })).toEqual({
      offsetX: 310,
      offsetY: 255,
    })
    expect(getCenteredPasteOffset(payload, { x: 500.4, y: 399.6 })).toEqual({
      offsetX: 310,
      offsetY: 255,
    })
  })

  it('pastes the copied selection centred under the cursor without touching the original', () => {
    const source = doc({
      devices: [
        device('a', { x: 100, y: 100, width: 80, height: 40 }),
        device('b', { x: 240, y: 100, width: 80, height: 40 }),
      ],
      wires: [
        {
          id: 'w1',
          label: 'w1',
          source: { deviceId: 'a', portId: 'R' },
          target: { deviceId: 'b', portId: 'L' },
          signalType: 'dc_control',
        },
      ],
    })
    const payload = copySelectionToClipboard(source, ['a', 'b'])
    expect(payload).not.toBeNull()
    const target = { x: 640, y: 480 }
    const offset = getCenteredPasteOffset(payload!, target)
    expect(offset).not.toBeNull()
    const result = pasteClipboardIntoDocument(source, payload!, {
      sheetId: 'sheet-1',
      ...offset!,
    })
    const pasted = result.document.devices.filter((d) => d.id.includes('_copy'))
    expect(pasted).toHaveLength(2)
    const minX = Math.min(...pasted.map((d) => d.x))
    const maxX = Math.max(...pasted.map((d) => d.x + d.width))
    const minY = Math.min(...pasted.map((d) => d.y))
    const maxY = Math.max(...pasted.map((d) => d.y + d.height))
    expect((minX + maxX) / 2).toBe(target.x)
    expect((minY + maxY) / 2).toBe(target.y)
    // Original geometry is untouched.
    expect(source.devices.map((d) => [d.x, d.y])).toEqual([
      [100, 100],
      [240, 100],
    ])
    expect(result.document.devices.find((d) => d.id === 'a')).toMatchObject({ x: 100, y: 100 })
  })
})
