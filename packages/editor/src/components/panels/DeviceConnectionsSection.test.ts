import { createElement, isValidElement } from 'react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Device, ElecanvsDocument, Wire } from '@elecanvs/ir'
import { DeviceConnectionsSection } from './DeviceConnectionsSection.js'

type SectionProps = ComponentProps<typeof DeviceConnectionsSection>
type ElementProps = Record<string, unknown> & { children?: ReactNode }

function collectElements(
  node: ReactNode,
  predicate: (props: ElementProps) => boolean,
  out: Array<ReactElement<ElementProps>> = [],
): Array<ReactElement<ElementProps>> {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, predicate, out)
    return out
  }
  if (!isValidElement<ElementProps>(node)) return out
  if (predicate(node.props)) out.push(node)
  return collectElements(node.props.children, predicate, out)
}

function makeDoc(): ElecanvsDocument {
  const d1: Device = {
    id: 'd1',
    tag: 'QF1',
    name: 'Breaker',
    symbolId: 'circuit_breaker',
    category: 'switchgear',
    sheetId: 'S1',
    x: 0,
    y: 0,
    width: 60,
    height: 60,
    ports: [
      { id: '1', label: 'IN', side: 'top', offset: 0.5, electricalType: 'ac_phase' },
      { id: '2', label: 'OUT', side: 'bottom', offset: 0.5, electricalType: 'ac_phase' },
      { id: '3', label: 'AUX', side: 'right', offset: 0.5, electricalType: 'generic' },
    ],
  }
  const d2: Device = {
    id: 'd2',
    tag: 'KM1',
    name: 'Contactor',
    symbolId: 'contactor',
    category: 'switchgear',
    sheetId: 'S1',
    x: 200,
    y: 0,
    width: 60,
    height: 60,
    ports: [{ id: 'L1', label: 'L1', side: 'top', offset: 0.5, electricalType: 'ac_phase' }],
  }
  const d3: Device = {
    id: 'd3',
    tag: 'M1',
    name: 'Motor',
    symbolId: 'motor',
    category: 'actuator',
    sheetId: 'S2',
    x: 200,
    y: 200,
    width: 60,
    height: 60,
    ports: [{ id: 'U1', label: 'U1', side: 'top', offset: 0.5, electricalType: 'ac_phase' }],
  }
  const wires: Wire[] = [
    {
      id: 'w1',
      label: 'L101',
      gauge: '2.5mm²',
      signalType: 'ac_power',
      source: { deviceId: 'd1', portId: '1' },
      target: { deviceId: 'd2', portId: 'L1' },
    },
    {
      id: 'w2',
      label: 'U101',
      signalType: 'ac_power',
      source: { deviceId: 'd1', portId: '2' },
      target: { deviceId: 'd3', portId: 'U1' },
    },
  ]
  return {
    schemaVersion: '0.1.0',
    id: 'doc',
    title: 'Test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    sheets: [
      { id: 'S1', name: 'Main' },
      { id: 'S2', name: 'Motor Page' },
    ],
    devices: [d1, d2, d3],
    wires,
    nets: [],
    groups: [],
    harnesses: [],
  }
}

function renderSection(props: SectionProps) {
  let tree: ReactElement<ElementProps> | null = null
  function Probe() {
    tree = DeviceConnectionsSection(props)
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  return tree!
}

describe('DeviceConnectionsSection', () => {
  it('shows connected wire/target hops, unconnected ports and dispatches click navigation', () => {
    const doc = makeDoc()
    const onSelectNode = vi.fn()
    const onJumpToSheet = vi.fn(() => true)
    const tree = renderSection({
      doc,
      entityId: 'd1',
      sheets: doc.sheets ?? [],
      activeSheetId: 'S1',
      onSelectNode,
      onJumpToSheet,
    })

    const countEl = collectElements(tree, (p) => p['data-testid'] === 'device-connections-count')[0]
    expect(countEl?.props.children).toEqual([2, '/', 3])

    const wireBtn = collectElements(tree, (p) => p['data-testid'] === 'connection-wire-w1')[0]
    expect(wireBtn?.props.children).toBe('L101 (2.5mm²)')
    ;(wireBtn?.props.onClick as () => void)()
    expect(onSelectNode).toHaveBeenCalledWith('w1')

    const sameSheetTarget = collectElements(
      tree,
      (p) => p['data-testid'] === 'connection-target-d2',
    )[0]
    ;(sameSheetTarget?.props.onClick as () => void)()
    expect(onSelectNode).toHaveBeenCalledWith('d2')

    const crossSheetTarget = collectElements(
      tree,
      (p) => p['data-testid'] === 'connection-target-d3',
    )[0]
    ;(crossSheetTarget?.props.onClick as () => void)()
    expect(onJumpToSheet).toHaveBeenCalledWith('S2', expect.objectContaining({ focusCellId: 'd3' }))

    const unconnected = collectElements(
      tree,
      (p) => p['data-testid'] === 'device-connections-unconnected',
    )[0]
    expect(JSON.stringify(unconnected?.props.children)).toContain('3(AUX)')
  })

  it('renders clickable multi-hop continuation for pass-through components', () => {
    const doc = makeDoc()
    doc.devices[1].ports.push({
      id: 'T1',
      label: 'T1',
      side: 'bottom',
      offset: 0.5,
      electricalType: 'ac_phase',
    })
    doc.devices.push({
      id: 'd4',
      tag: 'FR1',
      name: 'Thermal Relay',
      symbolId: 'thermal_relay',
      category: 'protection',
      sheetId: 'S1',
      x: 320,
      y: 0,
      width: 60,
      height: 60,
      ports: [{ id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'ac_phase' }],
    })
    doc.wires.push({
      id: 'w3',
      label: 'L201',
      signalType: 'ac_power',
      source: { deviceId: 'd2', portId: 'T1' },
      target: { deviceId: 'd4', portId: '1' },
    })
    const onSelectNode = vi.fn()
    const tree = renderSection({
      doc,
      entityId: 'd1',
      sheets: doc.sheets ?? [],
      activeSheetId: 'S1',
      onSelectNode,
    })
    const hopBtn = collectElements(tree, (p) => p['data-testid'] === 'connection-hop-d4')[0]
    expect(hopBtn).toBeDefined()
    ;(hopBtn?.props.onClick as () => void)()
    expect(onSelectNode).toHaveBeenCalledWith('d4')
  })

  it('shows sheet zone badge and clickable cross-reference partner chips', () => {
    const doc = makeDoc()
    doc.devices[0].crossRefGroup = 'GRP-QF1'
    doc.devices.push({
      id: 'd5',
      tag: 'QF1',
      name: 'Breaker Aux Contact',
      symbolId: 'aux_contact',
      category: 'switchgear',
      crossRefGroup: 'GRP-QF1',
      sheetId: 'S2',
      x: 400,
      y: 300,
      width: 40,
      height: 40,
      ports: [{ id: '13', label: '13', side: 'top', offset: 0.5, electricalType: 'generic' }],
    })
    const onSelectNode = vi.fn()
    const onJumpToSheet = vi.fn(() => true)
    const tree = renderSection({
      doc,
      entityId: 'd1',
      sheets: doc.sheets ?? [],
      activeSheetId: 'S1',
      onSelectNode,
      onJumpToSheet,
    })

    const zoneBadge = collectElements(tree, (p) => p['data-testid'] === 'device-zone-badge')[0]
    expect(zoneBadge).toBeDefined()
    expect(zoneBadge?.props.children).toMatch(/^\/S1\.[A-Z]\d+$/)

    const partnerChip = collectElements(tree, (p) => p['data-testid'] === 'crossref-partner-d5')[0]
    expect(partnerChip).toBeDefined()
    ;(partnerChip?.props.onClick as () => void)()
    expect(onJumpToSheet).toHaveBeenCalledWith('S2', expect.objectContaining({ focusCellId: 'd5' }))
  })

  it('returns null for unknown entity', () => {
    const doc = makeDoc()
    const tree = renderSection({
      doc,
      entityId: 'missing',
      sheets: doc.sheets ?? [],
      activeSheetId: 'S1',
    })
    expect(tree).toBeNull()
  })
})
