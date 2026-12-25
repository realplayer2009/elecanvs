import { describe, expect, it } from 'vitest'
import type { Device } from '@elecanvs/ir'
import {
  DEVICE_LABEL_HIDDEN_META_KEYS,
  PORT_LABELS_HIDDEN_META_KEY,
  deviceSupportsLabelVisibility,
  deviceSupportsPortLabelVisibility,
  getVisibleDeviceLabelKinds,
  isDeviceLabelHidden,
  isDevicePortLabelsHidden,
  withDeviceLabelHidden,
  withDevicePortLabelsHidden,
} from './deviceLabelVisibility.js'

function device(symbolId: string, meta?: Record<string, string | number | boolean>): Device {
  return {
    id: 'd1',
    tag: 'K1',
    name: 'Coil',
    symbolId,
    category: 'test',
    x: 0,
    y: 0,
    width: 40,
    height: 40,
    ports: [],
    meta,
  }
}

describe('device label visibility', () => {
  it('defaults to showing both tag and name labels', () => {
    const d = device('coil')
    expect(deviceSupportsLabelVisibility(d)).toBe(true)
    expect(isDeviceLabelHidden(d, 'tag')).toBe(false)
    expect(isDeviceLabelHidden(d, 'name')).toBe(false)
    expect(getVisibleDeviceLabelKinds(d)).toEqual(['tag', 'name'])
  })

  it('hides tag and name independently without mutating the original device', () => {
    const original = device('coil', { locked: true })
    const noTag = withDeviceLabelHidden(original, 'tag', true)
    expect(noTag).not.toBe(original)
    expect(noTag.meta).toEqual({ locked: true, [DEVICE_LABEL_HIDDEN_META_KEYS.tag]: true })
    expect(original.meta).toEqual({ locked: true })
    expect(isDeviceLabelHidden(noTag, 'tag')).toBe(true)
    expect(isDeviceLabelHidden(noTag, 'name')).toBe(false)
    expect(getVisibleDeviceLabelKinds(noTag)).toEqual(['name'])

    const noLabels = withDeviceLabelHidden(noTag, 'name', true)
    expect(getVisibleDeviceLabelKinds(noLabels)).toEqual([])

    // Showing a label removes the flag, so the saved IR stays clean and defaults apply.
    const shownTag = withDeviceLabelHidden(noLabels, 'tag', false)
    expect(isDeviceLabelHidden(shownTag, 'tag')).toBe(false)
    expect(shownTag.meta).toEqual({
      locked: true,
      [DEVICE_LABEL_HIDDEN_META_KEYS.name]: true,
    })
    expect(getVisibleDeviceLabelKinds(shownTag)).toEqual(['tag'])
  })

  it('offers no label toggles for symbols that draw their own text', () => {
    for (const symbolId of [
      'text_annotation',
      'note_point',
      'group_box',
      'cross_sheet_reference',
      'power_flag_l',
    ]) {
      const d = device(symbolId, { tagLabelHidden: true })
      expect(deviceSupportsLabelVisibility(d)).toBe(false)
      expect(getVisibleDeviceLabelKinds(d)).toEqual([])
    }
  })
})

describe('device pin-name (port label) visibility', () => {
  const port = {
    id: 'A1',
    label: 'A1',
    side: 'left' as const,
    offset: 0.5,
    electricalType: 'generic' as const,
  }

  it('defaults to showing pin names for devices with ports', () => {
    const d = { ...device('coil'), ports: [port] }
    expect(deviceSupportsPortLabelVisibility(d)).toBe(true)
    expect(isDevicePortLabelsHidden(d)).toBe(false)
  })

  it('hides pin names independently from tag/name and without mutating the original device', () => {
    const original = {
      ...device('coil', { locked: true, tagLabelHidden: true }),
      ports: [port],
    }
    const hidden = withDevicePortLabelsHidden(original, true)
    expect(hidden).not.toBe(original)
    expect(hidden.meta).toEqual({
      locked: true,
      tagLabelHidden: true,
      [PORT_LABELS_HIDDEN_META_KEY]: true,
    })
    expect(original.meta).toEqual({ locked: true, tagLabelHidden: true })
    expect(isDevicePortLabelsHidden(hidden)).toBe(true)
    expect(isDeviceLabelHidden(hidden, 'tag')).toBe(true)
    expect(isDeviceLabelHidden(hidden, 'name')).toBe(false)

    const shown = withDevicePortLabelsHidden(hidden, false)
    expect(isDevicePortLabelsHidden(shown)).toBe(false)
    expect(shown.meta).toEqual({ locked: true, tagLabelHidden: true })
  })

  it('offers no pin-name toggle for port-less devices, annotations or power flags', () => {
    const noPorts = device('coil')
    expect(deviceSupportsPortLabelVisibility(noPorts)).toBe(false)
    for (const symbolId of [
      'text_annotation',
      'note_point',
      'group_box',
      'cross_sheet_reference',
      'power_flag_l',
      'power_flag_generic',
    ]) {
      const d = { ...device(symbolId), ports: [port] }
      expect(deviceSupportsPortLabelVisibility(d)).toBe(false)
    }
  })
})
