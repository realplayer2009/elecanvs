import { describe, expect, it } from 'vitest'
import { DOMAIN_TEMPLATES } from '@elecanvs/ir'
import { runErc, validateDocument } from '@elecanvs/ir'
import { STARTER_TEMPLATES } from './templates.js'

const DEVICE_TEMPLATE_KEYS = [
  'protection-device',
  'inverter-drive',
  'servo-drive',
  'connector-harness',
]

describe('editor starter templates', () => {
  it('注册全部领域模板且统计与构建结果一致', () => {
    for (const template of DOMAIN_TEMPLATES) {
      const registered = STARTER_TEMPLATES.find((candidate) => candidate.key === template.key)
      expect(registered).toBeDefined()
      expect(registered?.titleZh).toBe(template.titleZh)
      const doc = registered!.build()
      expect(registered?.stats).toEqual({
        sheets: doc.sheets?.length ?? 0,
        devices: doc.devices.length,
        wires: doc.wires.length,
      })
      expect(validateDocument(doc).issues).toEqual([])
      expect(runErc(doc)).toEqual([])
    }
  })

  it.each(DEVICE_TEMPLATE_KEYS)('新建列表包含设备模板 %s', (key) => {
    expect(STARTER_TEMPLATES.some((template) => template.key === key)).toBe(true)
  })
})
