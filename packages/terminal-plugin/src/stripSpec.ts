import type { TerminalStripSpec } from './types.js'

/** 标准继电器触点高度；用作参数化端子排相邻端子的中心节距。 */
export const TERMINAL_STRIP_UNIT_PITCH = 70
export const TERMINAL_STRIP_MIN_FONT_SIZE = 8
export const TERMINAL_STRIP_MAX_FONT_SIZE = 48
export const TERMINAL_STRIP_DEFAULT_FONT_SIZE = 10.5

export function clampTerminalStripFontSize(value: number): number {
  const clamped = Math.max(
    TERMINAL_STRIP_MIN_FONT_SIZE,
    Math.min(TERMINAL_STRIP_MAX_FONT_SIZE, value),
  )
  return Number(clamped.toFixed(1))
}

export function parseTerminalStripFontSize(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? clampTerminalStripFontSize(value) : undefined
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return undefined
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? clampTerminalStripFontSize(parsed) : undefined
  }
  return undefined
}

/**
 * Resolve the terminal-number label font size (px).
 * An explicit finite `fontSize` wins (clamped to 8..48, 1 decimal); otherwise it
 * auto-scales smoothly with `unitPitch` (10.5 at the default pitch 70, capped at 24).
 */
export function resolveTerminalStripFontSize(
  spec: Pick<TerminalStripSpec, 'unitPitch' | 'fontSize'>,
): number {
  if (typeof spec.fontSize === 'number' && Number.isFinite(spec.fontSize)) {
    return clampTerminalStripFontSize(spec.fontSize)
  }
  const pitch = Number.isFinite(spec.unitPitch) ? spec.unitPitch : TERMINAL_STRIP_UNIT_PITCH
  const auto = TERMINAL_STRIP_DEFAULT_FONT_SIZE * (pitch / TERMINAL_STRIP_UNIT_PITCH)
  return Math.min(24, Math.max(TERMINAL_STRIP_DEFAULT_FONT_SIZE, Number(auto.toFixed(1))))
}

export function specToMeta(spec: TerminalStripSpec): Record<string, string | number> {
  const meta: Record<string, string | number> = {
    term_unitCount: spec.unitCount,
    term_unitPitch: spec.unitPitch,
    term_inCount: spec.inCount,
    term_outCount: spec.outCount,
    term_orientation: spec.orientation,
    term_numStart: spec.numbering.start,
    term_numPrefix: spec.numbering.prefix,
    term_numStep: spec.numbering.step,
    term_kind: spec.kind,
  }
  if (spec.fontSize !== undefined) meta.term_fontSize = spec.fontSize
  return meta
}

export function formatTerminalSpecText(spec: TerminalStripSpec): string {
  const base = spec.kind === 'test' ? 'UK-6N-TEST' : spec.kind === 'ground' ? 'USLKG-6N' : 'UK-6N'
  if (spec.inCount > 1 || spec.outCount > 1) {
    return `${base} ${spec.inCount}进${spec.outCount}出`
  }
  return base
}
