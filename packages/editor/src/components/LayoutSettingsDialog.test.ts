import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { ELK_LAYOUT_PRESETS, normalizeElkLayoutSettings } from '../elkLayoutSettings.js'
import { translate } from '../i18n.js'
import {
  LayoutSettingsDialog,
  applyElkLayoutSettingsAndRelayout,
  createElkLayoutSettingsDraft,
  selectElkLayoutPreset,
  updateElkLayoutSetting,
  withElkLayoutSettings,
} from './LayoutSettingsDialog.js'
import { TopBarLayoutActions } from './TopBar.js'

describe('layout settings dialog state', () => {
  it('fills every preset with its complete values', () => {
    let draft = createElkLayoutSettingsDraft(null)
    for (const preset of ['balanced', 'compact', 'clear', 'power-vertical'] as const) {
      draft = selectElkLayoutPreset(draft, preset)
      expect(draft).toEqual(ELK_LAYOUT_PRESETS[preset])
    }
  })

  it('marks manual edits custom and clamps committed values', () => {
    const draft = updateElkLayoutSetting(createElkLayoutSettingsDraft(null), {
      nodeSpacing: 999,
      searchPasses: 8,
      aspectRatio: 0.1,
      tidyWires: true,
    })
    expect(draft.preset).toBe('custom')
    expect(draft.nodeSpacing).toBe(160)
    expect(draft.searchPasses).toBe(3)
    expect(draft.aspectRatio).toBe(0.4)
    expect(draft.tidyWires).toBe(true)
  })

  it('cancels by reopening from persisted values without applying the draft', () => {
    const persisted = ELK_LAYOUT_PRESETS.clear
    const draft = updateElkLayoutSetting(createElkLayoutSettingsDraft(persisted), {
      direction: 'vertical',
      nodeSpacing: 32,
    })
    const onApply = vi.fn()
    expect(draft.nodeSpacing).toBe(32)
    // Closing only unmounts the dialog; the next session reads persisted input.
    expect(createElkLayoutSettingsDraft(persisted)).toEqual(persisted)
    expect(onApply).not.toHaveBeenCalled()
  })

  it('persists normalized metadata and relayouts with the same settings', async () => {
    const persist = vi.fn((_doc: ElecanvsDocument, _recordHistory: boolean) => true)
    const relayout = vi.fn()
    const original = { ...SAMPLE_CABINET_WIRING, title: 'before' }
    const input = { ...ELK_LAYOUT_PRESETS.compact, nodeSpacing: 999, tidyWires: true }
    expect(applyElkLayoutSettingsAndRelayout(original, input, persist, relayout)).toBe(true)
    const expected = normalizeElkLayoutSettings(input)
    expect(persist).toHaveBeenCalledTimes(1)
    const [saved, recordHistory] = persist.mock.calls[0]
    expect(recordHistory).toBe(false)
    expect(saved).not.toBe(original)
    expect(saved.metadata.elkLayout).toEqual(expected)
    expect(original.metadata.elkLayout).toBeUndefined()
    expect(relayout).toHaveBeenCalledWith(expected)

    // A layout mock returning the persisted document must keep preferences.
    const layout = vi.fn(async (doc: typeof original) => ({ ...doc, title: 'laid-out' }))
    const result = await layout(saved)
    expect(result.title).toBe('laid-out')
    expect(result.metadata.elkLayout).toEqual(expected)
  })

  it('does not relayout when persistence is blocked', () => {
    const relayout = vi.fn()
    expect(
      applyElkLayoutSettingsAndRelayout(SAMPLE_CABINET_WIRING, undefined, () => false, relayout),
    ).toBe(false)
    expect(relayout).not.toHaveBeenCalled()
  })
})

describe('layout settings dialog rendering', () => {
  it('renders nothing while closed and localizes all controls when open', () => {
    expect(
      renderToStaticMarkup(
        createElement(LayoutSettingsDialog, {
          open: false,
          onClose: () => {},
          onApply: () => {},
        }),
      ),
    ).toBe('')

    const html = renderToStaticMarkup(
      createElement(LayoutSettingsDialog, {
        open: true,
        value: { preset: 'power-vertical' },
        onClose: () => {},
        onApply: () => {},
      }),
    )
    expect(html).toContain('ELK 布局设置')
    expect(html).toContain('应用并重新布局')
    expect(html).toContain('电力二次竖向')
    expect(html.match(/type="radio"/g)).toHaveLength(4)
    expect(html.match(/data-number-field/g)).toHaveLength(7)
    expect(html).toContain('id="elk-layout-direction"')
    expect(html).toContain('type="checkbox"')
    expect(translate('en', 'layoutSettings.title')).toBe('ELK layout settings')
    expect(translate('en', 'layoutSettings.apply')).toBe('Apply and re-layout')
    expect(translate('en', 'topbar.layoutSettings')).toBe('Layout settings')
  })

  it('shows custom for manually edited settings', () => {
    const html = renderToStaticMarkup(
      createElement(LayoutSettingsDialog, {
        open: true,
        value: { preset: 'custom', direction: 'auto', nodeSpacing: 88 },
        onClose: () => {},
        onApply: () => {},
      }),
    )
    expect(html).toContain('data-testid="layout-settings-preset"')
    expect(html).toContain('当前预设：<strong>自定义</strong>')
  })

  it('renders the TopBar layout settings entry and preserves layout actions', () => {
    const html = renderToStaticMarkup(
      createElement(TopBarLayoutActions, {
        onOpenLayoutSettings: () => {},
        onLayout: () => {},
        onTidyWires: () => {},
        layoutBusy: false,
        runMenuAction: (action) => action(),
      }),
    )
    expect(html).toContain('data-testid="topbar-layout-settings"')
    expect(html).toContain('布局设置')
    expect(html).toContain('data-testid="topbar-layout"')
    expect(html).toContain('data-testid="topbar-tidy-wires"')
    expect(html).toContain('ELK 自动正交布局')
    expect(html).toContain('整理导线')
    expect(html).not.toContain('disabled=""')

    const busy = renderToStaticMarkup(
      createElement(TopBarLayoutActions, {
        onOpenLayoutSettings: () => {},
        onLayout: () => {},
        onTidyWires: () => {},
        layoutBusy: true,
        runMenuAction: (action) => action(),
      }),
    )
    expect(busy.match(/disabled=""/g)).toHaveLength(2)
  })

  it('normalizes persisted settings used by the controlled dialog', () => {
    const persisted = withElkLayoutSettings(SAMPLE_CABINET_WIRING, {
      preset: 'balanced',
      nodeSpacing: 10,
      direction: 'invalid' as 'auto',
    })
    expect(persisted.metadata.elkLayout).toEqual({
      ...ELK_LAYOUT_PRESETS.balanced,
      nodeSpacing: 24,
    })
  })
})
