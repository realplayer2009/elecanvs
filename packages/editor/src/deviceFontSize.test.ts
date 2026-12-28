import { describe, expect, it, vi } from 'vitest'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import { buildPowerFlagSvgDataUrl, getSymbol } from '@elecanvs/symbols'
import { deviceLabelToX6Node, deviceToX6Node, getDeviceLabelNodes } from './x6Adapter'
import { getDeviceLabelId } from './deviceLabelGeometry'
import {
  getDeviceLabelFontSize,
  getDeviceLabelLineHeight,
  getDeviceLabelOffset,
  getDeviceLabelRect,
  getDeviceLabelSize,
} from './deviceLabelGeometry'
import { buildGenericComponentSvgBody } from './genericComponent'
import { createRelayStrip, renderRelayStripSvg } from './relayStrip'
import { buildSubsheetViewSvg, createSubsheetView } from './subsheetView'

vi.mock('@antv/x6', () => ({
  Graph: { registerPortLabelLayout: () => {} },
  routerRegistry: { get: () => null, register: () => {} },
  Model: {
    fromJSON: ({ cells }: { cells: Array<{ id: string; shape: string }> }) => [...cells],
  },
}))

function json(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>
}

function symbolDevice(symbolId: string, overrides: Partial<Device> = {}): Device {
  const symbol = getSymbol(symbolId)
  if (!symbol) throw new Error(`missing built-in symbol: ${symbolId}`)
  return {
    id: `dev-${symbolId}`,
    tag: symbol.defaultTagPrefix + '1',
    symbolId,
    name: symbol.name,
    category: symbol.category,
    width: symbol.width,
    height: symbol.height,
    x: 0,
    y: 0,
    ports: symbol.ports.map((port) => ({ ...port })),
    ...overrides,
  }
}

function genericDevice(overrides: Partial<Device> = {}): Device {
  return {
    id: 'g1',
    tag: 'G1',
    symbolId: 'generic_component',
    name: '自定义元件',
    category: '柜内通用图元',
    width: 200,
    height: 120,
    x: 0,
    y: 0,
    ports: [],
    ...overrides,
  }
}

function makeDoc(overrides: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-font-size-test',
    title: 'Font size test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices: [],
    nets: [],
    wires: [],
    harnesses: [],
    ...overrides,
  }
}

describe('device label font size overrides', () => {
  it('keeps default geometry when no override is set', () => {
    const device = symbolDevice('battery_bms', { name: '主电机' })
    expect(getDeviceLabelFontSize(device, 'tag')).toBe(11.5)
    expect(getDeviceLabelFontSize(device, 'name')).toBe(10.5)
    expect(getDeviceLabelLineHeight(device, 'tag')).toBe(14)
    expect(getDeviceLabelSize(device, 'name')).toEqual({ width: 96, height: 20 })
    expect(getDeviceLabelOffset(device, 'tag').dy).toBe(-device.height / 2 - 14)
    expect(getDeviceLabelOffset(device, 'name').dy).toBe(device.height / 2 + 16)
  })

  it('scales label boxes, line height and offsets outward with the font size', () => {
    const base = symbolDevice('battery_bms', { name: '主电机启动按钮' })
    const large: Device = {
      ...base,
      meta: { tagFontSize: 20, nameFontSize: 21 },
    }
    expect(getDeviceLabelSize(base, 'name')).toEqual({ width: 96, height: 20 })
    // 21 / 10.5 = 2x: 7 CJK chars * 11 * 2 = 154 + 18 padding.
    expect(getDeviceLabelSize(large, 'name')).toEqual({ width: 172, height: 34 })
    expect(getDeviceLabelLineHeight(large, 'tag')).toBe(24.3)
    expect(getDeviceLabelSize(large, 'tag').height).toBe(30)
    // Inner edge of the larger label keeps the same 4 / 6 px gap from the box.
    expect(getDeviceLabelOffset(large, 'tag').dy).toBe(-base.height / 2 - 15 - 4)
    expect(getDeviceLabelOffset(large, 'name').dy).toBe(base.height / 2 + 17 + 6)
    // Multi-line labels still grow away from the device on top of the new size.
    const multiline: Device = { ...large, name: '主电机\n启动按钮' }
    // Longest line 启动按钮 (4 chars) at 2x: ceil(4 * 11 * 2) + 18 = 106.
    expect(getDeviceLabelSize(multiline, 'name')).toEqual({ width: 106, height: 62 })
    expect(getDeviceLabelOffset(multiline, 'name').dy).toBe(base.height / 2 + 17 + 6 + 14)
  })

  it('renders tag/name label nodes with the override font size and scaled line height', () => {
    const device = symbolDevice('coil', {
      tag: 'K1',
      name: '主电机',
      meta: { tagFontSize: 18, nameFontSize: 14 },
    })
    const tagNode = json(deviceLabelToX6Node(device, 'tag'))
    const nameNode = json(deviceLabelToX6Node(device, 'name'))
    const tagLabel = json(json(tagNode.attrs).label)
    const nameLabel = json(json(nameNode.attrs).label)
    expect(tagLabel.fontSize).toBe(18)
    expect(nameLabel.fontSize).toBe(14)
    expect(tagLabel.lineHeight).toBe(21.9)
    expect(nameLabel.lineHeight).toBe(18.7)
    expect(tagNode.height).toBe(28)
    expect(nameNode.height).toBe(25)
    // Manual drag offsets still win over the automatic font-size placement.
    const moved: Device = { ...device, meta: { ...device.meta, nameLabelDy: 120 } }
    const movedNode = json(deviceLabelToX6Node(moved, 'name'))
    expect(movedNode.y).toBe(getDeviceLabelRect(moved, 'name').y)
    expect(movedNode.y).not.toBe(nameNode.y)
    expect(getDeviceLabelNodes(device)).toHaveLength(2)
    expect(json(getDeviceLabelNodes(device)[0]).id).toBe(getDeviceLabelId(device.id, 'tag'))
  })
})

describe('port label font size overrides', () => {
  it('applies portLabelFontSize to port group text and label backgrounds', () => {
    const device = symbolDevice('coil', { meta: { portLabelFontSize: 12 } })
    const node = json(deviceToX6Node(device))
    const ports = json(node.ports)
    const groups = json(ports.groups)
    expect(json(json(groups.left).attrs).text).toMatchObject({ fontSize: 12 })
    expect(json(json(groups.right).attrs).text).toMatchObject({ fontSize: 12 })
    const items = ports.items as Array<Record<string, unknown>>
    expect(items.length).toBeGreaterThan(0)
    const bg = json(json(items[0].attrs).labelBg)
    expect(bg.height).toBe(20)
  })

  it('keeps generic components on their dedicated port font size', () => {
    const device = genericDevice({
      ports: [{ id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'generic' }],
      meta: { portLabelFontSize: 16, genericPortLabelFontSize: 7 },
    })
    const node = json(deviceToX6Node(device))
    const groups = json(json(node.ports).groups)
    expect(json(json(groups.left).attrs).text).toMatchObject({ fontSize: 7 })
  })
})

describe('symbol / internal text font size overrides', () => {
  it('applies symbolFontSize to built-in symbol SVG text', () => {
    const device = symbolDevice('battery_bms', { meta: { symbolFontSize: 24 } })
    const node = json(deviceToX6Node(device))
    const href = String(json(json(node.attrs).image)['xlink:href'])
    const svg = decodeURIComponent(href.split(',')[1] ?? '')
    expect(svg).toContain('font-size="24"')
    expect(svg).not.toContain('font-size="13"')
  })

  it('applies symbolFontSize to generic component titles', () => {
    const device = genericDevice({ meta: { symbolFontSize: 26 } })
    expect(buildGenericComponentSvgBody(device)).toContain('font-size="26"')
    // Without override the title keeps its automatic width-based sizing.
    expect(buildGenericComponentSvgBody(genericDevice({ width: 144 }))).toContain('font-size="12"')
  })

  it('applies symbolFontSize to power flag text', () => {
    const device = symbolDevice('power_flag_l', { meta: { symbolFontSize: 22 } })
    const svg = decodeURIComponent(buildPowerFlagSvgDataUrl(device).split(',')[1] ?? '')
    expect(svg).toContain('font-size="22"')
    expect(svg).toContain('>L<')
  })

  it('applies symbolFontSize to relay strip tag and coil labels', () => {
    const doc = makeDoc()
    const { relayDevice } = createRelayStrip(doc, { tag: 'KA1' })
    const defaultSvg = renderRelayStripSvg(relayDevice)
    expect(defaultSvg).toContain('font-size="10.5"')
    const scaled = renderRelayStripSvg({
      ...relayDevice,
      meta: { ...relayDevice.meta, symbolFontSize: 21 },
    })
    // Units render under scale(0.75); the override is divided by that scale so
    // the effective on-screen tag size is 21 and the coil label follows at 14.
    expect(scaled).toContain('font-size="28"')
    expect(scaled).toContain('font-size="18.67"')
    expect(scaled).not.toContain('font-size="10.5"')
  })

  it('applies tag/name/port/symbol overrides to embedded sub-sheet views', () => {
    const child: Device = symbolDevice('battery_bms', {
      id: 'child1',
      tag: 'K1',
      name: '子图线圈',
      sheetId: 'S2',
      x: 100,
      y: 100,
      meta: { tagFontSize: 16, nameFontSize: 14, portLabelFontSize: 11, symbolFontSize: 22 },
    })
    const parent: Device = genericDevice({
      id: 'P',
      tag: 'U1',
      name: '控制器',
      sheetId: 'S1',
      x: 120,
      y: 120,
      childSheetId: 'S2',
    })
    const doc = makeDoc({
      sheets: [
        { id: 'S1', name: '主图' },
        { id: 'S2', name: '内部图', sheetKind: 'detail' },
      ],
      devices: [parent, child],
    })
    const created = createSubsheetView(doc, 'P')
    expect(created.viewDevice).toBeDefined()
    const svg = buildSubsheetViewSvg(created.document, created.viewDevice!)
    expect(svg).toContain('font-size="16"')
    expect(svg).toContain('font-size="14"')
    expect(svg).toContain('font-size="11"')
    expect(svg).toContain('font-size="22"')
  })
})
