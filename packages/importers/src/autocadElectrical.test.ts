import { describe, expect, it } from 'vitest'
import { importAutocadElectricalCsv, AUTOCAD_COMPONENT_COLUMNS } from './autocadElectrical.js'
import { importVendorCsv, serializeVendorCsv } from './vendorCsv.js'
import {
  autocadComponentFixture,
  autocadWireFixture,
  vendorMappedFixture,
  vendorTerminalFixture,
  vendorTolerantFixture,
} from './eplanFixtures.js'

describe('AutoCAD Electrical-style CSV', () => {
  it('imports a common component report, including a title line and BOM', () => {
    const result = importAutocadElectricalCsv(autocadComponentFixture, {
      kind: 'components',
      strict: true,
    })
    expect(result.kind).toBe('components')
    expect(result.stats).toEqual({ rows: 2, devices: 2, wires: 0, skippedRows: 0 })
    expect(result.document.devices[0]).toMatchObject({
      tag: '-K1',
      name: '接触器',
      manufacturer: 'ACME',
      spec: 'LC1D09',
      location: '柜内',
      sheetId: '1',
    })
  })

  it('imports from/to wire tables with common WIRENO/FROM_PIN column names', () => {
    const result = importAutocadElectricalCsv(autocadWireFixture, { kind: 'wires', strict: true })
    expect(result.stats.wires).toBe(2)
    expect(result.stats.devices).toBe(3)
    expect(result.document.wires[0]).toMatchObject({
      label: 'W101',
      netId: '24V_CTRL',
      gauge: '0.75mm2',
      color: 'BU',
      sheetId: '1',
    })
    expect(result.document.wires[0].source).toEqual({
      deviceId: result.document.devices[0].id,
      portId: 'A1',
    })
  })

  it('accepts explicit Autodesk mapping constants and delimiter options', () => {
    const source = 'CAT;NAME;MFG;ASSEMBLY;LOCATION;SHEET;FAMILYNAME\n-K1;线圈;;;;;'
    const result = importAutocadElectricalCsv(source, {
      kind: 'components',
      delimiter: ';',
      columnMap: AUTOCAD_COMPONENT_COLUMNS,
    })
    expect(result.document.devices[0].tag).toBe('-K1')
  })

  it('rejects a wire table missing required columns', () => {
    expect(() =>
      importAutocadElectricalCsv('WIRENO,FROM_COMPONENT\n1,-K1', { kind: 'wires' }),
    ).toThrow(/缺少 target 对应列/)
  })
})

describe('vendor CSV imports', () => {
  it('auto-detects Chinese terminal columns and semicolon delimiter', () => {
    const result = importVendorCsv(vendorTerminalFixture, {
      kind: 'terminals',
      strict: true,
      vendor: 'Phoenix',
    })
    expect(result.document.devices).toHaveLength(2)
    expect(result.document.devices[0]).toMatchObject({
      tag: '-X2:1',
      category: '端子',
      manufacturer: 'Phoenix',
      ports: [{ pinNumber: '1' }, { pinNumber: '2' }],
    })
    expect(
      result.document.devices[0].ports.every((port) => port.electricalType === 'terminal'),
    ).toBe(true)
  })

  it('maps arbitrary vendor headers exactly and preserves cells', () => {
    const result = importVendorCsv(vendorMappedFixture, {
      kind: 'components',
      strict: true,
      columnMap: {
        tag: '设备标记',
        name: '设备描述',
        manufacturer: '厂家',
        spec: '订货号',
        sheetId: '图号',
      },
    })
    expect(result.document.devices[0]).toMatchObject({
      tag: '-Q1',
      name: '断路器',
      manufacturer: '西门子',
      spec: '3VA1234',
      sheetId: '10',
    })
  })

  it('tolerates blank required rows, short rows and duplicates with line-number warnings', () => {
    const result = importVendorCsv(vendorTolerantFixture, { kind: 'components' })
    expect(result.document.devices).toHaveLength(2)
    expect(result.document.devices[0].name).toBe('接触器, 交流')
    expect(result.document.devices[1].manufacturer).toBeUndefined()
    expect(result.stats.skippedRows).toBe(2)
    expect(result.warnings.join('\n')).toMatch(/第 3 行缺少 tag/)
    expect(result.warnings.join('\n')).toMatch(/第 4 行元件位号重复/)
    expect(result.warnings.join('\n')).toMatch(/第 5 行缺少 2 个末尾字段/)
  })

  it('strict mode turns missing tags and wrong column counts into errors', () => {
    expect(() =>
      importVendorCsv(vendorTolerantFixture, { kind: 'components', strict: true }),
    ).toThrow(/第 3 行缺少 tag/)
    expect(() => importVendorCsv('TAG,NAME\n-K1\n', { kind: 'components', strict: true })).toThrow(
      /第 2 行列数不匹配/,
    )
  })

  it('reports invalid explicit mappings and unknown columns when configured', () => {
    expect(() =>
      importVendorCsv('TAG\n-K1', { kind: 'components', columnMap: { tag: '不存在' } }),
    ).toThrow(/不存在的 CSV 列：tag=不存在/)
    expect(() =>
      importVendorCsv('TAG,EXTRA\n-K1,x', {
        kind: 'components',
        strict: true,
        allowUnknownColumns: false,
      }),
    ).toThrow(/未映射列：EXTRA/)
  })

  it('round-trips vendor reports through deterministic CSV serialization', () => {
    const first = importVendorCsv(vendorTerminalFixture, { kind: 'terminals' })
    const csv = serializeVendorCsv(
      ['TAG', 'NAME', 'MANUFACTURER', 'SPEC', 'PORTS'],
      first.document.devices.map((device) => [
        device.tag,
        device.name,
        device.manufacturer,
        device.spec,
        device.ports.map((port) => port.pinNumber).join('|'),
      ]),
    )
    const second = importVendorCsv(csv, { kind: 'terminals' })
    expect(
      second.document.devices.map(({ tag, name, manufacturer, spec }) => ({
        tag,
        name,
        manufacturer,
        spec,
      })),
    ).toEqual(
      first.document.devices.map(({ tag, name, manufacturer, spec }) => ({
        tag,
        name,
        manufacturer,
        spec,
      })),
    )
    expect(csv).toContain('1|2|3')
  })

  it('generates generic components and pins for wire rows without explicit pins', () => {
    const result = importVendorCsv('WIRENO,SOURCE,TARGET\nW1,-K1,-K2', {
      kind: 'wires',
      strict: true,
    })
    expect(result.stats.wires).toBe(1)
    expect(result.document.devices).toHaveLength(2)
    expect(result.document.wires[0].source.portId).toBe('P1')
  })
})
