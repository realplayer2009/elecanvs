import { describe, expect, it } from 'vitest'
import { SYMBOL_LIBRARY, listSymbolCategories, searchSymbols } from './index.js'

const ids = (query: string, extra: Parameters<typeof searchSymbols>[1] = {}) =>
  searchSymbols(SYMBOL_LIBRARY, { query, ...extra }).map((h) => h.symbol.id)

describe('searchSymbols', () => {
  it('returns the whole library for an empty query', () => {
    expect(searchSymbols(SYMBOL_LIBRARY)).toHaveLength(SYMBOL_LIBRARY.length)
  })

  it('finds symbols by Chinese name and abbreviation', () => {
    expect(ids('断路器')[0]).toBe('breaker_qf')
    expect(ids('急停')[0]).toBe('estop_button')
    expect(ids('KM').length).toBeGreaterThan(0)
    expect(ids('热继电器')[0]).toBe('thermal_relay')
    expect(ids('CAN 终端电阻')[0]).toBe('can_terminator')
  })

  it('finds symbols by English name, alias and pinyin', () => {
    expect(ids('circuit breaker')[0]).toBe('breaker_qf')
    expect(ids('emergency stop')[0]).toBe('estop_button')
    expect(ids('duanluqi')[0]).toBe('breaker_qf')
    expect(ids('VFD')[0]).toBe('inverter')
    expect(ids('PT100')[0]).toBe('pt100_sensor')
    expect(ids('encoder')[0]).toBe('encoder_enc')
  })

  it('searches inside bilingual descriptions', () => {
    expect(ids('bimetal')).toContain('thermal_relay')
    expect(ids('二次严禁开路')).toContain('ct_secondary')
    expect(ids('buzzer').length).toBeGreaterThanOrEqual(2)
  })

  it('supports multi-token AND queries and ranks exact names first', () => {
    const hits = searchSymbols(SYMBOL_LIBRARY, { query: 'can terminator' })
    expect(hits[0]?.symbol.id).toBe('can_terminator')
    expect(
      hits.every(
        (h) => h.symbol.id === 'can_terminator' || /can|terminat/i.test(JSON.stringify(h.symbol)),
      ),
    ).toBe(true)
    expect(ids('can terminator')).not.toContain('breaker_qf')
  })

  it('filters by domain, category, standard and id whitelist', () => {
    const robotics = ids('', { domain: 'robotics-harness' })
    expect(robotics).toContain('servo_driver')
    expect(robotics).not.toContain('breaker_qf')
    const categories = listSymbolCategories(SYMBOL_LIBRARY)
    expect(categories).toContain('机器人控制与驱动')
    const drive = ids('', { category: '机器人控制与驱动' })
    expect(drive).toContain('servo_driver')
    expect(drive).not.toContain('buzzer')
    const customStd = ids('', { standard: 'CUSTOM' })
    expect(customStd).toContain('servo_driver')
    expect(customStd).not.toContain('breaker_qf')
    expect(ids('', { onlyIds: ['coil', 'buzzer'] }).sort()).toEqual(['buzzer', 'coil'])
  })

  it('respects the limit and returns no hits for gibberish', () => {
    expect(searchSymbols(SYMBOL_LIBRARY, { query: 'a', limit: 3 })).toHaveLength(3)
    expect(searchSymbols(SYMBOL_LIBRARY, { query: 'zzzzqqqqxxxx' })).toEqual([])
  })
})
