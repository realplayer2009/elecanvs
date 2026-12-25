import type { Device } from '@elecanvs/ir'

/**
 * “说明点”标注：一个可选的小圆点（空心 / 实心 / 不显示）+ 一段可编辑说明文字。
 * 它和文字注释一样属于编辑器标注工具，不进入内置符号库计数，也不参与电气连通。
 * 说明文字保存在 device.name，样式保存在 device.meta。
 */
export const NOTE_POINT_SYMBOL_ID = 'note_point'
export const NOTE_POINT_DEFAULT_WIDTH = 220
export const NOTE_POINT_MIN_WIDTH = 120
export const NOTE_POINT_DEFAULT_FONT_SIZE = 13
export const NOTE_POINT_MIN_FONT_SIZE = 8
export const NOTE_POINT_MAX_FONT_SIZE = 48
export const NOTE_POINT_DEFAULT_COLOR = '#334155'
export const NOTE_POINT_DOT_STYLES = ['hollow', 'solid', 'none'] as const
export type NotePointDotStyle = (typeof NOTE_POINT_DOT_STYLES)[number]
export const NOTE_POINT_FONT_SIZE_PRESETS = [11, 13, 16, 20, 28] as const

const PADDING_X = 8
const PADDING_Y = 5
const DOT_AREA = 18
const MIN_HEIGHT = 28
const FONT_FAMILY = "'Noto Sans SC','PingFang SC','Microsoft YaHei',Arial,sans-serif"

export interface NotePointStyle {
  text: string
  dotStyle: NotePointDotStyle
  fontSize: number
  color: string
}

export interface NotePointLayout {
  width: number
  height: number
  lines: string[]
  dotStyle: NotePointDotStyle
  fontSize: number
  color: string
  lineHeight: number
  dotX: number
  dotY: number
  textX: number
  paddingY: number
}

export function isNotePointDevice(
  device: Pick<Device, 'symbolId' | 'meta'> | null | undefined,
): boolean {
  return device?.symbolId === NOTE_POINT_SYMBOL_ID
}

function normalizeFontSize(value: unknown): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(parsed)) return NOTE_POINT_DEFAULT_FONT_SIZE
  return Math.min(NOTE_POINT_MAX_FONT_SIZE, Math.max(NOTE_POINT_MIN_FONT_SIZE, Math.round(parsed)))
}

function normalizeColor(value: unknown): string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value)
    ? value
    : NOTE_POINT_DEFAULT_COLOR
}

export function normalizeNotePointDotStyle(value: unknown): NotePointDotStyle {
  return value === 'solid' || value === 'none' ? value : 'hollow'
}

export function getNotePointStyle(device: Device): NotePointStyle {
  const meta = device.meta ?? {}
  return {
    text: device.name ?? '',
    dotStyle: normalizeNotePointDotStyle(meta.dotStyle),
    fontSize: normalizeFontSize(meta.fontSize),
    color: normalizeColor(meta.color),
  }
}

/** 近似测量单个字符宽度：CJK 全角按 1em，拉丁字母/数字按约 0.55–0.64em。 */
export function measureNoteCharWidth(char: string, fontSize: number): number {
  const code = char.codePointAt(0) ?? 0
  if (char === ' ' || char === '\t') return fontSize * 0.32
  if (code >= 0x2e80 || code >= 0x1f000) return fontSize
  if ('·—…•'.includes(char)) return fontSize
  if (/[MW@#%&]/.test(char)) return fontSize * 0.78
  if (/[A-Z0-9]/.test(char)) return fontSize * 0.64
  if (/[a-z]/.test(char)) return fontSize * 0.54
  return fontSize * 0.42
}

/** 按像素宽度把说明文字折行（保留显式换行，长单词逐字符折行）。 */
export function wrapNoteText(text: string, maxWidth: number, fontSize: number): string[] {
  const paragraphs = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  const lines: string[] = []
  const limit = Math.max(24, maxWidth)
  for (const paragraph of paragraphs) {
    if (paragraph === '') {
      lines.push('')
      continue
    }
    let line = ''
    let width = 0
    for (const char of paragraph) {
      const charWidth = measureNoteCharWidth(char, fontSize)
      if (line !== '' && width + charWidth > limit) {
        lines.push(line)
        line = ''
        width = 0
      }
      line += char
      width += charWidth
    }
    lines.push(line)
  }
  return lines.length > 0 ? lines : ['']
}

export function getNotePointLayout(device: Device): NotePointLayout {
  const style = getNotePointStyle(device)
  const rawWidth = Number(device.width)
  const width = Math.max(
    NOTE_POINT_MIN_WIDTH,
    Math.round(Number.isFinite(rawWidth) ? rawWidth : NOTE_POINT_DEFAULT_WIDTH),
  )
  const dotArea = style.dotStyle === 'none' ? 0 : DOT_AREA
  const textX = PADDING_X + dotArea
  const maxTextWidth = Math.max(48, width - textX - PADDING_X)
  const lines = wrapNoteText(style.text, maxTextWidth, style.fontSize)
  const lineHeight = Math.ceil(style.fontSize * 1.5)
  const height = Math.max(MIN_HEIGHT, lines.length * lineHeight + PADDING_Y * 2)
  return {
    width,
    height,
    lines,
    dotStyle: style.dotStyle,
    fontSize: style.fontSize,
    color: style.color,
    lineHeight,
    dotX: PADDING_X + 4.5,
    dotY: PADDING_Y + lineHeight / 2,
    textX,
    paddingY: PADDING_Y,
  }
}

/** 按当前文字/字号/圆点样式重算说明点高度；非说明点器件原样返回。 */
export function resizeNotePointDevice(device: Device): Device {
  if (!isNotePointDevice(device)) return device
  const layout = getNotePointLayout(device)
  if (device.height === layout.height) return device
  return { ...device, height: layout.height }
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function renderNotePointSvg(device: Device): string {
  const layout = getNotePointLayout(device)
  const {
    width,
    height,
    lines,
    dotStyle,
    fontSize,
    color,
    lineHeight,
    dotX,
    dotY,
    textX,
    paddingY,
  } = layout
  const label = escapeXml(device.name || device.tag || 'note')
  const body: string[] = []
  if (dotStyle === 'hollow') {
    body.push(
      `<circle class="note-point-dot" cx="${dotX}" cy="${dotY}" r="4" fill="#ffffff" stroke="${color}" stroke-width="1.6"/>`,
    )
  } else if (dotStyle === 'solid') {
    body.push(`<circle class="note-point-dot" cx="${dotX}" cy="${dotY}" r="3.6" fill="${color}"/>`)
  }
  lines.forEach((line, index) => {
    if (line === '') return
    const baseline = paddingY + index * lineHeight + (lineHeight + fontSize * 0.72) / 2
    body.push(
      `<text x="${textX}" y="${baseline.toFixed(2)}" font-family="${FONT_FAMILY}" font-size="${fontSize}" fill="${color}" xml:space="preserve">${escapeXml(line)}</text>`,
    )
  })
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">`,
    `<g class="note-point" data-note-point="true" data-dot-style="${dotStyle}" data-font-size="${fontSize}">`,
    ...body,
    `</g>`,
    `</svg>`,
  ].join('')
}

export function buildNotePointSvgDataUrl(device: Device): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderNotePointSvg(device))}`
}
