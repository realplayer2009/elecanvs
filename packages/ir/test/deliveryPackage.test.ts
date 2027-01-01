import { describe, expect, it, vi } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '../src/cabinetSample.js'
import { DEFAULT_DELIVERY_DATE, buildDeliveryPackage } from '../src/deliveryPackage.js'
import { renderSchematicSheetSvg, renderSchematicSvg } from '../src/schematicSvg.js'
import { canonicalJson } from '../src/project.js'
import { getDocumentSheets } from '../src/sheets.js'
import { sha256Hex } from '../src/sha256.js'
import type { ElecanvsDocument } from '../src/types.js'

const DATE = '2026-01-01'

function sample(): ElecanvsDocument {
  return structuredClone(SAMPLE_CABINET_WIRING)
}

function paths(doc: ElecanvsDocument): string[] {
  return buildDeliveryPackage(doc, { date: DATE }).files.map((file) => file.path)
}

describe('buildDeliveryPackage', () => {
  it('builds the complete manifest and payload for a cabinet', () => {
    const result = buildDeliveryPackage(sample(), { date: DATE })
    const paths = result.files.map((file) => file.path)
    expect(paths).toEqual(
      expect.arrayContaining([
        'document.json',
        'manifest.json',
        'bom.csv',
        'wirelist.csv',
        'terminal-cards.csv',
        'terminal-cards.md',
        'sop/wiring-sop.csv',
        'sop/wiring-sop.md',
        'sop/terminal-cards.html',
        'netlist.net',
        'schematic.svg',
        'schematic.html',
        'report.md',
        'sheets/sheet-01.svg',
        'terminals/X1.md',
      ]),
    )
    expect(result.manifest.format).toBe('elecanvs-delivery')
    expect(result.manifest.formatVersion).toBe(1)
    expect(result.manifest.date).toBe(DATE)
    expect(result.manifest.document.sha256).toBe(
      sha256Hex(result.files.find((file) => file.path === 'document.json')!.content),
    )
    expect(result.manifest.statistics.sheets).toBe(2)
    expect(result.manifest.statistics.terminalStrips).toBe(1)
    expect(result.manifest.statistics.wires).toBe(sample().wires.length)
    expect(
      result.manifest.erc.error + result.manifest.erc.warning + result.manifest.erc.info,
    ).toBeGreaterThanOrEqual(0)
    expect(result.files.find((file) => file.path === 'netlist.net')!.content).toContain(DATE)
    expect(result.files.find((file) => file.path === 'schematic.svg')!.content).toContain(DATE)
    expect(result.files.find((file) => file.path === 'schematic.svg')!.content).toContain('X1')
    expect(result.files.find((file) => file.path === 'terminal-cards.csv')!.content).toContain('1L')
  })

  it('is byte-for-byte deterministic with the same input and fixed date', () => {
    const first = buildDeliveryPackage(sample(), { date: DATE })
    const second = buildDeliveryPackage(sample(), { date: DATE })
    expect(second.files).toEqual(first.files)
    expect(second.manifest).toEqual(first.manifest)
    expect(first.manifest.filesSha256).toBe(sha256Hex(canonicalJson(first.manifest.files)))
  })

  it('canonicalizes object key order without reordering arrays', () => {
    const original = sample()
    const reordered = Object.fromEntries(
      Object.entries(original).reverse(),
    ) as unknown as ElecanvsDocument
    const first = buildDeliveryPackage(original, { date: DATE })
    const second = buildDeliveryPackage(reordered, { date: DATE })
    expect(second.files).toEqual(first.files)
  })

  it('changes every date-bearing artifact when the date changes', () => {
    const first = buildDeliveryPackage(sample(), { date: DATE })
    const second = buildDeliveryPackage(sample(), { date: '2026-02-03' })
    expect(second.manifest.date).toBe('2026-02-03')
    expect(second.manifest.filesSha256).not.toBe(first.manifest.filesSha256)
    expect(second.files.find((file) => file.path === 'schematic.svg')!.content).toContain(
      '2026-02-03',
    )
    expect(second.files.find((file) => file.path === 'netlist.net')!.content).toContain(
      '2026-02-03',
    )
  })

  it('lists correct UTF-8 sizes and SHA-256 for every non-manifest file', () => {
    const result = buildDeliveryPackage(sample(), { date: DATE })
    const listed = result.manifest.files
    expect(listed).toHaveLength(result.files.length - 1)
    expect(listed.some((file) => file.path === 'manifest.json')).toBe(false)
    for (const entry of listed) {
      const file = result.files.find((candidate) => candidate.path === entry.path)!
      expect(file).toBeDefined()
      expect(entry.sha256).toBe(sha256Hex(file.content))
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(entry.size).toBe(Buffer.byteLength(file.content, 'utf8'))
    }
    for (const file of result.files) {
      expect(file.sha256).toBe(sha256Hex(file.content))
    }
  })

  it('injects one real SVG terminal card per strip through the renderer hook', () => {
    const renderer = vi.fn((devices: ElecanvsDocument['devices'], options: { date: string }) =>
      devices
        .map(
          (device) =>
            `<svg xmlns="http://www.w3.org/2000/svg"><text>${device.tag} ${options.date}</text></svg>`,
        )
        .join('\n'),
    )
    const result = buildDeliveryPackage(sample(), { date: DATE, terminalCardSvg: renderer })
    expect(renderer).toHaveBeenCalledTimes(1)
    expect(renderer).toHaveBeenCalledWith([expect.objectContaining({ tag: 'X1' })], { date: DATE })
    expect(paths(sample())).toContain('terminals/X1.md')
    expect(result.files.map((file) => file.path)).toContain('terminals/X1.svg')
    expect(result.files.find((file) => file.path === 'terminals/X1.svg')!.content).toContain(
      'X1 2026-01-01',
    )
  })

  it('adds a printable SVG page for every sheet, including a stable schematic.svg alias', () => {
    const doc = sample()
    doc.sheets = [
      { id: 'S1', name: '主图', folioNumber: 'E-01', paperSize: 'A3' },
      { id: 'S2', name: '控制回路', folioNumber: 'E-02', paperSize: 'A4' },
    ]
    doc.devices.forEach((device, index) => {
      device.sheetId = index < 3 ? 'S1' : 'S2'
    })
    const result = buildDeliveryPackage(doc, { date: DATE })
    expect(result.manifest.statistics.sheets).toBe(2)
    expect(result.files.find((file) => file.path === 'schematic.svg')!.content).toBe(
      result.files.find((file) => file.path === 'sheets/sheet-01.svg')!.content,
    )
    expect(result.files.find((file) => file.path === 'sheets/sheet-02.svg')!.content).toContain(
      '控制回路',
    )
    expect(result.files.find((file) => file.path === 'sheets/sheet-02.svg')!.content).toContain(
      '297mm',
    )
    expect(result.files.find((file) => file.path === 'schematic.html')!.content).toContain('@page')
    expect(
      result.files.find((file) => file.path === 'schematic.html')!.content.match(/<svg/g),
    ).toHaveLength(2)
  })

  it('keeps default terminal cards scoped to their strip without mutating the input', () => {
    const doc = sample()
    const strip = doc.devices.find((device) => device.tag === 'X1')!
    const second = JSON.parse(JSON.stringify(strip)) as typeof strip
    second.id = 'x2'
    second.tag = 'X2'
    second.ports = second.ports.map((port) => ({ ...port, id: port.id.replace(/^X1/, 'X2') }))
    doc.devices.push(second)
    const before = JSON.stringify(doc)
    const result = buildDeliveryPackage(doc, { date: DATE })
    expect(JSON.stringify(doc)).toBe(before)
    const firstCard = result.files.find((file) => file.path === 'terminals/X1.md')!.content
    const secondCard = result.files.find((file) => file.path === 'terminals/X2.md')!.content
    expect(firstCard).toContain('## X1')
    expect(firstCard).not.toContain('## X2')
    expect(secondCard).toContain('## X2')
    expect(secondCard).not.toContain('## X1')
  })

  it('renders readable device frames, wire polylines, labels and escaped text', () => {
    const doc = sample()
    doc.title = '项目 <A& B>'
    const svg = renderSchematicSvg(doc, { date: DATE })
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('项目 &lt;A&amp; B&gt;')
    expect(svg).toContain('<polyline')
    expect(svg).toContain('data-entity-id="x1"')
    expect(svg).toContain('柜内接线端子排')
    expect(svg).toContain('font-family=')
    expect(svg).toContain('固定日期 2026-01-01')
  })

  it('renders empty documents without NaN or an unbounded viewBox', () => {
    const doc = sample()
    doc.devices = []
    doc.wires = []
    doc.nets = []
    doc.harnesses = []
    const svg = renderSchematicSvg(doc, { date: DATE })
    expect(svg).not.toContain('NaN')
    expect(svg).not.toContain('Infinity')
    const result = buildDeliveryPackage(doc, { date: DATE })
    expect(result.files.map((file) => file.path)).not.toContain('terminals/X1.md')
    expect(result.files.find((file) => file.path === 'terminal-cards.md')!.content).toContain(
      '不含端子排',
    )
  })

  it.each(['', '2026-1-01', '2026-02-30', 'not-a-date', '2026-01-01T00:00:00Z'])(
    'rejects invalid fixed date %j',
    (date) => {
      expect(() => buildDeliveryPackage(sample(), { date })).toThrow(/date/)
    },
  )

  it('rejects malformed IR and dangling wire endpoints', () => {
    const missing = { title: 'bad' } as unknown as ElecanvsDocument
    expect(() => buildDeliveryPackage(missing, { date: DATE })).toThrow(/Invalid Elecanvs document/)
    const dangling = sample()
    dangling.wires[0].source.portId = 'MISSING'
    expect(() => buildDeliveryPackage(dangling, { date: DATE })).toThrow(
      /Invalid Elecanvs document/,
    )
  })

  it('rejects a renderer that does not return SVG', () => {
    expect(() =>
      buildDeliveryPackage(sample(), { date: DATE, terminalCardSvg: () => 'not SVG' }),
    ).toThrow(/did not return SVG/)
  })

  it('uses a fixed epoch date constant instead of reading the clock', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2035-12-31T23:59:59.000Z'))
      const first = buildDeliveryPackage(sample(), { date: DEFAULT_DELIVERY_DATE })
      const second = buildDeliveryPackage(sample(), { date: DEFAULT_DELIVERY_DATE })
      expect(second.files).toEqual(first.files)
      expect(first.manifest.date).toBe('1970-01-01')
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders the default sheet through the public helper', () => {
    expect(renderSchematicSvg(sample(), { date: DATE })).toBe(
      renderSchematicSheetSvg(sample(), getDocumentSheets(sample())[0], { date: DATE }),
    )
  })
})
