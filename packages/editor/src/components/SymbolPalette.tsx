import './SymbolPalette.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import {
  CUSTOM_SYMBOL_CATEGORY,
  PALETTE_GROUP_ORDER,
  SINGLE_ENDPOINT_SYMBOL_ID,
  SYMBOL_LIBRARY,
  VERTICAL_BUSBAR_SYMBOL_ID,
  buildDeviceSvgDataUrl,
  getCategoryLabel,
  getPaletteSectionId,
  getSymbolCategoryGroup,
  getSymbolCategoryOrder,
  listSymbolCategories,
  searchSymbols,
  type PaletteGroupId,
  type SymbolDefinition,
} from '@elecanvs/symbols'
import { importSymbolFile } from '@elecanvs/symbols/bulk-import'
import type { DiagramDomain, DiagramStandard } from '@elecanvs/ir'
import {
  ChevronDown,
  History,
  Info,
  SlidersHorizontal,
  Star,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react'
import { useI18n } from '../i18n.js'
import type { MessageKey } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import {
  isPermanentCustomSymbol,
  readHiddenSymbolIds,
  writeHiddenSymbolIds,
} from '../symbolLibraryState.js'

const FAVORITES_KEY = 'elecanvs.favorites'
const RECENT_KEY = 'elecanvs.recent'
const COLLAPSED_GROUPS_KEY = 'elecanvs.palette.collapsedGroups'
const RECENT_LIMIT = 8
const GROUP_ORDER = PALETTE_GROUP_ORDER

const GROUP_LABEL_KEYS: Record<PaletteGroupId, MessageKey> = {
  power: 'palette.groups.power',
  control: 'palette.groups.control',
  electronics: 'palette.groups.electronics',
  cabinet: 'palette.groups.cabinet',
  custom: 'palette.groups.custom',
  deleted: 'palette.groups.deleted',
  recent: 'palette.groups.recent',
}

/** Palette preview; the bare single endpoint has no SVG body, so draw its terminal dot. */
const VERTICAL_BUSBAR_CARD_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 104 72"><g font-size="11" font-weight="700" fill="#111827" text-anchor="middle"><text x="26" y="11">N</text><text x="56" y="11">L1</text></g><g fill="none" stroke="#111827" stroke-width="2.2" stroke-linecap="round"><line x1="26" y1="15" x2="26" y2="70"/><line x1="56" y1="15" x2="56" y2="70"/><line x1="56" y1="34" x2="102" y2="34"/><line x1="26" y1="40" x2="102" y2="40"/><line x1="56" y1="54" x2="102" y2="54"/><line x1="26" y1="60" x2="102" y2="60"/></g><g fill="#111827"><circle cx="56" cy="34" r="3"/><circle cx="26" cy="40" r="3"/><circle cx="56" cy="54" r="3"/><circle cx="26" cy="60" r="3"/></g></svg>`
const VERTICAL_BUSBAR_CARD_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(VERTICAL_BUSBAR_CARD_SVG)}`

function SymbolPreview({ symbol, detail = false }: { symbol: SymbolDefinition; detail?: boolean }) {
  if (symbol.id === SINGLE_ENDPOINT_SYMBOL_ID) {
    return (
      <span
        className={`symbol-endpoint-preview${detail ? ' is-detail' : ''}`}
        role="img"
        aria-label={symbol.name}
      />
    )
  }
  if (symbol.id === VERTICAL_BUSBAR_SYMBOL_ID && !detail) {
    // The real body is tall and narrow; the 56×36 card uses a compact crop of the same rails.
    return <img src={VERTICAL_BUSBAR_CARD_URL} alt={symbol.name} />
  }
  return <img src={buildDeviceSvgDataUrl(symbol, symbol.defaultTagPrefix)} alt={symbol.name} />
}

/** Imported external files are kept compact (longest side in editor units). */
const IMPORT_MAX_SIZE = 96
const EXTERNAL_IMPORT_EXT = /\.(kicad_sym|elmt|svg)$/i

interface PaletteGroupSection {
  category: string | null
  symbols: SymbolDefinition[]
}

interface PaletteGroup {
  id: PaletteGroupId
  sections: PaletteGroupSection[]
}

interface SymbolPaletteProps {
  customSymbols: SymbolDefinition[]
  onAddSymbol: (symbolId: string) => void
  onAddText: () => void
  onAddNotePoint: () => void
  onImportCustomSymbols: (inputs: unknown[]) => void
  onRemoveCustomSymbol: (id: string) => void
}

function readStringList(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function readFavorites(): string[] {
  return readStringList(FAVORITES_KEY)
}

function readRecent(): string[] {
  return readStringList(RECENT_KEY)
}

function readCollapsedGroups(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_GROUPS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'boolean') result[key] = value
    }
    return result
  } catch {
    return {}
  }
}

const DOMAIN_LABELS: Record<string, { zh: string; en: string }> = {
  'power-secondary': { zh: '电力二次', en: 'Power secondary' },
  'robotics-harness': { zh: '机器人线束', en: 'Robotics harness' },
  hybrid: { zh: '通用 / 混合', en: 'General / Hybrid' },
}

export function SymbolPalette({
  customSymbols,
  onAddSymbol,
  onAddText,
  onAddNotePoint,
  onImportCustomSymbols,
  onRemoveCustomSymbol,
}: SymbolPaletteProps) {
  const { lang, t } = useI18n()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [standard, setStandard] = useState<DiagramStandard | ''>('')
  const [domain, setDomain] = useState<DiagramDomain | ''>('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [favorites, setFavorites] = useState<string[]>(() => readFavorites())
  const [recentOnly, setRecentOnly] = useState(false)
  const [recent, setRecent] = useState<string[]>(() => readRecent())
  const [detailId, setDetailId] = useState<string | null>(null)
  const [importMsg, setImportMsg] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [collapsedGroups, setCollapsedGroups] =
    useState<Record<string, boolean>>(readCollapsedGroups)
  const [hiddenSymbolIds, setHiddenSymbolIds] = useState<string[]>(() => readHiddenSymbolIds())
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const detailDialogRef = useRef<HTMLDivElement>(null)

  const library = useMemo(() => [...customSymbols, ...SYMBOL_LIBRARY], [customSymbols])
  const registeredIds = useMemo(() => new Set(customSymbols.map((s) => s.id)), [customSymbols])
  const customIds = useMemo(
    () =>
      new Set(
        customSymbols
          .filter((symbol) => isPermanentCustomSymbol(symbol.id, registeredIds))
          .map((symbol) => symbol.id),
      ),
    [customSymbols, registeredIds],
  )
  const hiddenSet = useMemo(() => new Set(hiddenSymbolIds), [hiddenSymbolIds])
  const favoriteSet = useMemo(() => new Set(favorites), [favorites])
  const knownIds = useMemo(() => new Set(library.map((symbol) => symbol.id)), [library])
  const activeFavorites = useMemo(
    () => favorites.filter((id) => knownIds.has(id)),
    [favorites, knownIds],
  )
  const activeRecent = useMemo(() => recent.filter((id) => knownIds.has(id)), [recent, knownIds])

  useEffect(() => {
    try {
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites))
    } catch {
      // ignore storage failures
    }
  }, [favorites])

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent))
    } catch {
      // ignore storage failures
    }
  }, [recent])

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(collapsedGroups))
    } catch {
      // ignore storage failures
    }
  }, [collapsedGroups])

  useEffect(() => {
    writeHiddenSymbolIds(hiddenSymbolIds)
  }, [hiddenSymbolIds])

  const markRecent = (id: string) => {
    setRecent((prev) => [id, ...prev.filter((item) => item !== id)].slice(0, RECENT_LIMIT))
  }

  /** Add a symbol to the canvas and move it to the front of the recent list. */
  const addSymbol = (id: string) => {
    markRecent(id)
    onAddSymbol(id)
  }

  const detailSymbol = useMemo(
    () => (detailId ? library.find((s) => s.id === detailId) : undefined),
    [detailId, library],
  )

  // Close the details dialog with Escape (capture phase so the global shortcut handler stays out of it).
  useEffect(() => {
    if (!detailSymbol) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setDetailId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [detailSymbol])

  const categories = useMemo(() => listSymbolCategories(library), [library])

  const hits = useMemo(() => {
    const list = searchSymbols(library, {
      query,
      category: category || undefined,
      standard: standard || undefined,
      domain: domain || undefined,
      onlyIds: favoritesOnly ? activeFavorites : recentOnly ? activeRecent : undefined,
      limit: 500,
    })
    // For an empty query the panel shows the recency order instead of A–Z.
    let ordered = list
    if (recentOnly && !favoritesOnly && !query.trim()) {
      const order = new Map(activeRecent.map((id, index) => [id, index]))
      ordered = [...list].sort(
        (a, b) => (order.get(a.symbol.id) ?? 999) - (order.get(b.symbol.id) ?? 999),
      )
    }
    // Favorites always lead their category while preserving search/recency order.
    return [...ordered].sort(
      (a, b) => Number(favoriteSet.has(b.symbol.id)) - Number(favoriteSet.has(a.symbol.id)),
    )
  }, [
    library,
    query,
    category,
    standard,
    domain,
    favoritesOnly,
    activeFavorites,
    recentOnly,
    activeRecent,
    favoriteSet,
  ])

  const groupedSymbols = useMemo<PaletteGroup[]>(() => {
    if (hits.length === 0) return []
    if (recentOnly && !favoritesOnly) {
      return [
        {
          id: 'recent',
          sections: [{ category: null, symbols: hits.map((hit) => hit.symbol) }],
        },
      ]
    }

    const groups = new Map<PaletteGroupId, Map<string, PaletteGroupSection>>()
    for (const hit of hits) {
      const symbol = hit.symbol
      const groupId = hiddenSet.has(symbol.id)
        ? 'deleted'
        : customIds.has(symbol.id) || symbol.category === CUSTOM_SYMBOL_CATEGORY
          ? 'custom'
          : getSymbolCategoryGroup(symbol.category)
      const sectionId = groupId === 'deleted' ? '' : getPaletteSectionId(symbol.category)
      const sections = groups.get(groupId) ?? new Map<string, PaletteGroupSection>()
      const section = sections.get(sectionId) ?? { category: sectionId, symbols: [] }
      section.symbols.push(symbol)
      sections.set(sectionId, section)
      groups.set(groupId, sections)
    }

    const result: PaletteGroup[] = []
    for (const id of GROUP_ORDER) {
      const sections = groups.get(id)
      if (!sections) continue
      const ordered = Array.from(sections.values()).sort(
        (a, b) =>
          getSymbolCategoryOrder(a.category ?? '') - getSymbolCategoryOrder(b.category ?? ''),
      )
      result.push({ id, sections: ordered })
    }
    return result
  }, [hits, customIds, hiddenSet, favoritesOnly, recentOnly])

  const hasActiveFilter = Boolean(
    query.trim() || category || standard || domain || favoritesOnly || recentOnly,
  )

  const clearFilters = () => {
    setQuery('')
    setCategory('')
    setStandard('')
    setDomain('')
    setFavoritesOnly(false)
    setRecentOnly(false)
  }

  const toggleFavorite = (id: string) => {
    setFavorites((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]))
  }

  const toggleGroup = (id: PaletteGroupId) => {
    setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const hideSymbol = (id: string) => {
    setHiddenSymbolIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }

  const restoreSymbol = (id: string) => {
    setHiddenSymbolIds((prev) => prev.filter((item) => item !== id))
  }

  const displayName = (sym: SymbolDefinition) =>
    lang === 'en' ? (sym.nameEn ?? sym.name) : sym.name

  const groupLabel = (id: PaletteGroupId) => t(GROUP_LABEL_KEYS[id])

  const handleFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return
    const inputs: unknown[] = []
    const failures: string[] = []
    for (const file of files) {
      try {
        const text = await file.text()
        if (EXTERNAL_IMPORT_EXT.test(file.name)) {
          // KiCad .kicad_sym, QElectroTech .elmt and SVG are converted by the
          // shared bulk-import engine into regular custom symbols.
          const result = importSymbolFile(
            { path: file.name, content: text },
            { categoryLabel: CUSTOM_SYMBOL_CATEGORY, maxSize: IMPORT_MAX_SIZE },
          )
          inputs.push(...result.symbols)
          for (const rejection of result.rejected) {
            failures.push(`${file.name}: ${rejection.message}`)
          }
          continue
        }
        const parsed = JSON.parse(text) as unknown
        if (Array.isArray(parsed)) inputs.push(...parsed)
        else if (
          parsed &&
          typeof parsed === 'object' &&
          Array.isArray((parsed as { symbols?: unknown }).symbols)
        )
          inputs.push(...(parsed as { symbols: unknown[] }).symbols)
        else inputs.push(parsed)
      } catch (error) {
        failures.push(`${file.name}: ${(error as Error).message}`)
      }
    }
    if (inputs.length > 0) onImportCustomSymbols(inputs)
    if (failures.length > 0) setImportMsg(failures.join('; '))
    else if (inputs.length === 0) setImportMsg(t('palette.importedNothing'))
    else setImportMsg('')
  }

  const renderCards = (list: SymbolDefinition[]) => (
    <div className="palette-grid">
      {list.map((sym) => {
        const name = displayName(sym)
        const isFav = favoriteSet.has(sym.id)
        const isCustom = customIds.has(sym.id)
        const isHidden = hiddenSet.has(sym.id)
        return (
          <div
            key={sym.id}
            className={`symbol-card-wrap ${isFav ? 'has-favorite' : ''}`}
            data-symbol-id={sym.id}
          >
            <button
              type="button"
              className="symbol-card"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/elecanvs-symbol', sym.id)
                markRecent(sym.id)
              }}
              onClick={() => addSymbol(sym.id)}
              title={t('palette.cardTitle', { standard: sym.standard })}
            >
              <SymbolPreview symbol={sym} />
              <span>{name}</span>
              {isCustom && <span className="symbol-custom-tag">{t('palette.customTag')}</span>}
            </button>
            <div className="symbol-card-tools">
              <button
                type="button"
                className={`symbol-tool-btn ${isFav ? 'active' : ''}`}
                aria-label={
                  isFav ? t('palette.removeFavorite', { name }) : t('palette.addFavorite', { name })
                }
                aria-pressed={isFav}
                title={
                  isFav ? t('palette.removeFavorite', { name }) : t('palette.addFavorite', { name })
                }
                onClick={(e) => {
                  e.stopPropagation()
                  toggleFavorite(sym.id)
                }}
              >
                <Star size={11} fill={isFav ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                className="symbol-tool-btn"
                aria-label={`${t('palette.detailsTitle')} · ${name}`}
                title={t('palette.detailsTitle')}
                onClick={(e) => {
                  e.stopPropagation()
                  setDetailId(sym.id)
                }}
              >
                <Info size={11} />
              </button>
            </div>
            {isHidden ? (
              <button
                type="button"
                className="symbol-restore-btn"
                aria-label={t('palette.restoreSymbol', { name })}
                title={t('palette.restoreSymbol', { name })}
                onClick={(e) => {
                  e.stopPropagation()
                  restoreSymbol(sym.id)
                  if (detailId === sym.id) setDetailId(null)
                }}
              >
                <History size={11} />
              </button>
            ) : (
              <button
                type="button"
                className="symbol-remove-btn"
                aria-label={
                  isCustom
                    ? t('palette.removeCustom', { name })
                    : t('palette.removeSymbol', { name })
                }
                title={
                  isCustom
                    ? t('palette.removeCustom', { name })
                    : t('palette.removeSymbol', { name })
                }
                onClick={(e) => {
                  e.stopPropagation()
                  if (isCustom) onRemoveCustomSymbol(sym.id)
                  else hideSymbol(sym.id)
                  if (detailId === sym.id) setDetailId(null)
                }}
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )

  const detailDoc = detailSymbol
  const detailOtherLang: 'zh' | 'en' = lang === 'zh' ? 'en' : 'zh'
  useModalFocusTrap(detailDialogRef, Boolean(detailDoc))

  useEffect(() => {
    if (!detailDoc) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setDetailId(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [detailDoc])

  return (
    <aside className="sidebar" data-testid="symbol-palette">
      <div className="sidebar-header">
        <span>{t('palette.title')}</span>
        <div className="palette-header-actions">
          <span className="badge ok">{library.length}</span>
          <button
            type="button"
            className={`palette-advanced-toggle ${advancedOpen ? 'active' : ''}`}
            aria-label={advancedOpen ? t('palette.hideFilters') : t('palette.showFilters')}
            aria-expanded={advancedOpen}
            aria-controls="palette-advanced-filters"
            title={advancedOpen ? t('palette.hideFilters') : t('palette.showFilters')}
            onClick={() => setAdvancedOpen((open) => !open)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="palette-search-row">
        <input
          className="sidebar-search"
          type="search"
          aria-label={t('palette.searchAria')}
          placeholder={t('palette.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="palette-filters">
        <div className="palette-filter-row palette-primary-filters">
          <div
            className="palette-filter-segments"
            role="group"
            aria-label={t('palette.filterGroupAria')}
          >
            <select
              className="palette-filter palette-category-filter"
              aria-label={t('palette.category')}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">{t('palette.allCategories')}</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {getCategoryLabel(cat, lang)}
                </option>
              ))}
            </select>
            <select
              className="palette-filter palette-standard-filter"
              aria-label={t('palette.standard')}
              value={standard}
              onChange={(e) => setStandard(e.target.value as DiagramStandard | '')}
            >
              <option value="">{t('palette.allStandards')}</option>
              <option value="GB/T 4728">GB/T 4728</option>
              <option value="IEC 60617">IEC 60617</option>
              <option value="CUSTOM">CUSTOM</option>
            </select>
          </div>
          <button
            type="button"
            className={`palette-toggle palette-icon-toggle ${favoritesOnly ? 'active' : ''}`}
            aria-label={t('palette.favoritesOnly', { n: activeFavorites.length })}
            title={t('palette.favoritesOnly', { n: activeFavorites.length })}
            aria-pressed={favoritesOnly}
            onClick={() => {
              setRecentOnly(false)
              setFavoritesOnly((v) => !v)
            }}
          >
            <Star size={14} fill={favoritesOnly ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`palette-toggle palette-icon-toggle ${recentOnly ? 'active' : ''}`}
            aria-label={t('palette.recentOnly', { n: activeRecent.length })}
            title={t('palette.recentTitle')}
            aria-pressed={recentOnly}
            onClick={() => {
              setFavoritesOnly(false)
              setRecentOnly((v) => !v)
            }}
          >
            <History size={14} aria-hidden="true" />
          </button>
        </div>
        {advancedOpen && (
          <div className="palette-advanced" id="palette-advanced-filters">
            <div className="palette-advanced-title">{t('palette.advancedFilters')}</div>
            <label className="palette-advanced-field">
              <span>{t('palette.domain')}</span>
              <select
                className="palette-filter"
                aria-label={t('palette.domain')}
                value={domain}
                onChange={(e) => setDomain(e.target.value as DiagramDomain | '')}
              >
                <option value="">{t('palette.allDomains')}</option>
                {Object.entries(DOMAIN_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {lang === 'en' ? label.en : label.zh}
                  </option>
                ))}
              </select>
            </label>
            <div className="palette-advanced-actions">
              <button
                type="button"
                className="palette-toggle palette-import-btn"
                title={t('palette.importTitle')}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} aria-hidden="true" />
                <span>{t('palette.import')}</span>
              </button>
            </div>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          className="palette-file-input"
          accept=".json,.kicad_sym,.elmt,.svg,application/json,image/svg+xml"
          multiple
          aria-label={t('palette.import')}
          onChange={(e) => void handleFiles(e)}
        />
        {importMsg && (
          <div className="palette-import-msg" role="status">
            {importMsg}
          </div>
        )}
      </div>
      <div className="palette-scroll">
        {!hasActiveFilter && (
          <section className="palette-annotations" data-testid="palette-annotations">
            <div className="palette-packs-head">
              <span className="palette-packs-title">{t('palette.annotations')}</span>
              <span className="palette-packs-hint">{t('palette.annotationsHint')}</span>
            </div>
            <div className="palette-annotation-actions">
              <button
                type="button"
                className="palette-toggle palette-annotation-btn"
                data-testid="palette-add-note-point"
                title={t('palette.notePointTitle')}
                onClick={onAddNotePoint}
              >
                <span className="note-point-preview" aria-hidden="true">
                  <span className="note-point-preview-dot" />
                </span>
                <span>{t('palette.notePoint')}</span>
              </button>
              <button
                type="button"
                className="palette-toggle palette-annotation-btn"
                title={t('palette.textToolTitle')}
                onClick={onAddText}
              >
                <Type size={14} aria-hidden="true" />
                <span>{t('palette.textTool')}</span>
              </button>
            </div>
          </section>
        )}
        {hasActiveFilter && (
          <div className="palette-meta">
            <span>{t('palette.resultCount', { n: hits.length })}</span>
            <button type="button" className="palette-link-btn" onClick={clearFilters}>
              {t('palette.clearSearch')}
            </button>
          </div>
        )}
        {hits.length === 0 ? (
          <div className="palette-empty">
            {favoritesOnly && !query.trim() ? (
              <span>{t('palette.noFavorites')}</span>
            ) : recentOnly && !query.trim() ? (
              <span>{t('palette.noRecent')}</span>
            ) : (
              <span>{t('palette.empty', { query })}</span>
            )}
            <button type="button" className="btn" onClick={clearFilters}>
              {t('palette.clearSearch')}
            </button>
          </div>
        ) : (
          groupedSymbols.map((group) => {
            const label = groupLabel(group.id)
            const isCollapsed = Boolean(collapsedGroups[group.id])
            const count = group.sections.reduce(
              (total, section) => total + section.symbols.length,
              0,
            )
            const panelId = `palette-group-panel-${group.id}`
            return (
              <section
                key={group.id}
                className={`palette-group ${isCollapsed ? 'is-collapsed' : ''}`}
                data-palette-group={group.id}
              >
                <button
                  type="button"
                  className="palette-group-toggle"
                  aria-expanded={!isCollapsed}
                  aria-controls={panelId}
                  aria-label={
                    isCollapsed
                      ? t('palette.expandGroup', { name: label })
                      : t('palette.collapseGroup', { name: label })
                  }
                  onClick={() => toggleGroup(group.id)}
                >
                  <ChevronDown size={14} className="palette-group-chevron" aria-hidden="true" />
                  <span className="palette-group-title">{label}</span>
                  <span className="palette-group-count">{count}</span>
                </button>
                <div id={panelId} className="palette-group-panel" hidden={isCollapsed}>
                  {group.sections.map((section) => (
                    <div className="palette-group-section" key={section.category ?? group.id}>
                      {section.category && (
                        <div className="palette-cat">
                          {getCategoryLabel(section.category, lang)}
                        </div>
                      )}
                      {renderCards(section.symbols)}
                    </div>
                  ))}
                </div>
              </section>
            )
          })
        )}
      </div>

      {detailDoc && (
        <div
          className="symbol-detail-backdrop"
          role="presentation"
          onClick={() => setDetailId(null)}
        >
          <div
            ref={detailDialogRef}
            className="symbol-detail-card"
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            aria-label={`${t('palette.detailsTitle')} · ${displayName(detailDoc)}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="symbol-detail-head">
              <div>
                <div className="symbol-detail-title">{displayName(detailDoc)}</div>
                <div className="symbol-detail-sub">
                  {detailDoc.id} · {detailDoc.standard} ·{' '}
                  {getCategoryLabel(detailDoc.category, lang)}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                data-autofocus
                aria-label={t('palette.closeDetails')}
                title={t('palette.closeDetails')}
                onClick={() => setDetailId(null)}
              >
                <X size={14} />
              </button>
            </div>
            <div className="symbol-detail-preview">
              <SymbolPreview symbol={detailDoc} detail />
            </div>
            <div className="symbol-detail-doc">
              <div className="symbol-detail-doc-lang">
                {lang === 'zh' ? t('palette.docZh') : 'English'}
              </div>
              <p>
                {lang === 'en'
                  ? (detailDoc.descriptionEn ?? detailDoc.descriptionZh)
                  : detailDoc.descriptionZh}
              </p>
              <div className="symbol-detail-doc-lang">
                {detailOtherLang === 'zh' ? t('palette.docZh') : 'English'}
              </div>
              <p>
                {detailOtherLang === 'en'
                  ? (detailDoc.descriptionEn ?? detailDoc.descriptionZh)
                  : detailDoc.descriptionZh}
              </p>
            </div>
            <dl className="symbol-detail-meta">
              <dt>{t('palette.defaultTag')}</dt>
              <dd>{detailDoc.defaultTagPrefix}</dd>
              <dt>{t('palette.domain')}</dt>
              <dd>
                {lang === 'en'
                  ? DOMAIN_LABELS[detailDoc.domain]?.en
                  : (DOMAIN_LABELS[detailDoc.domain]?.zh ?? detailDoc.domain)}
              </dd>
              {detailDoc.defaultSpec && (
                <>
                  <dt>{t('palette.spec')}</dt>
                  <dd>{detailDoc.defaultSpec}</dd>
                </>
              )}
              {detailDoc.aliases && detailDoc.aliases.length > 0 && (
                <>
                  <dt>{t('palette.aliases')}</dt>
                  <dd>{detailDoc.aliases.join(' · ')}</dd>
                </>
              )}
              <dt>{t('palette.ports')}</dt>
              <dd>
                {detailDoc.ports.length === 0
                  ? '—'
                  : detailDoc.ports.map((p) => `${p.label} (${p.id} · ${p.side})`).join('、')}
              </dd>
            </dl>
            <div className="symbol-detail-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  addSymbol(detailDoc.id)
                  setDetailId(null)
                }}
              >
                {t('palette.addToCanvas')}
              </button>
              <button
                type="button"
                className={`btn ${favoriteSet.has(detailDoc.id) ? 'active' : ''}`}
                aria-pressed={favoriteSet.has(detailDoc.id)}
                onClick={() => toggleFavorite(detailDoc.id)}
              >
                <Star size={12} fill={favoriteSet.has(detailDoc.id) ? 'currentColor' : 'none'} />
                {favoriteSet.has(detailDoc.id)
                  ? t('palette.removeFavorite', { name: '' }).trim()
                  : t('palette.addFavorite', { name: '' }).trim()}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}
