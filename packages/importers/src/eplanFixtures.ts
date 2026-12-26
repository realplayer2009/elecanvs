import type { ElecanvsDocument } from '@elecanvs/ir'
import { ELECANVS_SCHEMA_VERSION } from '@elecanvs/ir'

/** Small deterministic fixture exercising XML escaping, sheets, terminals, nets and vertices. */
export const eplanFixtureDocument: ElecanvsDocument = {
  schemaVersion: ELECANVS_SCHEMA_VERSION,
  id: 'demo-eplan',
  title: 'EPLAN 开放交换示例',
  domain: 'hybrid',
  standard: 'IEC 60617',
  metadata: {
    author: '工程师 <A&B>',
    project: 'Demo "Panel"',
    projectCode: 'P-001',
    revision: 'A',
    revisionNumber: 1,
    updatedAt: '2025-01-01T00:00:00.000Z',
    description: '开放子集 fixture，非 EPLAN 私有项目',
  },
  sheets: [
    { id: 'S1', name: '主回路', folioNumber: '1', paperSize: 'A4', scale: '1:1', order: 0 },
    {
      id: 'S2',
      name: '控制回路',
      folioNumber: '2',
      parentSheetId: 'S1',
      description: '控制',
      sheetKind: 'subdiagram',
      order: 1,
    },
  ],
  devices: [
    {
      id: 'ps',
      tag: '-PS1',
      symbolId: 'power_supply',
      name: '24V 电源',
      category: '电源',
      width: 100,
      height: 60,
      x: 80,
      y: 80,
      manufacturer: 'ACME & Co',
      spec: 'PS-24',
      sheetId: 'S1',
      ports: [
        {
          id: 'out',
          label: '+24V',
          side: 'right',
          offset: 0.25,
          electricalType: 'power_pos',
          pinNumber: '1',
        },
        {
          id: 'in',
          label: 'L',
          side: 'left',
          offset: 0.25,
          electricalType: 'ac_phase',
          pinNumber: '2',
        },
      ],
      meta: { customValue: 'quoted "value"', level: 2 },
    },
    {
      id: 'plc',
      tag: '-A1',
      symbolId: 'plc',
      name: '控制器',
      category: 'PLC',
      width: 120,
      height: 80,
      x: 300,
      y: 80,
      sheetId: 'S1',
      ports: [
        {
          id: 'i0',
          label: 'I0.0',
          side: 'left',
          offset: 0.5,
          electricalType: 'signal_io',
          pinNumber: '1',
        },
      ],
    },
    {
      id: 'x1',
      tag: '-X1:1',
      symbolId: 'terminal_block',
      name: '端子',
      category: '端子',
      width: 40,
      height: 30,
      x: 200,
      y: 220,
      sheetId: 'S2',
      location: '柜内',
      ports: [
        {
          id: '1L',
          label: '1L',
          side: 'left',
          offset: 0.5,
          electricalType: 'terminal',
          terminalKind: 'feed_through',
          terminalSide: 'internal',
        },
        {
          id: '1R',
          label: '1R',
          side: 'right',
          offset: 0.5,
          electricalType: 'terminal',
          terminalKind: 'feed_through',
          terminalSide: 'external',
        },
      ],
      bridges: [{ fromPortId: '1L', toPortId: '1R', groupId: 'j1', kind: 'shorting_bar' }],
    },
  ],
  nets: [
    {
      id: 'n24',
      name: '+24V_CTRL',
      signalType: 'dc_control',
      voltage: '24V DC',
      description: '控制电源',
    },
  ],
  wires: [
    {
      id: 'w1',
      label: 'W001',
      sheetId: 'S1',
      netId: 'n24',
      signalType: 'dc_control',
      voltage: '24V DC',
      gauge: '0.75 mm²',
      color: 'BU',
      source: { deviceId: 'ps', portId: 'out' },
      target: { deviceId: 'x1', portId: '1L' },
      vertices: [
        { x: 180, y: 95 },
        { x: 180, y: 235 },
      ],
    },
    {
      id: 'w2',
      label: 'W001',
      sheetId: 'S2',
      netId: 'n24',
      signalType: 'dc_control',
      color: 'BU',
      source: { deviceId: 'x1', portId: '1R' },
      target: { deviceId: 'plc', portId: 'i0' },
      shielded: false,
    },
  ],
  harnesses: [],
  groups: [{ id: 'g1', label: '电源回路', x: 40, y: 40, width: 400, height: 250 }],
  references: [],
}

export const eplanHandwrittenFixture = `<?xml version="1.0" encoding="UTF-8"?>
<ElecanvsExchange format="eplan-open-subset" version="1">
  <Metadata id="manual" title="手写开放子集" domain="hybrid" standard="IEC 60617" date="2025-01-01T00:00:00.000Z">
    <RevisionNumber>2</RevisionNumber>
  </Metadata>
  <Sheets><Sheet id="P1" name="首页"/></Sheets>
  <Devices>
    <Device id="q1" tag="-F1" symbolId="fuse" name="断路器 &amp; 开关" category="保护" width="80" height="40" x="10" y="20">
      <Port id="1" label="1" side="left" offset="0.5" electricalType="power_pos"/>
      <Port id="2" label="2" side="right" offset="0.5" electricalType="power_pos"/>
    </Device>
  </Devices>
  <Nets><Net id="n1" name="L1" signalType="ac_power"/></Nets>
  <Wires><Wire id="w1" label="100" sourceDeviceId="q1" sourcePortId="1" targetDeviceId="q1" targetPortId="2" netId="n1" signalType="ac_power"><Vertex x="30" y="40"/></Wire></Wires>
</ElecanvsExchange>
`

export const eplanInvalidReferenceFixture = eplanHandwrittenFixture.replace(
  'targetPortId="2"',
  'targetPortId="MISSING"',
)

export const autocadComponentFixture = `\uFEFFReport,Component List
CAT,NAME,MFG,ASSEMBLY,LOCATION,SHEET
-K1,接触器,ACME,LC1D09,柜内,1
-X1:1,端子,Phoenix,UT 2.5,柜门,1
`
export const autocadWireFixture = `WIRENO,FROM_COMPONENT,FROM_PIN,TO_COMPONENT,TO_PIN,NET,WIRE_SIZE,COLOR,SHEET
W101,-K1,A1,-K2,A1,24V_CTRL,0.75mm2,BU,1
W102,-K2,14,-X1:1,1,OUT,0.75mm2,BK,1
`
export const vendorTerminalFixture = `位号;名称;制造商;规格型号;端子号;安装位置;图纸
-X2:1;端子;Phoenix;UT 2.5;1|2;柜内;2
-X2:2;测试端子;Phoenix;PT 2.5;1|2|3;柜内;2
`
export const vendorTolerantFixture = `TAG,NAME,PORTS,MFG
-K1,"接触器, 交流",1|2|3,ACME
,缺位号,1,IGNORED
-K1,重复位号,1,IGNORED
-K3,少字段
`
export const vendorMappedFixture = `设备标记,设备描述,厂家,订货号,图号,页码
-Q1,断路器,西门子,3VA1234,10,4
`
