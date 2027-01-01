import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  ChevronDown,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  Focus,
  FolderOpen,
  History,
  Image as ImageIcon,
  Keyboard,
  Languages,
  LayoutGrid,
  LayoutTemplate,
  Moon,
  MoreHorizontal,
  Package,
  RefreshCw,
  Redo2,
  Save,
  Search,
  SlidersHorizontal,
  Sun,
  Type,
  Undo2,
  Waypoints,
  Zap,
} from 'lucide-react'
import packageJson from '../../package.json'
import type { DocumentSourceKey, RouteMode } from '../constants.js'
import { useI18n } from '../i18n.js'
import type { ThemeMode } from '../theme.js'
import { NumberField } from './NumberField.js'

interface TopBarProps {
  title: string
  onTitleChange: (value: string) => void
  sample: DocumentSourceKey
  onSampleChange: (value: DocumentSourceKey) => void
  routeMode: RouteMode
  onRouteModeChange: (value: RouteMode) => void
  wireClearance: number
  wireSpacing: number
  wireStrokeWidth?: number
  onWireSettingsChange: (patch: {
    wireClearance?: number
    wireSpacing?: number
    wireStrokeWidth?: number | null
  }) => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onAddText: () => void
  onOpenLayoutSettings: () => void
  onLayout: () => void
  onTidyWires: () => void
  layoutBusy: boolean
  onExportSvg: () => void
  onExportPng: () => void
  onExportPdf: () => void
  onExportPagePdf: () => void
  historyOpen: boolean
  onToggleHistory: () => void
  onSaveProject: () => void
  onQuickSave: () => void
  saveBusy: boolean
  onRefreshDrawing: () => void
  onToggleLanguage: () => void
  onOpenShortcuts: () => void
  onNewCanvas: () => void
  onOpenTemplates: () => void
  onOpenImportExport: () => void
  onOpenCommands: () => void
  onToggleFocusMode: () => void
  focusMode: boolean
  theme: ThemeMode
  onToggleTheme: () => void
}

interface TopBarLayoutActionsProps {
  onOpenLayoutSettings: () => void
  onLayout: () => void
  onTidyWires: () => void
  layoutBusy: boolean
  runMenuAction: (action: () => void) => void
}

/** Layout entries shared by the More menu and its interaction tests. */
export function TopBarLayoutActions({
  onOpenLayoutSettings,
  onLayout,
  onTidyWires,
  layoutBusy,
  runMenuAction,
}: TopBarLayoutActionsProps) {
  const { t } = useI18n()
  return (
    <>
      <button
        type="button"
        role="menuitem"
        data-testid="topbar-layout-settings"
        onClick={() => runMenuAction(onOpenLayoutSettings)}
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span>{t('topbar.layoutSettings')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="topbar-layout"
        disabled={layoutBusy}
        onClick={() => runMenuAction(onLayout)}
      >
        <LayoutGrid size={15} aria-hidden="true" />
        <span>{layoutBusy ? t('topbar.layoutBusy') : t('topbar.layoutTitle')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        data-testid="topbar-tidy-wires"
        disabled={layoutBusy}
        onClick={() => runMenuAction(onTidyWires)}
      >
        <Waypoints size={15} aria-hidden="true" />
        <span>{layoutBusy ? t('topbar.tidyWiresBusy') : t('topbar.tidyWiresTitle')}</span>
      </button>
    </>
  )
}

export function TopBar({
  title,
  onTitleChange,
  sample,
  onSampleChange,
  routeMode,
  onRouteModeChange,
  wireClearance,
  wireSpacing,
  wireStrokeWidth,
  onWireSettingsChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAddText,
  onOpenLayoutSettings,
  onLayout,
  onTidyWires,
  layoutBusy,
  onExportSvg,
  onExportPng,
  onExportPdf,
  onExportPagePdf,
  historyOpen,
  onToggleHistory,
  onSaveProject,
  onQuickSave,
  saveBusy,
  onRefreshDrawing,
  onToggleLanguage,
  onOpenShortcuts,
  onNewCanvas,
  onOpenTemplates,
  onOpenImportExport,
  onOpenCommands,
  onToggleFocusMode,
  focusMode,
  theme,
  onToggleTheme,
}: TopBarProps) {
  const { t, lang } = useI18n()
  const saveLabel = lang === 'en' ? 'Save' : '保存'
  const savingLabel = lang === 'en' ? 'Saving…' : '保存中…'
  const quickSaveTitle =
    lang === 'en'
      ? 'Save the current drawing to a local folder; export a project package when unavailable'
      : '保存当前图纸到本地文件夹；不支持时导出项目包'
  const refreshLabel = lang === 'en' ? 'Refresh drawing' : '刷新图纸'
  const refreshTitle =
    lang === 'en'
      ? 'Re-render the canvas from the current drawing data and fit the view'
      : '按当前图纸数据重新渲染画布并适配视图'
  const [draftTitleOverride, setDraftTitleOverride] = useState<string | null>(null)
  const draftTitle = draftTitleOverride ?? title
  const [exportOpen, setExportOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [wireOpen, setWireOpen] = useState(false)
  const wireTriggerRef = useRef<HTMLButtonElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const exportTriggerRef = useRef<HTMLButtonElement>(null)
  const moreTriggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!exportOpen && !moreOpen && !wireOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) {
        setExportOpen(false)
        setMoreOpen(false)
        setWireOpen(false)
      }
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (exportOpen) {
        setExportOpen(false)
        exportTriggerRef.current?.focus()
      }
      if (moreOpen) {
        setMoreOpen(false)
        moreTriggerRef.current?.focus()
      }
      if (wireOpen) {
        setWireOpen(false)
        wireTriggerRef.current?.focus()
      }
      event.preventDefault()
      event.stopPropagation()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [exportOpen, moreOpen, wireOpen])

  const commitTitle = () => {
    const next = draftTitle.trim() || t('sheet.defaultName')
    setDraftTitleOverride(null)
    if (next !== title) onTitleChange(next)
  }

  const closeMenus = () => {
    setExportOpen(false)
    setMoreOpen(false)
    setWireOpen(false)
  }

  const runMenuAction = (action: () => void) => {
    closeMenus()
    action()
  }

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    )
    if (items.length === 0) return
    event.preventDefault()
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowDown'
            ? (currentIndex + 1 + items.length) % items.length
            : (currentIndex - 1 + items.length) % items.length
    items[nextIndex]?.focus()
  }

  return (
    <header className="topbar" ref={headerRef}>
      <div className="brand">
        <span className="brand-mark">
          <Zap size={14} aria-hidden="true" />
        </span>
        <span className="brand-name">elecanvs</span>
        <span className="brand-version">v{packageJson.version}</span>
      </div>

      <div className="toolbar-group toolbar-main">
        <div className="toolbar-group toolbar-new-group">
          <button
            type="button"
            className="tb-btn btn-open-templates"
            onClick={onNewCanvas}
            title={t('topbar.newCanvasTitle')}
          >
            <FilePlus2 size={15} aria-hidden="true" />
            <span>{t('topbar.newCanvas')}</span>
          </button>
        </div>

        <input
          className="topbar-title-input"
          aria-label={t('topbar.docTitleAria')}
          title={t('topbar.docTitleTitle')}
          value={draftTitle}
          onChange={(event) => setDraftTitleOverride(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitTitle()
              event.currentTarget.blur()
            }
          }}
        />

        <select
          className="toolbar-select sample-select"
          aria-label={t('topbar.sampleAria')}
          title={
            sample === 'custom' ? t('topbar.sampleCurrent', { title }) : t('topbar.sampleAria')
          }
          value={sample}
          onChange={(event) => onSampleChange(event.target.value as DocumentSourceKey)}
        >
          <option value="10kv">{t('topbar.sample10kv')}</option>
          <option value="cabinet">{t('topbar.sampleCabinet')}</option>
          <option value="robotics">{t('topbar.sampleRobotics')}</option>
          <option value="ld-b10-field">{t('topbar.sampleLdB10')}</option>
          <option value="nested-cabinet">{t('topbar.sampleNested')}</option>
          <option value="custom">{t('topbar.sampleCurrent', { title })}</option>
        </select>

        <select
          className="toolbar-select route-select"
          aria-label={t('topbar.routeTitle')}
          title={t('topbar.routeTitle')}
          value={routeMode}
          onChange={(event) => onRouteModeChange(event.target.value as RouteMode)}
        >
          <option value="manhattan">{t('topbar.routeManhattan')}</option>
          <option value="orth">{t('topbar.routeOrth')}</option>
          <option value="er">{t('topbar.routeEr')}</option>
        </select>
        <span className="wire-settings-anchor">
          <button
            ref={wireTriggerRef}
            type="button"
            className={`tb-btn icon-only${wireOpen ? ' is-active' : ''}`}
            data-testid="wire-settings-trigger"
            aria-label={lang === 'en' ? 'Wire routing settings' : '走线设置'}
            aria-haspopup="dialog"
            aria-expanded={wireOpen}
            title={lang === 'en' ? 'Wire routing settings' : '走线设置'}
            onClick={() => {
              setWireOpen((open) => !open)
              setExportOpen(false)
              setMoreOpen(false)
            }}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
          </button>
          {wireOpen && (
            <div
              className="topbar-menu wire-settings-popover"
              role="dialog"
              aria-label={lang === 'en' ? 'Wire routing settings' : '走线设置'}
            >
              <strong>{lang === 'en' ? 'Wire routing settings' : '走线设置'}</strong>
              <label>
                <span>{lang === 'en' ? 'Safety clearance (px)' : '安全距离 (px)'}</span>
                <NumberField
                  data-testid="wire-clearance-input"
                  aria-label={lang === 'en' ? 'Safety clearance' : '安全距离'}
                  min={0}
                  max={32}
                  step={1}
                  live
                  value={wireClearance}
                  onCommit={(value) => {
                    if (value !== null) onWireSettingsChange({ wireClearance: value })
                  }}
                />
              </label>
              <label>
                <span>{lang === 'en' ? 'Wire spacing (px)' : '导线间距 (px)'}</span>
                <NumberField
                  data-testid="wire-spacing-input"
                  aria-label={lang === 'en' ? 'Wire spacing' : '导线间距'}
                  min={4}
                  max={48}
                  step={1}
                  live
                  value={wireSpacing}
                  onCommit={(value) => {
                    if (value !== null) onWireSettingsChange({ wireSpacing: value })
                  }}
                />
              </label>
              <label>
                <span>{lang === 'en' ? 'Default wire width (px)' : '默认线宽 (px)'}</span>
                <NumberField
                  data-testid="wire-stroke-input"
                  aria-label={lang === 'en' ? 'Default wire width' : '默认线宽'}
                  min={0.5}
                  max={12}
                  step={0.1}
                  live
                  allowEmpty
                  placeholder="1.8 / 2.4"
                  value={wireStrokeWidth ?? null}
                  onCommit={(value) => onWireSettingsChange({ wireStrokeWidth: value })}
                />
              </label>
              <button
                type="button"
                className="tb-btn wire-settings-reset"
                data-testid="wire-settings-reset"
                onClick={() =>
                  onWireSettingsChange({
                    wireClearance: 2,
                    wireSpacing: 16,
                    wireStrokeWidth: null,
                  })
                }
              >
                {lang === 'en' ? 'Restore defaults' : '恢复默认'}
              </button>
              <small>
                {lang === 'en'
                  ? 'Clearance: distance kept from other components. Spacing: preferred gap between parallel wire runs. Width blank: 1.8 px (power 2.4 px).'
                  : '安全距离：导线与其它元件保持的最小间距；导线间距：平行导线走线的网格步距；线宽留空按信号类型 1.8 / 2.4 px。'}
              </small>
            </div>
          )}
        </span>
      </div>

      <div className="toolbar-group toolbar-actions">
        <button
          type="button"
          className="tb-btn icon-only"
          onClick={onUndo}
          disabled={!canUndo}
          title={t('topbar.undo')}
          aria-label={t('topbar.undo')}
        >
          <Undo2 size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="tb-btn icon-only"
          onClick={onRedo}
          disabled={!canRedo}
          title={t('topbar.redo')}
          aria-label={t('topbar.redo')}
        >
          <Redo2 size={15} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="tb-btn add-text-btn"
          data-testid="topbar-add-text"
          onClick={onAddText}
          title={t('palette.textToolTitle')}
          aria-label={t('palette.textToolTitle')}
        >
          <Type size={14} aria-hidden="true" />
          <span>{t('topbar.addText')}</span>
        </button>

        <button
          type="button"
          className="tb-btn command-trigger"
          onClick={onOpenCommands}
          title={t('topbar.commandsTitle')}
          aria-label={t('topbar.commandsTitle')}
        >
          <Search size={14} aria-hidden="true" />
          <span className="command-trigger-label">{t('topbar.commands')}</span>
          <kbd>⌘K</kbd>
        </button>

        <div className="topbar-menu-wrap">
          <button
            ref={exportTriggerRef}
            type="button"
            className="tb-btn primary export-trigger"
            data-testid="export-menu-btn"
            aria-haspopup="menu"
            aria-expanded={exportOpen}
            title={t('topbar.export')}
            onClick={() => {
              setExportOpen((open) => !open)
              setMoreOpen(false)
            }}
          >
            <Download size={15} aria-hidden="true" />
            <span>{t('topbar.export')}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </button>
          {exportOpen && (
            <div
              className="topbar-menu export-menu"
              role="menu"
              aria-label={t('topbar.export')}
              onKeyDown={handleMenuKeyDown}
            >
              <button
                type="button"
                role="menuitem"
                autoFocus
                title={t('topbar.exportSvg')}
                onClick={() => runMenuAction(onExportSvg)}
              >
                <FileCode2 size={15} aria-hidden="true" />
                <span>{t('topbar.exportSvg')}</span>
                <small>SVG</small>
              </button>
              <button
                type="button"
                role="menuitem"
                title={t('topbar.exportPagePdf')}
                onClick={() => runMenuAction(onExportPagePdf)}
              >
                <FileText size={15} aria-hidden="true" />
                <span>{t('topbar.exportPagePdf')}</span>
                <small>PDF</small>
              </button>
              <button
                type="button"
                role="menuitem"
                title={t('topbar.exportPng')}
                onClick={() => runMenuAction(onExportPng)}
              >
                <ImageIcon size={15} aria-hidden="true" />
                <span>{t('topbar.exportPng')}</span>
                <small>PNG</small>
              </button>
              <button
                type="button"
                role="menuitem"
                title={t('topbar.exportPdf')}
                onClick={() => runMenuAction(onExportPdf)}
              >
                <FileText size={15} aria-hidden="true" />
                <span>{t('topbar.exportPdf')}</span>
                <small>PDF</small>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="tb-btn icon-only history-toggle-btn"
          data-testid="history-toggle-btn"
          onClick={onToggleHistory}
          aria-pressed={historyOpen}
          title={t('topbar.historyTitle')}
          aria-label={t('topbar.historyTitle')}
        >
          <History size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="tb-btn primary topbar-quick-save-btn"
          data-testid="topbar-quick-save-btn"
          onClick={onQuickSave}
          disabled={saveBusy}
          title={saveBusy ? savingLabel : quickSaveTitle}
          aria-label={saveBusy ? savingLabel : quickSaveTitle}
        >
          <Save size={15} aria-hidden="true" />
          <span>{saveBusy ? savingLabel : saveLabel}</span>
        </button>
        <button
          type="button"
          className="tb-btn topbar-refresh-drawing-btn"
          data-testid="topbar-refresh-drawing-btn"
          onClick={onRefreshDrawing}
          title={refreshTitle}
          aria-label={refreshTitle}
        >
          <RefreshCw size={15} aria-hidden="true" />
          <span>{refreshLabel}</span>
        </button>
        <button
          type="button"
          className="tb-btn icon-only topbar-save-project-btn"
          data-testid="topbar-save-project-btn"
          onClick={onSaveProject}
          title={t('topbar.saveProjectTitle')}
          aria-label={t('topbar.saveProjectTitle')}
        >
          <Package size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="tb-btn lang-btn"
          data-lang={lang}
          onClick={onToggleLanguage}
          title={t('topbar.languageTitle')}
          aria-label={t('topbar.languageTitle')}
        >
          <Languages size={14} aria-hidden="true" />
          <span>{t('topbar.language')}</span>
        </button>

        <div className="topbar-menu-wrap">
          <button
            ref={moreTriggerRef}
            type="button"
            className={`tb-btn icon-only${moreOpen ? ' is-active' : ''}`}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            title={t('topbar.moreTitle')}
            aria-label={t('topbar.moreTitle')}
            onClick={() => {
              setMoreOpen((open) => !open)
              setExportOpen(false)
            }}
          >
            <MoreHorizontal size={17} aria-hidden="true" />
          </button>
          {moreOpen && (
            <div
              className="topbar-menu more-menu"
              role="menu"
              aria-label={t('topbar.moreTitle')}
              onKeyDown={handleMenuKeyDown}
            >
              <button
                type="button"
                role="menuitem"
                autoFocus
                onClick={() => runMenuAction(onOpenTemplates)}
              >
                <LayoutTemplate size={15} aria-hidden="true" />
                <span>{t('topbar.templates')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => runMenuAction(onOpenImportExport)}
              >
                <FolderOpen size={15} aria-hidden="true" />
                <span>{t('topbar.importExport')}</span>
              </button>
              <TopBarLayoutActions
                onOpenLayoutSettings={onOpenLayoutSettings}
                onLayout={onLayout}
                onTidyWires={onTidyWires}
                layoutBusy={layoutBusy}
                runMenuAction={runMenuAction}
              />
              <div className="topbar-menu-separator" role="separator" />
              <button type="button" role="menuitem" onClick={() => runMenuAction(onOpenShortcuts)}>
                <Keyboard size={15} aria-hidden="true" />
                <span>{t('topbar.shortcutsTitle')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={focusMode ? 'is-selected' : undefined}
                onClick={() => runMenuAction(onToggleFocusMode)}
              >
                <Focus size={15} aria-hidden="true" />
                <span>{t('topbar.focusMode')}</span>
                <kbd>⌘\\</kbd>
              </button>
              <button type="button" role="menuitem" onClick={() => runMenuAction(onToggleTheme)}>
                {theme === 'light' ? (
                  <Moon size={15} aria-hidden="true" />
                ) : (
                  <Sun size={15} aria-hidden="true" />
                )}
                <span>
                  {theme === 'light' ? t('topbar.themeToDark') : t('topbar.themeToLight')}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
