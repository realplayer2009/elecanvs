import {
  DOMAIN_TEMPLATES,
  ELECANVS_SCHEMA_VERSION,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  createId,
  validateDocument,
  type ElecanvsDocument,
} from '@elecanvs/ir'
import type { TemplateKey } from './types.js'

function blank(title = '未命名电气图'): ElecanvsDocument {
  return {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: createId('doc'),
    title,
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: { revision: '1' },
    devices: [],
    nets: [],
    wires: [],
    harnesses: [],
  }
}

export function buildTemplate(key: TemplateKey, title?: string): ElecanvsDocument {
  let doc: ElecanvsDocument
  switch (key) {
    case 'blank':
      doc = blank(title)
      break
    case '10kv-feeder':
      doc = DOMAIN_TEMPLATES.find((template) => template.key === '10kv-feeder')!.build(title)
      break
    case 'vfd-cabinet':
      doc = DOMAIN_TEMPLATES.find((template) => template.key === 'vfd-cabinet')!.build(title)
      break
    case 'robot-cell':
      doc = DOMAIN_TEMPLATES.find((template) => template.key === 'robot-cell')!.build(title)
      break
    case 'sample-10kv':
      doc = structuredClone(SAMPLE_10KV_SECONDARY)
      if (title) doc.title = title
      else doc.title = `示例：${doc.title}`
      break
    case 'sample-robotics':
      doc = structuredClone(SAMPLE_ROBOTICS_HARNESS)
      if (title) doc.title = title
      else doc.title = `示例：${doc.title}`
      break
    case 'sample-cabinet':
      doc = structuredClone(SAMPLE_CABINET_WIRING)
      if (title) doc.title = title
      else doc.title = `示例：${doc.title}`
      break
    default:
      throw new Error(`UNKNOWN_TEMPLATE: ${String(key)}`)
  }
  if (!validateDocument(doc).valid) {
    const validation = validateDocument(doc)
    throw new Error(`TEMPLATE_INVALID: ${key}: ${JSON.stringify(validation.issues)}`)
  }
  return doc
}

export function listTemplates() {
  const templates = [
    {
      key: 'blank',
      title: '空白电气图',
      description: '最小合法 IR 文档，适合从零开始。',
      stats: { devices: 0, wires: 0, nets: 0 },
    },
    ...Object.values(DOMAIN_TEMPLATES).map((template) => ({
      key: template.key,
      title: template.titleZh,
      description: template.descZh,
      stats: { devices: template.stats.devices, wires: template.stats.wires, nets: 0 },
    })),
    {
      key: 'sample-10kv',
      title: '示例：10 kV 二次系统',
      description: '内置 10 kV 二次回路样本副本。',
      stats: {
        devices: SAMPLE_10KV_SECONDARY.devices.length,
        wires: SAMPLE_10KV_SECONDARY.wires.length,
        nets: SAMPLE_10KV_SECONDARY.nets.length,
      },
    },
    {
      key: 'sample-robotics',
      title: '示例：机器人线束',
      description: '内置机器人/CAN 线束样本副本。',
      stats: {
        devices: SAMPLE_ROBOTICS_HARNESS.devices.length,
        wires: SAMPLE_ROBOTICS_HARNESS.wires.length,
        nets: SAMPLE_ROBOTICS_HARNESS.nets.length,
      },
    },
    {
      key: 'sample-cabinet',
      title: '示例：控制柜接线',
      description: '内置控制柜/端子排样本副本。',
      stats: {
        devices: SAMPLE_CABINET_WIRING.devices.length,
        wires: SAMPLE_CABINET_WIRING.wires.length,
        nets: SAMPLE_CABINET_WIRING.nets.length,
      },
    },
  ]
  return { templates }
}
