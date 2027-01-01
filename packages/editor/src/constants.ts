import {
  ELECANVS_SCHEMA_VERSION,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  createId,
} from '@elecanvs/ir'
import type { ElecanvsDocument, PatchOperation } from '@elecanvs/ir'
import ldB10FieldSample from '../../../examples/ld-b10-field-wiring.json'
import nestedCabinetSample from '../../../examples/nested-control-cabinet.elecanvs.json'
import { localize } from './i18n.js'

export type TabKey = 'props' | 'trace' | 'erc' | 'terminal' | 'relay' | 'ai' | 'io'
export type SampleKey = '10kv' | 'cabinet' | 'robotics' | 'ld-b10-field' | 'nested-cabinet'
export type DocumentSourceKey = SampleKey | 'custom'
export type RouteMode = 'manhattan' | 'orth' | 'er'
export type IoFormat =
  | 'json'
  | 'wirelist'
  | 'bom'
  | 'terminal'
  | 'wireviz'
  | 'dxf'
  | 'kicad-net'
  | 'sop-md'
  | 'sop-csv'
  | 'terminal-card-html'

export interface HighlightedTerminalUnit {
  stripDeviceId: string
  unitNumber: string
  portIds: string[]
}

export const SAMPLE_DOCS: Record<SampleKey, ElecanvsDocument> = {
  '10kv': SAMPLE_10KV_SECONDARY,
  cabinet: SAMPLE_CABINET_WIRING,
  robotics: SAMPLE_ROBOTICS_HARNESS,
  'ld-b10-field': ldB10FieldSample as ElecanvsDocument,
  'nested-cabinet': nestedCabinetSample as ElecanvsDocument,
}

export const DEFAULT_PATCH_PRESETS: Array<{
  label: string
  domain: string
  ops: PatchOperation[]
}> = [
  {
    label: '10kV：补齐 CT S2 一点接地',
    domain: '10kv',
    ops: [
      {
        op: 'add_device',
        device: {
          id: 'dev_pe_ct',
          tag: 'PE1',
          symbolId: 'ground_symbol',
          name: 'CT 二次保护接地',
          category: '端子与接地',
          width: 64,
          height: 54,
          x: 1050,
          y: 250,
          spec: 'PE',
          ports: [{ id: 'G', label: 'PE', side: 'top', offset: 0.5, electricalType: 'ground' }],
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'w_ct_pe',
          label: 'N411-PE',
          netId: 'net_n411',
          source: { deviceId: 'dev_x1', portId: '2R' },
          target: { deviceId: 'dev_pe_ct', portId: 'G' },
          signalType: 'ground',
          gauge: '2.5mm²',
          color: 'GNYE',
          notes: 'AI 建议补齐 CT 二次一点接地',
        },
      },
    ],
  },
  {
    label: '机器人：补齐 CAN 120Ω 终端电阻',
    domain: 'robotics',
    ops: [
      {
        op: 'add_device',
        device: {
          id: 'rb_rt1',
          tag: 'RT1',
          symbolId: 'can_terminator',
          name: 'CAN 120Ω 终端电阻',
          category: '机器人控制与驱动',
          width: 92,
          height: 64,
          x: 920,
          y: 225,
          spec: '120Ω 0.25W',
          ports: [
            { id: 'H', label: 'H', side: 'left', offset: 0.35, electricalType: 'can_h' },
            { id: 'L', label: 'L', side: 'left', offset: 0.65, electricalType: 'can_l' },
          ],
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'rw_term_h',
          label: 'CANH-T',
          netId: 'net_canh',
          source: { deviceId: 'rb_drv2', portId: 'CAN_H' },
          target: { deviceId: 'rb_rt1', portId: 'H' },
          signalType: 'can_bus',
          gauge: '0.5mm²',
          color: 'VT',
          shielded: true,
          twistedPair: true,
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'rw_term_l',
          label: 'CANL-T',
          netId: 'net_canl',
          source: { deviceId: 'rb_drv2', portId: 'CAN_L' },
          target: { deviceId: 'rb_rt1', portId: 'L' },
          signalType: 'can_bus',
          gauge: '0.5mm²',
          color: 'BU',
          shielded: true,
          twistedPair: true,
        },
      },
    ],
  },
]

export function createBlankDocument(title = localize('未命名电气图')): ElecanvsDocument {
  return {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: createId('drawing'),
    title,
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {
      author: '',
      project: '',
      revision: 'v0.1',
      updatedAt: new Date().toISOString(),
    },
    sheets: [{ id: 'S1', name: localize('主图纸'), folioNumber: '01' }],
    devices: [],
    wires: [],
    nets: [],
    harnesses: [],
    groups: [],
    references: [],
    powerBuses: [],
  }
}

export function downloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
