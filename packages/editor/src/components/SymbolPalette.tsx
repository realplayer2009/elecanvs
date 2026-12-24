import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import {
  SYMBOL_LIBRARY,
  buildDeviceSvgDataUrl,
  getCategoryLabel,
  listSymbolCategories,
  searchSymbols,
  type SymbolDefinition,
} from '@elecanvs/symbols'
import type { DiagramDomain, DiagramStandard } from '@elecanvs/ir'
import { History, Info, Star, Trash2, Type, Upload, X } from 'lucide-react'
import { useI18n } from '../i18n.js'

const FAVORITES_KEY = 'elecanvs.favorites'
const RECENT_KEY = 'elecanvs.recent'
const RECENT_LIMIT = 8

interface SymbolPaletteProps {
  customSymbols: SymbolDefinition[]
  onAddSymbol: (symbolId: string) => void
  onAddText: () => void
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

const DOMAIN_LABELS: Record<string, { zh: string; en: string }> = {
  'power-secondary': { zh: '电力二次', en: 'Power secondary' },
  'robotics-harness': { zh: '机器人线束', en: 'Robotics harness' },
  hybrid: { zh: '通用 / 混合', en: 'General / Hybrid' },
}

export function SymbolPalette({
  customSymbols,
  onAddSymbol,
  onAddText,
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
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const library = useMemo(() => [...customSymbols, ...SYMBOL_LIBRARY], [customSymbols])
  const customIds = useMemo(() => new Set(customSymbols.map((s) => s.id)), [customSymbols])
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
    if (recentOnly && !favoritesOnly && !query.trim()) {
      const order = new Map(activeRecent.map((id, index) => [id, index]))
      return [...list].sort(
        (a, b) => (order.get(a.symbol.id) ?? 999) - (order.get(b.symbol.id) ?? 999),
      )
    }
    return list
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
  ])

  const groupedSymbols = useMemo(() => {
    const map = new Map<string, SymbolDefinition[]>()
    for (const hit of hits) {
      const s = hit.symbol
      const list = map.get(s.category) ?? []
      list.push(s)
      map.set(s.category, list)
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === '自定义符号') return -1
      if (b === '自定义符号') return 1
      return 0
    })
  }, [hits])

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

  const displayName = (sym: SymbolDefinition) =>
    lang === 'en' ? (sym.nameEn ?? sym.name) : sym.name

  const handleFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return
    const inputs: unknown[] = []
    const failures: string[] = []
    for (const file of files) {
      try {
        const text = await file.text()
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
    else setImportMsg('')
  }

  const renderCards = (list: SymbolDefinition[]) => (
    <div className="palette-grid">
      {list.map((sym) => {
        const name = displayName(sym)
        const isFav = favoriteSet.has(sym.id)
        const isCustom = customIds.has(sym.id)
        return (
          <div key={sym.id} className="symbol-card-wrap" data-symbol-id={sym.id}>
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
              <img src={buildDeviceSvgDataUrl(sym, sym.defaultTagPrefix)} alt={name} />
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
            {isCustom && (
              <button
                type="button"
                className="symbol-remove-btn"
                aria-label={t('palette.removeCustom', { name })}
                title={t('palette.removeCustom', { name })}
                onClick={(e) => {
                  e.stopPropagation()
                  onRemoveCustomSymbol(sym.id)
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

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span>{t('palette.title')}</span>
        <span className="badge ok">{library.length}</span>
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
        <select
          className="palette-filter"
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
        <div className="palette-filter-row">
          <select
            className="palette-filter"
            aria-label={t('palette.standard')}
            value={standard}
            onChange={(e) => setStandard(e.target.value as DiagramStandard | '')}
          >
            <option value="">{t('palette.allStandards')}</option>
            <option value="GB/T 4728">GB/T 4728</option>
            <option value="IEC 60617">IEC 60617</option>
            <option value="CUSTOM">CUSTOM</option>
          </select>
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
        </div>
        <div className="palette-filter-row">
          <button
            type="button"
            className={`palette-toggle ${favoritesOnly ? 'active' : ''}`}
            aria-pressed={favoritesOnly}
            onClick={() => {
              setRecentOnly(false)
              setFavoritesOnly((v) => !v)
            }}
          >
            <Star size={11} fill={favoritesOnly ? 'currentColor' : 'none'} />
            {t('palette.favoritesOnly', { n: activeFavorites.length })}
          </button>
          <button
            type="button"
            className={`palette-toggle ${recentOnly ? 'active' : ''}`}
            aria-pressed={recentOnly}
            title={t('palette.recentTitle')}
            onClick={() => {
              setFavoritesOnly(false)
              setRecentOnly((v) => !v)
            }}
          >
            <History size={11} />
            {t('palette.recentOnly', { n: activeRecent.length })}
          </button>
          <button
            type="button"
            className="palette-toggle"
            title={t('palette.importTitle')}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={11} />
            {t('palette.import')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            className="palette-file-input"
            accept=".json,application/json"
            multiple
            aria-label={t('palette.import')}
            onChange={(e) => void handleFiles(e)}
          />
        </div>
        {importMsg && (
          <div className="palette-import-msg" role="status">
            {importMsg}
          </div>
        )}
      </div>
      <div className="palette-cat">{t('palette.textCat')}</div>
      <button
        type="button"
        className="text-tool"
        onClick={onAddText}
        title={t('palette.textToolTitle')}
      >
        <Type size={14} />
        <span>{t('palette.textTool')}</span>
      </button>
      <div className="palette-scroll">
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
          groupedSymbols.map(([cat, list]) => (
            <div key={cat}>
              <div className="palette-cat">{getCategoryLabel(cat, lang)}</div>
              {renderCards(list)}
            </div>
          ))
        )}
      </div>

      {detailDoc && (
        <div
          className="symbol-detail-backdrop"
          role="presentation"
          onClick={() => setDetailId(null)}
        >
          <div
            className="symbol-detail-card"
            role="dialog"
            aria-modal="true"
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
                aria-label={t('palette.closeDetails')}
                title={t('palette.closeDetails')}
                onClick={() => setDetailId(null)}
              >
                <X size={14} />
              </button>
            </div>
            <div className="symbol-detail-preview">
              <img
                src={buildDeviceSvgDataUrl(detailDoc, detailDoc.defaultTagPrefix)}
                alt={displayName(detailDoc)}
              />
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
