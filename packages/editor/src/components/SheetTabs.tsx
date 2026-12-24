import { useEffect, useRef, useState } from 'react'
import { countSheetItems } from '@elecanvs/ir'
import type { ElecanvsDocument, Sheet } from '@elecanvs/ir'
import { Plus } from 'lucide-react'

interface SheetTabsProps {
  doc: ElecanvsDocument
  sheets: Sheet[]
  activeSheetId: string
  editingResetKey: number
  onSelectSheet: (sheet: Sheet) => void
  onAddSheet: () => void
  onRenameSheet: (sheetId: string, nextName: string) => void
  onRemoveSheet: (sheetId: string) => void
}

export function SheetTabs({
  doc,
  sheets,
  activeSheetId,
  editingResetKey,
  onSelectSheet,
  onAddSheet,
  onRenameSheet,
  onRemoveSheet,
}: SheetTabsProps) {
  const sheetTabsRef = useRef<HTMLDivElement | null>(null)
  const renameGuardRef = useRef<string | null>(null)

  const [sheetTabsOverflow, setSheetTabsOverflow] = useState(false)
  const [editingSheetId, setEditingSheetId] = useState<string | null>(null)
  const [editingSheetName, setEditingSheetName] = useState<string>('')
  const [prevResetKey, setPrevResetKey] = useState(editingResetKey)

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
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(checkOverflow) : null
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

  return (
    <div className="sheet-bar" role="tablist" aria-label="图纸页">
      {sheetTabsOverflow && (
        <button
          type="button"
          className="sheet-scroll-btn"
          title="向左滚动页签"
          aria-label="向左滚动页签"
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
          return (
            <div
              key={s.id}
              role="tab"
              aria-selected={isActive}
              className={`sheet-tab ${isActive ? 'active' : ''}`}
              onClick={() => {
                if (isEditing || s.id === activeSheetId) return
                onSelectSheet(s)
              }}
              onDoubleClick={(e) => {
                e.stopPropagation()
                renameGuardRef.current = null
                setEditingSheetId(s.id)
                setEditingSheetName(s.name)
              }}
              title={`${folio} · ${s.id} · ${s.name}（双击重命名）`}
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
                  title={`删除图纸页 ${s.id}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    onRemoveSheet(s.id)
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
          title="向右滚动页签"
          aria-label="向右滚动页签"
          onClick={() => sheetTabsRef.current?.scrollBy({ left: 160, behavior: 'smooth' })}
        >
          ›
        </button>
      )}
      <button
        type="button"
        className="sheet-add-btn"
        onClick={onAddSheet}
        title="新建图纸页"
      >
        <Plus size={12} /> 新建图纸页
      </button>
    </div>
  )
}
