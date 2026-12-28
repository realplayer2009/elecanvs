import { describe, expect, it, vi } from 'vitest'
import { installFastCellViewOptions } from './x6ViewOptions.js'

describe('installFastCellViewOptions', () => {
  it('ignores values that are not X6 CellView classes', () => {
    expect(() => installFastCellViewOptions(undefined)).not.toThrow()
    expect(() => installFastCellViewOptions({})).not.toThrow()
  })

  it('clones the defaults shallowly and assigns graph by reference on the hot path', () => {
    const defaults = {
      isSvgElement: true,
      bootstrap: ['render'],
      actions: { attrs: ['update', 'change'], translate: ['translate'] },
      events: { click: 'onClick' },
      documentEvents: { mousedown: 'onDown' },
      priority: 1,
    }
    const getDefaults = vi.fn(() => defaults)
    const getOptions = vi.fn((options: Record<string, unknown>) => ({ ...options }))
    const cellView = { getDefaults, getOptions }
    installFastCellViewOptions(cellView)

    const graph = { id: 'graph' }
    const first = cellView.getOptions({ graph }) as Record<string, unknown>
    expect(first.graph).toBe(graph)
    expect(first.isSvgElement).toBe(true)
    expect(first.priority).toBe(1)
    expect(first.bootstrap).toEqual(['render'])
    expect(first.actions).toEqual({ attrs: ['update', 'change'], translate: ['translate'] })

    // Nested containers are per-view copies: mutating one view's options must
    // not leak into the shared defaults or into the next view.
    ;(first.bootstrap as string[]).push('source')
    ;((first.actions as Record<string, string[]>).attrs ?? []).push('extra')
    ;(first.events as Record<string, string>).click = 'other'
    expect(defaults.bootstrap).toEqual(['render'])
    expect(defaults.actions.attrs).toEqual(['update', 'change'])
    expect(defaults.events.click).toBe('onClick')

    const second = cellView.getOptions({ graph: { id: 'g2' } }) as Record<string, unknown>
    expect(second.bootstrap).toEqual(['render'])
    expect(second.actions).toEqual({ attrs: ['update', 'change'], translate: ['translate'] })
    expect((second.events as Record<string, string>).click).toBe('onClick')
    expect(getOptions).not.toHaveBeenCalled()
    expect(getDefaults).toHaveBeenCalledTimes(2)
  })

  it('falls back to X6 getOptions for any other call shape', () => {
    const getOptions = vi.fn((options: Record<string, unknown>) => ({ fallback: true, ...options }))
    const cellView = {
      getDefaults: () => ({ bootstrap: [] as string[] }),
      getOptions,
    }
    installFastCellViewOptions(cellView)

    const withBootstrap = { graph: {}, bootstrap: ['render'] }
    expect(cellView.getOptions(withBootstrap)).toEqual({ fallback: true, ...withBootstrap })
    expect(cellView.getOptions({})).toEqual({ fallback: true })
    expect(getOptions).toHaveBeenCalledTimes(2)
  })
})
