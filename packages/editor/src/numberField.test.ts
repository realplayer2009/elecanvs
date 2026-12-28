import { describe, expect, it } from 'vitest'
import {
  finalizeNumberDraft,
  formatNumberValue,
  liveNumberDraft,
  stepNumberValue,
} from './numberField.js'

describe('numberField helpers', () => {
  it('parses live drafts with the same clamp/round rules as blur', () => {
    expect(liveNumberDraft('24', { min: 4, max: 48 })).toEqual({ ok: true, value: 24 })
    expect(liveNumberDraft('2', { min: 4, max: 48 })).toEqual({ ok: true, value: 4 })
    expect(liveNumberDraft('40', { min: 0, max: 32 })).toEqual({ ok: true, value: 32 })
    expect(liveNumberDraft('12.7', { integer: true })).toEqual({ ok: true, value: 13 })
    expect(liveNumberDraft('1.')).toEqual({ ok: true, value: 1 })
    expect(liveNumberDraft('1.8')).toEqual({ ok: true, value: 1.8 })
    expect(liveNumberDraft(' 140 ', { min: 20, max: 200 })).toEqual({ ok: true, value: 140 })
    // Incomplete numbers are ignored until the next keystroke or blur.
    expect(liveNumberDraft('')).toEqual({ ok: false })
    expect(liveNumberDraft('   ')).toEqual({ ok: false })
    expect(liveNumberDraft('-')).toEqual({ ok: false })
    expect(liveNumberDraft('1e')).toEqual({ ok: false })
    expect(liveNumberDraft('abc')).toEqual({ ok: false })
  })

  it('live parse can commit null for an emptied optional field', () => {
    expect(liveNumberDraft('', { allowEmpty: true })).toEqual({ ok: true, value: null })
    expect(liveNumberDraft('', {})).toEqual({ ok: false })
  })

  it('finalizes drafts: clamps to min/max and rounds integers', () => {
    expect(finalizeNumberDraft('24', { min: 4, max: 48 })).toEqual({ ok: true, value: 24 })
    expect(finalizeNumberDraft('2', { min: 4, max: 48 })).toEqual({ ok: true, value: 4 })
    expect(finalizeNumberDraft('140', { min: 20, max: 200 })).toEqual({ ok: true, value: 140 })
    expect(finalizeNumberDraft('999', { min: 0, max: 32 })).toEqual({ ok: true, value: 32 })
    expect(finalizeNumberDraft('12.7', { integer: true })).toEqual({ ok: true, value: 13 })
    expect(finalizeNumberDraft('12.7', { integer: false })).toEqual({ ok: true, value: 12.7 })
    expect(finalizeNumberDraft('-5', { min: 0 })).toEqual({ ok: true, value: 0 })
  })

  it('finalizes empty and invalid drafts', () => {
    expect(finalizeNumberDraft('', {})).toEqual({ ok: false })
    expect(finalizeNumberDraft('', { allowEmpty: true })).toEqual({ ok: true, value: null })
    expect(finalizeNumberDraft('abc', {})).toEqual({ ok: false })
    expect(finalizeNumberDraft('Infinity', {})).toEqual({ ok: false })
  })

  it('steps with ArrowUp/ArrowDown without float noise and honours rules', () => {
    expect(stepNumberValue(1.7, 1, 0.1)).toBe(1.8)
    expect(stepNumberValue(1.8, -1, 0.1)).toBe(1.7)
    expect(stepNumberValue(0, 1, 15, { min: 0, max: 359 })).toBe(15)
    expect(stepNumberValue(359, 1, 15, { min: 0, max: 359 })).toBe(359)
    expect(stepNumberValue(0, -1, 15, { min: 0 })).toBe(0)
    expect(stepNumberValue(20, 1, 1.4, { integer: true })).toBe(21)
  })

  it('formats committed values and renders empty fields for null/undefined', () => {
    expect(formatNumberValue(0)).toBe('0')
    expect(formatNumberValue(1.8)).toBe('1.8')
    expect(formatNumberValue(null)).toBe('')
    expect(formatNumberValue(undefined)).toBe('')
  })
})
