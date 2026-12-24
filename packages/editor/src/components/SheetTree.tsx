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

interface KindStyle {
  zh: string
  en: string
  bg: string
  color: string
  border: string
}

const KIND_STYLES: Record<SheetKind, KindStyle> = {
  overview: {
    zh: '总览',
    en: 'Overview',
    bg: '#eff6ff',
    color: '#1d4ed8',
    border: '#bfdbfe',
  },
  subdiagram: {
    zh: '子图',
    en: 'Sub',
    bg: '#eef2ff',
    color: '#4338ca',
    border: '#c7d2fe',
  },
  detail: {
    zh: '详图',
    en: 'Detail',
    bg: '#ecfdf5',
    color: '#047857',
    border: '#a7f3d0',
  },
}

function KindIcon({ kind, color }: { kind?: SheetKind; color: string }) {
  if (kind === 'overview') return <LayoutGrid size={12} color={color} aria-hidden="true" />
  if (kind === 'subdiagram') return <GitBranch size={12} color={color} aria-hidden="true" />
  if (kind === 'detail') return <FileSearch size={12} color={color} aria-hidden="true" />
  return <LayoutGrid size={12} color="#94a3b8" aria-hidden="true" />
}

const iconBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 22,
  height: 22,
  padding: 0,
  border: '1px solid transparent',
  borderRadius: 5,
  background: 'transparent',
  color: '#475569',
  cursor: 'pointer',
  flexShrink: 0,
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
    const kindMeta = sheet.sheetKind ? KIND_STYLES[sheet.sheetKind] : undefined
    const ercCount = ercCountBySheet?.[sheet.id] ?? 0
    const indentPx = 8 + depth * 14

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
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            minHeight: 30,
            padding: `3px 6px 3px ${indentPx}px`,
            margin: '1px 6px',
            borderRadius: 6,
            cursor: 'pointer',
            background: isActive ? '#eff6ff' : isHovered ? '#f1f5f9' : 'transparent',
            border: `1px solid ${isActive ? '#bfdbfe' : 'transparent'}`,
            color: isActive ? '#1e3a8a' : '#0f172a',
            fontSize: 12,
            position: 'relative',
            userSelect: 'none',
          }}
        >
          {/* Expand / Collapse chevron */}
          {hasChildren ? (
            <button
              type="button"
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
              style={{
                ...iconBtnStyle,
                width: 16,
                height: 16,
                color: '#64748b',
              }}
            >
              {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
            </button>
          ) : (
            <span style={{ width: 16, height: 16, flexShrink: 0 }} aria-hidden="true" />
          )}

          {/* Kind icon */}
          <span
            style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
            title={kindMeta ? (isZh ? kindMeta.zh : kindMeta.en) : isZh ? '图纸页' : 'Sheet'}
          >
            <KindIcon kind={sheet.sheetKind} color={kindMeta?.color ?? '#64748b'} />
          </span>

          {/* Folio pill */}
          <span
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 10,
              fontWeight: 600,
              padding: '0 4px',
              borderRadius: 3,
              background: isActive ? '#dbeafe' : '#f1f5f9',
              color: isActive ? '#1d4ed8' : '#475569',
              flexShrink: 0,
              lineHeight: '16px',
            }}
          >
            {folio}
          </span>

          {/* Name / inline rename input */}
          {isEditing ? (
            <input
              autoFocus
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
              style={{
                flex: 1,
                minWidth: 50,
                height: 20,
                padding: '0 4px',
                fontSize: 12,
                color: '#0f172a',
                background: '#ffffff',
                border: '1px solid #2563eb',
                borderRadius: 4,
                outline: 'none',
              }}
            />
          ) : (
            <span
              style={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: isActive ? 600 : 500,
              }}
            >
              {sheet.name}
            </span>
          )}

          {/* Kind pill badge */}
          {!isEditing && kindMeta && !showActions && (
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 600,
                padding: '0 4px',
                lineHeight: '15px',
                borderRadius: 999,
                background: kindMeta.bg,
                color: kindMeta.color,
                border: `1px solid ${kindMeta.border}`,
                flexShrink: 0,
              }}
            >
              {isZh ? kindMeta.zh : kindMeta.en}
            </span>
          )}

          {/* ERC indicator dot */}
          {ercCount > 0 && (
            <span
              title={
                isZh ? `${ercCount} 项 ERC 问题` : `${ercCount} ERC issue${ercCount > 1 ? 's' : ''}`
              }
              aria-label={
                isZh ? `${ercCount} 项 ERC 问题` : `${ercCount} ERC issue${ercCount > 1 ? 's' : ''}`
              }
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: '#dc2626',
                boxShadow: '0 0 0 2px #fee2e2',
                flexShrink: 0,
              }}
            />
          )}

          {/* Item count badge (hidden when hovered actions need room) */}
          {!isEditing && !showActions && (
            <span
              style={{
                fontSize: 10,
                color: '#64748b',
                background: '#f1f5f9',
                borderRadius: 999,
                padding: '0 5px',
                lineHeight: '16px',
                fontVariantNumeric: 'tabular-nums',
                flexShrink: 0,
              }}
            >
              {itemCount}
            </span>
          )}

          {/* Row actions */}
          {!isEditing && showActions && (
            <div
              style={{ display: 'inline-flex', alignItems: 'center', gap: 1, flexShrink: 0 }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                title={isZh ? '新建子页' : 'Add child sheet'}
                aria-label={
                  isZh ? `为 ${sheet.name} 新建子页` : `Add child sheet under ${sheet.name}`
                }
                style={iconBtnStyle}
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
                title={isZh ? '变更父页 / 移至顶层' : 'Change parent / move to root'}
                aria-label={isZh ? `变更 ${sheet.name} 的父页` : `Change parent of ${sheet.name}`}
                style={{
                  ...iconBtnStyle,
                  background: isPickingParent ? '#dbeafe' : 'transparent',
                  color: isPickingParent ? '#1d4ed8' : '#475569',
                }}
                onClick={() => {
                  setConfirmDeleteId(null)
                  setParentPickerId((prev) => (prev === sheet.id ? null : sheet.id))
                }}
              >
                <FolderInput size={12} />
              </button>
              <button
                type="button"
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
                style={{
                  ...iconBtnStyle,
                  color: cannotDeleteOnlySheet
                    ? '#cbd5e1'
                    : isConfirmingDelete
                      ? '#dc2626'
                      : '#64748b',
                  background: isConfirmingDelete ? '#fee2e2' : 'transparent',
                  cursor: cannotDeleteOnlySheet ? 'not-allowed' : 'pointer',
                }}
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

        {/* Inline parent picker */}
        {isPickingParent && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              margin: `2px 8px 4px ${Math.min(indentPx + 16, 48)}px`,
              padding: '6px 8px',
              borderRadius: 6,
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 11,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontWeight: 600, color: '#334155' }}>
                {isZh ? '移动到父页' : 'Move under parent'}
              </span>
              <button
                type="button"
                aria-label={isZh ? '取消' : 'Cancel'}
                onClick={() => setParentPickerId(null)}
                style={{ ...iconBtnStyle, width: 18, height: 18 }}
              >
                <X size={11} />
              </button>
            </div>
            <select
              aria-label={isZh ? '选择目标父页' : 'Select parent sheet'}
              value={node.parentId ?? ''}
              onChange={(e) => {
                const nextParent = e.target.value ? e.target.value : null
                setParentPickerId(null)
                if (nextParent !== node.parentId) {
                  onSetSheetParent(sheet.id, nextParent)
                }
              }}
              style={{
                width: '100%',
                height: 26,
                padding: '0 6px',
                fontSize: 11.5,
                color: '#0f172a',
                background: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: 5,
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

        {/* Inline delete confirmation for sheets with children */}
        {isConfirmingDelete && hasChildren && (
          <div
            role="alertdialog"
            aria-label={isZh ? '确认删除含子页图纸' : 'Confirm deleting sheet with children'}
            onClick={(e) => e.stopPropagation()}
            style={{
              margin: `2px 8px 6px ${Math.min(indentPx + 12, 40)}px`,
              padding: '8px',
              borderRadius: 6,
              background: '#fef2f2',
              border: '1px solid #fecaca',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 11,
              color: '#7f1d1d',
            }}
          >
            <div style={{ lineHeight: 1.4 }}>
              {isZh
                ? `「${sheet.name}」下有 ${descendantIds.length} 个子页，请选择删除方式：`
                : `"${sheet.name}" has ${descendantIds.length} descendant sheet${descendantIds.length > 1 ? 's' : ''}. Choose how to delete:`}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <button
                type="button"
                disabled={!canDeleteSubtree}
                onClick={() => {
                  if (!canDeleteSubtree) return
                  setConfirmDeleteId(null)
                  onDeleteSheet(sheet.id, 'subtree')
                }}
                style={{
                  padding: '4px 8px',
                  fontSize: 11,
                  fontWeight: 600,
                  borderRadius: 5,
                  border: '1px solid #dc2626',
                  background: canDeleteSubtree ? '#dc2626' : '#f1f5f9',
                  color: canDeleteSubtree ? '#ffffff' : '#94a3b8',
                  cursor: canDeleteSubtree ? 'pointer' : 'not-allowed',
                  textAlign: 'left',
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
                onClick={() => {
                  setConfirmDeleteId(null)
                  onDeleteSheet(sheet.id, 'promote')
                }}
                style={{
                  padding: '4px 8px',
                  fontSize: 11,
                  fontWeight: 500,
                  borderRadius: 5,
                  border: '1px solid #fca5a5',
                  background: '#ffffff',
                  color: '#991b1b',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {isZh ? '仅删除本页并提升子页' : 'Delete page & promote children'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                style={{
                  padding: '3px 8px',
                  fontSize: 11,
                  borderRadius: 5,
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#475569',
                  cursor: 'pointer',
                  alignSelf: 'flex-end',
                }}
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        {/* Children */}
        {hasChildren && !isCollapsed && <div role="group">{children.map(renderNode)}</div>}
      </div>
    )
  }

  return (
    <aside
      aria-label={isZh ? '图纸目录树' : 'Sheet tree'}
      style={{
        width: 268,
        maxWidth: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: '#ffffff',
        borderRight: '1px solid #dbe3ee',
        color: '#0f172a',
        boxShadow: '2px 0 8px rgba(15, 23, 42, 0.04)',
        flexShrink: 0,
        zIndex: 12,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 10px',
          borderBottom: '1px solid #e2e8f0',
          background: '#f8fafc',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>
            {isZh ? '图纸目录' : 'Sheets'}
          </span>
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: '#64748b',
              background: '#e2e8f0',
              borderRadius: 999,
              padding: '0 6px',
              lineHeight: '16px',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {totalSheets}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title={isZh ? '收起目录树' : 'Close sheet tree'}
          aria-label={isZh ? '收起目录树' : 'Close sheet tree'}
          style={iconBtnStyle}
        >
          <X size={14} />
        </button>
      </div>

      {/* Tree list */}
      <div
        role="tree"
        aria-label={isZh ? '图纸层级列表' : 'Sheet hierarchy'}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '6px 0',
        }}
      >
        {tree.length === 0 ? (
          <div
            style={{ padding: '16px 12px', fontSize: 12, color: '#64748b', textAlign: 'center' }}
          >
            {isZh ? '暂无图纸页' : 'No sheets yet'}
          </div>
        ) : (
          tree.map(renderNode)
        )}
      </div>

      {/* Footer: add top-level sheet */}
      <div
        style={{
          padding: '8px 10px',
          borderTop: '1px solid #e2e8f0',
          background: '#f8fafc',
        }}
      >
        <button
          type="button"
          onClick={() => onAddChildSheet(null)}
          style={{
            width: '100%',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            height: 28,
            padding: '0 10px',
            fontSize: 12,
            fontWeight: 500,
            color: '#1d4ed8',
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
            borderRadius: 6,
            cursor: 'pointer',
          }}
        >
          <Plus size={13} />
          {isZh ? '新建顶层页' : 'New root sheet'}
        </button>
      </div>
    </aside>
  )
}
