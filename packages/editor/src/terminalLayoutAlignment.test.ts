import { describe, expect, it } from 'vitest'
import { getSymbol } from '@elecanvs/symbols'
import {
  computeTerminalStripLayout,
  normalizeTerminalStripSpec,
  TERMINAL_STRIP_UNIT_PITCH,
} from '@elecanvs/terminal-plugin'

describe('terminal layout alignment', () => {
  it.each(['tw_relay_contact', 'tw_fan_remote'])(
    'matches the %s height as the unit pitch in both terminal strip orientations',
    (symbolId) => {
      const symbol = getSymbol(symbolId)
      expect(symbol).toBeDefined()
      expect(symbol!.height).toBe(TERMINAL_STRIP_UNIT_PITCH)

      const vertical = computeTerminalStripLayout(
        normalizeTerminalStripSpec({ orientation: 'vertical', unitCount: 2 }),
      )
      const horizontal = computeTerminalStripLayout(
        normalizeTerminalStripSpec({ orientation: 'horizontal', unitCount: 2 }),
      )

      const verticalPitch =
        (vertical.ports.find((port) => port.id === '2L')!.offset -
          vertical.ports.find((port) => port.id === '1L')!.offset) *
        vertical.height
      const horizontalPitch =
        (horizontal.ports.find((port) => port.id === '2L')!.offset -
          horizontal.ports.find((port) => port.id === '1L')!.offset) *
        horizontal.width

      expect(vertical.width).toBe(128)
      expect(horizontal.height).toBe(112)
      expect(verticalPitch).toBeCloseTo(symbol!.height, 1)
      expect(horizontalPitch).toBeCloseTo(symbol!.height, 1)
    },
  )
})
