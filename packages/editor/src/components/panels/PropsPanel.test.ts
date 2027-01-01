import { createElement, isValidElement } from 'react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { SAMPLE_CABINET_WIRING, summarizeDocument } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { applyEditorDocumentCommand } from '../../editorCommands'
import type { EditorDocumentCommand } from '../../editorCommands'
import { isDevicePositionPinned } from '../../deviceLock'
import { PropsPanel } from './PropsPanel'

type PropsPanelProps = ComponentProps<typeof PropsPanel>

type ElementProps = Record<string, unknown> & { children?: ReactNode }

function findElement(
  node: ReactNode,
  predicate: (props: ElementProps) => boolean,
): ReactElement<ElementProps> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElement(child, predicate)
      if (match) return match
    }
    return undefined
  }
  if (!isValidElement<ElementProps>(node)) return undefined
  if (predicate(node.props)) return node
  return findElement(node.props.children, predicate)
}

function findByTestId(node: ReactNode, testId: string) {
  return findElement(node, (props) => props['data-testid'] === testId)
}

function renderPanel(doc: ElecanvsDocument, overrides: Partial<PropsPanelProps> = {}) {
  const selectedDevice = doc.devices[0]
  const onCommand = vi.fn()
  const props: PropsPanelProps = {
    doc,
    effectiveDoc: doc,
    sheets: doc.sheets ?? [],
    activeSheetId: doc.sheets?.[0]?.id ?? 'S1',
    summary: summarizeDocument(doc),
    routeMode: 'manhattan',
    selectedDevice,
    selectedGroup: undefined,
    selectedReference: undefined,
    selectedPowerBus: undefined,
    selectedWire: undefined,
    onCommand,
    onDeleteSelected: vi.fn(),
    onTraceFromDevice: vi.fn(),
    onJumpToSheet: vi.fn(() => true),
    onDuplicateSheet: vi.fn(),
    onReorderSheet: vi.fn(),
    onStatusMsg: vi.fn(),
    onSaveGenericComponent: vi.fn(),
    ...overrides,
  }
  let tree!: ReactElement<ElementProps>
  function Probe() {
    tree = PropsPanel(props)
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  return { tree, props, onCommand }
}

describe('PropsPanel layout position pin', () => {
  it('defaults to an enabled, unchecked position-only pin', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.devices[0].meta = {}
    const { tree } = renderPanel(doc)
    const toggle = findByTestId(tree, 'device-layout-position-pin')

    expect(toggle).toBeDefined()
    expect(toggle?.props.checked).toBe(false)
    expect(toggle?.props.disabled).toBe(false)
  })

  it('toggles layoutPinned through metadata commands without disabling manual editing', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.devices[0].meta = {}
    const first = renderPanel(doc)
    const toggle = findByTestId(first.tree, 'device-layout-position-pin')!

    const onLayoutChange = toggle.props.onChange as () => void
    onLayoutChange()

    expect(first.onCommand).toHaveBeenCalledWith({
      type: 'patch-device-meta',
      id: doc.devices[0].id,
      meta: { layoutPinned: true },
    })
    const pinnedDoc = applyEditorDocumentCommand(
      doc,
      first.onCommand.mock.calls[0][0] as EditorDocumentCommand,
    )
    expect(pinnedDoc.devices[0]?.meta?.layoutPinned).toBe(true)
    const second = renderPanel(pinnedDoc)
    const checkedToggle = findByTestId(second.tree, 'device-layout-position-pin')!
    expect(checkedToggle.props.checked).toBe(true)
    expect(findByTestId(second.tree, 'device-x')?.props.disabled).toBe(false)
    expect(findByTestId(second.tree, 'device-y')?.props.disabled).toBe(false)
    expect(findByTestId(second.tree, 'device-tag-input')?.props.disabled).toBe(false)
    expect(findByTestId(second.tree, 'device-name-input')?.props.disabled).not.toBe(true)
    const onCheckedChange = checkedToggle.props.onChange as () => void
    onCheckedChange()
    expect(second.onCommand).toHaveBeenCalledWith({
      type: 'patch-device-meta',
      id: doc.devices[0].id,
      meta: { layoutPinned: false },
    })
    const unpinnedDoc = applyEditorDocumentCommand(
      pinnedDoc,
      second.onCommand.mock.calls[0][0] as EditorDocumentCommand,
    )
    expect(unpinnedDoc.devices[0]?.meta?.layoutPinned).toBe(false)
  })

  it('keeps locked devices position-pinned while preserving the full-lock control', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.devices[0].meta = { locked: true, layoutPinned: true }
    const first = renderPanel(doc)
    const toggle = findByTestId(first.tree, 'device-layout-position-pin')!

    expect(toggle.props.checked).toBe(true)
    expect(toggle.props.disabled).toBe(true)
    expect(isDevicePositionPinned(doc.devices[0])).toBe(true)
    expect(renderToStaticMarkup(first.tree)).toContain('此处开关不可用')
    const onLayoutChange = toggle.props.onChange as () => void
    onLayoutChange()
    expect(first.onCommand).not.toHaveBeenCalled()

    const lockToggle = findByTestId(first.tree, 'device-lock-toggle')!
    expect(lockToggle.props['aria-pressed']).toBe(true)
    const onLockChange = lockToggle.props.onClick as () => void
    onLockChange()
    expect(first.onCommand).toHaveBeenCalledWith({
      type: 'patch-device-meta',
      id: doc.devices[0].id,
      meta: { locked: false },
    })
    const unlockedDoc = applyEditorDocumentCommand(
      doc,
      first.onCommand.mock.calls[0][0] as EditorDocumentCommand,
    )
    expect(unlockedDoc.devices[0].meta).toMatchObject({ locked: false, layoutPinned: true })
    expect(isDevicePositionPinned(unlockedDoc.devices[0])).toBe(true)
  })
})
