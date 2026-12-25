import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import type { Device } from '@elecanvs/ir'
import {
  NOTE_POINT_DEFAULT_COLOR,
  NOTE_POINT_DEFAULT_FONT_SIZE,
  NOTE_POINT_DEFAULT_WIDTH,
  NOTE_POINT_MAX_FONT_SIZE,
  NOTE_POINT_MIN_FONT_SIZE,
  NOTE_POINT_MIN_WIDTH,
  NOTE_POINT_SYMBOL_ID,
  buildNotePointSvgDataUrl,
  getNotePointLayout,
  getNotePointStyle,
  isNotePointDevice,
  measureNoteCharWidth,
  normalizeNotePointDotStyle,
  renderNotePointSvg,
  resizeNotePointDevice,
  wrapNoteText,
} from './notePoint'

function noteDevice(overrides: Partial<Device> = {}): Device {
  const base = SAMPLE_10KV_SECONDARY.devices[0]
  return {
    ...base,
    id: 'note_1',
    tag: 'NOTE1',
    symbolId: NOTE_POINT_SYMBOL_ID,
    name: '说明文字',
    category: '文字标注',
    location: '图纸标注',
    spec: '',
    x: 100,
    y: 100,
    width: NOTE_POINT_DEFAULT_WIDTH,
    height: 28,
    ports: [],
    itemKind: 'annotation',
    meta: {},
    ...overrides,
  }
}

describe('notePoint', () => {
  it('recognises note points and normalises style defaults', () => {
    const device = noteDevice()
    expect(isNotePointDevice(device)).toBe(true)
    expect(isNotePointDevice({ ...device, symbolId: 'coil' })).toBe(false)
    expect(isNotePointDevice(null)).toBe(false)
    expect(getNotePointStyle(device)).toEqual({
      text: '说明文字',
      dotStyle: 'hollow',
      fontSize: NOTE_POINT_DEFAULT_FONT_SIZE,
      color: NOTE_POINT_DEFAULT_COLOR,
    })
    expect(normalizeNotePointDotStyle('solid')).toBe('solid')
    expect(normalizeNotePointDotStyle('none')).toBe('none')
    expect(normalizeNotePointDotStyle('weird')).toBe('hollow')

    const custom = noteDevice({
      meta: { dotStyle: 'solid', fontSize: 200, color: '#ff0000' },
    })
    expect(getNotePointStyle(custom)).toEqual({
      text: '说明文字',
      dotStyle: 'solid',
      fontSize: NOTE_POINT_MAX_FONT_SIZE,
      color: '#ff0000',
    })
    expect(getNotePointStyle(noteDevice({ meta: { fontSize: 2, color: 'red' } }))).toEqual({
      text: '说明文字',
      dotStyle: 'hollow',
      fontSize: NOTE_POINT_MIN_FONT_SIZE,
      color: NOTE_POINT_DEFAULT_COLOR,
    })
  })

  it('measures characters and wraps text by pixel width while keeping explicit newlines', () => {
    expect(measureNoteCharWidth('中', 13)).toBe(13)
    expect(measureNoteCharWidth('A', 13)).toBeGreaterThan(measureNoteCharWidth('a', 13))
    expect(measureNoteCharWidth('a', 13)).toBeGreaterThan(measureNoteCharWidth(' ', 13))
    expect(wrapNoteText('短句', 200, 13)).toEqual(['短句'])
    const wrapped = wrapNoteText('这是一段比较长的说明文字，用来验证自动折行', 80, 13)
    expect(wrapped.length).toBeGreaterThan(1)
    expect(wrapped.join('')).toBe('这是一段比较长的说明文字，用来验证自动折行')
    for (const line of wrapped) {
      const width = [...line].reduce((sum, ch) => sum + measureNoteCharWidth(ch, 13), 0)
      expect(width).toBeLessThanOrEqual(80)
    }
    expect(wrapNoteText('第一行\n第二行', 200, 13)).toEqual(['第一行', '第二行'])
    expect(wrapNoteText('', 200, 13)).toEqual([''])
  })

  it('computes height from wrapped lines and the dot area', () => {
    const short = noteDevice({ name: '短' })
    const shortLayout = getNotePointLayout(short)
    expect(shortLayout.width).toBe(NOTE_POINT_DEFAULT_WIDTH)
    expect(shortLayout.lines).toEqual(['短'])
    expect(shortLayout.textX).toBe(8 + 18)
    expect(shortLayout.height).toBeGreaterThanOrEqual(28)

    const long = noteDevice({
      name: '这是一段比较长的说明文字，用来验证自动折行以及高度随行数增长',
    })
    const longLayout = getNotePointLayout(long)
    expect(longLayout.lines.length).toBeGreaterThan(shortLayout.lines.length)
    expect(longLayout.height).toBeGreaterThan(shortLayout.height)

    const noDot = noteDevice({ name: '短', meta: { dotStyle: 'none' } })
    const noDotLayout = getNotePointLayout(noDot)
    expect(noDotLayout.textX).toBe(8)
    expect(noDotLayout.dotStyle).toBe('none')

    const tiny = noteDevice({ width: 20 })
    expect(getNotePointLayout(tiny).width).toBe(NOTE_POINT_MIN_WIDTH)
  })

  it('resizes only note point devices and keeps height in sync with content', () => {
    const device = noteDevice({ name: '第一行\n第二行\n第三行' })
    const resized = resizeNotePointDevice(device)
    expect(resized.height).toBe(getNotePointLayout(device).height)
    expect(resized.height).toBeGreaterThan(28)
    const unchanged = resizeNotePointDevice({ ...device, symbolId: 'coil', height: 77 })
    expect(unchanged.height).toBe(77)
  })

  it('renders hollow / solid / hidden dots and escapes text', () => {
    const hollow = renderNotePointSvg(noteDevice({ name: 'A < B & C' }))
    expect(hollow).toContain('data-note-point="true"')
    expect(hollow).toContain('data-dot-style="hollow"')
    expect(hollow).toContain('class="note-point-dot"')
    expect(hollow).toContain('fill="#ffffff"')
    expect(hollow).toContain('A &lt; B &amp; C')

    const solid = renderNotePointSvg(noteDevice({ meta: { dotStyle: 'solid', color: '#ff0000' } }))
    expect(solid).toContain('data-dot-style="solid"')
    expect(solid).toContain('fill="#ff0000"')

    const none = renderNotePointSvg(noteDevice({ meta: { dotStyle: 'none' } }))
    expect(none).toContain('data-dot-style="none"')
    expect(none).not.toContain('class="note-point-dot"')

    const url = buildNotePointSvgDataUrl(noteDevice())
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(url.split(',')[1])).toBe(renderNotePointSvg(noteDevice()))
  })
})
