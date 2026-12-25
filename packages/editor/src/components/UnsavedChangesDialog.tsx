import { useRef } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { useI18n } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'

interface UnsavedChangesDialogProps {
  label: string
  busy: boolean
  onCancel: () => void
  onSaveAndContinue: () => void
  onDiscardAndContinue: () => void
}

export function UnsavedChangesDialog({
  label,
  busy,
  onCancel,
  onSaveAndContinue,
  onDiscardAndContinue,
}: UnsavedChangesDialogProps) {
  const { lt } = useI18n()
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocusTrap(dialogRef)

  return (
    <div
      className="unsaved-changes-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel()
      }}
    >
      <div
        ref={dialogRef}
        className="unsaved-changes-dialog"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="unsaved-changes-title"
        aria-describedby="unsaved-changes-description"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            if (!busy) onCancel()
          }
        }}
      >
        <div className="unsaved-changes-head">
          <div className="unsaved-changes-title-wrap">
            <AlertTriangle size={18} aria-hidden="true" />
            <h2 id="unsaved-changes-title" className="unsaved-changes-title">
              {lt('当前图纸有未保存修改')}
            </h2>
          </div>
          <button
            type="button"
            className="unsaved-changes-close"
            aria-label={lt('关闭')}
            disabled={busy}
            onClick={onCancel}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <p id="unsaved-changes-description" className="unsaved-changes-description">
          {lt(
            '即将替换为「{label}」。保存并继续会先保存当前图纸；放弃并继续会保留草稿和替换前快照。',
            { label },
          )}
        </p>
        <div className="unsaved-changes-actions">
          <button
            type="button"
            className="unsaved-changes-cancel"
            disabled={busy}
            onClick={onCancel}
          >
            {lt('取消')}
          </button>
          <button
            type="button"
            className="unsaved-changes-discard"
            disabled={busy}
            onClick={onDiscardAndContinue}
          >
            {busy ? lt('处理中…') : lt('放弃并继续')}
          </button>
          <button
            type="button"
            className="unsaved-changes-save"
            disabled={busy}
            onClick={onSaveAndContinue}
          >
            {busy ? lt('处理中…') : lt('保存并继续')}
          </button>
        </div>
      </div>
    </div>
  )
}
