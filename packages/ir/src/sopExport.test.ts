import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from './cabinetSample.js'
import { exportWiringSopCsv, exportWiringSopMarkdown } from './sopExport.js'

describe('sopExport', () => {
  it('exports deterministic Markdown SOP checklist with zone refs and checkboxes', () => {
    const md = exportWiringSopMarkdown(SAMPLE_CABINET_WIRING, { date: '2027-01-01' })
    expect(md).toContain('# 现场接线与核对 SOP')
    expect(md).toContain('导出日期**：2027-01-01')
    expect(md).toContain('## 1. 图纸索引')
    expect(md).toContain('## 2. 器件定位与跨页互引表')
    expect(md).toContain('## 3. 逐线施工与导通核对清单')
    expect(md).toContain('| [ ] |')
    expect(md).toMatch(/\/S\d+\.[A-F][1-8]/)
    expect(md).toContain('## 4. 签收确认')
    expect(md).toContain('## 附录：端子排接线核对表')
    expect(md).toContain('| 核对 | 位置 | 柜内线号 | 柜内去向 | 柜外线号 | 柜外去向 | 桥接组 |')
  })

  it('exports field wiring SOP CSV with sheet and zone columns for both endpoints', () => {
    const csv = exportWiringSopCsv(SAMPLE_CABINET_WIRING)
    const lines = csv.trim().split('\n')
    expect(lines[0]).toBe(
      'checked,wireLabel,signalType,gauge,color,shielded,fromTag,fromPort,fromSheet,fromZone,toTag,toPort,toSheet,toZone',
    )
    expect(lines.length).toBe(SAMPLE_CABINET_WIRING.wires.length + 1)
    expect(lines[1]).toContain('[ ]')
    expect(lines[1]).toMatch(/[A-F][1-8]/)
  })
})
