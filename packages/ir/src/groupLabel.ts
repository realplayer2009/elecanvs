import type { GroupBox } from './types.js'

/** Group frame labels are always black; the frame keeps its own colour. */
export const GROUP_LABEL_COLOR = '#000000'
export const GROUP_LABEL_DEFAULT_FONT_SIZE = 12
export const GROUP_LABEL_MIN_FONT_SIZE = 8
export const GROUP_LABEL_MAX_FONT_SIZE = 48
export const GROUP_LABEL_FONT_SIZE_PRESETS = [10, 12, 14, 18, 24] as const
export const GROUP_LABEL_LINE_HEIGHT_RATIO = 1.4
/** Left padding of the label text inside its (invisible) label node. */
export const GROUP_LABEL_PADDING_X = 10
export const GROUP_LABEL_MIN_WIDTH = 80
const GROUP_LABEL_RIGHT_MARGIN = 8
const GROUP_LABEL_VERTICAL_PADDING = 4
const GROUP_LABEL_MIN_WRAP_WIDTH = 40
/** Bold glyphs run slightly wider than the regular-weight estimate. */
const GROUP_LABEL_BOLD_FACTOR = 1.08

export function normalizeGroupLabelFontSize(value: unknown): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(parsed)) return GROUP_LABEL_DEFAULT_FONT_SIZE
  return Math.min(
    GROUP_LABEL_MAX_FONT_SIZE,
    Math.max(GROUP_LABEL_MIN_FONT_SIZE, Math.round(parsed)),
  )
}

export function getGroupLabelFontSize(group: Pick<GroupBox, 'labelFontSize'>): number {
  return normalizeGroupLabelFontSize(group.labelFontSize)
}

export function getGroupLabelId(groupId: string): string {
  return `${groupId}__label`
}

export function getGroupLabelOffset(group: Pick<GroupBox, 'labelDx' | 'labelDy'>): {
  dx: number
  dy: number
} {
  const dx = Number(group.labelDx ?? 10)
  const dy = Number(group.labelDy ?? 2)
  return {
    dx: Number.isFinite(dx) ? dx : 10,
    dy: Number.isFinite(dy) ? dy : 2,
  }
}

/** Approximate per-character width: CJK full-width is 1em, latin/digits ~0.55–0.7em. */
export function measureGroupLabelCharWidth(char: string, fontSize: number): number {
  const code = char.codePointAt(0) ?? 0
  if (char === ' ' || char === '\t') return fontSize * 0.32
  if (code >= 0x2e80 || code >= 0x1f000) return fontSize
  if ('·—…•'.includes(char)) return fontSize
  if (/[MW@#%&]/.test(char)) return fontSize * 0.84
  if (/[A-Z0-9]/.test(char)) return fontSize * 0.7
  if (/[a-z]/.test(char)) return fontSize * 0.6
  return fontSize * 0.46
}

/**
 * Wraps a group label to a pixel width. Explicit newlines are kept and long
 * runs without spaces are broken per character.
 */
export function wrapGroupLabelText(text: string, maxWidth: number, fontSize: number): string[] {
  const paragraphs = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  const limit = Math.max(24, maxWidth)
  const lines: string[] = []
  for (const paragraph of paragraphs) {
    if (paragraph === '') {
      lines.push('')
      continue
    }
    let line = ''
    let width = 0
    for (const char of paragraph) {
      const charWidth = measureGroupLabelCharWidth(char, fontSize) * GROUP_LABEL_BOLD_FACTOR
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

export interface GroupLabelLayout {
  /** Top-left of the (invisible) label node on the canvas. */
  x: number
  y: number
  width: number
  height: number
  /** Width the text wraps to (fits inside the group frame). */
  wrapWidth: number
  fontSize: number
  lineHeight: number
  lines: string[]
  /** Wrapped label text joined with '\n', ready for rendering. */
  text: string
  color: string
}

/**
 * Lays out a group label inside its frame: text wraps to the frame width,
 * grows downwards as lines are added, and honours the draggable label offset.
 */
export function getGroupLabelLayout(group: GroupBox): GroupLabelLayout {
  const { dx, dy } = getGroupLabelOffset(group)
  const fontSize = getGroupLabelFontSize(group)
  const lineHeight = Math.ceil(fontSize * GROUP_LABEL_LINE_HEIGHT_RATIO)
  const wrapWidth = Math.max(
    GROUP_LABEL_MIN_WRAP_WIDTH,
    group.width - dx - GROUP_LABEL_PADDING_X - GROUP_LABEL_RIGHT_MARGIN,
  )
  const lines = wrapGroupLabelText(group.label, wrapWidth, fontSize)
  const longestChars = lines.reduce(
    (longest, line) => Math.max(longest, Array.from(line).length),
    0,
  )
  const estimatedWidth = Math.max(
    GROUP_LABEL_MIN_WIDTH,
    Math.ceil(longestChars * fontSize) + GROUP_LABEL_PADDING_X * 2,
  )
  const width = Math.max(20, Math.min(wrapWidth + GROUP_LABEL_PADDING_X, estimatedWidth))
  const height = Math.max(20, lines.length * lineHeight + GROUP_LABEL_VERTICAL_PADDING)
  return {
    x: Math.round(group.x + dx),
    y: Math.round(group.y + dy),
    width,
    height,
    wrapWidth,
    fontSize,
    lineHeight,
    lines,
    text: lines.join('\n'),
    color: GROUP_LABEL_COLOR,
  }
}
