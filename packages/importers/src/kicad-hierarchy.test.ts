import { describe, expect, it } from 'vitest'
import { buildConnectivityGraph, validateDocument } from '@elecanvs/ir'
import { importKicadSchematic } from './kicad.js'

const RESISTOR_LIB = `
  (symbol "Device:R"
    (rectangle (start -2 -1) (end 2 1))
    (pin passive line (at 0 0 0) (length 2)
      (name "~") (number "1"))
    (pin passive line (at 5 0 180) (length 2)
      (name "~") (number "2"))
  )`

const CAPACITOR_LIB = `
  (symbol "Device:C"
    (polyline (pts (xy -1 -2) (xy 1 -2) (xy 1 2) (xy -1 2)))
    (pin passive line (at 0 2 90) (length 2)
      (name "~") (number "1"))
    (pin passive line (at 0 -2 270) (length 2)
      (name "~") (number "2"))
  )`

const GND_LIB = `
  (symbol "power:GND" (power)
    (polyline (pts (xy 0 0) (xy -1 1) (xy 1 1)))
    (pin power_in line (at 0 0 270) (length 0)
      (name "GND") (number "1"))
  )`

function schematic(libraries: string, body: string, extra = ''): string {
  return `(kicad_sch (version 20250114) (generator elecanvs_test)
    (lib_symbols ${libraries})
    ${body}
    ${extra}
  )`
}

function resistor(reference: string, x: number, y: number, angle = 0): string {
  return `(symbol (lib_id "Device:R") (at ${x} ${y} ${angle}) (unit 1)
    (property "Reference" "${reference}")
    (property "Value" "10k"))`
}

function capacitor(reference: string, x: number, y: number): string {
  return `(symbol (lib_id "Device:C") (at ${x} ${y} 0) (unit 1)
    (property "Reference" "${reference}")
    (property "Value" "100n"))`
}

function power(reference: string, value: string, x: number, y: number): string {
  return `(symbol (lib_id "power:GND") (at ${x} ${y} 0) (unit 1)
    (property "Reference" "${reference}")
    (property "Value" "${value}"))`
}

function wire(...points: Array<[number, number]>): string {
  return `(wire (pts ${points.map(([x, y]) => `(xy ${x} ${y})`).join(' ')}))`
}

interface SheetPinSpec {
  name: string
  shape?: string
  at: [number, number]
}

function sheet(
  name: string,
  file: string,
  at: [number, number],
  size: [number, number],
  pins: SheetPinSpec[],
  page = '2',
): string {
  return `(sheet (at ${at[0]} ${at[1]}) (size ${size[0]} ${size[1]})
    (property "Sheetname" "${name}")
    (property "Sheetfile" "${file}")
    (uuid "sheet-${file}")
    (instances (project "test" (path "/root-uuid" (page "${page}"))))
    ${pins
      .map(
        (pin) =>
          `(pin "${pin.name}" ${pin.shape ?? 'input'} (at ${pin.at[0]} ${pin.at[1]} 0) (effects (font (size 1.27 1.27))) (uuid "pin-${pin.name}"))`,
      )
      .join('\n')}
  )`
}

function hierLabel(name: string, x: number, y: number, shape = 'input'): string {
  return `(hierarchical_label "${name}" (shape ${shape}) (at ${x} ${y} 0) (effects (font (size 1.27 1.27))))`
}

function assertValid(document: ReturnType<typeof importKicadSchematic>['document']): void {
  const result = validateDocument(document)
  expect(result.issues).toEqual([])
  expect(result.valid).toBe(true)
}

const CHILD_POWER = schematic(
  CAPACITOR_LIB,
  [
    '(uuid "child-uuid")',
    capacitor('C1', 30, 20),
    hierLabel('VIN', 20, 20),
    wire([20, 20], [30, 20], [30, 18]),
    hierLabel('GND', 20, 30),
    wire([20, 30], [30, 30], [30, 22]),
  ].join('\n'),
)

function rootWithSheet(extra = ''): string {
  return schematic(
    RESISTOR_LIB + GND_LIB,
    [
      '(uuid "root-uuid")',
      resistor('R1', 20, 20),
      sheet(
        '电源板',
        'power.kicad_sch',
        [60, 10],
        [50, 40],
        [
          { name: 'VIN', shape: 'input', at: [60, 20] },
          { name: 'GND', shape: 'input', at: [60, 30] },
        ],
      ),
      wire([25, 20], [60, 20]),
      wire([60, 30], [70, 30]),
      power('#PWR1', 'GND', 70, 30),
      extra,
    ].join('\n'),
  )
}

describe('importKicadSchematic 层次化图纸', () => {
  it('把 sheet 块导入为子图纸设备，建立接口设备与跨层连通', () => {
    const result = importKicadSchematic(rootWithSheet(), {
      sheetFiles: { 'power.kicad_sch': CHILD_POWER },
    })
    const { document, warnings } = result

    expect(document.sheets).toHaveLength(2)
    expect(document.sheets[0]).toMatchObject({
      id: 'S1',
      sheetKind: 'overview',
      folioNumber: '01',
    })
    expect(document.sheets[1]).toMatchObject({
      id: 'S2',
      name: '电源板',
      parentSheetId: 'S1',
      sheetKind: 'subdiagram',
      order: 1,
      folioNumber: '2',
    })

    const block = document.devices.find((device) => device.childSheetId === 'S2')
    expect(block).toBeDefined()
    expect(block).toMatchObject({
      tag: '电源板',
      symbolId: 'generic_component',
      name: '电源板',
      width: 250,
      height: 200,
      sheetId: 'S1',
      childSheetId: 'S2',
      meta: { kicadSheetFile: 'power.kicad_sch' },
    })
    expect(block!.ports.map((port) => [port.id, port.side, port.offset])).toEqual([
      ['VIN', 'left', 0.25],
      ['GND', 'left', 0.5],
    ])

    const interfaces = document.devices.filter((device) => device.meta?.sheetInterface === true)
    expect(interfaces).toHaveLength(2)
    expect(interfaces.map((device) => device.meta?.interfacePortId)).toEqual(['VIN', 'GND'])
    expect(interfaces.every((device) => device.sheetId === 'S2')).toBe(true)
    expect(interfaces.every((device) => device.meta?.parentDeviceId === block!.id)).toBe(true)

    const child = document.devices.find((device) => device.tag === 'C1')
    expect(child).toMatchObject({ sheetId: 'S2' })

    const graph = buildConnectivityGraph(document)
    const hierarchyEdges = graph.edges.filter((edge) => edge.kind === 'hierarchy')
    expect(hierarchyEdges).toHaveLength(2)
    expect(hierarchyEdges.every((edge) => edge.valid)).toBe(true)

    // 父图纸 R1 的 2 脚经 sheet pin VIN → 接口设备 → 子图纸 C1 的 1 脚，跨层属于同一连通分量。
    const r1 = document.devices.find((device) => device.tag === 'R1')!
    const componentOf = (deviceId: string, portId: string) =>
      graph.portToComponentId[`${deviceId}:${portId}`]
    expect(componentOf(r1.id, '2')).toBe(componentOf(child!.id, '1'))
    // 另一路 GND 走 2 脚，与 VIN 不属于同一分量。
    expect(componentOf(child!.id, '2')).not.toBe(componentOf(child!.id, '1'))

    // 子图纸内的网络名来自 hierarchical_label，且不与父图纸合并。
    const childNets = document.nets.filter((net) => net.id)
    expect(childNets.some((net) => net.name === 'VIN')).toBe(true)
    expect(document.wires.filter((w) => w.sheetId === 'S2').length).toBeGreaterThanOrEqual(2)
    expect(warnings.some((warning) => warning.includes('缺少与 sheet pin'))).toBe(false)
    assertValid(document)
  })

  it('未提供 sheetFiles 时跳过 sheet 块并给出提示', () => {
    const result = importKicadSchematic(rootWithSheet())
    expect(result.document.sheets).toHaveLength(1)
    expect(result.document.devices.map((device) => device.tag)).toEqual(['R1'])
    expect(result.stats.skipped).toBe(1)
    expect(
      result.warnings.some(
        (warning) =>
          warning.includes('未提供子图纸「power.kicad_sch」') && warning.includes('电源板'),
      ),
    ).toBe(true)
    assertValid(result.document)
  })

  it('循环引用与重复引用会被跳过并警告', () => {
    const a = schematic(
      '',
      [
        sheet('A', 'a.kicad_sch', [10, 10], [30, 20], []),
        sheet('B', 'b.kicad_sch', [60, 10], [30, 20], []),
      ].join('\n'),
    )
    const b = schematic('', [sheet('回到 A', 'a.kicad_sch', [10, 10], [30, 20], [])].join('\n'))
    const root = schematic(
      '',
      [
        sheet('A', 'a.kicad_sch', [10, 10], [30, 20], []),
        sheet('A 副本', 'a.kicad_sch', [60, 10], [30, 20], []),
      ].join('\n'),
    )
    const result = importKicadSchematic(root, {
      sheetFiles: { 'a.kicad_sch': a, 'b.kicad_sch': b },
    })
    expect(result.document.sheets.map((sheetInfo) => sheetInfo.id)).toEqual(['S1', 'S2', 'S3'])
    expect(result.warnings.some((warning) => warning.includes('循环引用'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('被多次引用'))).toBe(true)
    assertValid(result.document)
  })

  it('子图纸缺少同名 hierarchical_label 时给出提示且不建立接口', () => {
    const childNoLabel = schematic(CAPACITOR_LIB, capacitor('C1', 30, 20))
    const result = importKicadSchematic(rootWithSheet(), {
      sheetFiles: { 'power.kicad_sch': childNoLabel },
    })
    expect(result.warnings.filter((warning) => warning.includes('缺少与 sheet pin')).length).toBe(2)
    expect(
      result.document.devices.filter((device) => device.meta?.sheetInterface === true),
    ).toHaveLength(0)
    assertValid(result.document)
  })

  it('不同图纸中的同名 label 不会跨页合并网络', () => {
    const child = schematic(
      CAPACITOR_LIB,
      [
        capacitor('C1', 30, 20),
        capacitor('C2', 50, 20),
        '(label "SIG" (at 30 18 0))',
        wire([30, 18], [40, 18], [50, 18]),
      ].join('\n'),
    )
    const root = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', 20, 20),
        resistor('R2', 40, 20),
        '(label "SIG" (at 25 20 0))',
        wire([25, 20], [40, 20]),
        sheet('子图', 'sub.kicad_sch', [60, 10], [30, 30], []),
      ].join('\n'),
    )
    const result = importKicadSchematic(root, { sheetFiles: { 'sub.kicad_sch': child } })
    const named = result.document.nets.filter((net) => net.name === 'SIG')
    expect(named).toHaveLength(2)
    expect(new Set(named.map((net) => net.id)).size).toBe(2)
    const graph = buildConnectivityGraph(result.document)
    const r1 = result.document.devices.find((device) => device.tag === 'R1')!
    const c1 = result.document.devices.find((device) => device.tag === 'C1')!
    expect(graph.portToComponentId[`${r1.id}:2`]).not.toBe(graph.portToComponentId[`${c1.id}:1`])
    assertValid(result.document)
  })

  it('子图纸内符号按 instance path 选择位号', () => {
    const child = schematic(
      RESISTOR_LIB,
      [
        '(uuid "child-uuid")',
        `(symbol (lib_id "Device:R") (at 20 20 0) (unit 1)
          (property "Reference" "R?")
          (property "Value" "10k")
          (instances (project "test" (path "/root-uuid/child-uuid" (reference "R9") (unit 1)))))`,
      ].join('\n'),
    )
    const root = schematic('', [sheet('子图', 'sub.kicad_sch', [60, 10], [30, 30], [])].join('\n'))
    const result = importKicadSchematic(root, { sheetFiles: { 'sub.kicad_sch': child } })
    const childDevice = result.document.devices.find((device) => device.sheetId === 'S2')
    expect(childDevice?.tag).toBe('R9')
    assertValid(result.document)
  })
})
