import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

export const SHELL_LEFT_WIDTH_KEY = 'elecanvs.shell.leftWidth'
export const SHELL_RIGHT_WIDTH_KEY = 'elecanvs.shell.rightWidth'
export const SHELL_LEFT_COLLAPSED_KEY = 'elecanvs.shell.leftCollapsed'
export const SHELL_RIGHT_COLLAPSED_KEY = 'elecanvs.shell.rightCollapsed'

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function readShellNumber(key: string, fallback: number, min: number, max: number) {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback
  } catch {
    return fallback
  }
}

export function readShellBoolean(key: string, fallback = false) {
  try {
    const stored = window.localStorage.getItem(key)
    return stored === null ? fallback : stored === 'true'
  } catch {
    return fallback
  }
}

export interface SidebarResizeHandleProps {
  side: 'left' | 'right'
  value: number
  min: number
  max: number
  label: string
  onChange: (value: number) => void
}

export function SidebarResizeHandle({
  side,
  value,
  min,
  max,
  label,
  onChange,
}: SidebarResizeHandleProps) {
  const [dragging, setDragging] = useState(false)
  const draggingRef = useRef(false)

  const stopDragging = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <div
      className={`shell-resize-handle shell-resize-${side}${dragging ? ' is-dragging' : ''}`}
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault()
        draggingRef.current = true
        setDragging(true)
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current) return
        const workspace = event.currentTarget.closest('.workspace')?.getBoundingClientRect()
        if (!workspace) return
        const next =
          side === 'left' ? event.clientX - workspace.left : workspace.right - event.clientX
        onChange(clamp(next, min, max))
      }}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onLostPointerCapture={() => {
        draggingRef.current = false
        setDragging(false)
      }}
      onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
        const previous = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
        if (previous !== 0) {
          event.preventDefault()
          onChange(clamp(value + (side === 'left' ? previous : -previous), min, max))
        } else if (event.key === 'Home') {
          event.preventDefault()
          onChange(min)
        } else if (event.key === 'End') {
          event.preventDefault()
          onChange(max)
        }
      }}
    />
  )
}
