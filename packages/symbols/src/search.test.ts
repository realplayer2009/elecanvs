import { describe, expect, it } from 'vitest'
import { EXTENSION_SYMBOL_PACKS } from './extensionPacks.js'
import { SYMBOL_LIBRARY, listSymbolCategories, searchSymbols } from './index.js'

const ids = (query: string, extra: Parameters<typeof searchSymbols>[1] = {}) =>
  searchSymbols(SYMBOL_LIBRARY, { query, ...extra }).map((h) => h.symbol.id)

const ALL_SYMBOLS = [...SYMBOL_LIBRARY, ...EXTENSION_SYMBOL_PACKS.flatMap((pack) => pack.symbols)]
const allIds = (query: string) => searchSymbols(ALL_SYMBOLS, { query }).map((h) => h.symbol.id)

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

  it('derives full pinyin and pinyin initials for symbols without a pinyin alias', () => {
    // 断路器 / 变频器 already have hand-written pinyin aliases; 急停按钮 /
    // 熔断器 / 蜂鸣器 / 旋钮开关 / 报警电铃 / 复位按钮 do not.
    expect(ids('dlq')[0]).toBe('breaker_qf')
    expect(ids('DLQ')[0]).toBe('breaker_qf')
    expect(ids('bpq')[0]).toBe('inverter')
    expect(ids('bianpinqi')[0]).toBe('inverter')
    expect(ids('wdcgq')[0]).toBe('pt100_sensor')
    expect(ids('jitinganniu')[0]).toBe('estop_button')
    expect(ids('jtan')[0]).toBe('estop_button')
    expect(ids('rongduanqi')[0]).toBe('fuse_fu')
    expect(ids('rdq')[0]).toBe('fuse_fu')
    expect(ids('fmq')[0]).toBe('buzzer')
    expect(allIds('xuanniukaiguan')[0]).toBe('rotary_switch')
    expect(allIds('xnkg')[0]).toBe('rotary_switch')
    expect(allIds('baojingdianling')[0]).toBe('alarm_bell')
    expect(allIds('bjdl')[0]).toBe('alarm_bell')
    expect(allIds('fwan')[0]).toBe('reset_pushbutton')
    expect(ids('zddz')).toContain('can_terminator')
    expect(ids('zddz')).toContain('brake_resistor')
  })

  it('matches multi-token pinyin queries and ignores non-Han characters', () => {
    expect(ids('bian pin qi')[0]).toBe('inverter')
    expect(ids('wd cgq')).toContain('pt100_sensor')
    expect(ids('pt100 wdcgq')[0]).toBe('pt100_sensor')
    expect(ids('duan')).toContain('breaker_qf')
  })

  it('supports polyphonic characters and falls back gracefully', () => {
    // 自动重合 (chong) in the OVP keyword; 称重 (zhong) in the load-cell name.
    expect(allIds('chonghe')).toContain('ovp_protector')
    expect(allIds('chengzhong')).toContain('load_cell')
    expect(ids('zzzzqqqqxxxx')).toEqual([])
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
    expect(categories).toContain('机器人系统')
    const drive = ids('', { category: '机器人系统' })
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
