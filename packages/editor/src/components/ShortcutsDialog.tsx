import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import type { MessageKey } from '../i18n.js'

interface ShortcutsDialogProps {
  open: boolean
  onClose: () => void
}

interface Row {
  keys: string[]
  label: MessageKey
}

const GROUPS: Array<{ title: MessageKey; rows: Row[] }> = [
  {
    title: 'shortcuts.groupEdit',
    rows: [
      { keys: ['⌘/Ctrl', 'Z'], label: 'shortcuts.undo' },
      { keys: ['⌘/Ctrl', 'Shift', 'Z'], label: 'shortcuts.redo' },
      { keys: ['Delete'], label: 'shortcuts.delete' },
      { keys: ['⌘/Ctrl', 'S'], label: 'shortcuts.save' },
      { keys: ['⌘/Ctrl', 'Shift', 'S'], label: 'shortcuts.saveProject' },
      { keys: ['Esc'], label: 'shortcuts.escape' },
      { keys: ['↑', '↓', '←', '→'], label: 'shortcuts.nudge' },
    ],
  },
  {
    title: 'shortcuts.groupView',
    rows: [
      { keys: ['⌘/Ctrl', '+'], label: 'shortcuts.zoomIn' },
      { keys: ['⌘/Ctrl', '−'], label: 'shortcuts.zoomOut' },
      { keys: ['⌘/Ctrl', '0'], label: 'shortcuts.zoomFit' },
      { keys: ['⌘/Ctrl', 'F'], label: 'shortcuts.find' },
      { keys: ['⌘/Ctrl', 'K'], label: 'shortcuts.commandPalette' },
      { keys: ['⌘/Ctrl', '\\'], label: 'shortcuts.focusMode' },
      { keys: ['G'], label: 'shortcuts.grid' },
      { keys: ['?'], label: 'shortcuts.help' },
    ],
  },
  {
    title: 'shortcuts.groupCanvas',
    rows: [
      { keys: ['Space', 'Drag'], label: 'shortcuts.pan' },
      { keys: ['Middle', 'Drag'], label: 'shortcuts.panMiddle' },
      { keys: ['Shift', 'Click'], label: 'shortcuts.multiSelect' },
      { keys: ['Alt', 'A'], label: 'shortcuts.align' },
    ],
  },
]

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDivElement>(null)
  useModalFocusTrap(dialogRef, open)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="shortcuts-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={t('shortcuts.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shortcuts-head">
          <div className="shortcuts-title">{t('shortcuts.title')}</div>
          <button
            type="button"
            className="icon-btn"
            data-autofocus
            aria-label={t('shortcuts.close')}
            title={t('shortcuts.close')}
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
        <div className="shortcuts-body">
          {GROUPS.map((group) => (
            <section key={group.title} className="shortcuts-group">
              <div className="shortcuts-group-title">{t(group.title)}</div>
              {group.rows.map((row) => (
                <div key={row.label} className="shortcuts-row">
                  <span className="shortcuts-keys">
                    {row.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </span>
                  <span className="shortcuts-label">{t(row.label)}</span>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
