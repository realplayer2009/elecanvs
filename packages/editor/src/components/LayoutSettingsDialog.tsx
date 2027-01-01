import { useId, useRef, useState } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import type { DocumentElkLayoutSettings, ElecanvsDocument } from '@elecanvs/ir'
import {
  getElkLayoutPreset,
  normalizeElkLayoutSettings,
  type ElkLayoutSettings,
} from '../elkLayoutSettings.js'
import { useI18n } from '../i18n.js'
import type { MessageKey } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import { NumberField } from './NumberField.js'

export interface LayoutSettingsDialogProps {
  open: boolean
  value?: DocumentElkLayoutSettings | null
  busy?: boolean
  onClose: () => void
  onApply: (settings: ElkLayoutSettings) => void
}

const PRESET_KEYS = ['balanced', 'compact', 'clear', 'power-vertical'] as const

const PRESET_LABELS: Record<(typeof PRESET_KEYS)[number], MessageKey> = {
  balanced: 'layoutSettings.preset.balanced',
  compact: 'layoutSettings.preset.compact',
  clear: 'layoutSettings.preset.clear',
  'power-vertical': 'layoutSettings.preset.powerVertical',
}

const PRESET_DESCRIPTIONS: Record<(typeof PRESET_KEYS)[number], MessageKey> = {
  balanced: 'layoutSettings.preset.balancedDesc',
  compact: 'layoutSettings.preset.compactDesc',
  clear: 'layoutSettings.preset.clearDesc',
  'power-vertical': 'layoutSettings.preset.powerVerticalDesc',
}

/** Start each dialog session from the persisted value, never from stale edits. */
export function createElkLayoutSettingsDraft(
  value?: DocumentElkLayoutSettings | null,
): ElkLayoutSettings {
  return normalizeElkLayoutSettings(value)
}

export function selectElkLayoutPreset(
  _current: ElkLayoutSettings,
  preset: (typeof PRESET_KEYS)[number],
): ElkLayoutSettings {
  return getElkLayoutPreset(preset)
}

/** Any manual advanced edit makes the preset custom, even if it is later reverted. */
export function updateElkLayoutSetting(
  current: ElkLayoutSettings,
  patch: Partial<Omit<ElkLayoutSettings, 'preset'>>,
): ElkLayoutSettings {
  return normalizeElkLayoutSettings({ ...current, ...patch, preset: 'custom' })
}

/** Persisted before layout starts, so settings survive a failed or stale layout. */
export function withElkLayoutSettings(
  doc: ElecanvsDocument,
  value?: DocumentElkLayoutSettings | ElkLayoutSettings | null,
): ElecanvsDocument {
  return {
    ...doc,
    metadata: { ...doc.metadata, elkLayout: normalizeElkLayoutSettings(value) },
  }
}

/** Shared App flow: persist first, then run layout with the exact same values. */
export function applyElkLayoutSettingsAndRelayout(
  doc: ElecanvsDocument,
  value: DocumentElkLayoutSettings | ElkLayoutSettings | null | undefined,
  persist: (next: ElecanvsDocument, recordHistory: boolean) => boolean,
  relayout: (settings: ElkLayoutSettings) => void,
): boolean {
  const settings = normalizeElkLayoutSettings(value)
  if (!persist(withElkLayoutSettings(doc, settings), false)) return false
  relayout(settings)
  return true
}

interface NumberSettingProps {
  id: string
  label: string
  value: number
  min: number
  max: number
  step: number
  integer?: boolean
  hint?: string
  onCommit: (value: number) => void
}

function NumberSetting({
  id,
  label,
  value,
  min,
  max,
  step,
  integer,
  hint,
  onCommit,
}: NumberSettingProps) {
  return (
    <div className="layout-settings-field">
      <label htmlFor={id}>{label}</label>
      <NumberField
        id={id}
        value={value}
        min={min}
        max={max}
        step={step}
        integer={integer}
        onCommit={(next) => {
          if (next !== null) onCommit(next)
        }}
      />
      {hint ? <small>{hint}</small> : null}
    </div>
  )
}

export function LayoutSettingsDialog({ open, ...props }: LayoutSettingsDialogProps) {
  return open ? <LayoutSettingsForm {...props} /> : null
}

function LayoutSettingsForm({
  value,
  busy = false,
  onClose,
  onApply,
}: Omit<LayoutSettingsDialogProps, 'open'>) {
  const { t } = useI18n()
  const [draft, setDraft] = useState<ElkLayoutSettings>(() => createElkLayoutSettingsDraft(value))
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  useModalFocusTrap(dialogRef, true)

  const update = (patch: Partial<Omit<ElkLayoutSettings, 'preset'>>) =>
    setDraft((current) => updateElkLayoutSetting(current, patch))

  return (
    <div
      className="layout-settings-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="layout-settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (!busy) onClose()
          }
        }}
      >
        <header className="layout-settings-header">
          <div className="layout-settings-heading">
            <SlidersHorizontal size={18} aria-hidden="true" />
            <div>
              <h2 id={titleId}>{t('layoutSettings.title')}</h2>
              <p id={descriptionId}>{t('layoutSettings.description')}</p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('layoutSettings.close')}
            title={t('layoutSettings.close')}
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="layout-settings-body">
          <fieldset className="layout-settings-section" disabled={busy}>
            <legend>{t('layoutSettings.presets')}</legend>
            <div className="layout-settings-presets">
              {PRESET_KEYS.map((preset) => (
                <label
                  key={preset}
                  className={`layout-settings-preset${draft.preset === preset ? ' is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="elk-layout-preset"
                    value={preset}
                    checked={draft.preset === preset}
                    onChange={() => setDraft((current) => selectElkLayoutPreset(current, preset))}
                  />
                  <span>
                    <strong>{t(PRESET_LABELS[preset])}</strong>
                    <small>{t(PRESET_DESCRIPTIONS[preset])}</small>
                  </span>
                </label>
              ))}
            </div>
            <div
              className="layout-settings-current"
              role="status"
              data-testid="layout-settings-preset"
            >
              {t('layoutSettings.currentPreset')}
              <strong>
                {draft.preset === 'custom'
                  ? t('layoutSettings.custom')
                  : t(PRESET_LABELS[draft.preset])}
              </strong>
            </div>
          </fieldset>

          <fieldset className="layout-settings-section" disabled={busy}>
            <legend>{t('layoutSettings.advanced')}</legend>
            <div className="layout-settings-grid">
              <div className="layout-settings-field">
                <label htmlFor="elk-layout-direction">{t('layoutSettings.direction')}</label>
                <select
                  id="elk-layout-direction"
                  value={draft.direction}
                  onChange={(event) =>
                    update({ direction: event.target.value as ElkLayoutSettings['direction'] })
                  }
                >
                  <option value="auto">{t('layoutSettings.direction.auto')}</option>
                  <option value="horizontal">{t('layoutSettings.direction.horizontal')}</option>
                  <option value="vertical">{t('layoutSettings.direction.vertical')}</option>
                </select>
              </div>
              <NumberSetting
                id="elk-layout-node-spacing"
                label={t('layoutSettings.nodeSpacing')}
                value={draft.nodeSpacing}
                min={24}
                max={160}
                step={4}
                onCommit={(nodeSpacing) => update({ nodeSpacing })}
              />
              <NumberSetting
                id="elk-layout-layer-spacing"
                label={t('layoutSettings.layerSpacing')}
                value={draft.layerSpacing}
                min={40}
                max={240}
                step={8}
                onCommit={(layerSpacing) => update({ layerSpacing })}
              />
              <NumberSetting
                id="elk-layout-edge-node-spacing"
                label={t('layoutSettings.edgeNodeSpacing')}
                value={draft.edgeNodeSpacing}
                min={16}
                max={160}
                step={4}
                onCommit={(edgeNodeSpacing) => update({ edgeNodeSpacing })}
              />
              <NumberSetting
                id="elk-layout-edge-edge-spacing"
                label={t('layoutSettings.edgeEdgeSpacing')}
                value={draft.edgeEdgeSpacing}
                min={8}
                max={128}
                step={4}
                onCommit={(edgeEdgeSpacing) => update({ edgeEdgeSpacing })}
              />
              <NumberSetting
                id="elk-layout-aspect-ratio"
                label={t('layoutSettings.aspectRatio')}
                value={draft.aspectRatio}
                min={0.4}
                max={4}
                step={0.1}
                onCommit={(aspectRatio) => update({ aspectRatio })}
              />
              <NumberSetting
                id="elk-layout-thoroughness"
                label={t('layoutSettings.thoroughness')}
                value={draft.thoroughness}
                min={1}
                max={50}
                step={1}
                integer
                onCommit={(thoroughness) => update({ thoroughness })}
              />
              <NumberSetting
                id="elk-layout-search-passes"
                label={t('layoutSettings.searchPasses')}
                value={draft.searchPasses}
                min={1}
                max={3}
                step={1}
                integer
                hint={t('layoutSettings.searchPassesHelp')}
                onCommit={(searchPasses) => update({ searchPasses })}
              />
            </div>
            <label className="layout-settings-check">
              <input
                type="checkbox"
                checked={draft.autoPick}
                onChange={(event) => update({ autoPick: event.target.checked })}
              />
              <span>
                <strong>{t('layoutSettings.autoPick')}</strong>
                <small>{t('layoutSettings.autoPickHint')}</small>
              </span>
            </label>
            <label className="layout-settings-check">
              <input
                type="checkbox"
                checked={draft.tidyWires}
                onChange={(event) => update({ tidyWires: event.target.checked })}
              />
              <span>
                <strong>{t('layoutSettings.tidyWires')}</strong>
                <small>{t('layoutSettings.tidyWiresHint')}</small>
              </span>
            </label>
          </fieldset>
        </div>

        <footer className="layout-settings-footer">
          <button
            type="button"
            className="layout-settings-cancel"
            disabled={busy}
            onClick={onClose}
          >
            {t('layoutSettings.cancel')}
          </button>
          <button
            type="button"
            className="layout-settings-apply"
            disabled={busy}
            onClick={() => onApply(normalizeElkLayoutSettings(draft))}
          >
            {t('layoutSettings.apply')}
          </button>
        </footer>
      </div>
    </div>
  )
}
