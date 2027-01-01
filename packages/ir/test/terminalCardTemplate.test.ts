import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '../src/cabinetSample.js'
import {
  DEFAULT_TERMINAL_CARD_COLUMNS,
  FIELD_TERMINAL_CARD_COLUMNS,
  renderTerminalCardPrintHtml,
  renderTerminalCardSvg,
  renderTerminalCardsCsv,
  renderTerminalCardsMarkdown,
  terminalCardRows,
} from '../src/terminalCardTemplate.js'
import type { ElecanvsDocument } from '../src/types.js'

function sample(): ElecanvsDocument {
  return structuredClone(SAMPLE_CABINET_WIRING)
}

describe('configurable terminal card templates', () => {
  it('keeps the legacy nine-column CSV and five-column Markdown defaults', () => {
    const csv = renderTerminalCardsCsv(sample())
    expect(
      csv.startsWith(
        '\uFEFFdeviceId,stripId,tag,name,position,internalPorts,externalPorts,nets,bridgeGroups',
      ),
    ).toBe(true)
    expect(csv).toContain('1L')
    const markdown = renderTerminalCardsMarkdown(sample())
    expect(markdown).toContain('# 端子卡\n\n## X1 · 柜内接线端子排\n\n')
    expect(markdown).toContain('| 位置 | 柜内侧端口 | 柜外侧端口 | 网络 | 桥接组 |')
    expect(markdown).toContain('| 1 | 1L | 1R | L102 (ac_power);L102 (ac_power) |  |')
  })

  it('groups terminal ports by position and derives net/bridge metadata', () => {
    const rows = terminalCardRows(sample())
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0]).toMatchObject({ deviceId: expect.any(String), stripId: 'X1' })
    expect(
      rows.some((row) => row.internalPorts.includes('1L') || row.externalPorts.includes('1L')),
    ).toBe(true)
    expect(
      rows.every((row) => typeof row.nets === 'string' && typeof row.bridgeGroups === 'string'),
    ).toBe(true)
  })

  it('applies custom columns/title/header/footer to CSV and Markdown', () => {
    const template = {
      title: '{project} BOM ({date})',
      stripTitle: 'Strip {tag}',
      header: 'Project: {project}',
      footer: 'Generated {date}',
      columns: [
        { key: 'tag' as const, label: '位号' },
        { key: 'nets' as const, label: '网络' },
      ],
    }
    expect(renderTerminalCardsCsv(sample(), template)).toContain('位号,网络')
    const markdown = renderTerminalCardsMarkdown(sample(), template, '2026-01-01')
    expect(markdown).toContain('# 风机控制柜 BOM (2026-01-01)')
    expect(markdown).toContain('## Strip X1')
    expect(markdown).toContain('Project: 风机控制柜')
    expect(markdown).toContain('Generated 2026-01-01')
    expect(markdown).toContain('| 位号 | 网络 |')
  })

  it('renders standalone template-aware SVG and escapes XML', () => {
    const doc = sample()
    doc.devices.find((device) => device.tag === 'X1')!.name = 'A&B <测试>'
    const svg = renderTerminalCardSvg(doc, {
      date: '2026-02-03',
      template: {
        title: '接线卡 {date}',
        header: 'A&B <页眉>',
        footer: '页脚 & 完',
        columns: [
          { key: 'position', label: '位置' },
          { key: 'nets', label: '网络' },
        ],
      },
    })
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('接线卡 2026-02-03')
    expect(svg).toContain('A&amp;B &lt;页眉&gt;')
    expect(svg).toContain('页脚 &amp; 完')
    expect(svg).toContain('&amp;')
    expect(svg).not.toContain('<页眉>')
    expect(svg).toContain('</svg>')
  })

  it('escapes CSV quotes and Markdown pipes', () => {
    const doc = sample()
    doc.devices.find((device) => device.tag === 'X1')!.name = 'name|with"quote'
    const csv = renderTerminalCardsCsv(doc)
    expect(csv).toContain('"name|with""quote"')
    const markdown = renderTerminalCardsMarkdown(doc, {
      columns: [{ key: 'name', label: '名称' }],
    })
    expect(markdown).toContain('name\\|with"quote')
    expect(markdown).not.toContain('|name|')
  })

  it('renders a configurable empty state', () => {
    const doc = sample()
    doc.devices = doc.devices.filter(
      (device) => device.symbolId !== 'terminal_block' && device.symbolId !== 'terminal_strip',
    )
    expect(
      renderTerminalCardsMarkdown(doc, { emptyMessage: 'No terminals for {project}' }),
    ).toContain('No terminals for 风机控制柜')
    expect(renderTerminalCardSvg(doc, { template: { emptyMessage: 'Empty & done' } })).toContain(
      'Empty &amp; done',
    )
    expect(renderTerminalCardsCsv(doc)).toBe(
      '\uFEFFdeviceId,stripId,tag,name,position,internalPorts,externalPorts,nets,bridgeGroups\n',
    )
  })

  it('populates wire/target landing metadata and renders printable A4 HTML cards', () => {
    const rows = terminalCardRows(sample())
    expect(rows.some((row) => row.internalWires !== '' || row.externalWires !== '')).toBe(true)
    expect(
      rows.some((row) => /\/S\d+\.[A-F][1-8]/.test(row.internalTargets + row.externalTargets)),
    ).toBe(true)
    const html = renderTerminalCardPrintHtml(sample(), {
      date: '2027-01-01',
      template: { columns: FIELD_TERMINAL_CARD_COLUMNS },
    })
    expect(html).toContain('<!doctype html>')
    expect(html).toContain('@page{size:A4 landscape')
    expect(html).toContain('柜内线号')
    expect(html).toContain('柜外去向')
    expect(html).toContain('X1 · 柜内接线端子排')
    expect(html).toContain('2027-01-01')
  })

  it('rejects unknown, duplicate or label-less custom columns', () => {
    const template = { columns: [{ key: 'bad' as never, label: 'Bad' }] }
    expect(() => renderTerminalCardsCsv(sample(), template)).toThrow('Unknown terminal card column')
    expect(() =>
      renderTerminalCardsCsv(sample(), {
        columns: [...DEFAULT_TERMINAL_CARD_COLUMNS, DEFAULT_TERMINAL_CARD_COLUMNS[0]],
      }),
    ).toThrow('Duplicate terminal card column')
    expect(() => renderTerminalCardsCsv(sample(), { columns: [] })).toThrow('must not be empty')
    expect(() =>
      renderTerminalCardsCsv(sample(), { columns: [{ key: 'tag', label: ' ' }] }),
    ).toThrow('requires a label')
  })
})
