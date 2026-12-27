import { describe, expect, it } from 'vitest'
import { pinyinReadings } from './pinyin.js'

describe('pinyinReadings', () => {
  it('converts Han characters to compact syllables and initials', () => {
    expect(pinyinReadings('断路器')).toEqual([{ compact: 'duanluqi', initials: 'dlq' }])
    expect(pinyinReadings('继电器/分合闸线圈')).toEqual([
      { compact: 'jidianqifenhezhaxianquan', initials: 'jdqfhzxq' },
    ])
  })

  it('ignores non-Han characters and returns no readings for pure ASCII', () => {
    expect(pinyinReadings('断路器 (QF)')).toEqual([{ compact: 'duanluqi', initials: 'dlq' }])
    expect(pinyinReadings('CAN 120Ω 终端电阻')).toEqual([
      { compact: 'zhongduandianzu', initials: 'zddz' },
    ])
    expect(pinyinReadings('CAN 120Ω')).toEqual([])
    expect(pinyinReadings('')).toEqual([])
  })

  it('uses domain readings for polyphonic characters', () => {
    expect(pinyinReadings('接地')).toEqual([{ compact: 'jiedi', initials: 'jd' }])
    expect(pinyinReadings('伺服')).toEqual([{ compact: 'sifu', initials: 'sf' }])
    expect(pinyinReadings('绝缘栅')).toEqual([{ compact: 'jueyuanshan', initials: 'jys' }])
    expect(pinyinReadings('功率')).toEqual([{ compact: 'gonglv', initials: 'gl' }])
    expect(pinyinReadings('滤波器')).toEqual([{ compact: 'lvboqi', initials: 'lbq' }])
    // 重 has two readings: 称重 (zhong) and 自动重合 (chong).
    expect(pinyinReadings('重')).toEqual([
      { compact: 'zhong', initials: 'z' },
      { compact: 'chong', initials: 'c' },
    ])
  })

  it('skips characters outside the table', () => {
    expect(pinyinReadings('𠀀')).toEqual([])
    expect(pinyinReadings('温度𠀀')).toEqual([{ compact: 'wendu', initials: 'wd' }])
  })

  it('memoizes repeated conversions', () => {
    const first = pinyinReadings('接触器')
    expect(pinyinReadings('接触器')).toBe(first)
    expect(first).toEqual([{ compact: 'jiechuqi', initials: 'jcq' }])
  })
})
