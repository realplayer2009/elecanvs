import { useId, useMemo, useRef, useState } from 'react'
import { Hash, X } from 'lucide-react'
import { DEFAULT_SIGNAL_PREFIXES, planWireAutoNumbering } from '@elecanvs/ir'
import type {
  ElecanvsDocument,
  SignalType,
  WireAutoNumberResult,
  WireNumberScheme,
} from '@elecanvs/ir'
import { useI18n } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import { NumberField } from './NumberField.js'

export interface WireNumberDialogProps {
  open: boolean
  doc: ElecanvsDocument
  activeSheetId: string
  onClose: () => void
  onApply: (result: WireAutoNumberResult) => void
}

const EDITABLE_SIGNAL_TYPES: ReadonlyArray<{ type: SignalType; zh: string; en: string }> = [
  { type: 'ac_power', zh: '交流动力', en: 'AC power' },
  { type: 'power_24v', zh: '24V 电源', en: '24V power' },
  { type: 'power_gnd', zh: '0V / GND', en: '0V / GND' },
  { type: 'dc_control', zh: '直流控制', en: 'DC control' },
  { type: 'ground', zh: '保护接地', en: 'Ground / PE' },
  { type: 'safety', zh: '安全回路', en: 'Safety' },
  { type: 'rs485', zh: 'RS485 总线', en: 'RS485' },
  { type: 'can_bus', zh: 'CAN 总线', en: 'CAN bus' },
  { type: 'ethercat', zh: 'EtherCAT', en: 'EtherCAT' },
  { type: 'io_signal', zh: 'IO 信号', en: 'IO signal' },
]

export interface WireNumberDraft {
  scheme: WireNumberScheme
  scope: 'all' | 'sheet'
  preserveExisting: boolean
  startIndex: number
  digits: number
  prefixOverrides: Partial<Record<SignalType, string>>
}

export function createDefaultWireNumberDraft(): WireNumberDraft {
  return {
    scheme: 'signal-prefix',
    scope: 'all',
    preserveExisting: true,
    startIndex: 1,
    digits: 2,
    prefixOverrides: {},
  }
}

export function computeWireNumberPlan(
  doc: ElecanvsDocument,
  draft: WireNumberDraft,
  activeSheetId: string,
): WireAutoNumberResult {
  const cleanedOverrides: Partial<Record<SignalType, string>> = {}
  for (const [key, value] of Object.entries(draft.prefixOverrides)) {
    const trimmed = (value ?? '').trim()
    if (trimmed) cleanedOverrides[key as SignalType] = trimmed
  }
  return planWireAutoNumbering(doc, {
    scheme: draft.scheme,
    preserveExisting: draft.preserveExisting,
    startIndex: Math.max(1, Math.min(999, Math.floor(draft.startIndex))),
    digits: Math.max(1, Math.min(6, Math.floor(draft.digits))),
    ...(draft.scope === 'sheet' && activeSheetId ? { sheetId: activeSheetId } : {}),
    ...(Object.keys(cleanedOverrides).length > 0 ? { prefixOverrides: cleanedOverrides } : {}),
  })
}

export function WireNumberDialog({ open, ...props }: WireNumberDialogProps) {
  return open ? <WireNumberForm {...props} /> : null
}

function WireNumberForm({
  doc,
  activeSheetId,
  onClose,
  onApply,
}: Omit<WireNumberDialogProps, 'open'>) {
  const { lang } = useI18n()
  const isEn = lang === 'en'
  const [draft, setDraft] = useState<WireNumberDraft>(() => createDefaultWireNumberDraft())
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  useModalFocusTrap(dialogRef, true)

  const plan = useMemo(
    () => computeWireNumberPlan(doc, draft, activeSheetId),
    [doc, draft, activeSheetId],
  )

  const previewRows = plan.changes.slice(0, 40)
  const truncatedCount = Math.max(0, plan.changes.length - previewRows.length)

  return (
    <div
      className="layout-settings-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="layout-settings-dialog wire-number-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid="wire-number-dialog"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }}
      >
        <header className="layout-settings-header">
          <div className="layout-settings-heading">
            <Hash size={18} aria-hidden="true" />
            <div>
              <h2 id={titleId}>{isEn ? 'Auto-number wires' : '自动编线号规则'}</h2>
              <p id={descriptionId}>
                {isEn
                  ? 'Equipotential nets share one deterministic wire number. Preview changes before applying.'
                  : '同电位导线保持一致编号；应用前可先核对变更预览，并支持一键撤销。'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={isEn ? 'Close' : '关闭'}
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="layout-settings-body">
          <fieldset className="layout-settings-section">
            <legend>{isEn ? 'Rule & scope' : '编号规则与范围'}</legend>
            <div className="layout-settings-grid">
              <div className="layout-settings-field">
                <label htmlFor="wire-number-scheme">{isEn ? 'Scheme' : '编号方案'}</label>
                <select
                  id="wire-number-scheme"
                  value={draft.scheme}
                  onChange={(event) => {
                    const nextScheme = event.target.value as WireNumberScheme
                    setDraft((current) => ({
                      ...current,
                      scheme: nextScheme,
                      digits: nextScheme === 'potential' ? 3 : 2,
                    }))
                  }}
                >
                  <option value="signal-prefix">
                    {isEn ? 'By signal prefix (L-01, P24-01)' : '按信号前缀（L-01、P24-01）'}
                  </option>
                  <option value="sheet-seq">
                    {isEn ? 'By sheet sequence (S1-01)' : '按图纸顺序（S1-01）'}
                  </option>
                  <option value="potential">
                    {isEn ? 'By potential index (N001)' : '按电位号（N001）'}
                  </option>
                </select>
              </div>
              <div className="layout-settings-field">
                <label htmlFor="wire-number-scope">{isEn ? 'Scope' : '作用范围'}</label>
                <select
                  id="wire-number-scope"
                  value={draft.scope}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      scope: event.target.value as 'all' | 'sheet',
                    }))
                  }
                >
                  <option value="all">{isEn ? 'All sheets' : '全部图纸'}</option>
                  <option value="sheet">
                    {isEn ? `Active sheet (${activeSheetId})` : `仅当前图纸（${activeSheetId}）`}
                  </option>
                </select>
              </div>
              <div className="layout-settings-field">
                <label htmlFor="wire-number-start">{isEn ? 'Start index' : '起始序号'}</label>
                <NumberField
                  id="wire-number-start"
                  value={draft.startIndex}
                  min={1}
                  max={999}
                  step={1}
                  integer
                  onCommit={(next) => {
                    if (next !== null) setDraft((current) => ({ ...current, startIndex: next }))
                  }}
                />
              </div>
              <div className="layout-settings-field">
                <label htmlFor="wire-number-digits">
                  {isEn ? 'Zero-padding digits' : '序号位数'}
                </label>
                <NumberField
                  id="wire-number-digits"
                  value={draft.digits}
                  min={1}
                  max={6}
                  step={1}
                  integer
                  onCommit={(next) => {
                    if (next !== null) setDraft((current) => ({ ...current, digits: next }))
                  }}
                />
              </div>
            </div>
            <label className="layout-settings-check">
              <input
                type="checkbox"
                data-testid="wire-number-preserve"
                checked={draft.preserveExisting}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    preserveExisting: event.target.checked,
                  }))
                }
              />
              <span>
                <strong>
                  {isEn ? 'Preserve existing non-placeholder labels' : '保留已有非占位线号'}
                </strong>
                <small>
                  {isEn
                    ? 'Only blank labels or placeholders like W1/W2 are replaced; uncheck to renumber all wires in scope.'
                    : '仅给空线号或 W1/W2 占位线号分配新号；取消勾选将重编范围内全部导线。'}
                </small>
              </span>
            </label>
          </fieldset>

          {draft.scheme === 'signal-prefix' && (
            <details className="layout-settings-section wire-number-prefixes">
              <summary>
                {isEn ? 'Custom signal prefixes (optional)' : '自定义信号前缀（可选）'}
              </summary>
              <div className="wire-number-prefix-grid">
                {EDITABLE_SIGNAL_TYPES.map((item) => (
                  <label key={item.type} className="wire-number-prefix-field">
                    <span>{isEn ? item.en : item.zh}</span>
                    <input
                      type="text"
                      maxLength={12}
                      placeholder={DEFAULT_SIGNAL_PREFIXES[item.type]}
                      value={draft.prefixOverrides[item.type] ?? ''}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          prefixOverrides: {
                            ...current.prefixOverrides,
                            [item.type]: event.target.value,
                          },
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            </details>
          )}

          <section className="layout-settings-section" aria-live="polite">
            <div className="wire-number-summary" data-testid="wire-number-summary">
              {isEn
                ? `${plan.changes.length} to update · ${plan.unchangedCount} kept · ${plan.netCount} nets`
                : `待更新 ${plan.changes.length} 条 · 保留 ${plan.unchangedCount} 条 · 共 ${plan.netCount} 个电位`}
            </div>
            {previewRows.length === 0 ? (
              <div className="wire-number-empty">
                {isEn
                  ? 'No wires need renumbering under the current rule.'
                  : '当前规则下没有需要变更的导线线号。'}
              </div>
            ) : (
              <div className="wire-number-preview-wrap">
                <table className="wire-number-preview">
                  <thead>
                    <tr>
                      <th>{isEn ? 'Old' : '原线号'}</th>
                      <th>{isEn ? 'New' : '新线号'}</th>
                      <th>{isEn ? 'Signal' : '信号'}</th>
                      <th>{isEn ? 'Net' : '电位'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((change) => (
                      <tr key={change.wireId}>
                        <td className="mono">{change.oldLabel || (isEn ? '(empty)' : '(空)')}</td>
                        <td className="mono new-label">{change.newLabel}</td>
                        <td>{change.signalType}</td>
                        <td className="mono">{change.netId}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {truncatedCount > 0 && (
                  <div className="wire-number-truncated">
                    {isEn ? `… and ${truncatedCount} more` : `…… 其余 ${truncatedCount} 条省略`}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <footer className="layout-settings-footer">
          <button type="button" className="layout-settings-cancel" onClick={onClose}>
            {isEn ? 'Cancel' : '取消'}
          </button>
          <button
            type="button"
            className="layout-settings-apply"
            data-testid="wire-number-apply"
            disabled={plan.changes.length === 0}
            onClick={() => onApply(plan)}
          >
            {isEn ? `Apply (${plan.changes.length})` : `应用编号（${plan.changes.length}）`}
          </button>
        </footer>
      </div>
    </div>
  )
}
