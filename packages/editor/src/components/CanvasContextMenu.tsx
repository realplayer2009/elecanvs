import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ClipboardPaste,
  Copy,
  CopyPlus,
  FilePlus2,
  FolderInput,
  FolderPlus,
  Maximize2,
  PanelsTopLeft,
  RotateCw,
  Route,
  Trash2,
} from 'lucide-react'
import { useI18n } from '../i18n.js'
import './CanvasContextMenu.css'

export type ContextMenuState = {
  x: number
  y: number
  targetKind: 'blank' | 'device' | 'wire' | 'group' | 'reference' | 'bus'
  targetId?: string
} | null

export interface CanvasContextMenuProps {
  menu: ContextMenuState
  onClose: () => void
  onCopy?: () => void
  onPaste?: () => void
  canPaste?: boolean
  onDuplicate?: () => void
  onRotateCW?: () => void
  onDelete?: () => void
  /** True when the context-menu target is a locked device. */
  deleteDisabled?: boolean
  onResetWire?: () => void
  onFitView?: () => void
  onAddSheet?: () => void
  onEnterSubdiagram?: () => void
  onWrapAsSubdiagram?: () => void
  onCreateSubsheetView?: () => void
  hasSubdiagram?: boolean
}

interface MenuItemDef {
  id: string
  label: string
  shortcut?: string
  icon: ReactNode
  danger?: boolean
  disabled?: boolean
  onClick: () => void
}

type MenuEntry = MenuItemDef | { kind: 'separator'; id: string }

const VIEWPORT_MARGIN = 8
const ESTIMATED_WIDTH = 220
const ESTIMATED_HEIGHT = 240

function compactSeparators(groups: MenuItemDef[][]): MenuEntry[] {
  const nonEmpty = groups.filter((group) => group.length > 0)
  const entries: MenuEntry[] = []
  nonEmpty.forEach((group, groupIndex) => {
    if (groupIndex > 0) {
      entries.push({ kind: 'separator', id: `sep-${groupIndex}` })
    }
    entries.push(...group)
  })
  return entries
}

function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number,
): { left: number; top: number } {
  if (typeof window === 'undefined') {
    return { left: x, top: y }
  }
  const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
  const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN)
  return {
    left: Math.min(Math.max(VIEWPORT_MARGIN, x), maxLeft),
    top: Math.min(Math.max(VIEWPORT_MARGIN, y), maxTop),
  }
}

export function CanvasContextMenu({
  menu,
  onClose,
  onCopy,
  onPaste,
  canPaste = false,
  onDuplicate,
  onRotateCW,
  onDelete,
  deleteDisabled = false,
  onResetWire,
  onFitView,
  onAddSheet,
  onEnterSubdiagram,
  onWrapAsSubdiagram,
  onCreateSubsheetView,
  hasSubdiagram = false,
}: CanvasContextMenuProps) {
  const { lang } = useI18n()
  const isEn = lang === 'en'
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>(() =>
    menu ? clampPosition(menu.x, menu.y, ESTIMATED_WIDTH, ESTIMATED_HEIGHT) : { left: 0, top: 0 },
  )

  const entries = useMemo<MenuEntry[]>(() => {
    if (!menu) return []

    const run = (fn?: () => void) => () => {
      onClose()
      fn?.()
    }

    if (menu.targetKind === 'blank') {
      const clipboardGroup: MenuItemDef[] = []
      if (onPaste) {
        clipboardGroup.push({
          id: 'paste',
          label: isEn ? 'Paste' : '粘贴',
          shortcut: 'Ctrl+V',
          icon: <ClipboardPaste size={14} />,
          disabled: !canPaste,
          onClick: run(onPaste),
        })
      }
      const viewGroup: MenuItemDef[] = []
      if (onFitView) {
        viewGroup.push({
          id: 'fit-view',
          label: isEn ? 'Fit View' : '适配画布',
          shortcut: 'Ctrl+0',
          icon: <Maximize2 size={14} />,
          onClick: run(onFitView),
        })
      }
      if (onAddSheet) {
        viewGroup.push({
          id: 'add-sheet',
          label: isEn ? 'New Sheet' : '新建图纸页',
          icon: <FilePlus2 size={14} />,
          onClick: run(onAddSheet),
        })
      }
      return compactSeparators([clipboardGroup, viewGroup])
    }

    if (menu.targetKind === 'wire') {
      const wireGroup: MenuItemDef[] = []
      if (onResetWire) {
        wireGroup.push({
          id: 'reset-wire',
          label: isEn ? 'Reset Wire Route' : '重置导线路径',
          icon: <Route size={14} />,
          onClick: run(onResetWire),
        })
      }
      const dangerGroup: MenuItemDef[] = []
      if (onDelete) {
        dangerGroup.push({
          id: 'delete',
          label: isEn ? 'Delete' : '删除',
          shortcut: 'Del',
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: run(onDelete),
        })
      }
      return compactSeparators([wireGroup, dangerGroup])
    }

    const clipboardGroup: MenuItemDef[] = []
    if (onCopy) {
      clipboardGroup.push({
        id: 'copy',
        label: isEn ? 'Copy' : '复制',
        shortcut: 'Ctrl+C',
        icon: <Copy size={14} />,
        onClick: run(onCopy),
      })
    }
    if (onDuplicate) {
      clipboardGroup.push({
        id: 'duplicate',
        label: isEn ? 'Duplicate' : '创建副本',
        shortcut: 'Ctrl+D',
        icon: <CopyPlus size={14} />,
        onClick: run(onDuplicate),
      })
    }
    if (onPaste) {
      clipboardGroup.push({
        id: 'paste',
        label: isEn ? 'Paste' : '粘贴',
        shortcut: 'Ctrl+V',
        icon: <ClipboardPaste size={14} />,
        disabled: !canPaste,
        onClick: run(onPaste),
      })
    }

    const transformGroup: MenuItemDef[] = []
    if (menu.targetKind === 'device' && onRotateCW) {
      transformGroup.push({
        id: 'rotate-cw',
        label: isEn ? 'Rotate 90° CW' : '顺时针旋转 90°',
        icon: <RotateCw size={14} />,
        onClick: run(onRotateCW),
      })
    }

    const subdiagramGroup: MenuItemDef[] = []
    if (menu.targetKind === 'device') {
      if (hasSubdiagram && onEnterSubdiagram) {
        subdiagramGroup.push({
          id: 'enter-subdiagram',
          label: isEn ? 'Enter Subdiagram' : '进入子图',
          icon: <FolderInput size={14} />,
          onClick: run(onEnterSubdiagram),
        })
        if (onCreateSubsheetView) {
          subdiagramGroup.push({
            id: 'embed-subdiagram',
            label: isEn ? 'Embed Internal Diagram' : '内嵌内部图',
            icon: <PanelsTopLeft size={14} />,
            onClick: run(onCreateSubsheetView),
          })
        }
      } else if (!hasSubdiagram && onWrapAsSubdiagram) {
        subdiagramGroup.push({
          id: 'wrap-subdiagram',
          label: isEn ? 'Wrap as Subdiagram' : '封装为子图',
          icon: <FolderPlus size={14} />,
          onClick: run(onWrapAsSubdiagram),
        })
      }
    }

    const dangerGroup: MenuItemDef[] = []
    if (onDelete) {
      dangerGroup.push({
        id: 'delete',
        label: deleteDisabled
          ? isEn
            ? 'Delete (locked)'
            : '删除（已锁定）'
          : isEn
            ? 'Delete'
            : '删除',
        shortcut: 'Del',
        icon: <Trash2 size={14} />,
        danger: true,
        disabled: deleteDisabled,
        onClick: run(onDelete),
      })
    }

    return compactSeparators([clipboardGroup, transformGroup, subdiagramGroup, dangerGroup])
  }, [
    canPaste,
    deleteDisabled,
    hasSubdiagram,
    isEn,
    menu,
    onAddSheet,
    onClose,
    onCopy,
    onDelete,
    onDuplicate,
    onEnterSubdiagram,
    onCreateSubsheetView,
    onFitView,
    onPaste,
    onResetWire,
    onRotateCW,
    onWrapAsSubdiagram,
  ])

  useLayoutEffect(() => {
    if (!menu) return
    const rect = menuRef.current?.getBoundingClientRect()
    const width = rect?.width || ESTIMATED_WIDTH
    const height = rect?.height || ESTIMATED_HEIGHT
    setPos(clampPosition(menu.x, menu.y, width, height))
  }, [menu, entries.length])

  useEffect(() => {
    if (!menu) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }

    const handlePointerDown = (event: MouseEvent | PointerEvent) => {
      const target = event.target as Node | null
      if (menuRef.current && target && menuRef.current.contains(target)) {
        return
      }
      onClose()
    }

    const handleScroll = () => {
      onClose()
    }

    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('mousedown', handlePointerDown, true)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('mousedown', handlePointerDown, true)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [menu, onClose])

  if (!menu || entries.length === 0) return null

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={isEn ? 'Canvas context menu' : '画布右键菜单'}
      className="canvas-context-menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry) => {
        if ('kind' in entry && entry.kind === 'separator') {
          return <div key={entry.id} role="separator" className="canvas-context-menu-separator" />
        }
        const item = entry as MenuItemDef
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            aria-disabled={item.disabled || undefined}
            disabled={item.disabled}
            className={`canvas-context-menu-item${item.danger ? ' is-danger' : ''}`}
            onClick={() => {
              if (!item.disabled) item.onClick()
            }}
          >
            <span className="canvas-context-menu-label">
              <span className="canvas-context-menu-icon">{item.icon}</span>
              <span>{item.label}</span>
            </span>
            {item.shortcut && <span className="canvas-context-menu-shortcut">{item.shortcut}</span>}
          </button>
        )
      })}
    </div>
  )
}
