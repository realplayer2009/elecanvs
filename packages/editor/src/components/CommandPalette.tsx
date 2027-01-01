import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CornerDownLeft, Search, X } from 'lucide-react'
import { useI18n } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'
import './CommandPalette.css'

export type CommandPaletteGroup =
  | 'jump'
  | 'file'
  | 'examples'
  | 'view'
  | 'panels'
  | 'history'
  | 'settings'

export interface CommandPaletteItem {
  id: string
  label: string
  description?: string
  group: CommandPaletteGroup
  shortcut?: string
  keywords?: string
  icon?: ReactNode
  active?: boolean
  onSelect: () => void
}

interface CommandPaletteProps {
  items: CommandPaletteItem[]
  /** Dynamic hits (e.g. sheets, devices, wires) computed for the live query. */
  searchItems?: (query: string) => CommandPaletteItem[]
  onClose: () => void
}

const GROUP_ORDER: CommandPaletteGroup[] = [
  'jump',
  'file',
  'examples',
  'view',
  'panels',
  'history',
  'settings',
]

export function CommandPalette({ items, searchItems, onClose }: CommandPaletteProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef(new Map<string, HTMLDivElement>())
  useModalFocusTrap(dialogRef)

  const filteredItems = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    const base = !needle
      ? items
      : items.filter((item) =>
          [item.label, item.description, item.shortcut, item.keywords, item.group]
            .filter(Boolean)
            .join(' ')
            .toLocaleLowerCase()
            .includes(needle),
        )
    const dynamic = searchItems ? searchItems(query) : []
    return dynamic.length > 0 ? [...dynamic, ...base] : base
  }, [items, searchItems, query])

  useEffect(() => {
    const item = filteredItems[activeIndex]
    if (!item) return
    optionRefs.current.get(item.id)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, filteredItems])

  const runItem = (item: CommandPaletteItem) => {
    onClose()
    item.onSelect()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (filteredItems.length > 0) {
        setActiveIndex((index) => (index + 1) % filteredItems.length)
      }
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (filteredItems.length > 0) {
        setActiveIndex((index) => (index - 1 + filteredItems.length) % filteredItems.length)
      }
      return
    }
    if (event.key === 'Enter') {
      if (event.target !== inputRef.current) return
      event.preventDefault()
      const item = filteredItems[activeIndex]
      if (item) runItem(item)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }

  const groupLabel = (group: CommandPaletteGroup) =>
    t(`commandPalette.group.${group}` as Parameters<typeof t>[0])

  return (
    <div
      className="command-palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="command-palette"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={t('commandPalette.title')}
        onKeyDown={handleKeyDown}
      >
        <div className="command-palette-search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label={t('commandPalette.title')}
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={
              filteredItems[activeIndex]
                ? `command-palette-option-${filteredItems[activeIndex].id}`
                : undefined
            }
            placeholder={t('commandPalette.placeholder')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(0)
            }}
          />
          <button
            type="button"
            className="command-palette-close"
            onClick={onClose}
            aria-label={t('sheet.cancel')}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div
          className="command-palette-list"
          id="command-palette-list"
          role="listbox"
          aria-label={t('commandPalette.title')}
        >
          {filteredItems.length === 0 ? (
            <div className="command-palette-empty" role="status">
              {t('commandPalette.empty')}
            </div>
          ) : (
            GROUP_ORDER.map((group) => {
              const groupItems = filteredItems.filter((item) => item.group === group)
              if (groupItems.length === 0) return null
              return (
                <div
                  className="command-palette-group"
                  key={group}
                  role="group"
                  aria-labelledby={`command-palette-group-${group}`}
                >
                  <div
                    className="command-palette-group-label"
                    id={`command-palette-group-${group}`}
                  >
                    {groupLabel(group)}
                  </div>
                  {groupItems.map((item) => {
                    const index = filteredItems.indexOf(item)
                    const active = index === activeIndex
                    return (
                      <div
                        key={item.id}
                        ref={(node) => {
                          if (node) optionRefs.current.set(item.id, node)
                          else optionRefs.current.delete(item.id)
                        }}
                        id={`command-palette-option-${item.id}`}
                        className={`command-palette-item${active ? ' is-active' : ''}`}
                        role="option"
                        aria-selected={active}
                        tabIndex={-1}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => runItem(item)}
                      >
                        <span className="command-palette-item-icon" aria-hidden="true">
                          {item.icon}
                        </span>
                        <span className="command-palette-item-copy">
                          <span className="command-palette-item-label">
                            {item.label}
                            {item.active && <span className="command-palette-item-state">●</span>}
                          </span>
                          {item.description && (
                            <span className="command-palette-item-description">
                              {item.description}
                            </span>
                          )}
                        </span>
                        {item.shortcut && (
                          <kbd className="command-palette-shortcut">{item.shortcut}</kbd>
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            })
          )}
        </div>

        <div className="command-palette-footer">
          <span>{t('commandPalette.hint')}</span>
          <CornerDownLeft size={13} aria-hidden="true" />
        </div>
      </div>
    </div>
  )
}
