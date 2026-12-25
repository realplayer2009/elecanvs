import { describe, expect, it } from 'vitest'
import { buildConnectivityGraph, validateDocument } from '@elecanvs/ir'
import { expandKicadBusLabel, importKicadSchematic } from './kicad.js'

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

function assertValid(document: ReturnType<typeof importKicadSchematic>['document']): void {
  const result = validateDocument(document)
  expect(result.issues).toEqual([])
  expect(result.valid).toBe(true)
}

describe('importKicadSchematic', () => {
  it('导入 R/C 串联、导线、label 与 GND，并生成合法 IR', () => {
    const text = schematic(
      RESISTOR_LIB + CAPACITOR_LIB + GND_LIB,
      [
        resistor('R1', 10, 10),
        capacitor('C1', 30, 12),
        power('#PWR01', 'GND', 40, 20),
        wire([15, 10], [25, 10], [30, 10]),
        wire([30, 14], [40, 20]),
        '(label "SERIES" (at 25 10 0))',
      ].join('\n'),
    )
    const result = importKicadSchematic(text, { id: 'kicad-test' })
    const { document, stats } = result

    expect(document.devices).toHaveLength(2)
    expect(document.devices.map((device) => device.tag)).toEqual(['R1', 'C1'])
    expect(document.devices[0]).toMatchObject({ symbolId: 'resistor', width: 84, height: 56 })
    expect(document.devices[1]).toMatchObject({ symbolId: 'capacitor', width: 84, height: 56 })
    expect(document.devices[0].ports.map((port) => port.pinNumber)).toEqual(['1', '2'])
    expect(document.nets).toHaveLength(1)
    expect(document.nets[0]).toMatchObject({ id: 'net_1', name: 'SERIES', signalType: 'generic' })
    expect(document.wires).toHaveLength(1)
    expect(document.wires[0]).toMatchObject({
      source: { deviceId: 'dev_1', portId: '2' },
      target: { deviceId: 'dev_2', portId: '1' },
      label: 'SERIES',
      netId: 'net_1',
      routeMode: 'orth',
    })
    expect(stats).toEqual({
      symbols: 3,
      wires: 2,
      labels: 1,
      nets: 1,
      powerSymbols: 1,
      skipped: 0,
      buses: 0,
      busEntries: 0,
      busMembers: 0,
      busEntryLinks: 0,
    })
    expect(document.title).toBe('KiCad 导入图纸')
    expect(document.devices.every((device) => device.sheetId === 'S1')).toBe(true)
    assertValid(document)
  })

  it.each([
    { angle: 90, mirror: '', pin: [0, 5], endpoint: [5, 20], description: '90° 旋转' },
    { angle: 0, mirror: '(mirror x)', pin: [0, -5], endpoint: [10, 15], description: 'mirror x' },
    {
      angle: 90,
      mirror: '(mirror y)',
      pin: [0, 5],
      endpoint: [15, 20],
      description: '旋转后 mirror y',
    },
  ])('按 KiCad 实际语义计算 $description 的引脚端点', ({ angle, mirror, pin, endpoint }) => {
    const lib = `
      (symbol "Test:Widget"
        (rectangle (start -2 -2) (end 7 2))
        (pin passive line (at ${pin[0]} ${pin[1]} 0) (length 1)
          (name "A") (number "1"))
        (pin passive line (at 10 0 180) (length 1)
          (name "B") (number "2")))`
    const target = `
      (symbol (lib_id "Device:R") (at 25 20 0) (unit 1)
        (property "Reference" "R1") (property "Value" "1k"))`
    const text = schematic(
      lib + RESISTOR_LIB,
      [
        `(symbol (lib_id "Test:Widget") (at 10 20 ${angle}) ${mirror} (unit 1)
          (property "Reference" "U1") (property "Value" "Widget"))`,
        target,
        wire(endpoint as [number, number], [endpoint[0] + 2, endpoint[1]], [25, 20]),
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.devices[0].rotation).toBe(angle)
    expect(result.document.devices[0].meta).toMatchObject({
      kicadLibId: 'Test:Widget',
      kicadUnit: 1,
    })
    expect(result.document.nets).toHaveLength(1)
    expect(result.document.wires).toHaveLength(1)
    expect(result.document.wires[0].source).toEqual({ deviceId: 'dev_1', portId: '1' })
    assertValid(result.document)
  })

  it('合并 junction、T 型分支、多段导线和中部落点标签', () => {
    const text = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', -5, 0),
        resistor('R2', 20, 0),
        resistor('R3', 10, 20),
        wire([0, 0], [10, 0], [20, 0]),
        wire([10, 0], [10, 10], [10, 20]),
        '(junction (at 10 0))',
        '(label "T_NET" (at 10 5 0))',
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.devices).toHaveLength(3)
    expect(result.document.nets).toHaveLength(1)
    expect(result.document.nets[0].name).toBe('T_NET')
    expect(result.document.wires).toHaveLength(2)
    expect(new Set(result.document.wires.map((item) => item.netId)).size).toBe(1)
    expect(result.stats).toMatchObject({ wires: 2, labels: 1, nets: 1 })
    assertValid(result.document)
  })

  it('电源符号不生成设备，GND 名用于网络并推断信号类型', () => {
    const text = schematic(
      RESISTOR_LIB + GND_LIB,
      [
        resistor('R1', 0, 0),
        resistor('R2', 0, 20),
        power('#PWR01', 'GND', 10, 10),
        wire([5, 0], [10, 0], [10, 10]),
        wire([0, 20], [0, 25], [10, 25], [10, 10]),
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.devices).toHaveLength(2)
    expect(result.document.devices.some((device) => device.tag.startsWith('#'))).toBe(false)
    expect(result.document.nets).toHaveLength(1)
    expect(result.document.nets[0]).toMatchObject({ name: 'GND', signalType: 'ground' })
    expect(result.stats.powerSymbols).toBe(1)
    assertValid(result.document)
  })

  it('电源符号的隐藏引脚仍作为电气连接点', () => {
    const hiddenPowerLib = `
      (symbol "power:GND" (power)
        (pin power_in line (at 0 0 270) (length 0) (hide yes)
          (name "GND") (number "1")))`
    const text = schematic(
      RESISTOR_LIB + hiddenPowerLib,
      [
        resistor('R1', 0, 0),
        resistor('R2', 10, 0),
        power('#PWR01', 'GND', 5, 0),
        wire([5, 0], [10, 0]),
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.devices).toHaveLength(2)
    expect(result.document.nets[0]).toMatchObject({ name: 'GND', signalType: 'ground' })
    expect(result.stats).toMatchObject({ powerSymbols: 1, skipped: 0 })
    assertValid(result.document)
  })

  it('PWR_FLAG 不会按同名电源规则把不同网络短接', () => {
    const flagLib = `
      (symbol "power:PWR_FLAG" (power)
        (pin power_out line (at 0 0 90) (length 0)
          (name "PWR_FLAG") (number "1")))`
    const flag = (reference: string, x: number) =>
      `(symbol (lib_id "power:PWR_FLAG") (at ${x} 0 0) (unit 1)
        (property "Reference" "${reference}") (property "Value" "PWR_FLAG"))`
    const text = schematic(
      RESISTOR_LIB + GND_LIB + flagLib,
      [
        resistor('R1', 0, 0),
        resistor('R2', 10, 0),
        power('#PWR01', 'GND_A', 5, 0),
        flag('#FLG01', 5, 0),
        resistor('R3', 30, 0),
        resistor('R4', 40, 0),
        power('#PWR02', 'GND_B', 35, 0),
        flag('#FLG02', 35, 0),
        wire([5, 0], [10, 0]),
        wire([35, 0], [40, 0]),
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.nets.map((net) => net.name)).toEqual(['GND_A', 'GND_B'])
    expect(result.stats.powerSymbols).toBe(4)
    assertValid(result.document)
  })

  it('未知库符号回退 functional_module，端口来自实际引脚并跳过隐藏引脚', () => {
    const lib = `
      (symbol "Vendor:Mystery"
        (rectangle (start -3 -4) (end 8 4))
        (pin input line (at 0 0 0) (length 1) (name "IN") (number "A"))
        (pin output line (at 5 0 180) (length 1) (name "OUT") (number "B"))
        (pin passive line (at 0 2 0) (length 1) (name "AUX") (number "C"))
        (pin power_in line hide (at 0 -2 0) (length 1) (name "VCC") (number "D")))`
    const result = importKicadSchematic(
      schematic(
        lib,
        `(symbol (lib_id "Vendor:Mystery") (at 10 10 0) (unit 1)
        (property "Reference" "U1") (property "Value" "Mystery"))`,
      ),
    )
    const device = result.document.devices[0]
    expect(device.symbolId).toBe('functional_module')
    expect(device.width).toBeGreaterThanOrEqual(60)
    expect(device.height).toBeGreaterThanOrEqual(44)
    expect(device.ports.map((port) => port.id)).toEqual(['A', 'B', 'C'])
    expect(device.ports.map((port) => port.electricalType)).toEqual([
      'signal_io',
      'signal_io',
      'generic',
    ])
    expect(device.ports.every((port) => port.offset >= 0.02 && port.offset <= 0.98)).toBe(true)
    expect(result.stats.skipped).toBe(1)
    expect(result.warnings.some((warning) => warning.includes('隐藏引脚'))).toBe(true)
    assertValid(result.document)
  })

  it('识别旧式裸 hide 与 (hide yes)，并处理同号重复引脚', () => {
    const lib = `
      (symbol "Test:Pins"
        (pin passive line hide (at 0 0 0) (length 0) (name "~") (number "1"))
        (pin passive line (hide yes) (at 0 2 0) (length 0) (name "~") (number "2"))
        (pin passive line (at 0 4 0) (length 0) (name "A") (number "3"))
        (pin passive line (at 0 6 0) (length 0) (name "B") (number "3")))`
    const result = importKicadSchematic(
      schematic(
        lib,
        `(symbol (lib_id "Test:Pins") (at 0 0 0) (unit 1)
        (property "Reference" "U1") (property "Value" "Pins"))`,
      ),
    )
    expect(result.document.devices[0].ports.map((port) => port.id)).toEqual(['3', '3__2'])
    expect(result.stats.skipped).toBe(2)
    assertValid(result.document)
  })

  it('支持同文件 extends 继承形状与引脚', () => {
    const libs = `
      (symbol "Test:Base"
        (rectangle (start -2 -2) (end 2 2))
        (pin passive line (at 0 0 0) (length 1) (name "A") (number "1")))
      (symbol "Test:Derived" (extends "Test:Base")
        (pin passive line (at 4 0 180) (length 1) (name "B") (number "2")))`
    const result = importKicadSchematic(
      schematic(
        libs,
        `(symbol (lib_id "Test:Derived") (at 10 10 0) (unit 1)
        (property "Reference" "U1") (property "Value" "Derived"))`,
      ),
    )
    expect(result.document.devices[0].ports).toHaveLength(2)
    expect(result.document.devices[0].ports.map((port) => port.pinNumber)).toEqual(['1', '2'])
    expect(result.document.devices[0].symbolId).toBe('functional_module')
    assertValid(result.document)
  })

  it('extends 找不到父符号时给出 warning 并跳过实例', () => {
    const result = importKicadSchematic(
      schematic(
        `(symbol "Test:Derived" (extends "Missing") (pin passive line (at 0 0 0) (length 0) (name "A") (number "1")))`,
        `(symbol (lib_id "Test:Derived") (at 0 0 0) (unit 1)
          (property "Reference" "U1") (property "Value" "Derived"))`,
      ),
    )
    expect(result.document.devices).toHaveLength(0)
    expect(
      result.warnings.some((warning) => warning.includes('Missing') && warning.includes('不存在')),
    ).toBe(true)
    expect(result.stats).toMatchObject({ symbols: 1, skipped: 1 })
    assertValid(result.document)
  })

  it('按 unit 选择子单元引脚，不混入其它 unit', () => {
    const lib = `
      (symbol "Test:Multi"
        (symbol "Test:Multi_0_1"
          (rectangle (start -2 -2) (end 2 2)))
        (symbol "Test:Multi_1_1"
          (pin passive line (at 0 0 0) (length 0) (name "A") (number "1")))
        (symbol "Test:Multi_2_1"
          (pin passive line (at 0 2 0) (length 0) (name "B") (number "2"))))`
    const result = importKicadSchematic(
      schematic(
        lib,
        `(symbol (lib_id "Test:Multi") (at 0 0 0) (unit 2)
        (property "Reference" "U1") (property "Value" "Multi"))`,
      ),
    )
    expect(result.document.devices[0].ports.map((port) => port.pinNumber)).toEqual(['2'])
    expect(result.document.devices[0].meta?.kicadUnit).toBe(2)
    assertValid(result.document)
  })

  it('同名 local label 连接分离导线，global label 名称优先级更高', () => {
    const libs = `
      (symbol "Test:Two"
        (pin passive line (at 0 0 0) (length 0) (name "A") (number "1"))
        (pin passive line (at 5 0 180) (length 0) (name "B") (number "2")))`
    const body = `
      (symbol (lib_id "Test:Two") (at 0 0 0) (unit 1)
        (property "Reference" "U1") (property "Value" "Two"))
      (symbol (lib_id "Test:Two") (at 20 0 0) (unit 1)
        (property "Reference" "U2") (property "Value" "Two"))
      ${wire([5, 0], [10, 0])}
      ${wire([15, 0], [20, 0])}
      (label "LOCAL" (at 10 0 0))
      (label "LOCAL" (at 15 0 0))
      (global_label "GLOBAL" (at 15 0 0) (shape input))`
    const result = importKicadSchematic(schematic(libs, body))
    expect(result.document.nets).toHaveLength(1)
    expect(result.document.nets[0].name).toBe('GLOBAL')
    expect(result.document.wires).toHaveLength(1)
    assertValid(result.document)
  })

  it('instances 中匹配 unit 的 path reference 优先于 property Reference', () => {
    const text = schematic(
      RESISTOR_LIB,
      `(symbol (lib_id "Device:R") (at 10 10 0) (unit 1)
        (property "Reference" "WRONG")
        (property "Value" "1k")
        (instances (project "demo"
          (path "/unit-2" (reference "R8") (unit 2))
          (path "/unit-1" (reference "R7") (unit 1)))))`,
    )
    const result = importKicadSchematic(text)
    expect(result.document.devices[0].tag).toBe('R7')
    assertValid(result.document)
  })

  it('直接导线连接的两脚保留一条物理 wire，而不是只留下逻辑网络', () => {
    const text = schematic(
      RESISTOR_LIB,
      [resistor('R1', 0, 0), resistor('R2', 10, 0), wire([5, 0], [10, 0])].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.nets).toHaveLength(1)
    expect(result.document.wires).toHaveLength(1)
    expect(result.document.wires[0]).toMatchObject({
      source: { deviceId: 'dev_1', portId: '2' },
      target: { deviceId: 'dev_2', portId: '1' },
    })
    const graph = buildConnectivityGraph(result.document)
    const connected = graph.components.find((component) => component.portKeys.includes('dev_1:2'))
    expect(connected?.portKeys).toEqual(['dev_1:2', 'dev_2:1'])
    assertValid(result.document)
  })

  it('同一位号的多 unit 合并为一个设备，并保留各 unit 端口与直接导线', () => {
    const DUAL_OPAMP_LIB = `
      (symbol "Test:DualOpAmp"
        (symbol "DualOpAmp_1_1"
          (rectangle (start -2 -2) (end 2 2))
          (pin input line (at -3 0 0) (length 1)
            (name "+") (number "1"))
          (pin output line (at 3 0 180) (length 1)
            (name "OUT") (number "2")))
        (symbol "DualOpAmp_2_1"
          (rectangle (start -2 -2) (end 2 2))
          (pin input line (at -3 0 0) (length 1)
            (name "+") (number "5"))
          (pin output line (at 3 0 180) (length 1)
            (name "OUT") (number "6")))
      )`
    const placedUnit = (x: number, unit: number) =>
      `(symbol (lib_id "Test:DualOpAmp") (at ${x} 10 0) (unit ${unit})
        (property "Reference" "U1") (property "Value" "DualOpAmp"))`
    const text = schematic(
      DUAL_OPAMP_LIB,
      [
        placedUnit(10, 1),
        placedUnit(40, 2),
        // unit 1 的输出脚（局部 +3）与 unit 2 的输入脚（局部 -3）直接相连。
        wire([13, 10], [37, 10]),
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.devices).toHaveLength(1)
    const device = result.document.devices[0]
    expect(device.tag).toBe('U1')
    expect(device.ports.map((port) => port.pinNumber)).toEqual(['1', '2', '5', '6'])
    expect(device.meta).toMatchObject({ kicadUnit: 1, kicadUnits: '1,2', kicadMergedUnits: 2 })
    expect(result.document.wires).toHaveLength(1)
    const graph = buildConnectivityGraph(result.document)
    const connected = graph.components.find((component) => component.portKeys.includes('dev_1:2'))
    expect(connected?.portKeys).toEqual(['dev_1:2', 'dev_1:5'])
    assertValid(result.document)
  })

  it('忽略不在导线上的 label，并统计 no_connect/text', () => {
    const text = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', 0, 0),
        '(label "ORPHAN" (at 100 100 0))',
        '(no_connect (at 5 0))',
        '(text "note" (at 0 10 0))',
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.nets).toHaveLength(0)
    expect(result.warnings).toContain('1 个标签未落在任何导线上，已忽略')
    expect(result.warnings.some((warning) => warning.includes('no_connect×1'))).toBe(true)
    expect(result.stats.skipped).toBe(2)
    assertValid(result.document)
  })

  it('不在导线上的同名 label 不会把孤立引脚并入网络', () => {
    const text = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', 10, 10),
        resistor('R2', 30, 50),
        wire([15, 10], [20, 10]),
        '(label "NET" (at 20 10 0))',
        '(label "NET" (at 35 50 0))',
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.document.nets).toHaveLength(0)
    expect(result.warnings).toContain('1 个标签未落在任何导线上，已忽略')
  })

  it('解析字符串转义、标题、选项优先级和比例平移', () => {
    const text = schematic(
      RESISTOR_LIB,
      resistor('R1', 100, 50),
      '(title_block (title "原理图 \\"A\\"\\\\B") (rev "C"))',
    )
    const result = importKicadSchematic(text, { title: '忽略', scale: 10 })
    expect(result.document.title).toBe('原理图 "A"\\B')
    expect(result.document.metadata.revision).toBe('C')
    expect(
      result.document.devices[0].x + result.document.devices[0].width / 2,
    ).toBeGreaterThanOrEqual(80)
    expect(
      result.document.devices[0].y + result.document.devices[0].height / 2,
    ).toBeGreaterThanOrEqual(80)
    assertValid(result.document)
  })

  it('空图纸与只有导线的图纸返回带 warning 的空网络文档', () => {
    const empty = importKicadSchematic('(kicad_sch (version 20250114))')
    expect(empty.document.devices).toHaveLength(0)
    expect(empty.warnings.some((warning) => warning.includes('空文档'))).toBe(true)
    assertValid(empty.document)

    const onlyWire = importKicadSchematic(schematic('', wire([0, 0], [10, 0])))
    expect(onlyWire.document.wires).toHaveLength(0)
    expect(onlyWire.warnings.some((warning) => warning.includes('未连接任何设备引脚'))).toBe(true)
    assertValid(onlyWire.document)
  })

  it('解析 bus / bus_entry：总线不短接成员，bus_entry 参与连通，总线标签不生成网络', () => {
    const text = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', 10, 10),
        resistor('R2', 20, 10),
        resistor('R3', 10, 40),
        resistor('R4', 20, 40),
        wire([15, 10], [20, 10]),
        wire([15, 40], [20, 40]),
        '(bus_entry (at 20 10) (size 2.54 -2.54))',
        '(bus_entry (at 20 40) (size 2.54 2.54))',
        '(bus (pts (xy 22.54 7.46) (xy 22.54 42.54)))',
        '(label "D0" (at 17.5 10 0))',
        '(label "D1" (at 17.5 40 0))',
        '(label "D[0..1]" (at 22.54 20 0))',
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.stats).toMatchObject({
      buses: 1,
      busEntries: 2,
      busMembers: 2,
      busEntryLinks: 2,
      skipped: 0,
    })
    expect(result.document.nets.map((net) => net.name).sort()).toEqual(['D0', 'D1'])
    expect(result.document.nets.some((net) => net.name === 'D[0..1]')).toBe(false)
    expect(result.document.wires).toHaveLength(2)
    expect(result.warnings.some((warning) => warning.includes('不支持的图纸图元'))).toBe(false)
    expect(result.warnings.some((warning) => warning.includes('未落在任何导线'))).toBe(false)
    assertValid(result.document)
  })

  it('bus_entry 把两端导线并入同一网络', () => {
    const text = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', 10, 10),
        resistor('R2', 22.54, 20),
        wire([15, 10], [20, 10]),
        '(bus_entry (at 20 10) (size 2.54 -2.54))',
        wire([22.54, 7.46], [22.54, 20]),
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.stats).toMatchObject({ busEntries: 1, buses: 0, skipped: 0 })
    expect(result.document.nets).toHaveLength(1)
    expect(result.document.wires).toHaveLength(1)
    assertValid(result.document)
  })

  it('向量总线标签 D[0..3] 展开为成员网络，bus_entry 按成员标签归属', () => {
    const text = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', 10, 10),
        resistor('R2', 20, 10),
        wire([15, 10], [20, 10]),
        '(bus_entry (at 20 10) (size 2.54 -2.54))',
        '(bus (pts (xy 22.54 7.46) (xy 22.54 40)))',
        '(label "D[0..3]" (at 22.54 20 0))',
        '(label "D2" (at 17.5 10 0))',
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.stats).toMatchObject({
      buses: 1,
      busEntries: 1,
      busMembers: 4,
      busEntryLinks: 1,
    })
    expect(result.document.nets.map((net) => net.name).sort()).toEqual(['D0', 'D1', 'D2', 'D3'])
    expect(result.document.wires).toHaveLength(1)
    expect(result.warnings.some((warning) => warning.includes('bus_entry'))).toBe(false)
    assertValid(result.document)
  })

  it('降序向量总线 DATA[7..5] 展开为 DATA5…DATA7，非向量总线标签不展开', () => {
    expect(expandKicadBusLabel('DATA[7..5]')).toEqual(['DATA5', 'DATA6', 'DATA7'])
    expect(expandKicadBusLabel('D[0..2]')).toEqual(['D0', 'D1', 'D2'])
    expect(expandKicadBusLabel('{A B}')).toBeNull()
    expect(expandKicadBusLabel('D[0..999]')).toBeNull()

    const text = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', 10, 10),
        resistor('R2', 20, 10),
        wire([15, 10], [20, 10]),
        '(bus_entry (at 20 10) (size 2.54 -2.54))',
        '(bus (pts (xy 22.54 7.46) (xy 22.54 40)))',
        '(label "{A B}" (at 22.54 20 0))',
        '(label "D0" (at 17.5 10 0))',
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.stats).toMatchObject({ busMembers: 0, busEntryLinks: 0 })
    expect(result.document.nets.map((net) => net.name)).toEqual(['D0'])
    assertValid(result.document)
  })

  it('bus_entry 导线标签不是总线成员时给出告警且不归属', () => {
    const text = schematic(
      RESISTOR_LIB,
      [
        resistor('R1', 10, 10),
        resistor('R2', 20, 10),
        wire([15, 10], [20, 10]),
        '(bus_entry (at 20 10) (size 2.54 -2.54))',
        '(bus (pts (xy 22.54 7.46) (xy 22.54 40)))',
        '(label "D[0..3]" (at 22.54 20 0))',
        '(label "X1" (at 17.5 10 0))',
      ].join('\n'),
    )
    const result = importKicadSchematic(text)
    expect(result.stats).toMatchObject({ busMembers: 4, busEntryLinks: 0 })
    expect(result.document.nets.map((net) => net.name).sort()).toEqual([
      'D0',
      'D1',
      'D2',
      'D3',
      'X1',
    ])
    expect(
      result.warnings.some((warning) => warning.includes('没有匹配总线 D[0..3] 的成员标签')),
    ).toBe(true)
    assertValid(result.document)
  })

  it('非 KiCad 文本与未闭合表达式抛出清晰中文错误', () => {
    expect(() => importKicadSchematic('this is not a schematic')).toThrow(
      /Invalid KiCad schematic.*根节点/,
    )
    expect(() => importKicadSchematic('(kicad_sch (version 20250114)')).toThrow(
      /Invalid KiCad schematic.*未闭合/,
    )
    expect(() => importKicadSchematic('(kicad_sch "unterminated)')).toThrow(
      /Invalid KiCad schematic.*未闭合/,
    )
  })
})
