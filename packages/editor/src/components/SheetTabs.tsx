import { useEffect, useRef, useState } from 'react'
import { countSheetItems, countSheetReferences } from '@elecanvs/ir'
import type { ElecanvsDocument, Sheet } from '@elecanvs/ir'
import { ArrowLeft, ArrowRight, Copy, Plus } from 'lucide-react'
import { useI18n } from '../i18n.js'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js'

interface SheetTabsProps {
  doc: ElecanvsDocument
  sheets: Sheet[]
  activeSheetId: string
  editingResetKey: number
  onSelectSheet: (sheet: Sheet) => void
  onAddSheet: () => void
  onRenameSheet: (sheetId: string, nextName: string) => void
  onRemoveSheet: (sheetId: string) => void
  onDuplicateSheet: (sheetId: string) => void
  onReorderSheet: (sheetId: string, toIndex: number) => void
}

type DropPlace = 'before' | 'after'

export function SheetTabs({
  doc,
  sheets,
  activeSheetId,
  editingResetKey,
  onSelectSheet,
  onAddSheet,
  onRenameSheet,
  onRemoveSheet,
  onDuplicateSheet,
  onReorderSheet,
}: SheetTabsProps) {
  const { t } = useI18n()
  const sheetTabsRef = useRef<HTMLDivElement | null>(null)
  const renameGuardRef = useRef<string | null>(null)
  const confirmDialogRef = useRef<HTMLDivElement>(null)

  const [sheetTabsOverflow, setSheetTabsOverflow] = useState(false)
  const [editingSheetId, setEditingSheetId] = useState<string | null>(null)
  const [editingSheetName, setEditingSheetName] = useState<string>('')
  const [prevResetKey, setPrevResetKey] = useState(editingResetKey)
  const [dragSheetId, setDragSheetId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; place: DropPlace } | null>(null)
  const [confirmSheetId, setConfirmSheetId] = useState<string | null>(null)

  if (prevResetKey !== editingResetKey) {
    setPrevResetKey(editingResetKey)
    setEditingSheetId(null)
    setEditingSheetName('')
  }

  useEffect(() => {
    const el = sheetTabsRef.current
    if (!el) return
    const checkOverflow = () => {
      setSheetTabsOverflow(el.scrollWidth > el.clientWidth + 1)
    }
    checkOverflow()
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(checkOverflow) : null
    observer?.observe(el)
    window.addEventListener('resize', checkOverflow)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', checkOverflow)
    }
  }, [sheets.length])

  useEffect(() => {
    const activeEl = sheetTabsRef.current?.querySelector('.sheet-tab.active')
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }
  }, [activeSheetId, sheets.length])

  useEffect(() => {
    if (!confirmSheetId) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setConfirmSheetId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [confirmSheetId])

  const commitSheetRename = (sheetId: string) => {
    if (renameGuardRef.current === sheetId) {
      renameGuardRef.current = null
      return
    }
    const nextName = editingSheetName.trim()
    const currentSheet = sheets.find((s) => s.id === sheetId)
    setEditingSheetId(null)
    setEditingSheetName('')
    if (!nextName || !currentSheet || nextName === currentSheet.name) return
    onRenameSheet(sheetId, nextName)
  }

  const requestRemove = (sheet: Sheet) => {
    const count = countSheetItems(doc, sheet.id).total
    const refs = countSheetReferences(doc, sheet.id)
    if (count === 0 && refs.incoming === 0) {
      onRemoveSheet(sheet.id)
      return
    }
    setConfirmSheetId(sheet.id)
  }

  const activeIndex = sheets.findIndex((s) => s.id === activeSheetId)
  const confirmSheet = confirmSheetId ? sheets.find((s) => s.id === confirmSheetId) : undefined
  const confirmCount = confirmSheet ? countSheetItems(doc, confirmSheet.id).total : 0
  const confirmRefs = confirmSheet ? countSheetReferences(doc, confirmSheet.id) : null
  useModalFocusTrap(confirmDialogRef, Boolean(confirmSheet && confirmRefs))

  const handleDropOn = (targetSheet: Sheet) => {
    if (!dragSheetId || dragSheetId === targetSheet.id) {
      setDragSheetId(null)
      setDropTarget(null)
      return
    }
    const place = dropTarget?.id === targetSheet.id ? dropTarget.place : 'before'
    const fromIndex = sheets.findIndex((s) => s.id === dragSheetId)
    const targetIndex = sheets.findIndex((s) => s.id === targetSheet.id)
    if (fromIndex < 0 || targetIndex < 0) {
      setDragSheetId(null)
      setDropTarget(null)
      return
    }
    let toIndex = place === 'before' ? targetIndex : targetIndex + 1
    if (fromIndex < toIndex) toIndex -= 1
    setDragSheetId(null)
    setDropTarget(null)
    if (toIndex !== fromIndex) onReorderSheet(dragSheetId, toIndex)
  }

  return (
    <div className="sheet-bar" role="tablist" aria-label={t('sheet.barLabel')}>
      {sheetTabsOverflow && (
        <button
          type="button"
          className="sheet-scroll-btn"
          title={t('sheet.scrollLeft')}
          aria-label={t('sheet.scrollLeft')}
          onClick={() => sheetTabsRef.current?.scrollBy({ left: -160, behavior: 'smooth' })}
        >
          ‹
        </button>
      )}
      <div ref={sheetTabsRef} className="sheet-tabs">
        {sheets.map((s, idx) => {
          const isActive = s.id === activeSheetId
          const count = countSheetItems(doc, s.id).total
          const isEditing = editingSheetId === s.id
          const folio = s.folioNumber?.trim() || String(idx + 1).padStart(2, '0')
          const dropClass =
            dropTarget?.id === s.id
              ? dropTarget.place === 'before'
                ? ' drop-before'
                : ' drop-after'
              : ''
          return (
            <div
              key={s.id}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              draggable={!isEditing}
              className={`sheet-tab ${isActive ? 'active' : ''}${dragSheetId === s.id ? ' dragging' : ''}${dropClass}`}
              onClick={() => {
                if (isEditing || s.id === activeSheetId) return
                onSelectSheet(s)
              }}
              onKeyDown={(e) => {
                if (isEditing) return
                if (e.key === 'ArrowLeft' && idx > 0) {
                  e.preventDefault()
                  onSelectSheet(sheets[idx - 1])
                } else if (e.key === 'ArrowRight' && idx < sheets.length - 1) {
                  e.preventDefault()
                  onSelectSheet(sheets[idx + 1])
                }
              }}
              onDoubleClick={(e) => {
                e.stopPropagation()
                renameGuardRef.current = null
                setEditingSheetId(s.id)
                setEditingSheetName(s.name)
              }}
              onDragStart={(e) => {
                if (isEditing) return
                setDragSheetId(s.id)
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('application/elecanvs-sheet', s.id)
                e.dataTransfer.setData('text/plain', s.id)
              }}
              onDragOver={(e) => {
                if (!dragSheetId || dragSheetId === s.id) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                const rect = e.currentTarget.getBoundingClientRect()
                const place: DropPlace = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
                if (dropTarget?.id !== s.id || dropTarget.place !== place) {
                  setDropTarget({ id: s.id, place })
                }
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
                if (dropTarget?.id === s.id) setDropTarget(null)
              }}
              onDrop={(e) => {
                e.preventDefault()
                handleDropOn(s)
              }}
              onDragEnd={() => {
                setDragSheetId(null)
                setDropTarget(null)
              }}
              title={`${folio} · ${s.id} · ${s.name} · ${t('sheet.renameHint')} · ${t('sheet.dragHint')}`}
            >
              <span className="sheet-folio">{folio}</span>
              <span className="sheet-id">{s.id}</span>
              {isEditing ? (
                <input
                  className="sheet-rename-input"
                  autoFocus
                  value={editingSheetName}
                  onChange={(e) => setEditingSheetName(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onBlur={() => commitSheetRename(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      renameGuardRef.current = null
                      commitSheetRename(s.id)
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      renameGuardRef.current = s.id
                      setEditingSheetId(null)
                      setEditingSheetName('')
                    }
                  }}
                />
              ) : (
                <span className="sheet-name">{s.name}</span>
              )}
              <span className="sheet-count">{count}</span>
              {isActive && sheets.length > 1 && (
                <button
                  type="button"
                  className="sheet-close-btn"
                  title={t('sheet.delete', { id: s.id })}
                  aria-label={t('sheet.delete', { id: s.id })}
                  onClick={(e) => {
                    e.stopPropagation()
                    requestRemove(s)
                  }}
                >
                  ×
                </button>
              )}
            </div>
          )
        })}
      </div>
      {sheetTabsOverflow && (
        <button
          type="button"
          className="sheet-scroll-btn"
          title={t('sheet.scrollRight')}
          aria-label={t('sheet.scrollRight')}
          onClick={() => sheetTabsRef.current?.scrollBy({ left: 160, behavior: 'smooth' })}
        >
          ›
        </button>
      )}
      <button type="button" className="sheet-add-btn" onClick={onAddSheet} title={t('sheet.add')}>
        <Plus size={12} /> {t('sheet.add')}
      </button>
      {sheets.length > 0 && (
        <div className="sheet-actions">
          <button
            type="button"
            className="sheet-action-btn"
            title={t('sheet.duplicate', { id: activeSheetId })}
            aria-label={t('sheet.duplicate', { id: activeSheetId })}
            onClick={() => onDuplicateSheet(activeSheetId)}
          >
            <Copy size={12} />
          </button>
          <button
            type="button"
            className="sheet-action-btn"
            title={t('sheet.moveLeft', { id: activeSheetId })}
            aria-label={t('sheet.moveLeft', { id: activeSheetId })}
            disabled={activeIndex <= 0}
            onClick={() => onReorderSheet(activeSheetId, activeIndex - 1)}
          >
            <ArrowLeft size={12} />
          </button>
          <button
            type="button"
            className="sheet-action-btn"
            title={t('sheet.moveRight', { id: activeSheetId })}
            aria-label={t('sheet.moveRight', { id: activeSheetId })}
            disabled={activeIndex < 0 || activeIndex >= sheets.length - 1}
            onClick={() => onReorderSheet(activeSheetId, activeIndex + 1)}
          >
            <ArrowRight size={12} />
          </button>
        </div>
      )}

      {confirmSheet && confirmRefs && (
        <div
          className="sheet-confirm-backdrop"
          role="presentation"
          onClick={() => setConfirmSheetId(null)}
        >
          <div
            ref={confirmDialogRef}
            className="sheet-confirm"
            role="alertdialog"
            aria-modal="true"
            tabIndex={-1}
            aria-label={t('sheet.confirmTitle')}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-confirm-title">{t('sheet.confirmTitle')}</div>
            <div className="sheet-confirm-body">
              {t('sheet.confirmBody', {
                id: confirmSheet.id,
                name: confirmSheet.name,
                count: confirmCount,
              })}
              {confirmRefs.incoming > 0 && (
                <div className="sheet-confirm-warn">
                  {t('sheet.confirmRefs', { n: confirmRefs.incoming })}
                </div>
              )}
            </div>
            <div className="sheet-confirm-actions">
              <button
                type="button"
                className="btn"
                data-autofocus
                onClick={() => setConfirmSheetId(null)}
              >
                {t('sheet.cancel')}
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  const id = confirmSheet.id
                  setConfirmSheetId(null)
                  onRemoveSheet(id)
                }}
              >
                {t('sheet.confirmDelete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
