import type { TerminalShortingGroupInput, TerminalShortingSide } from './types.js'

export interface ParsedTerminalShortingText {
  groups: TerminalShortingGroupInput[]
  errors: string[]
}

/**
 * Parse a human-friendly shorting specification into groups.
 *
 * Group separators: `;` `；` `/` `|` or newline. Units inside a group are separated by
 * whitespace, `,` `，` `、` `+`. Numeric or prefixed ranges such as `3-5` / `XT3-XT5`
 * expand inclusively.
 *
 * Examples: `"3 4 5; 20 21 22"` → two groups; `"3-5, 20-22"` → two groups.
 */
export function parseTerminalShortingText(text: string): ParsedTerminalShortingText {
  const groups: TerminalShortingGroupInput[] = []
  const errors: string[] = []
  const normalized = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\s*[-~]\s*/g, '-')
    .replace(/[~～]/g, '-')
  const chunks = normalized
    .split(/[;；/|\n]+/)
    .map((c) => c.trim())
    .filter(Boolean)

  chunks.forEach((chunk, gi) => {
    const tokens = chunk.split(/[\s,，、+]+/).filter(Boolean)
    const units: string[] = []
    let bad = false
    for (const token of tokens) {
      const range = token.match(/^([^\d\s-]*)(\d+)-([^\d\s-]*)(\d+)$/)
      if (range) {
        const [, p1, aRaw, p2, bRaw] = range
        if (p2 !== '' && p2 !== p1) {
          errors.push(`第 ${gi + 1} 组片段 "${token}" 的前缀不一致，无法展开范围`)
          bad = true
          continue
        }
        const a = Number(aRaw)
        const b = Number(bRaw)
        if (!Number.isFinite(a) || !Number.isFinite(b) || a > b) {
          errors.push(`第 ${gi + 1} 组片段 "${token}" 不是有效范围（起始号不能大于结束号）`)
          bad = true
          continue
        }
        if (b - a + 1 > 128) {
          errors.push(`第 ${gi + 1} 组片段 "${token}" 范围超过 128 个端子位`)
          bad = true
          continue
        }
        for (let n = a; n <= b; n++) units.push(`${p1}${n}`)
        continue
      }
      if (token.includes('-')) {
        const parts = token.split('-')
        if (
          parts.length >= 3 &&
          parts.every((p) => /^\d+$/.test(p) || /^[A-Za-z_][A-Za-z0-9_]*$/.test(p))
        ) {
          units.push(...parts)
          continue
        }
      }
      if (/^-?\d+$/.test(token) || /^[A-Za-z_][A-Za-z0-9_]*$/.test(token)) {
        units.push(token)
        continue
      }
      errors.push(`第 ${gi + 1} 组片段 "${token}" 无法识别为端子号或范围`)
      bad = true
    }
    if (!bad) {
      if (units.length === 0) return
      groups.push({ units })
    }
  })

  return { groups, errors }
}

export const SIDE_LABEL: Record<TerminalShortingSide, string> = {
  internal: '柜内侧',
  external: '柜外侧',
}
