/**
 * Pure helpers behind <NumberField />.
 *
 * Numeric inputs must never rewrite what the user is typing: clamping or
 * rounding on every keystroke is what made digits "jump" (typing `24` into a
 * field with min 4 became `44`, typing `140` into a pitch field with min 20
 * became `200`, and so on). While the field is focused the raw draft string is
 * left untouched; only blur / Enter (or arrow-key stepping) normalises it.
 */

export interface NumberFieldRules {
  min?: number
  max?: number
  /** Round to the nearest integer when the draft is finalised. */
  integer?: boolean
  /** Allow the field to be emptied and commit `null`. */
  allowEmpty?: boolean
}

export type NumberDraftResult = { ok: true; value: number | null } | { ok: false }

/**
 * Parse a raw draft when editing ends (blur / Enter): empty (when allowed)
 * becomes `null`, otherwise the value is rounded (when `integer`) and clamped
 * to `[min, max]`. Invalid drafts are rejected so the caller can revert.
 */
export function finalizeNumberDraft(raw: string, rules: NumberFieldRules = {}): NumberDraftResult {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return rules.allowEmpty ? { ok: true, value: null } : { ok: false }
  }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return { ok: false }
  let value = parsed
  if (rules.integer) value = Math.round(value)
  if (rules.min !== undefined) value = Math.max(rules.min, value)
  if (rules.max !== undefined) value = Math.min(rules.max, value)
  return { ok: true, value }
}

/**
 * Parse a raw draft while the user is still typing: the parsed value is
 * rounded/clamped exactly like on blur so the document always holds a valid
 * number, but the input keeps showing the raw draft string (so `24` typed into
 * a min-4 field is not rewritten to `44` mid-keystroke). Incomplete input such
 * as `-` or `1.` is simply ignored until the next keystroke or blur.
 */
export function liveNumberDraft(raw: string, rules: NumberFieldRules = {}): NumberDraftResult {
  return finalizeNumberDraft(raw, rules)
}

/** Next value for ArrowUp / ArrowDown stepping (avoids float noise like 1.8000000000000003). */
export function stepNumberValue(
  current: number,
  direction: 1 | -1,
  step: number,
  rules: NumberFieldRules = {},
): number {
  const raw = current + direction * step
  const rounded = Math.round(raw * 1e6) / 1e6
  const result = finalizeNumberDraft(String(rounded), rules)
  return result.ok && result.value !== null ? result.value : current
}

/** Format the committed value for display; `null` / `undefined` render as an empty field. */
export function formatNumberValue(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}
