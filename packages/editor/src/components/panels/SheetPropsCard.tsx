import { useState } from 'react'
import { ArrowLeft, ArrowRight, Copy } from 'lucide-react'
import { SHEET_PAPER_SIZES, SHEET_SCALES, SHEET_STANDARDS, updateSheet } from '@elecanvs/ir'
import type { DiagramStandard, ElecanvsDocument, Sheet } from '@elecanvs/ir'
import { useI18n } from '../../i18n.js'

interface SheetPropsCardProps {
  doc: ElecanvsDocument
  sheets: Sheet[]
  activeSheetId: string
  onCommitDoc: (next: ElecanvsDocument) => void
  onDuplicateSheet: (sheetId: string) => void
  onReorderSheet: (sheetId: string, toIndex: number) => void
  onStatusMsg: (msg: string) => void
}

const SCALE_PATTERN = /^\d+(\.\d+)?:\d+(\.\d+)?$/

export function SheetPropsCard({
  doc,
  sheets,
  activeSheetId,
  onCommitDoc,
  onDuplicateSheet,
  onReorderSheet,
  onStatusMsg,
}: SheetPropsCardProps) {
  const { t } = useI18n()
  const sheet = sheets.find((s) => s.id === activeSheetId) ?? sheets[0]
  const [prevSheetId, setPrevSheetId] = useState<string | undefined>(sheet?.id)
  const [nameDraft, setNameDraft] = useState(sheet?.name ?? '')
  const [folioDraft, setFolioDraft] = useState(sheet?.folioNumber ?? '')
  const [descDraft, setDescDraft] = useState(sheet?.description ?? '')
  const [scaleDraft, setScaleDraft] = useState(sheet?.scale ?? '')

  if (!sheet) return null
  if (prevSheetId !== sheet.id) {
    setPrevSheetId(sheet.id)
    setNameDraft(sheet.name)
    setFolioDraft(sheet.folioNumber ?? '')
    setDescDraft(sheet.description ?? '')
    setScaleDraft(sheet.scale ?? '')
  }

  const patch = (
    changes: Parameters<typeof updateSheet>[2],
    msgKey: 'statusbar.sheetUpdated' = 'statusbar.sheetUpdated',
  ) => {
    onCommitDoc(updateSheet(doc, sheet.id, changes))
    onStatusMsg(t(msgKey, { id: sheet.id }))
  }

  const commitName = () => {
    const next = nameDraft.trim()
    if (!next) {
      setNameDraft(sheet.name)
      return
    }
    if (next === sheet.name) return
    patch({ name: next })
  }

  const commitFolio = () => {
    const next = folioDraft.trim()
    if (next === (sheet.folioNumber ?? '')) return
    patch({ folioNumber: next })
  }

  const commitDesc = () => {
    if (descDraft === (sheet.description ?? '')) return
    patch({ description: descDraft })
  }

  const commitScale = () => {
    const next = scaleDraft.trim()
    if (next === (sheet.scale ?? '')) return
    if (next !== '' && !SCALE_PATTERN.test(next)) {
      setScaleDraft(sheet.scale ?? '')
      onStatusMsg(t('sheetProps.scaleInvalid'))
      return
    }
    patch({ scale: next })
  }

  const index = sheets.findIndex((s) => s.id === sheet.id)

  return (
    <section className="sheet-props-card" aria-label={t('sheetProps.title')}>
      <div className="panel-title">{t('sheetProps.title')}</div>
      <div className="sheet-props-id">
        <span className="sheet-id-chip">{sheet.id}</span>
        <span>
          {t('sheetProps.folioShort', {
            folio: sheet.folioNumber?.trim() || String(index + 1).padStart(2, '0'),
          })}
        </span>
      </div>

      <div className="field">
        <label htmlFor="sheet-name-input">{t('sheetProps.name')}</label>
        <input
          id="sheet-name-input"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setNameDraft(sheet.name)
              e.currentTarget.blur()
            }
          }}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="sheet-folio-input">{t('sheetProps.folio')}</label>
          <input
            id="sheet-folio-input"
            value={folioDraft}
            placeholder={t('sheetProps.folioPlaceholder')}
            onChange={(e) => setFolioDraft(e.target.value)}
            onBlur={commitFolio}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="sheet-paper-select">{t('sheetProps.paper')}</label>
          <select
            id="sheet-paper-select"
            value={sheet.paperSize ?? ''}
            onChange={(e) => {
              const value = e.target.value
              if (value === '') {
                const next = updateSheet(doc, sheet.id, {})
                if (next.sheets) {
                  const idx = next.sheets.findIndex((s) => s.id === sheet.id)
                  if (idx >= 0) {
                    delete next.sheets[idx].paperSize
                    onCommitDoc(next)
                    onStatusMsg(t('statusbar.sheetUpdated', { id: sheet.id }))
                    return
                  }
                }
              }
              patch({ paperSize: value as Sheet['paperSize'] })
            }}
          >
            <option value="">{t('sheetProps.unset')}</option>
            {SHEET_PAPER_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="sheet-scale-input">{t('sheetProps.scale')}</label>
          <input
            id="sheet-scale-input"
            list="sheet-scale-options"
            value={scaleDraft}
            placeholder={t('sheetProps.scalePlaceholder')}
            onChange={(e) => setScaleDraft(e.target.value)}
            onBlur={commitScale}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setScaleDraft(sheet.scale ?? '')
                e.currentTarget.blur()
              }
            }}
          />
          <datalist id="sheet-scale-options">
            {SHEET_SCALES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div className="field">
          <label htmlFor="sheet-standard-select">{t('sheetProps.standard')}</label>
          <select
            id="sheet-standard-select"
            value={sheet.standard ?? ''}
            onChange={(e) => {
              const value = e.target.value
              if (value === '') {
                const next = updateSheet(doc, sheet.id, {})
                if (next.sheets) {
                  const idx = next.sheets.findIndex((s) => s.id === sheet.id)
                  if (idx >= 0) {
                    delete next.sheets[idx].standard
                    onCommitDoc(next)
                    onStatusMsg(t('statusbar.sheetUpdated', { id: sheet.id }))
                    return
                  }
                }
              }
              patch({ standard: value as DiagramStandard })
            }}
          >
            <option value="">{t('sheetProps.standardDefault', { standard: doc.standard })}</option>
            {SHEET_STANDARDS.map((std) => (
              <option key={std} value={std}>
                {std}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="field">
        <label htmlFor="sheet-desc-input">{t('sheetProps.description')}</label>
        <textarea
          id="sheet-desc-input"
          rows={2}
          value={descDraft}
          placeholder={t('sheetProps.descriptionPlaceholder')}
          onChange={(e) => setDescDraft(e.target.value)}
          onBlur={commitDesc}
        />
      </div>

      <div className="field">
        <span className="field-label">{t('sheetProps.actions')}</span>
        <div className="sheet-props-actions">
          <button type="button" className="btn" onClick={() => onDuplicateSheet(sheet.id)}>
            <Copy size={12} /> {t('sheetProps.duplicate')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={index <= 0}
            onClick={() => onReorderSheet(sheet.id, index - 1)}
          >
            <ArrowLeft size={12} /> {t('sheetProps.moveLeft')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={index < 0 || index >= sheets.length - 1}
            onClick={() => onReorderSheet(sheet.id, index + 1)}
          >
            <ArrowRight size={12} /> {t('sheetProps.moveRight')}
          </button>
        </div>
      </div>
      <div className="hint-box">{t('sheetProps.emptyNote')}</div>
    </section>
  )
}
