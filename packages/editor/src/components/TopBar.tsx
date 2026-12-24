import { useRef, useState } from 'react'
import {
  Download,
  FilePlus2,
  History,
  ImageDown,
  Keyboard,
  Languages,
  LayoutGrid,
  Maximize2,
  Package,
  Redo2,
  Undo2,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { DocumentSourceKey, RouteMode, SampleKey } from '../constants.js'
import packageJson from '../../package.json'
import { useI18n } from '../i18n.js'

interface TopBarProps {
  sampleKey: DocumentSourceKey
  docTitle: string
  routeMode: RouteMode
  canUndo: boolean
  canRedo: boolean
  showGrid: boolean
  onNewCanvas: () => void
  onRenameDocument: (title: string) => void
  onSwitchSample: (key: SampleKey) => void
  onChangeRouteMode: (mode: RouteMode) => void
  onUndo: () => void
  onRedo: () => void
  onAutoLayout: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomToFit: () => void
  onExportSvg: () => void
  onExportPng: () => void
  onExportPdf: () => void
  onToggleGrid: () => void
  onShowShortcuts: () => void
  historyOpen: boolean
  onToggleHistory: () => void
  onSaveProject: () => void
}

export function TopBar({
  sampleKey,
  docTitle,
  routeMode,
  canUndo,
  canRedo,
  showGrid,
  onNewCanvas,
  onRenameDocument,
  onSwitchSample,
  onChangeRouteMode,
  onUndo,
  onRedo,
  onAutoLayout,
  onZoomIn,
  onZoomOut,
  onZoomToFit,
  onExportSvg,
  onExportPng,
  onExportPdf,
  onToggleGrid,
  onShowShortcuts,
  historyOpen,
  onToggleHistory,
  onSaveProject,
}: TopBarProps) {
  const { lang, t, toggleLang } = useI18n()
  const [titleDraft, setTitleDraft] = useState(docTitle)
  const [prevDocTitle, setPrevDocTitle] = useState(docTitle)
  const skipBlurCommitRef = useRef(false)

  if (prevDocTitle !== docTitle) {
    setPrevDocTitle(docTitle)
    setTitleDraft(docTitle)
  }

  const commitTitle = () => {
    const trimmed = titleDraft.trim()
    if (!trimmed) {
      setTitleDraft(docTitle)
      return
    }
    setTitleDraft(trimmed)
    if (trimmed !== docTitle) {
      onRenameDocument(trimmed)
    }
  }

  return (
    <header className="topbar">
      <div className="brand">
        <Zap size={18} color="#38bdf8" />
        <span>
          elecanvs <span className="brand-version">v{packageJson.version}</span>
        </span>
        <span className="brand-badge">dsh · MIT</span>
      </div>

      <div className="toolbar-group toolbar-main">
        <button className="tb-btn" onClick={onNewCanvas} title={t('topbar.newCanvasTitle')}>
          <FilePlus2 size={14} />
          <span>{t('topbar.newCanvas')}</span>
        </button>

        <input
          type="text"
          className="topbar-title-input"
          aria-label={t('topbar.docTitleAria')}
          title={t('topbar.docTitleTitle')}
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => {
            if (skipBlurCommitRef.current) {
              skipBlurCommitRef.current = false
              return
            }
            commitTitle()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              skipBlurCommitRef.current = true
              setTitleDraft(docTitle)
              e.currentTarget.blur()
            }
          }}
        />

        <select
          className="toolbar-select sample-select"
          value={sampleKey}
          aria-label={t('topbar.sampleAria')}
          onChange={(e) => {
            const val = e.target.value as DocumentSourceKey
            if (val !== 'custom') onSwitchSample(val)
          }}
        >
          {sampleKey === 'custom' && (
            <option value="custom">{t('topbar.sampleCurrent', { title: docTitle })}</option>
          )}
          <option value="10kv">{t('topbar.sample10kv')}</option>
          <option value="cabinet">{t('topbar.sampleCabinet')}</option>
          <option value="robotics">{t('topbar.sampleRobotics')}</option>
          <option value="ld-b10-field">{t('topbar.sampleLdB10')}</option>
          <option value="nested-cabinet">
            {lang === 'en' ? '3-layer Nested Cabinet' : '3 层嵌套控制柜'}
          </option>
        </select>

        <select
          className="toolbar-select route-select"
          value={routeMode}
          onChange={(e) => onChangeRouteMode(e.target.value as RouteMode)}
          title={t('topbar.routeTitle')}
        >
          <option value="manhattan">{t('topbar.routeManhattan')}</option>
          <option value="orth">{t('topbar.routeOrth')}</option>
          <option value="er">{t('topbar.routeEr')}</option>
        </select>
      </div>

      <div className="toolbar-group toolbar-actions">
        <button
          className="tb-btn icon-only"
          onClick={onUndo}
          disabled={!canUndo}
          title={t('topbar.undo')}
        >
          <Undo2 size={14} />
        </button>
        <button
          className="tb-btn icon-only"
          onClick={onRedo}
          disabled={!canRedo}
          title={t('topbar.redo')}
        >
          <Redo2 size={14} />
        </button>
        <button className="tb-btn" onClick={onAutoLayout} title={t('topbar.layoutTitle')}>
          <LayoutGrid size={14} />
          <span>{t('topbar.layout')}</span>
        </button>
        <button className="tb-btn icon-only" onClick={onZoomIn} title={t('topbar.zoomIn')}>
          <ZoomIn size={14} />
        </button>
        <button className="tb-btn icon-only" onClick={onZoomOut} title={t('topbar.zoomOut')}>
          <ZoomOut size={14} />
        </button>
        <button className="tb-btn icon-only" onClick={onZoomToFit} title={t('topbar.zoomFit')}>
          <Maximize2 size={14} />
        </button>
        <button
          className={`tb-btn icon-only ${showGrid ? 'active' : ''}`}
          onClick={onToggleGrid}
          title={t('topbar.gridTitle')}
          aria-label={showGrid ? t('topbar.gridOn') : t('topbar.gridOff')}
          aria-pressed={showGrid}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M1 4.5h12M1 9.5h12M4.5 1v12M9.5 1v12"
              stroke="currentColor"
              strokeWidth="1.2"
              fill="none"
            />
          </svg>
        </button>
        <button
          className="tb-btn icon-only"
          onClick={onShowShortcuts}
          title={t('topbar.shortcutsTitle')}
          aria-label={t('topbar.shortcuts')}
        >
          <Keyboard size={14} />
        </button>
        <button
          className={`tb-btn icon-only ${historyOpen ? 'active' : ''}`}
          onClick={onToggleHistory}
          title={t('topbar.historyTitle')}
          aria-label={t('topbar.history')}
          aria-pressed={historyOpen}
          data-testid="history-toggle-btn"
        >
          <History size={14} />
        </button>
        <button
          className="tb-btn icon-only"
          onClick={onSaveProject}
          title={t('topbar.saveProjectTitle')}
          aria-label={t('topbar.saveProject')}
          data-testid="topbar-save-project-btn"
        >
          <Package size={14} />
        </button>
        <button
          className="tb-btn lang-btn"
          onClick={toggleLang}
          title={t('topbar.languageTitle')}
          aria-label={t('topbar.languageTitle')}
          data-lang={lang}
        >
          <Languages size={14} />
          <span>{t('topbar.language')}</span>
        </button>
        <button className="tb-btn primary" onClick={onExportSvg} title={t('topbar.exportSvg')}>
          <Download size={14} />
          <span>SVG</span>
        </button>
        <button className="tb-btn primary" onClick={onExportPng} title={t('topbar.exportPng')}>
          <ImageDown size={14} />
          <span>PNG</span>
        </button>
        <button className="tb-btn primary" onClick={onExportPdf} title={t('topbar.exportPdf')}>
          <Download size={14} />
          <span>PDF</span>
        </button>
      </div>
    </header>
  )
}
