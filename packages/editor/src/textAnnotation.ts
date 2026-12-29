import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import { measureNoteCharWidth, wrapNoteText } from './notePoint.js'

/**
 * “文字注释”标注：画布与导出中的外框自动贴合文字内容。
 * 宽度按最长行收紧（超过上限时折行），高度按行数与字号计算，
 * 不再使用固定的 240×60 外框。
 */
export const TEXT_ANNOTATION_SYMBOL_ID = 'text_annotation'
export const TEXT_ANNOTATION_DEFAULT_FONT_SIZE = 14
export const TEXT_ANNOTATION_MIN_FONT_SIZE = 8
export const TEXT_ANNOTATION_MAX_FONT_SIZE = 72
export const TEXT_ANNOTATION_DEFAULT_COLOR = '#334155'
export const TEXT_ANNOTATION_FONT_SIZE_PRESETS = [12, 14, 18, 24, 32] as const
export const TEXT_ANNOTATION_PADDING_X = 8
export const TEXT_ANNOTATION_PADDING_Y = 4
export const TEXT_ANNOTATION_MIN_WIDTH = 40
export const TEXT_ANNOTATION_MIN_HEIGHT = 20
/** 单行文字超过该宽度后折行，外框最大宽度 = 320 + 左右内边距。 */
export const TEXT_ANNOTATION_MAX_TEXT_WIDTH = 320
export const TEXT_ANNOTATION_LINE_HEIGHT_RATIO = 1.35

export interface TextAnnotationStyle {
  text: string
  fontSize: number
  color: string
  showBackground: boolean
}

export interface TextAnnotationLayout {
  text: string
  lines: string[]
  fontSize: number
  color: string
  showBackground: boolean
  lineHeight: number
  /** 折行后的内容宽度（不含左右内边距）。 */
  textWidth: number
  paddingX: number
  paddingY: number
  width: number
  height: number
}

export function isTextAnnotationDevice(
  device: Pick<Device, 'symbolId'> | null | undefined,
): boolean {
  return device?.symbolId === TEXT_ANNOTATION_SYMBOL_ID
}

function normalizeFontSize(value: unknown): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(parsed)) return TEXT_ANNOTATION_DEFAULT_FONT_SIZE
  return Math.min(TEXT_ANNOTATION_MAX_FONT_SIZE, Math.max(TEXT_ANNOTATION_MIN_FONT_SIZE, parsed))
}

/** 文字注释的有效字号（8–72，缺省 14）。 */
export function getTextAnnotationFontSize(device: Pick<Device, 'meta'>): number {
  return normalizeFontSize(device.meta?.fontSize)
}

export function getTextAnnotationStyle(device: Pick<Device, 'name' | 'meta'>): TextAnnotationStyle {
  const meta = device.meta ?? {}
  return {
    text: device.name ?? '',
    fontSize: getTextAnnotationFontSize(device),
    color:
      typeof meta.color === 'string' && meta.color.trim() !== ''
        ? meta.color
        : TEXT_ANNOTATION_DEFAULT_COLOR,
    showBackground: meta.showBackground === true,
  }
}

/** 近似测量一行文字的像素宽度，与说明点共用字符宽度表。 */
export function measureTextAnnotationLineWidth(line: string, fontSize: number): number {
  let width = 0
  for (const char of line) width += measureNoteCharWidth(char, fontSize)
  return width
}

export function getTextAnnotationLayout(
  device: Pick<Device, 'name' | 'meta'>,
): TextAnnotationLayout {
  const style = getTextAnnotationStyle(device)
  const text = style.text.replace(/\r\n?/g, '\n')
  const paragraphs = text.split('\n')
  const longestLine = paragraphs.reduce(
    (longest, line) => Math.max(longest, measureTextAnnotationLineWidth(line, style.fontSize)),
    0,
  )
  const textWidth = Math.min(TEXT_ANNOTATION_MAX_TEXT_WIDTH, longestLine)
  const lines = wrapNoteText(text, textWidth, style.fontSize)
  const lineHeight = Math.ceil(style.fontSize * TEXT_ANNOTATION_LINE_HEIGHT_RATIO)
  const width = Math.max(
    TEXT_ANNOTATION_MIN_WIDTH,
    Math.ceil(textWidth) + TEXT_ANNOTATION_PADDING_X * 2,
  )
  const height = Math.max(
    TEXT_ANNOTATION_MIN_HEIGHT,
    lines.length * lineHeight + TEXT_ANNOTATION_PADDING_Y * 2,
  )
  return {
    text,
    lines,
    fontSize: style.fontSize,
    color: style.color,
    showBackground: style.showBackground,
    lineHeight,
    textWidth,
    paddingX: TEXT_ANNOTATION_PADDING_X,
    paddingY: TEXT_ANNOTATION_PADDING_Y,
    width,
    height,
  }
}

/**
 * 第 index 行文字的基线 Y 坐标（绝对坐标），与 X6 在
 * textVerticalAnchor='middle' 且显式设置 lineHeight 时的排版一致。
 */
export function getTextAnnotationLineBaseline(
  layout: Pick<TextAnnotationLayout, 'lines' | 'fontSize' | 'lineHeight' | 'height'>,
  top: number,
  index: number,
): number {
  const lineCount = Math.max(1, layout.lines.length)
  return (
    top +
    layout.height / 2 +
    layout.fontSize * 0.35 -
    ((lineCount - 1) * layout.lineHeight) / 2 +
    index * layout.lineHeight
  )
}

/** 按当前文字/字号重算文字注释的宽高；非文字注释器件原样返回。 */
export function resizeTextAnnotationDevice(device: Device): Device {
  if (!isTextAnnotationDevice(device)) return device
  const layout = getTextAnnotationLayout(device)
  if (device.width === layout.width && device.height === layout.height) return device
  return { ...device, width: layout.width, height: layout.height }
}

/** 文档归一化：让已有（旧版固定 240×60）的文字注释也立即贴合内容。 */
export function normalizeTextAnnotationDocument(doc: ElecanvsDocument): ElecanvsDocument {
  let changed = false
  const devices = doc.devices.map((device) => {
    const next = resizeTextAnnotationDevice(device)
    if (next !== device) changed = true
    return next
  })
  return changed ? { ...doc, devices } : doc
}
