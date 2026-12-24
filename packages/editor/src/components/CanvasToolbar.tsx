import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
} from 'lucide-react'
import type { AlignMode, DistributeAxis } from '../canvasOps.js'
import { useI18n } from '../i18n.js'

interface CanvasToolbarProps {
  selectedCount: number
  onAlign: (mode: AlignMode) => void
  onDistribute: (axis: DistributeAxis) => void
}

const ALIGN_BUTTONS: Array<{ mode: AlignMode; key: string; Icon: typeof AlignStartVertical }> = [
  { mode: 'left', key: 'align.left', Icon: AlignStartVertical },
  { mode: 'centerH', key: 'align.centerH', Icon: AlignCenterVertical },
  { mode: 'right', key: 'align.right', Icon: AlignEndVertical },
  { mode: 'top', key: 'align.top', Icon: AlignStartHorizontal },
  { mode: 'middleV', key: 'align.middleV', Icon: AlignCenterHorizontal },
  { mode: 'bottom', key: 'align.bottom', Icon: AlignEndHorizontal },
]

export function CanvasToolbar({ selectedCount, onAlign, onDistribute }: CanvasToolbarProps) {
  const { t } = useI18n()
  const disabled = selectedCount < 2
  const distributeDisabled = selectedCount < 3
  if (selectedCount < 2) return null

  return (
    <div className="align-bar" role="toolbar" aria-label={t('align.barLabel')}>
      <span className={`align-count ${selectedCount > 0 ? 'has-selection' : ''}`}>
        {selectedCount > 0 ? t('align.selected', { n: selectedCount }) : t('align.hint')}
      </span>
      <div className="align-btn-group">
        {ALIGN_BUTTONS.map(({ mode, key, Icon }) => (
          <button
            key={mode}
            type="button"
            className="align-btn"
            data-align={mode}
            disabled={disabled}
            title={t(key as Parameters<typeof t>[0])}
            aria-label={t(key as Parameters<typeof t>[0])}
            onClick={() => onAlign(mode)}
          >
            <Icon size={13} />
          </button>
        ))}
      </div>
      <span className="align-sep" aria-hidden="true" />
      <div className="align-btn-group">
        <button
          type="button"
          className="align-btn"
          data-align="distribute-h"
          disabled={distributeDisabled}
          title={t('align.distributeH')}
          aria-label={t('align.distributeH')}
          onClick={() => onDistribute('h')}
        >
          <AlignHorizontalDistributeCenter size={13} />
        </button>
        <button
          type="button"
          className="align-btn"
          data-align="distribute-v"
          disabled={distributeDisabled}
          title={t('align.distributeV')}
          aria-label={t('align.distributeV')}
          onClick={() => onDistribute('v')}
        >
          <AlignVerticalDistributeCenter size={13} />
        </button>
      </div>
    </div>
  )
}
