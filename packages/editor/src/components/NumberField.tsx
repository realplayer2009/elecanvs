import { useRef, useState } from 'react'
import type { ChangeEvent, InputHTMLAttributes, KeyboardEvent } from 'react'
import {
  finalizeNumberDraft,
  formatNumberValue,
  liveNumberDraft,
  stepNumberValue,
  type NumberFieldRules,
} from '../numberField.js'

export interface NumberFieldProps
  extends
    Omit<
      InputHTMLAttributes<HTMLInputElement>,
      'value' | 'defaultValue' | 'onChange' | 'type' | 'min' | 'max' | 'step'
    >,
    NumberFieldRules {
  /** Committed value; `null` / `undefined` renders an empty field. */
  value: number | null | undefined
  /** Receives the parsed number (or `null` when the field is cleared and `allowEmpty` is set). */
  onCommit: (value: number | null) => void
  /**
   * Commit valid numbers while typing (clamped/rounded like on blur) without
   * rewriting the visible draft text. Leave off when live updates are not
   * needed — the draft stays local until editing ends.
   */
  live?: boolean
  step?: number
}

/**
 * Text-backed numeric input with a local draft.
 *
 * While focused the field shows exactly what the user typed, so partial values
 * (`""`, `-`, `1.`, `24`) never get rewritten mid-keystroke. Only blur / Enter
 * normalise the draft (clamp to `min`/`max`, round when `integer`) and commit
 * it; Escape reverts. ArrowUp / ArrowDown step by `step`.
 */
export function NumberField({
  value,
  onCommit,
  live = false,
  integer = false,
  allowEmpty = false,
  min,
  max,
  step = 1,
  onFocus,
  onBlur,
  onKeyDown,
  ...rest
}: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  // Committed value when editing started; Escape restores it (live fields have
  // already pushed intermediate values to the parent by then).
  const focusValueRef = useRef<number | null>(value === undefined ? null : value)
  const display = draft ?? formatNumberValue(value)
  const current = value === undefined ? null : value
  const rules: NumberFieldRules = { min, max, integer, allowEmpty }

  const commitFinal = (raw: string) => {
    const result = finalizeNumberDraft(raw, rules)
    setDraft(null)
    if (!result.ok) return
    if (result.value === current) return
    onCommit(result.value)
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value
    setDraft(raw)
    if (!live) return
    const result = liveNumberDraft(raw, rules)
    if (!result.ok) return
    if (result.value === current) return
    onCommit(result.value)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event)
    if (event.defaultPrevented) return
    if (event.key === 'Enter') {
      commitFinal(event.currentTarget.value)
      return
    }
    if (event.key === 'Escape') {
      if (draft !== null) {
        event.stopPropagation()
        setDraft(null)
        if (live && focusValueRef.current !== current) onCommit(focusValueRef.current)
      }
      return
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const parsed = finalizeNumberDraft(event.currentTarget.value, rules)
      const base = parsed.ok && parsed.value !== null ? parsed.value : (current ?? min ?? 0)
      const next = stepNumberValue(base, event.key === 'ArrowUp' ? 1 : -1, step, rules)
      setDraft(null)
      if (next !== current) onCommit(next)
    }
  }

  return (
    <input
      {...rest}
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      data-number-field=""
      value={display}
      onChange={handleChange}
      onFocus={(event) => {
        focusValueRef.current = current
        onFocus?.(event)
      }}
      onBlur={(event) => {
        commitFinal(event.currentTarget.value)
        onBlur?.(event)
      }}
      onKeyDown={handleKeyDown}
    />
  )
}
