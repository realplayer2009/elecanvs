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
}

const KIND_LABELS: Record<SheetKind, { zh: string; en: string }> = {
  overview: { zh: '总览', en: 'Overview' },
  subdiagram: { zh: '子图', en: 'Sub' },
  detail: { zh: '详图', en: 'Detail' },
}

export function SheetBreadcrumb({
  doc,
  activeSheetId,
  treeOpen,
  onSelectSheet,
  onJumpToParentBlock,
  onToggleTree,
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
      if (!containerRef.current?.contains(event.target as Node | null)) setOpenMenu(null)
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
    if (onJumpToParentBlock) onJumpToParentBlock(targetSheetId, deviceId)
    else onSelectSheet(targetSheetId)
  }

  return (
    <div
      ref={containerRef}
      className="sheet-breadcrumb"
      role="navigation"
      aria-label={isZh ? '图纸层级面包屑' : 'Sheet breadcrumb'}
    >
      <button
        type="button"
        className={`breadcrumb-toggle${treeOpen ? ' is-active' : ''}`}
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
      >
        <FolderTree size={12} aria-hidden="true" />
        <span>{isZh ? '目录' : 'Tree'}</span>
      </button>

      {parentSheet && (
        <button
          type="button"
          className="breadcrumb-parent"
          onClick={() => onSelectSheet(parentSheet.id)}
          title={isZh ? `返回上级：${parentSheet.name}` : `Back to parent: ${parentSheet.name}`}
          aria-label={
            isZh ? `返回上级图纸 ${parentSheet.name}` : `Back to parent sheet ${parentSheet.name}`
          }
        >
          <ChevronLeft size={14} />
        </button>
      )}

      <ol className="breadcrumb-list">
        {ancestors.map((sheet, idx) => {
          const isCurrent = idx === ancestors.length - 1
          const kindMeta = sheet.sheetKind ? KIND_LABELS[sheet.sheetKind] : undefined
          return (
            <li key={sheet.id} className={`breadcrumb-item${isCurrent ? ' is-current' : ''}`}>
              {idx > 0 && (
                <ChevronRight className="breadcrumb-separator" size={12} aria-hidden="true" />
              )}
              {isCurrent ? (
                <span
                  className="breadcrumb-current"
                  aria-current="page"
                  title={`${sheet.folioNumber ? `${sheet.folioNumber} · ` : ''}${sheet.name} (${sheet.id})`}
                >
                  {sheet.folioNumber && (
                    <span className="breadcrumb-folio">{sheet.folioNumber}</span>
                  )}
                  <span className="breadcrumb-name">{sheet.name}</span>
                  {kindMeta && (
                    <span className={`breadcrumb-kind kind-${sheet.sheetKind}`}>
                      {isZh ? kindMeta.zh : kindMeta.en}
                    </span>
                  )}
                </span>
              ) : (
                <button
                  type="button"
                  className="breadcrumb-link"
                  onClick={() => onSelectSheet(sheet.id)}
                  title={`${sheet.folioNumber ? `${sheet.folioNumber} · ` : ''}${sheet.name} (${sheet.id})`}
                >
                  <span>{sheet.name}</span>
                </button>
              )}
            </li>
          )
        })}
      </ol>

      <div className="breadcrumb-hints">
        {childSheets.length > 0 && (
          <div className="breadcrumb-menu-wrap">
            <button
              type="button"
              className="breadcrumb-chip children"
              onClick={() => {
                if (childSheets.length === 1) onSelectSheet(childSheets[0].id)
                else setOpenMenu((prev) => (prev === 'children' ? null : 'children'))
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
            >
              <Layers size={11} aria-hidden="true" />
              <span>{isZh ? `${childSheets.length} 子页` : `${childSheets.length} sub`}</span>
            </button>
            {openMenu === 'children' && childSheets.length > 1 && (
              <div
                className="breadcrumb-menu"
                role="menu"
                aria-label={isZh ? '子图纸页' : 'Child sheets'}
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
                  >
                    <span>{child.name}</span>
                    <span className="breadcrumb-menu-id">{child.folioNumber || child.id}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {parentBlocks.length > 0 && (
          <div className="breadcrumb-menu-wrap">
            <button
              type="button"
              className="breadcrumb-chip parent"
              onClick={() => {
                if (parentBlocks.length === 1)
                  handleJumpParentBlock(parentBlocks[0].id, parentBlocks[0].sheetId)
                else setOpenMenu((prev) => (prev === 'parentBlocks' ? null : 'parentBlocks'))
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
                className="breadcrumb-menu"
                role="menu"
                aria-label={isZh ? '父模块列表' : 'Parent blocks'}
              >
                {parentBlocks.map((block) => (
                  <button
                    key={block.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleJumpParentBlock(block.id, block.sheetId)}
                  >
                    <span>
                      {block.tag} · {block.name}
                    </span>
                    <span className="breadcrumb-menu-id">
                      {resolveItemSheetId(block.sheetId, defaultSheetId)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
