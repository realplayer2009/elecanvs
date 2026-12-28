import { describe, expect, it } from 'vitest'
import { resolveSubdiagramPortBindings, type Device, type ElecanvsDocument } from '@elecanvs/ir'
import {
  SUBSHEET_VIEW_SYMBOL_ID,
  buildSubsheetViewSvg,
  convertSubsheetViewToComponent,
  createSubsheetView,
  getEmbeddedContentBounds,
  getSubsheetViewParentDeviceId,
  getSubsheetViewTargetSheetId,
  isSubsheetViewDevice,
} from './subsheetView'
import { deviceSupportsLabelVisibility, getVisibleDeviceLabelKinds } from './deviceLabelVisibility'

function makeDevice(overrides: Partial<Device> & { id: string; tag: string }): Device {
  return {
    symbolId: 'generic_component',
    name: overrides.tag,
    category: 'control',
    location: '柜内',
    spec: '',
    width: 80,
    height: 40,
    x: 0,
    y: 0,
    ports: [
      { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
    ],
    ...overrides,
  }
}

function makeDoc(): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-view-test',
    title: 'Subsheet View Test',
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: {},
    sheets: [
      { id: 'S1', name: '主图' },
      { id: 'S2', name: '内部图', sheetKind: 'detail' },
      { id: 'S3', name: '其它图' },
    ],
    devices: [
      makeDevice({
        id: 'P',
        tag: 'U1',
        name: '控制器',
        sheetId: 'S1',
        x: 120,
        y: 120,
        childSheetId: 'S2',
      }),
      makeDevice({ id: 'OTHER', tag: 'HL9', name: '主图灯', sheetId: 'S1', x: 600, y: 120 }),
      makeDevice({ id: 'R1', tag: 'R1', name: '电阻', sheetId: 'S2', x: 100, y: 100 }),
      makeDevice({ id: 'R2', tag: 'R2', name: '电阻2', sheetId: 'S2', x: 320, y: 100 }),
    ],
    wires: [
      {
        id: 'W1',
        label: '101',
        labelVisible: true,
        source: { deviceId: 'R1', portId: 'P2' },
        target: { deviceId: 'R2', portId: 'P1' },
        signalType: 'dc_control',
      },
      {
        id: 'W_HOST',
        label: 'HOST',
        source: { deviceId: 'P', portId: 'P2' },
        target: { deviceId: 'OTHER', portId: 'P1' },
        signalType: 'dc_control',
      },
    ],
    nets: [],
    harnesses: [],
  }
}

describe('subsheetView', () => {
  it('recognises embedded view devices and resolves their target', () => {
    const view = makeDevice({
      id: 'V1',
      tag: 'IV1',
      symbolId: SUBSHEET_VIEW_SYMBOL_ID,
      sheetId: 'S1',
      childSheetId: 'S2',
      meta: { parentDeviceId: 'P' },
      ports: [],
    })
    expect(isSubsheetViewDevice(view)).toBe(true)
    expect(isSubsheetViewDevice({ symbolId: 'generic_component' })).toBe(false)
    expect(getSubsheetViewTargetSheetId(view)).toBe('S2')
    expect(getSubsheetViewParentDeviceId(view)).toBe('P')
    expect(deviceSupportsLabelVisibility(view)).toBe(false)
    expect(getVisibleDeviceLabelKinds(view)).toEqual([])
  })

  it('creates an embedded view on the parent sheet, ensures interfaces and never mutates the input', () => {
    const doc = makeDoc()
    const snapshot = JSON.stringify(doc)
    const result = createSubsheetView(doc, 'P')
    expect(result.ok).toBe(true)
    expect(result.viewDevice).toBeDefined()
    expect(result.createdInterfaceIds.length).toBe(2)
    expect(JSON.stringify(doc)).toBe(snapshot)
    expect(result.document.devices.some((d) => d.id === 'P')).toBe(true)
    const view = result.viewDevice!
    expect(view.symbolId).toBe(SUBSHEET_VIEW_SYMBOL_ID)
    expect(view.sheetId).toBe('S1')
    expect(view.childSheetId).toBe('S2')
    expect(view.meta?.parentDeviceId).toBe('P')
    expect(view.itemKind).toBe('annotation')
    expect(view.ports).toEqual([])
    expect(view.width).toBeGreaterThanOrEqual(240)
    expect(view.height).toBeGreaterThanOrEqual(160)
    expect(view.tag).toMatch(/^IV\d+$/)
    // Placed on the same sheet, not overlapping the parent or other devices.
    expect(
      view.x + view.width <= 120 ||
        view.x >= 120 + 80 ||
        view.y + view.height <= 120 ||
        view.y >= 160,
    ).toBe(true)
    // Interface nodes were added to the target sheet and bound to the parent's ports.
    const interfaceNodes = result.document.devices.filter(
      (d) => d.sheetId === 'S2' && d.meta?.sheetInterface === true,
    )
    expect(interfaceNodes.length).toBe(2)
    expect(interfaceNodes.map((d) => d.meta?.interfacePortId).sort()).toEqual(['P1', 'P2'])
    // Second call is idempotent for interfaces and uses the next free tag.
    const second = createSubsheetView(result.document, 'P')
    expect(second.ok).toBe(true)
    expect(second.createdInterfaceIds).toEqual([])
    expect(second.viewDevice!.tag).not.toBe(view.tag)
  })

  it('rejects modules without a target sub-sheet', () => {
    const doc = makeDoc()
    const res = createSubsheetView(doc, 'OTHER')
    expect(res.ok).toBe(false)
    expect(res.message).toContain('内部子图')
    expect(res.document).toBe(doc)
  })

  it('renders child devices, wires, labels and interface highlights while excluding other sheets', () => {
    const doc = makeDoc()
    const created = createSubsheetView(doc, 'P')
    const view = created.viewDevice!
    const svg = buildSubsheetViewSvg(created.document, view)
    expect(svg).toContain('U1 · 内部图')
    expect(svg).toContain('S2 · 内部图')
    expect(svg).toContain('R1')
    expect(svg).toContain('R2')
    expect(svg).toContain('101')
    expect(svg).toContain('接口节点 2 个')
    expect(svg).toContain('双击进入子图')
    // Parent sheet-only device must not be drawn inside the embedded view.
    expect(svg).not.toContain('HL9')
    expect(svg).not.toContain('主图灯')
    // Highlight chips use the parent port labels (1 / 2).
    expect(svg).toContain('>1</text>')
    expect(svg).toContain('>2</text>')
    // Default size is derived from the child sheet content.
    expect(svg).toContain(`width="${view.width}"`)
    expect(svg).toContain(`height="${view.height}"`)
  })

  it('warns about unbound parent ports when interface creation is skipped', () => {
    const doc = makeDoc()
    const created = createSubsheetView(doc, 'P', { ensureInterfaces: false })
    expect(created.ok).toBe(true)
    expect(created.createdInterfaceIds).toEqual([])
    const svg = buildSubsheetViewSvg(created.document, created.viewDevice!)
    expect(svg).toContain('未绑定接口：P1 / P2')
  })

  it('renders missing targets as a placeholder and reports nested views without recursion', () => {
    const doc = makeDoc()
    const created = createSubsheetView(doc, 'P')
    const view = created.viewDevice!
    const missing = { ...view, id: 'V-MISSING', childSheetId: 'NOPE' }
    const svgMissing = buildSubsheetViewSvg(created.document, missing)
    expect(svgMissing).toContain('目标子图不存在')

    const withNested = {
      ...created.document,
      devices: [
        ...created.document.devices,
        {
          ...view,
          id: 'V-NESTED',
          tag: 'IV9',
          name: '嵌套内部图',
          sheetId: 'S2',
          childSheetId: 'S3',
          x: 40,
          y: 220,
        },
      ],
    }
    const svg = buildSubsheetViewSvg(withNested, view)
    expect(svg).toContain('内部图 · IV9')
    expect(svg).not.toContain('IV9 · 内部图')
  })

  it('reflects resized view dimensions in the rendered svg', () => {
    const doc = makeDoc()
    const created = createSubsheetView(doc, 'P', { width: 480, height: 300 })
    const view = { ...created.viewDevice!, width: 400, height: 250 }
    const svg = buildSubsheetViewSvg(created.document, view)
    expect(svg).toContain('width="400"')
    expect(svg).toContain('height="250"')
    // Rendering without a document still produces a valid placeholder.
    const placeholder = buildSubsheetViewSvg(undefined, view)
    expect(placeholder).toContain('目标子图不存在')
  })

  it('computes content bounds from devices, buses and references', () => {
    const doc = makeDoc()
    const child = {
      ...doc,
      devices: doc.devices.filter((d) => d.sheetId === 'S2'),
      wires: [],
      powerBuses: [
        {
          id: 'B1',
          tag: 'WB1',
          name: '母线',
          sheetId: 'S2',
          conductors: ['L1', 'N'],
          signalType: 'ac_power' as const,
          x: 50,
          y: 20,
          width: 400,
          height: 18,
        },
      ],
    }
    const bounds = getEmbeddedContentBounds(child)
    expect(bounds).not.toBeNull()
    expect(bounds!.minX).toBe(50)
    expect(bounds!.minY).toBe(20)
    expect(bounds!.maxX).toBe(450)
    expect(bounds!.maxY).toBe(140)
  })

  it('includes the rotated extents of child devices in embedded content bounds', () => {
    const doc = makeDoc()
    const child = {
      ...doc,
      devices: [
        makeDevice({
          id: 'ROTATED',
          tag: 'K90',
          sheetId: 'S2',
          x: 100,
          y: 100,
          width: 80,
          height: 40,
          rotation: 90,
        }),
      ],
      wires: [],
      powerBuses: [],
    }

    expect(getEmbeddedContentBounds(child)).toEqual({
      minX: 120,
      minY: 80,
      maxX: 160,
      maxY: 160,
      width: 40,
      height: 80,
    })
  })

  it('fits the embedded viewBox around rotated child devices instead of clipping them', () => {
    const doc = makeDoc()
    const view = makeDevice({
      id: 'VIEW',
      tag: 'IV1',
      symbolId: SUBSHEET_VIEW_SYMBOL_ID,
      sheetId: 'S1',
      childSheetId: 'S2',
      width: 480,
      height: 300,
      ports: [],
    })
    const withRotatedChild = {
      ...doc,
      devices: [
        ...doc.devices.filter((device) => device.id !== 'R1' && device.id !== 'R2'),
        makeDevice({
          id: 'ROTATED',
          tag: 'K90',
          sheetId: 'S2',
          x: 100,
          y: 100,
          width: 80,
          height: 40,
          rotation: 90,
        }),
      ],
      wires: [],
    }

    const svg = buildSubsheetViewSvg(withRotatedChild, view)
    expect(svg).toContain('viewBox="88.00 48.00 104.00 144.00"')
  })

  it('prefers a free spot inside the visible canvas area so the view is not hidden', () => {
    const doc = makeDoc()
    const visibleArea = { x: -100, y: -400, width: 1000, height: 900 }
    const created = createSubsheetView(doc, 'P', { visibleArea })
    expect(created.ok).toBe(true)
    const view = created.viewDevice!
    expect(view.x).toBeGreaterThanOrEqual(visibleArea.x)
    expect(view.y).toBeGreaterThanOrEqual(visibleArea.y)
    expect(view.x + view.width).toBeLessThanOrEqual(visibleArea.x + visibleArea.width)
    expect(view.y + view.height).toBeLessThanOrEqual(visibleArea.y + visibleArea.height)
    // Does not overlap the parent module box.
    const overlapsParent =
      view.x < 120 + 80 &&
      view.x + view.width > 120 &&
      view.y < 120 + 40 &&
      view.y + view.height > 120
    expect(overlapsParent).toBe(false)
  })

  it('converts an embedded view into a real hierarchical component that keeps ports and bindings', () => {
    const viewRes = createSubsheetView(makeDoc(), 'P', { x: 500, y: 300 })
    expect(viewRes.ok).toBe(true)
    const view = viewRes.viewDevice!
    const res = convertSubsheetViewToComponent(viewRes.document, view.id)
    expect(res.ok).toBe(true)
    const component = res.device!
    expect(component.symbolId).toBe('generic_component')
    expect(component.id).not.toBe('P')
    expect(component.childSheetId).toBe('S2')
    expect(component.x).toBe(view.x)
    expect(component.y).toBe(view.y)
    expect(component.width).toBe(view.width)
    expect(component.height).toBe(view.height)
    expect(component.meta?.subsheetSourceDeviceId).toBe('P')
    expect(component.ports.map((port) => port.id)).toEqual(['P1', 'P2'])
    expect(res.document.devices.some((device) => device.id === view.id)).toBe(false)
    expect(res.document.devices.some((device) => device.id === component.id)).toBe(true)
    const report = resolveSubdiagramPortBindings(res.document)
    const aliasBindings = report.bindings.filter(
      (binding) => binding.parentDeviceId === component.id,
    )
    expect(aliasBindings.map((binding) => binding.parentPortId).sort()).toEqual(['P1', 'P2'])
    expect(report.unboundParentPorts.some((item) => item.parentDeviceId === component.id)).toBe(
      false,
    )
  })

  it('derives component ports from child interface nodes when the source module was deleted', () => {
    const viewRes = createSubsheetView(makeDoc(), 'P', { x: 500, y: 300 })
    const withoutParent = {
      ...viewRes.document,
      devices: viewRes.document.devices.filter((device) => device.id !== 'P'),
    }
    const res = convertSubsheetViewToComponent(withoutParent, viewRes.viewDevice!.id)
    expect(res.ok).toBe(true)
    expect(res.device?.ports.map((port) => port.id).sort()).toEqual(['P1', 'P2'])
    expect(res.device?.ports.find((port) => port.id === 'P1')?.side).toBe('left')
    expect(res.device?.meta?.subsheetSourceDeviceId).toBe('P')
    const report = resolveSubdiagramPortBindings(res.document)
    expect(
      report.bindings
        .filter((binding) => binding.parentDeviceId === res.device!.id)
        .map((binding) => binding.parentPortId)
        .sort(),
    ).toEqual(['P1', 'P2'])
  })

  it('refuses to convert an unlinked embedded view', () => {
    const viewRes = createSubsheetView(makeDoc(), 'P', { x: 500, y: 300 })
    const broken = {
      ...viewRes.document,
      devices: viewRes.document.devices.map((device) =>
        device.id === viewRes.viewDevice!.id ? { ...device, childSheetId: 'missing' } : device,
      ),
    }
    const res = convertSubsheetViewToComponent(broken, viewRes.viewDevice!.id)
    expect(res.ok).toBe(false)
    expect(res.document).toBe(broken)
  })
})
