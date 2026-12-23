import type { ElecanvsDocument } from './types.js'

export interface ValidationIssue {
  path: string
  message: string
}

export function validateDocument(input: unknown): { valid: boolean; issues: ValidationIssue[]; document?: ElecanvsDocument } {
  const issues: ValidationIssue[] = []
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { valid: false, issues: [{ path: '$', message: '文档必须是 JSON 对象' }] }
  }
  const doc = input as Record<string, unknown>
  if (doc.schemaVersion !== '0.1.0') {
    issues.push({ path: 'schemaVersion', message: `不支持的 schemaVersion: ${String(doc.schemaVersion)}（期望 "0.1.0"）` })
  }
  if (typeof doc.id !== 'string' || !doc.id.trim()) {
    issues.push({ path: 'id', message: '缺少有效的文档 id' })
  }
  if (typeof doc.title !== 'string' || !doc.title.trim()) {
    issues.push({ path: 'title', message: '缺少有效的文档 title' })
  }
  if (!['power-secondary', 'robotics-harness', 'hybrid'].includes(String(doc.domain))) {
    issues.push({ path: 'domain', message: `非法 domain: ${String(doc.domain)}` })
  }
  if (!Array.isArray(doc.devices)) {
    issues.push({ path: 'devices', message: 'devices 必须是数组' })
  }
  if (!Array.isArray(doc.wires)) {
    issues.push({ path: 'wires', message: 'wires 必须是数组' })
  }
  if (!Array.isArray(doc.nets)) {
    issues.push({ path: 'nets', message: 'nets 必须是数组' })
  }
  if (!Array.isArray(doc.harnesses)) {
    issues.push({ path: 'harnesses', message: 'harnesses 必须是数组' })
  }
  for (const key of ['groups', 'references', 'powerBuses'] as const) {
    if (doc[key] !== undefined && !Array.isArray(doc[key])) {
      issues.push({ path: key, message: `${key} 必须是数组` })
    }
  }

  if (issues.length === 0) {
    const typed = doc as unknown as ElecanvsDocument
    const cellIds = new Set<string>()
    const claimCellId = (id: string, path: string, label: string) => {
      if (!id || cellIds.has(id)) {
        issues.push({ path, message: `${label} id 为空或重复: ${id}` })
      }
      if (id) cellIds.add(id)
    }
    typed.devices.forEach((d, idx) => {
      claimCellId(d.id, `devices[${idx}].id`, '设备')
      const portIds = new Set<string>()
      if (!Array.isArray(d.ports)) {
        issues.push({ path: `devices[${idx}].ports`, message: `设备 ${d.tag || d.id} 缺少 ports 数组` })
      } else {
        d.ports.forEach((p, pIdx) => {
          if (!p.id || portIds.has(p.id)) {
            issues.push({ path: `devices[${idx}].ports[${pIdx}].id`, message: `设备 ${d.tag || d.id} 引脚 id 为空或重复: ${p.id}` })
          }
          portIds.add(p.id)
        })
      }
    })
    typed.wires.forEach((w, idx) => {
      claimCellId(w.id, `wires[${idx}].id`, '导线')
      if (w.manualRoute !== undefined && typeof w.manualRoute !== 'boolean') {
        issues.push({ path: `wires[${idx}].manualRoute`, message: `导线 ${w.label || w.id} manualRoute 必须是布尔值` })
      }
      if (w.vertices !== undefined) {
        if (!Array.isArray(w.vertices)) {
          issues.push({ path: `wires[${idx}].vertices`, message: `导线 ${w.label || w.id} vertices 必须是数组` })
        } else {
          w.vertices.forEach((pt, pIdx) => {
            if (!pt || typeof pt !== 'object' || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
              issues.push({ path: `wires[${idx}].vertices[${pIdx}]`, message: `导线 ${w.label || w.id} 折点坐标无效` })
            }
          })
        }
      }
      if (w.labelPosition !== undefined) {
        const lp = w.labelPosition
        if (!lp || typeof lp !== 'object' || !Number.isFinite(lp.distance)) {
          issues.push({ path: `wires[${idx}].labelPosition`, message: `导线 ${w.label || w.id} labelPosition.distance 必须是有限数值` })
        } else if (lp.offset !== undefined) {
          const validNum = typeof lp.offset === 'number' && Number.isFinite(lp.offset)
          const validPt =
            typeof lp.offset === 'object' &&
            lp.offset !== null &&
            Number.isFinite(lp.offset.x) &&
            Number.isFinite(lp.offset.y)
          if (!validNum && !validPt) {
            issues.push({ path: `wires[${idx}].labelPosition.offset`, message: `导线 ${w.label || w.id} labelPosition.offset 无效` })
          }
        }
      }
    })

    typed.groups?.forEach((g, idx) => {
      claimCellId(g.id, `groups[${idx}].id`, '分组框')
      if (!g.label?.trim()) issues.push({ path: `groups[${idx}].label`, message: '分组框缺少名称' })
      if (![g.x, g.y, g.width, g.height].every(Number.isFinite) || g.width <= 0 || g.height <= 0) {
        issues.push({ path: `groups[${idx}]`, message: '分组框位置或尺寸无效' })
      }
    })

    typed.references?.forEach((r, idx) => {
      claimCellId(r.id, `references[${idx}].id`, '跨图引用')
      if (!r.targetSheetId?.trim()) issues.push({ path: `references[${idx}].targetSheetId`, message: '跨图引用缺少目标图纸' })
      if (!r.signal?.trim()) issues.push({ path: `references[${idx}].signal`, message: '跨图引用缺少信号/电位标识' })
      if (![r.x, r.y, r.width, r.height].every(Number.isFinite) || r.width <= 0 || r.height <= 0) {
        issues.push({ path: `references[${idx}]`, message: '跨图引用位置或尺寸无效' })
      }
    })

    typed.powerBuses?.forEach((b, idx) => {
      claimCellId(b.id, `powerBuses[${idx}].id`, '电源母线')
      if (!b.tag?.trim() || !b.name?.trim()) issues.push({ path: `powerBuses[${idx}]`, message: '电源母线缺少位号或名称' })
      if (!Array.isArray(b.conductors) || b.conductors.length === 0) {
        issues.push({ path: `powerBuses[${idx}].conductors`, message: '电源母线至少需要一根导体标识' })
      }
      if (![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0) {
        issues.push({ path: `powerBuses[${idx}]`, message: '电源母线位置或尺寸无效' })
      }
      if (b.ports !== undefined) {
        if (!Array.isArray(b.ports)) {
          issues.push({ path: `powerBuses[${idx}].ports`, message: '电源母线 ports 必须是数组' })
        } else {
          const portIds = new Set<string>()
          b.ports.forEach((p, pIdx) => {
            if (!p.id || portIds.has(p.id)) {
              issues.push({ path: `powerBuses[${idx}].ports[${pIdx}].id`, message: `电源母线 ${b.tag || b.id} 引脚 id 为空或重复: ${p.id}` })
            }
            portIds.add(p.id)
          })
        }
      }
    })
  }

  if (issues.length > 0) {
    return { valid: false, issues }
  }
  return { valid: true, issues: [], document: doc as unknown as ElecanvsDocument }
}
