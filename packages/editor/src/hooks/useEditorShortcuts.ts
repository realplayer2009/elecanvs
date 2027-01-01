import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { Graph } from '@antv/x6'
import type { ElecanvsDocument } from '@elecanvs/ir'
import type { AlignMode } from '../canvasOps.js'
import type { ClipboardPayload } from '../clipboardOps.js'
import { createNudgeCoalescer } from '../nudgeCoalescer.js'
import { downloadText } from '../constants.js'
import { localize, type TranslateFn } from '../i18n.js'

interface UseEditorShortcutsOptions {
  graphRef: MutableRefObject<Graph | null>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  saveProjectRef: MutableRefObject<(() => void) | null>
  deleteSelectionRef: MutableRefObject<(() => void) | null>
  undoRef: MutableRefObject<(() => void) | null>
  redoRef: MutableRefObject<(() => void) | null>
  copySelectionRef: MutableRefObject<(() => void) | null>
  pasteSelectionRef: MutableRefObject<(() => void) | null>
  duplicateSelectionRef: MutableRefObject<(() => void) | null>
  handleAlignRef: MutableRefObject<((mode: AlignMode) => void) | null>
  nudgeSelectedRef: MutableRefObject<((dx: number, dy: number) => void) | null>
  selectedNodeIdsRef: MutableRefObject<string[]>
  selectedCellIdsRef: MutableRefObject<string[]>
  selectedIdRef: MutableRefObject<string | null>
  clipboardRef: MutableRefObject<ClipboardPayload | null>
  showGridRef: MutableRefObject<boolean>
  t: TranslateFn
  lang: string
  shortcutsOpen: boolean
  commandPaletteOpen: boolean
  setCommandPaletteOpen: Dispatch<SetStateAction<boolean>>
  setShortcutsOpen: Dispatch<SetStateAction<boolean>>
  setShowGrid: Dispatch<SetStateAction<boolean>>
  setSelectedId: (id: string | null) => void
  setStatusMsg: (msg: string) => void
  toggleFocusMode: () => void
}

/**
 * Global keyboard shortcuts for the editor canvas (save, find, palette,
 * undo/redo, clipboard, duplicate, delete, zoom, select-all, align, nudge,
 * grid, focus mode and Escape).
 */
export function useEditorShortcuts({
  graphRef,
  baseDocRef,
  saveProjectRef,
  deleteSelectionRef,
  undoRef,
  redoRef,
  copySelectionRef,
  pasteSelectionRef,
  duplicateSelectionRef,
  handleAlignRef,
  nudgeSelectedRef,
  selectedNodeIdsRef,
  selectedCellIdsRef,
  selectedIdRef,
  clipboardRef,
  showGridRef,
  t,
  lang,
  shortcutsOpen,
  commandPaletteOpen,
  setCommandPaletteOpen,
  setShortcutsOpen,
  setShowGrid,
  setSelectedId,
  setStatusMsg,
  toggleFocusMode,
}: UseEditorShortcutsOptions) {
  useEffect(() => {
    const nudgeCoalescer = createNudgeCoalescer((dx, dy) => nudgeSelectedRef.current?.(dx, dy))
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      // Save / find work even while typing inside an input.
      if (mod && e.shiftKey && key === 's') {
        e.preventDefault()
        saveProjectRef.current?.()
        return
      }
      if (mod && key === 's') {
        e.preventDefault()
        const current = baseDocRef.current
        const safeTitle = (current.title || current.id || 'elecanvs').replace(/[\\/:*?"<>|]+/g, '_')
        const filename = `${safeTitle}.elecanvs.json`
        downloadText(filename, JSON.stringify(current, null, 2), 'application/json')
        setStatusMsg(localize('已保存当前图纸：{file}', { file: filename }))
        return
      }
      if (mod && key === 'f') {
        e.preventDefault()
        const input = document.querySelector<HTMLInputElement>('.sidebar-search')
        input?.focus()
        input?.select()
        return
      }
      if (mod && key === 'k') {
        const openModal = document.querySelector('[aria-modal="true"]')
        if (openModal && !openModal.classList.contains('command-palette')) return
        e.preventDefault()
        setCommandPaletteOpen((open) => !open)
        return
      }
      if (mod && e.key === '\\') {
        e.preventDefault()
        toggleFocusMode()
        return
      }
      const target = e.target as HTMLElement | null
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      )
        return
      if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        // X6's keyboard plugin only fires when the graph container is focused.
        // After clicking toolbar / inspector buttons focus stays on the button,
        // so route Delete/Backspace to the same handler from the window instead.
        if (document.querySelector('[aria-modal="true"]')) return
        if (document.activeElement === graphRef.current?.container) return
        e.preventDefault()
        deleteSelectionRef.current?.()
        return
      }
      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undoRef.current?.()
      } else if (mod && ((key === 'z' && e.shiftKey) || key === 'y')) {
        e.preventDefault()
        redoRef.current?.()
      } else if (mod && key === 'c') {
        if (
          selectedNodeIdsRef.current.length === 0 &&
          selectedCellIdsRef.current.length === 0 &&
          !selectedIdRef.current
        )
          return
        e.preventDefault()
        copySelectionRef.current?.()
      } else if (mod && key === 'v') {
        if (!clipboardRef.current) return
        e.preventDefault()
        pasteSelectionRef.current?.()
      } else if (mod && key === 'd') {
        if (
          selectedNodeIdsRef.current.length === 0 &&
          selectedCellIdsRef.current.length === 0 &&
          !selectedIdRef.current
        )
          return
        e.preventDefault()
        duplicateSelectionRef.current?.()
      } else if (mod && e.key === '0') {
        e.preventDefault()
        graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 })
      } else if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        graphRef.current?.zoom(0.15)
      } else if (mod && e.key === '-') {
        e.preventDefault()
        graphRef.current?.zoom(-0.15)
      } else if (mod && key === 'a') {
        e.preventDefault()
        const graph = graphRef.current
        if (graph) {
          graph.select(
            graph
              .getNodes()
              .filter(
                (node) =>
                  !['device_label', 'group_label'].includes(
                    (node.getData() as { kind?: string } | undefined)?.kind ?? '',
                  ),
              ),
          )
        }
      } else if (e.altKey && key === 'a') {
        e.preventDefault()
        handleAlignRef.current?.('left')
      } else if (
        !mod &&
        !e.altKey &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      ) {
        if (selectedNodeIdsRef.current.length === 0) return
        e.preventDefault()
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
        nudgeCoalescer.enqueue(dx, dy)
      } else if (!mod && !e.altKey && e.key === '?') {
        e.preventDefault()
        setShortcutsOpen((v) => !v)
      } else if (!mod && !e.altKey && key === 'g') {
        e.preventDefault()
        const next = !showGridRef.current
        showGridRef.current = next
        setShowGrid(next)
        setStatusMsg(next ? t('statusbar.gridOn') : t('statusbar.gridOff'))
      } else if (e.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false)
          return
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false)
          return
        }
        graphRef.current?.cleanSelection()
        setSelectedId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      nudgeCoalescer.cancel()
    }
  }, [
    graphRef,
    baseDocRef,
    saveProjectRef,
    deleteSelectionRef,
    undoRef,
    redoRef,
    copySelectionRef,
    pasteSelectionRef,
    duplicateSelectionRef,
    handleAlignRef,
    nudgeSelectedRef,
    selectedNodeIdsRef,
    selectedCellIdsRef,
    selectedIdRef,
    clipboardRef,
    showGridRef,
    t,
    lang,
    shortcutsOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    setShortcutsOpen,
    setShowGrid,
    setSelectedId,
    setStatusMsg,
    toggleFocusMode,
  ])
}
