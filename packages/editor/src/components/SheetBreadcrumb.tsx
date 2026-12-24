import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getChildSheets,
  getDefaultSheetId,
  getParentBlockDevices,
  getSheetAncestors,
  resolveItemSheetId,
} from '@elecanvs/ir'
import type { ElecanvsDocument, SheetKind } from '@elecanvs/ir'
import { ArrowUpRight, ChevronLeft, ChevronRight, FolderTree, Layers } from 'lucide-react'
import { useI18n } from '../i18n.js'

export interface SheetBreadcrumbProps {
  doc: ElecanvsDocument
  activeSheetId: string
  treeOpen: boolean
  onSelectSheet: (sheetId: string) => void
  onJumpToParentBlock?: (parentSheetId: string, deviceId: string) => void
  onToggleTree: () => void
  onOpenTemplates?: () => void
}

const KIND_LABELS: Record<SheetKind, { zh: string; en: string; color: string }> = {
  overview: { zh: '总览', en: 'Overview', color: '#1d4ed8' },
  subdiagram: { zh: '子图', en: 'Sub', color: '#4338ca' },
  detail: { zh: '详图', en: 'Detail', color: '#047857' },
}

export function SheetBreadcrumb({
  doc,
  activeSheetId,
  treeOpen,
  onSelectSheet,
  onJumpToParentBlock,
  onToggleTree,
  onOpenTemplates,
}: SheetBreadcrumbProps) {
  const { lang } = useI18n()
  const isZh = lang !== 'en'

  const [openMenu, setOpenMenu] = useState<'children' | 'parentBlocks' | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const ancestors = useMemo(() => getSheetAncestors(doc, activeSheetId), [doc, activeSheetId])
  const childSheets = useMemo(() => getChildSheets(doc, activeSheetId), [doc, activeSheetId])
  const parentBlocks = useMemo(
    () => getParentBlockDevices(doc, activeSheetId),
    [doc, activeSheetId],
  )
  const defaultSheetId = useMemo(() => getDefaultSheetId(doc), [doc])

  useEffect(() => {
    if (!openMenu) return
    const handleOutside = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node | null)) {
        setOpenMenu(null)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpenMenu(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleKey, true)
    }
  }, [openMenu])

  const parentSheet = ancestors.length > 1 ? ancestors[ancestors.length - 2] : undefined

  const handleJumpParentBlock = (deviceId: string, deviceSheetId?: string) => {
    const targetSheetId = resolveItemSheetId(deviceSheetId, defaultSheetId)
    setOpenMenu(null)
    if (onJumpToParentBlock) {
      onJumpToParentBlock(targetSheetId, deviceId)
    } else {
      onSelectSheet(targetSheetId)
    }
  }

  return (
    <div
      ref={containerRef}
      role="navigation"
      aria-label={isZh ? '图纸层级面包屑' : 'Sheet breadcrumb'}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        minHeight: 30,
        padding: '3px 10px',
        background: '#f8fafc',
        borderBottom: '1px solid #dbe3ee',
        fontSize: 12,
        color: '#334155',
        position: 'relative',
        flexWrap: 'nowrap',
        minWidth: 0,
      }}
    >
      {/* Toggle SheetTree drawer */}
      <button
        type="button"
        onClick={onToggleTree}
        aria-expanded={treeOpen}
        title={
          isZh
            ? treeOpen
              ? '收起图纸目录树'
              : '展开图纸目录树'
            : treeOpen
              ? 'Hide sheet tree'
              : 'Show sheet tree'
        }
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          height: 22,
          padding: '0 7px',
          borderRadius: 5,
          border: `1px solid ${treeOpen ? '#93c5fd' : '#cbd5e1'}`,
          background: treeOpen ? '#eff6ff' : '#ffffff',
          color: treeOpen ? '#1d4ed8' : '#334155',
          fontSize: 11,
          fontWeight: 500,
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        <FolderTree size={12} aria-hidden="true" />
        <span>{isZh ? '目录' : 'Tree'}</span>
      </button>

      {/* Back to parent button */}
      {parentSheet && (
        <button
          type="button"
          onClick={() => onSelectSheet(parentSheet.id)}
          title={isZh ? `返回上级：${parentSheet.name}` : `Back to parent: ${parentSheet.name}`}
          aria-label={
            isZh ? `返回上级图纸 ${parentSheet.name}` : `Back to parent sheet ${parentSheet.name}`
          }
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 22,
            height: 22,
            padding: 0,
            borderRadius: 5,
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            color: '#334155',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <ChevronLeft size={14} />
        </button>
      )}

      {/* Ancestor trail */}
      <ol
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          listStyle: 'none',
          margin: 0,
          padding: 0,
          minWidth: 0,
          overflow: 'hidden',
          flex: 1,
        }}
      >
        {ancestors.map((sheet, idx) => {
          const isCurrent = idx === ancestors.length - 1
          const kindMeta = sheet.sheetKind ? KIND_LABELS[sheet.sheetKind] : undefined
          return (
            <li
              key={sheet.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 2,
                minWidth: 0,
                flexShrink: isCurrent ? 0 : 1,
              }}
            >
              {idx > 0 && (
                <ChevronRight
                  size={12}
                  color="#94a3b8"
                  aria-hidden="true"
                  style={{ flexShrink: 0 }}
                />
              )}
              {isCurrent ? (
                <span
                  aria-current="page"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    color: '#1e3a8a',
                    fontWeight: 600,
                    fontSize: 11.5,
                    whiteSpace: 'nowrap',
                    maxWidth: 220,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={`${sheet.folioNumber ? `${sheet.folioNumber} · ` : ''}${sheet.name} (${sheet.id})`}
                >
                  {sheet.folioNumber && (
                    <span
                      style={{
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: 10,
                        color: '#1d4ed8',
                      }}
                    >
                      {sheet.folioNumber}
                    </span>
                  )}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{sheet.name}</span>
                  {kindMeta && (
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 600,
                        color: kindMeta.color,
                        opacity: 0.85,
                      }}
                    >
                      {isZh ? kindMeta.zh : kindMeta.en}
                    </span>
                  )}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectSheet(sheet.id)}
                  title={`${sheet.folioNumber ? `${sheet.folioNumber} · ` : ''}${sheet.name} (${sheet.id})`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    padding: '1px 5px',
                    border: 'none',
                    borderRadius: 4,
                    background: 'transparent',
                    color: '#475569',
                    fontSize: 11.5,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    maxWidth: 140,
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{sheet.name}</span>
                </button>
              )}
            </li>
          )
        })}
      </ol>

      {/* Hint chips on the right */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
        {childSheets.length > 0 && (
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => {
                if (childSheets.length === 1) {
                  onSelectSheet(childSheets[0].id)
                } else {
                  setOpenMenu((prev) => (prev === 'children' ? null : 'children'))
                }
              }}
              aria-expanded={childSheets.length > 1 ? openMenu === 'children' : undefined}
              title={
                childSheets.length === 1
                  ? isZh
                    ? `进入子页：${childSheets[0].name}`
                    : `Open child sheet: ${childSheets[0].name}`
                  : isZh
                    ? '查看下级子页'
                    : 'View child sheets'
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                height: 21,
                padding: '0 7px',
                borderRadius: 999,
                border: '1px solid #c7d2fe',
                background: '#eef2ff',
                color: '#4338ca',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Layers size={11} aria-hidden="true" />
              <span>{isZh ? `${childSheets.length} 子页` : `${childSheets.length} sub`}</span>
            </button>

            {openMenu === 'children' && childSheets.length > 1 && (
              <div
                role="menu"
                aria-label={isZh ? '子图纸页' : 'Child sheets'}
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  right: 0,
                  minWidth: 180,
                  padding: 4,
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: 7,
                  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
                  zIndex: 30,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                {childSheets.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null)
                      onSelectSheet(child.id)
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '5px 8px',
                      border: 'none',
                      borderRadius: 5,
                      background: 'transparent',
                      color: '#0f172a',
                      fontSize: 11.5,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {child.name}
                    </span>
                    <span
                      style={{
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: 10,
                        color: '#64748b',
                        flexShrink: 0,
                      }}
                    >
                      {child.folioNumber || child.id}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {parentBlocks.length > 0 && (
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => {
                if (parentBlocks.length === 1) {
                  handleJumpParentBlock(parentBlocks[0].id, parentBlocks[0].sheetId)
                } else {
                  setOpenMenu((prev) => (prev === 'parentBlocks' ? null : 'parentBlocks'))
                }
              }}
              aria-expanded={parentBlocks.length > 1 ? openMenu === 'parentBlocks' : undefined}
              title={
                parentBlocks.length === 1
                  ? isZh
                    ? `返回父模块：${parentBlocks[0].tag} (${parentBlocks[0].name})`
                    : `Jump to parent block: ${parentBlocks[0].tag} (${parentBlocks[0].name})`
                  : isZh
                    ? '选择要返回的父模块'
                    : 'Choose parent block'
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                height: 21,
                padding: '0 7px',
                borderRadius: 999,
                border: '1px solid #a7f3d0',
                background: '#ecfdf5',
                color: '#047857',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <ArrowUpRight size={11} aria-hidden="true" />
              <span>
                {isZh
                  ? parentBlocks.length > 1
                    ? `返回父模块 (${parentBlocks.length})`
                    : '返回父模块'
                  : parentBlocks.length > 1
                    ? `Parent block (${parentBlocks.length})`
                    : 'Parent block'}
              </span>
            </button>

            {openMenu === 'parentBlocks' && parentBlocks.length > 1 && (
              <div
                role="menu"
                aria-label={isZh ? '父模块列表' : 'Parent blocks'}
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  right: 0,
                  minWidth: 190,
                  padding: 4,
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: 7,
                  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
                  zIndex: 30,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                {parentBlocks.map((block) => (
                  <button
                    key={block.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleJumpParentBlock(block.id, block.sheetId)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '5px 8px',
                      border: 'none',
                      borderRadius: 5,
                      background: 'transparent',
                      color: '#0f172a',
                      fontSize: 11.5,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {block.tag} · {block.name}
                    </span>
                    <span
                      style={{
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: 10,
                        color: '#64748b',
                        flexShrink: 0,
                      }}
                    >
                      {resolveItemSheetId(block.sheetId, defaultSheetId)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {onOpenTemplates && (
          <button
            type="button"
            className="btn-open-templates"
            onClick={onOpenTemplates}
            title={isZh ? '从通用入门模板新建图纸' : 'Create drawing from starter templates'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 8px',
              borderRadius: 5,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#334155',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {isZh ? '模板' : 'Templates'}
          </button>
        )}
      </div>
    </div>
  )
}
