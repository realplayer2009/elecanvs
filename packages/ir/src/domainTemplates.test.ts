import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DOMAIN_TEMPLATES, type DomainTemplateKey } from './domainTemplates.js'
import { runErc } from './erc.js'
import { validateDocument } from './validate.js'
import type { ElecanvsDocument } from './types.js'

// IR 不依赖 @elecanvs/symbols；此白名单覆盖模板实际引用的内置符号。
const USED_SYMBOL_IDS = new Set([
  'dc_bus_pos',
  'dc_bus_neg',
  'coil',
  'indicator_lamp',
  'ct_secondary',
  'terminal_block',
  'ground_symbol',
  'estop_button',
  'controller_ipc',
  'servo_driver',
  'bldc_motor',
  'can_terminator',
  'breaker_qf',
  'protection_relay',
  'fuse_fu',
  'encoder_enc',
  'can_hub',
  'functional_module',
  'terminal_strip',
  'limit_switch',
  'motor',
  'power_supply',
  'relay_module',
  'inverter',
  'contact_no',
  'dcdc_converter',
  'generic_component',
])

const EXPECTED_KEYS: DomainTemplateKey[] = [
  '10kv-feeder',
  'vfd-cabinet',
  'robot-cell',
  'protection-device',
  'inverter-drive',
  'servo-drive',
  'connector-harness',
]

describe('domainTemplates', () => {
  it('提供七个唯一且稳定的领域模板', () => {
    expect(DOMAIN_TEMPLATES.map((template) => template.key)).toEqual(EXPECTED_KEYS)
    expect(new Set(DOMAIN_TEMPLATES.map((template) => template.key)).size).toBe(
      EXPECTED_KEYS.length,
    )
  })

  it.each(['protection-device', 'inverter-drive', 'servo-drive', 'connector-harness'])(
    '%s 的独立 JSON 示例通过校验与 ERC',
    (key) => {
      const path = resolve(
        import.meta.dirname,
        `../../../examples/device-templates/${key}.elecanvs.json`,
      )
      const doc = JSON.parse(readFileSync(path, 'utf8')) as ElecanvsDocument
      const template = DOMAIN_TEMPLATES.find((candidate) => candidate.key === key)!
      expect(template.stats).toEqual({
        sheets: doc.sheets?.length ?? 0,
        devices: doc.devices.length,
        wires: doc.wires.length,
      })
      expect(validateDocument(doc).issues).toEqual([])
      expect(runErc(doc)).toEqual([])
    },
  )

  describe.each(DOMAIN_TEMPLATES)('$key', (template) => {
    it('元数据齐全且统计与实际结果一致', () => {
      for (const value of [
        template.titleZh,
        template.titleEn,
        template.descZh,
        template.descEn,
        ...template.tagsZh,
        ...template.tagsEn,
      ]) {
        expect(value.trim().length).toBeGreaterThan(0)
      }
      const doc = template.build()
      expect(template.stats).toEqual({
        sheets: doc.sheets?.length ?? 0,
        devices: doc.devices.length,
        wires: doc.wires.length,
      })
      expect(doc.metadata.project).toBe('Domain Template')
      expect(doc.metadata.revision).toBe('v0.1')
      expect(doc.metadata.description).toContain(' / ')
      expect(Number.isNaN(Date.parse(doc.metadata.updatedAt ?? ''))).toBe(false)
      expect(doc.id).toContain(template.key)
    })

    it('通过文档校验且 ERC 无 error/warning/info', () => {
      const doc = template.build()
      const validation = validateDocument(doc)
      expect(validation.issues).toEqual([])
      expect(validation.valid).toBe(true)
      expect(runErc(doc)).toEqual([])
    })

    it('端点、网络、导线和符号引用全部有效', () => {
      const doc = template.build()
      const deviceIds = new Set(doc.devices.map((device) => device.id))
      const wireIds = new Set(doc.wires.map((wire) => wire.id))
      const netIds = new Set(doc.nets.map((net) => net.id))
      expect(deviceIds.size).toBe(doc.devices.length)
      expect(wireIds.size).toBe(doc.wires.length)
      expect(netIds.size).toBe(doc.nets.length)
      for (const device of doc.devices) {
        expect(USED_SYMBOL_IDS.has(device.symbolId), device.symbolId).toBe(true)
        expect(doc.sheets?.some((sheet) => sheet.id === device.sheetId)).toBe(true)
        expect(new Set(device.ports.map((p) => p.id)).size).toBe(device.ports.length)
        expect(device.x).toBeGreaterThanOrEqual(0)
        expect(device.y).toBeGreaterThanOrEqual(0)
        expect(device.x + device.width).toBeLessThanOrEqual(1600)
        expect(device.y + device.height).toBeLessThanOrEqual(1000)
      }
      for (const wire of doc.wires) {
        expect(wire.label.trim()).not.toBe('')
        expect(wire.gauge).toBeTruthy()
        expect(wire.netId && netIds.has(wire.netId)).toBe(true)
        for (const endpoint of [wire.source, wire.target]) {
          const device = doc.devices.find((candidate) => candidate.id === endpoint.deviceId)
          expect(device, endpoint.deviceId).toBeDefined()
          expect(
            device?.ports.some((p) => p.id === endpoint.portId),
            endpoint.portId,
          ).toBe(true)
        }
      }
    })

    it('同页设备边界不重叠', () => {
      const doc = template.build()
      for (let i = 0; i < doc.devices.length; i += 1) {
        for (let j = i + 1; j < doc.devices.length; j += 1) {
          const a = doc.devices[i]
          const b = doc.devices[j]
          if (a.sheetId !== b.sheetId) continue
          const overlaps =
            a.x < b.x + b.width &&
            a.x + a.width > b.x &&
            a.y < b.y + b.height &&
            a.y + a.height > b.y
          expect(overlaps, `${a.tag} 与 ${b.tag} 重叠`).toBe(false)
        }
      }
    })

    it('支持自定义标题，多次构建互不共享可变引用', () => {
      const first = template.build('自定义标题')
      const second = template.build()
      expect(first.title).toBe('自定义标题')
      expect(second.title).toBe(template.titleZh)
      expect(first.id).not.toBe(second.id)
      const untouched = structuredClone(second)
      first.devices[0].name = '已修改'
      first.devices[0].ports[0].label = '已修改'
      first.wires[0].label = '已修改'
      first.nets[0].name = '已修改'
      first.sheets![0].name = '已修改'
      expect(second).toEqual(untouched)
    })
  })

  it.each(DOMAIN_TEMPLATES)('$key 的端口定义符合内置符号契约', (template) => {
    const doc: ElecanvsDocument = template.build()
    const portIdsBySymbol: Record<string, string[]> = {
      protection_relay: ['PWR+', 'PWR-', 'IA', 'IN', 'UA', 'TRIP1', 'TRIP2', 'RS485'],
      terminal_block: ['1L', '2L', '1R', '2R', '3L'],
      terminal_strip: ['1L', '1R', '2L', '2R', '3L', '3R', '4L', '4R'],
      servo_driver: ['DC+', 'DC-', 'CAN_H', 'CAN_L', 'U', 'V', 'W'],
      functional_module: [
        '1',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        '10',
        '11',
        '12',
        '13',
        '14',
        '15',
        '16',
      ],
      inverter: ['L1', 'L2', 'L3', 'U', 'V', 'W', 'DI', 'COM'],
    }
    for (const device of doc.devices) {
      const expected = portIdsBySymbol[device.symbolId]
      if (expected) expect(device.ports.map((p) => p.id)).toEqual(expected)
    }
  })
})
