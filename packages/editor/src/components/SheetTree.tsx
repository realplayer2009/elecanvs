import { useEffect, useMemo, useRef, useState } from 'react'
import { flattenSheetTree, getSheetDescendants, getSheetTree } from '@elecanvs/ir'
import type { ElecanvsDocument, SheetKind, SheetTreeNode } from '@elecanvs/ir'
import {
  ChevronDown,
  ChevronRight,
  FileSearch,
  FolderInput,
  GitBranch,
  LayoutGrid,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useI18n } from '../i18n.js'

export interface SheetTreeProps {
  open: boolean
  doc: ElecanvsDocument
  activeSheetId: string
  ercCountBySheet?: Record<string, number>
  onSelectSheet: (sheetId: string) => void
  onAddChildSheet: (parentSheetId: string | null) => void
  onRenameSheet: (sheetId: string, name: string) => void
  onSetSheetParent: (sheetId: string, parentSheetId: string | null) => void
  onDeleteSheet: (sheetId: string, mode: 'subtree' | 'promote') => void
  onClose: () => void
}

interface KindMeta {
  zh: string
  en: string
}

const KIND_META: Record<SheetKind, KindMeta> = {
  overview: { zh: '总览', en: 'Overview' },
  subdiagram: { zh: '子图', en: 'Sub' },
  detail: { zh: '详图', en: 'Detail' },
}

function KindIcon({ kind }: { kind?: SheetKind }) {
  if (kind === 'overview') return <LayoutGrid size={12} aria-hidden="true" />
  if (kind === 'subdiagram') return <GitBranch size={12} aria-hidden="true" />
  if (kind === 'detail') return <FileSearch size={12} aria-hidden="true" />
  return <LayoutGrid size={12} aria-hidden="true" />
}

export function SheetTree({
  open,
  doc,
  activeSheetId,
  ercCountBySheet,
  onSelectSheet,
  onAddChildSheet,
  onRenameSheet,
  onSetSheetParent,
  onDeleteSheet,
  onClose,
}: SheetTreeProps) {
  const { lang } = useI18n()
  const isZh = lang !== 'en'

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set())
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState<string>('')
  const [parentPickerId, setParentPickerId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const renameGuardRef = useRef<string | null>(null)

  const tree = useMemo(() => getSheetTree(doc), [doc])
  const flatNodes = useMemo(() => flattenSheetTree(doc), [doc])
  const indexById = useMemo(() => {
    const map = new Map<string, number>()
    flatNodes.forEach((node, idx) => map.set(node.sheet.id, idx))
    return map
  }, [flatNodes])

  const totalSheets = flatNodes.length

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (parentPickerId) {
        event.stopPropagation()
        setParentPickerId(null)
      } else if (confirmDeleteId) {
        event.stopPropagation()
        setConfirmDeleteId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, parentPickerId, confirmDeleteId])

  if (!open) return null

  const toggleCollapse = (sheetId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev)
      if (next.has(sheetId)) next.delete(sheetId)
      else next.add(sheetId)
      return next
    })
  }

  const commitRename = (sheetId: string, originalName: string) => {
    if (renameGuardRef.current === sheetId) {
      renameGuardRef.current = null
      return
    }
    const trimmed = editingName.trim()
    setEditingId(null)
    setEditingName('')
    if (!trimmed || trimmed === originalName) return
    onRenameSheet(sheetId, trimmed)
  }

  const renderNode = (node: SheetTreeNode) => {
    const { sheet, depth, children, itemCount } = node
    const hasChildren = children.length > 0
    const isCollapsed = collapsedIds.has(sheet.id)
    const isActive = sheet.id === activeSheetId
    const isHovered = hoveredId === sheet.id
    const isEditing = editingId === sheet.id
    const isPickingParent = parentPickerId === sheet.id
    const isConfirmingDelete = confirmDeleteId === sheet.id
    const showActions = isActive || isHovered || isPickingParent || isConfirmingDelete

    const folio =
      sheet.folioNumber?.trim() || String((indexById.get(sheet.id) ?? 0) + 1).padStart(2, '0')
    const kindMeta = sheet.sheetKind ? KIND_META[sheet.sheetKind] : undefined
    const ercCount = ercCountBySheet?.[sheet.id] ?? 0

    const cannotDeleteOnlySheet = !hasChildren && totalSheets <= 1
    const descendantIds =
      isPickingParent || isConfirmingDelete ? getSheetDescendants(doc, sheet.id) : []
    const blockedParentIds = isPickingParent ? new Set([sheet.id, ...descendantIds]) : null
    const parentOptions = isPickingParent
      ? flatNodes.filter((candidate) => !blockedParentIds!.has(candidate.sheet.id))
      : []
    const canDeleteSubtree = hasChildren
      ? totalSheets - (1 + descendantIds.length) >= 1
      : totalSheets > 1

    return (
      <div key={sheet.id} role="none">
        <div
          role="treeitem"
          aria-selected={isActive}
          aria-expanded={hasChildren ? !isCollapsed : undefined}
          tabIndex={0}
          data-depth={Math.min(depth, 8)}
          className={[
            'sheet-tree-row',
            isActive ? 'is-active' : '',
            isHovered ? 'is-hovered' : '',
            isPickingParent ? 'is-picking-parent' : '',
            isConfirmingDelete ? 'is-confirming-delete' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          onMouseEnter={() => setHoveredId(sheet.id)}
          onMouseLeave={() => setHoveredId((prev) => (prev === sheet.id ? null : prev))}
          onClick={() => {
            if (isEditing) return
            onSelectSheet(sheet.id)
          }}
          onDoubleClick={(e) => {
            e.stopPropagation()
            renameGuardRef.current = null
            setEditingId(sheet.id)
            setEditingName(sheet.name)
            setParentPickerId(null)
            setConfirmDeleteId(null)
          }}
          onKeyDown={(e) => {
            if (isEditing) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelectSheet(sheet.id)
            } else if (e.key === 'ArrowRight' && hasChildren && isCollapsed) {
              e.preventDefault()
              toggleCollapse(sheet.id)
            } else if (e.key === 'ArrowLeft' && hasChildren && !isCollapsed) {
              e.preventDefault()
              toggleCollapse(sheet.id)
            }
          }}
          title={`${folio} · ${sheet.id} · ${sheet.name} · ${isZh ? '双击重命名' : 'Double-click to rename'}`}
        >
          {hasChildren ? (
            <button
              type="button"
              className="sheet-tree-icon-btn sheet-tree-chevron"
              aria-label={
                isCollapsed
                  ? isZh
                    ? '展开子页'
                    : 'Expand children'
                  : isZh
                    ? '折叠子页'
                    : 'Collapse children'
              }
              onClick={(e) => {
                e.stopPropagation()
                toggleCollapse(sheet.id)
              }}
            >
              {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
            </button>
          ) : (
            <span className="sheet-tree-chevron-spacer" aria-hidden="true" />
          )}

          <span
            className={`sheet-kind-icon kind-${sheet.sheetKind ?? 'default'}`}
            title={kindMeta ? (isZh ? kindMeta.zh : kindMeta.en) : isZh ? '图纸页' : 'Sheet'}
          >
            <KindIcon kind={sheet.sheetKind} />
          </span>

          <span className="sheet-tree-folio">{folio}</span>

          {isEditing ? (
            <input
              autoFocus
              className="sheet-tree-rename"
              value={editingName}
              aria-label={isZh ? '重命名图纸页' : 'Rename sheet'}
              onChange={(e) => setEditingName(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onBlur={() => commitRename(sheet.id, sheet.name)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  renameGuardRef.current = null
                  commitRename(sheet.id, sheet.name)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  renameGuardRef.current = sheet.id
                  setEditingId(null)
                  setEditingName('')
                }
              }}
            />
          ) : (
            <span className="sheet-tree-name">{sheet.name}</span>
          )}

          {!isEditing && kindMeta && !showActions && (
            <span className={`sheet-kind-badge kind-${sheet.sheetKind}`}>
              {isZh ? kindMeta.zh : kindMeta.en}
            </span>
          )}

          {ercCount > 0 && (
            <span
              className="sheet-tree-erc-dot"
              title={
                isZh ? `${ercCount} 项 ERC 问题` : `${ercCount} ERC issue${ercCount > 1 ? 's' : ''}`
              }
              aria-label={
                isZh ? `${ercCount} 项 ERC 问题` : `${ercCount} ERC issue${ercCount > 1 ? 's' : ''}`
              }
            />
          )}

          {!isEditing && !showActions && <span className="sheet-tree-count">{itemCount}</span>}

          {!isEditing && showActions && (
            <div className="sheet-tree-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="sheet-tree-icon-btn"
                title={isZh ? '新建子页' : 'Add child sheet'}
                aria-label={
                  isZh ? `为 ${sheet.name} 新建子页` : `Add child sheet under ${sheet.name}`
                }
                onClick={() => {
                  setCollapsedIds((prev) => {
                    if (!prev.has(sheet.id)) return prev
                    const next = new Set(prev)
                    next.delete(sheet.id)
                    return next
                  })
                  onAddChildSheet(sheet.id)
                }}
              >
                <Plus size={12} />
              </button>
              <button
                type="button"
                className={`sheet-tree-icon-btn${isPickingParent ? ' is-selected' : ''}`}
                title={isZh ? '变更父页 / 移至顶层' : 'Change parent / move to root'}
                aria-label={isZh ? `变更 ${sheet.name} 的父页` : `Change parent of ${sheet.name}`}
                onClick={() => {
                  setConfirmDeleteId(null)
                  setParentPickerId((prev) => (prev === sheet.id ? null : sheet.id))
                }}
              >
                <FolderInput size={12} />
              </button>
              <button
                type="button"
                className={`sheet-tree-icon-btn sheet-tree-delete${isConfirmingDelete ? ' is-confirming' : ''}`}
                disabled={cannotDeleteOnlySheet}
                title={
                  cannotDeleteOnlySheet
                    ? isZh
                      ? '至少保留 1 页图纸'
                      : 'At least 1 sheet must remain'
                    : isZh
                      ? '删除图纸页'
                      : 'Delete sheet'
                }
                aria-label={isZh ? `删除图纸页 ${sheet.name}` : `Delete sheet ${sheet.name}`}
                onClick={() => {
                  if (cannotDeleteOnlySheet) return
                  setParentPickerId(null)
                  if (hasChildren) {
                    setConfirmDeleteId((prev) => (prev === sheet.id ? null : sheet.id))
                  } else {
                    onDeleteSheet(sheet.id, 'subtree')
                  }
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          )}
        </div>

        {isPickingParent && (
          <div
            className="sheet-tree-parent-picker"
            data-depth={Math.min(depth, 8)}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-tree-picker-head">
              <span>{isZh ? '移动到父页' : 'Move under parent'}</span>
              <button
                type="button"
                className="sheet-tree-icon-btn"
                aria-label={isZh ? '取消' : 'Cancel'}
                onClick={() => setParentPickerId(null)}
              >
                <X size={11} />
              </button>
            </div>
            <select
              className="sheet-tree-parent-select"
              aria-label={isZh ? '选择目标父页' : 'Select parent sheet'}
              value={node.parentId ?? ''}
              onChange={(e) => {
                const nextParent = e.target.value ? e.target.value : null
                setParentPickerId(null)
                if (nextParent !== node.parentId) onSetSheetParent(sheet.id, nextParent)
              }}
            >
              <option value="">{isZh ? '（顶层图纸）' : '(Top-level root)'}</option>
              {parentOptions.map((candidate) => {
                const prefix = candidate.depth > 0 ? `${'  '.repeat(candidate.depth)}↳ ` : ''
                return (
                  <option key={candidate.sheet.id} value={candidate.sheet.id}>
                    {`${prefix}${candidate.sheet.name} (${candidate.sheet.id})`}
                  </option>
                )
              })}
            </select>
          </div>
        )}

        {isConfirmingDelete && hasChildren && (
          <div
            className="sheet-tree-confirm"
            role="alertdialog"
            aria-label={isZh ? '确认删除含子页图纸' : 'Confirm deleting sheet with children'}
            data-depth={Math.min(depth, 8)}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-tree-confirm-copy">
              {isZh
                ? `「${sheet.name}」下有 ${descendantIds.length} 个子页，请选择删除方式：`
                : `"${sheet.name}" has ${descendantIds.length} descendant sheet${descendantIds.length > 1 ? 's' : ''}. Choose how to delete:`}
            </div>
            <div className="sheet-tree-confirm-actions">
              <button
                type="button"
                className="sheet-tree-confirm-button danger"
                disabled={!canDeleteSubtree}
                onClick={() => {
                  if (!canDeleteSubtree) return
                  setConfirmDeleteId(null)
                  onDeleteSheet(sheet.id, 'subtree')
                }}
                title={
                  !canDeleteSubtree
                    ? isZh
                      ? '至少需要保留 1 页图纸，无法删除全部页面'
                      : 'At least 1 sheet must remain'
                    : undefined
                }
              >
                {isZh ? '删除整棵子树' : 'Delete entire subtree'}
              </button>
              <button
                type="button"
                className="sheet-tree-confirm-button"
                onClick={() => {
                  setConfirmDeleteId(null)
                  onDeleteSheet(sheet.id, 'promote')
                }}
              >
                {isZh ? '仅删除本页并提升子页' : 'Delete page & promote children'}
              </button>
              <button
                type="button"
                className="sheet-tree-confirm-button cancel"
                onClick={() => setConfirmDeleteId(null)}
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        {hasChildren && !isCollapsed && <div role="group">{children.map(renderNode)}</div>}
      </div>
    )
  }

  return (
    <aside className="sheet-tree" aria-label={isZh ? '图纸目录树' : 'Sheet tree'}>
      <div className="sheet-tree-header">
        <div className="sheet-tree-heading">
          <span>{isZh ? '图纸目录' : 'Sheets'}</span>
          <span className="sheet-tree-total">{totalSheets}</span>
        </div>
        <button
          type="button"
          className="sheet-tree-icon-btn"
          onClick={onClose}
          title={isZh ? '收起目录树' : 'Close sheet tree'}
          aria-label={isZh ? '收起目录树' : 'Close sheet tree'}
        >
          <X size={14} />
        </button>
      </div>

      <div
        className="sheet-tree-list"
        role="tree"
        aria-label={isZh ? '图纸层级列表' : 'Sheet hierarchy'}
      >
        {tree.length === 0 ? (
          <div className="sheet-tree-empty">{isZh ? '暂无图纸页' : 'No sheets yet'}</div>
        ) : (
          tree.map(renderNode)
        )}
      </div>

      <div className="sheet-tree-footer">
        <button type="button" className="sheet-tree-add" onClick={() => onAddChildSheet(null)}>
          <Plus size={13} />
          {isZh ? '新建顶层页' : 'New root sheet'}
        </button>
      </div>
    </aside>
  )
}
