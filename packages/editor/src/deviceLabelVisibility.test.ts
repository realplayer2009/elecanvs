import { describe, expect, it } from 'vitest'
import type { Device } from '@elecanvs/ir'
import {
  DEVICE_LABEL_HIDDEN_META_KEYS,
  deviceSupportsLabelVisibility,
  getVisibleDeviceLabelKinds,
  isDeviceLabelHidden,
  withDeviceLabelHidden,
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
