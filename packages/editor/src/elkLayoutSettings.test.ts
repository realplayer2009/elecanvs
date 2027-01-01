import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ELK_LAYOUT_SETTINGS,
  ELK_LAYOUT_PRESETS,
  getElkLayoutPreset,
  normalizeElkLayoutSettings,
} from './elkLayoutSettings'

describe('normalizeElkLayoutSettings', () => {
  it('uses the balanced defaults when settings are absent', () => {
    expect(normalizeElkLayoutSettings()).toEqual(DEFAULT_ELK_LAYOUT_SETTINGS)
  })

  it('keeps balanced aligned with the legacy auto-layout defaults', () => {
    expect(DEFAULT_ELK_LAYOUT_SETTINGS).toMatchObject({
      direction: 'auto',
      nodeSpacing: 76,
      layerSpacing: 100,
      edgeNodeSpacing: 60,
      edgeEdgeSpacing: 44,
      aspectRatio: 1.6,
      thoroughness: 20,
    })
  })

  it('applies a named preset before custom overrides', () => {
    expect(normalizeElkLayoutSettings({ preset: 'compact', nodeSpacing: 88 })).toEqual({
      ...ELK_LAYOUT_PRESETS.compact,
      nodeSpacing: 88,
    })
  })

  it('clamps persisted values and preserves explicit false booleans', () => {
    const settings = normalizeElkLayoutSettings({
      preset: 'custom',
      direction: 'vertical',
      nodeSpacing: 999,
      layerSpacing: -1,
      aspectRatio: 0,
      thoroughness: 80,
      searchPasses: 9,
      autoPick: false,
      tidyWires: true,
    })
    expect(settings).toMatchObject({
      preset: 'custom',
      direction: 'vertical',
      nodeSpacing: 160,
      layerSpacing: 40,
      aspectRatio: 0.4,
      thoroughness: 50,
      searchPasses: 3,
      autoPick: false,
      tidyWires: true,
    })
  })

  it('returns a defensive preset copy', () => {
    const preset = getElkLayoutPreset('clear')
    preset.nodeSpacing = 1
    expect(ELK_LAYOUT_PRESETS.clear.nodeSpacing).not.toBe(1)
  })
})
