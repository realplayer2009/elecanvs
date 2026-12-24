import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildSymbolPack,
  decodeXmlEntities,
  deriveSymbolId,
  importQetElement,
  importSvgSymbol,
  importSymblrPack,
  importSymbolFile,
  importSymbolFiles,
  parseXml,
} from './bulkImport.js'
import { normalizeCustomSymbol } from './index.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const EXAMPLES = resolve(HERE, '../../../examples/symbols')

const MODERN_QET = `<definition version="0.100" type="element" link_type="simple" width="40" height="60" hotspot_x="20" hotspot_y="30">
  <uuid uuid="{11111111-2222-3333-4444-555555555555}"/>
  <names><name lang="en">Relay coil</name><name lang="zh">继电器线圈</name><name lang="de">Relais-Spule</name></names>
  <informations>test element</informations>
  <description>
    <rect x="-10" y="-12" width="20" height="24" style="line-style:normal;line-weight:normal;filling:none;color:black" antialias="false"/>
    <line x1="-10" y1="-12" x2="10" y2="12" style="line-style:normal;line-weight:thin;filling:none;color:black"/>
    <line x1="0" y1="-30" x2="0" y2="-12" style="line-style:dashed;line-weight:normal;filling:none;color:black"/>
    <line x1="0" y1="12" x2="0" y2="30" style="line-style:normal;line-weight:normal;filling:none;color:black"/>
    <dynamic_text x="0" y="0" text="%1" font="Liberation Sans,9,-1,5,50,0,0,0,0,0,Regular" color="#000000"/>
    <terminal name="A1" x="0" y="-30" orientation="n" type="Generic"/>
    <terminal name="A2" x="0" y="30" orientation="s" type="Generic"/>
  </description>
</definition>`

const LEGACY_QET = `<definition version="0.80" type="element" link_type="simple" width="40" height="60" hotspot_x="20" hotspot_y="30">
  <names><name lang="en">Indicator lamp</name><name lang="zh">指示灯</name></names>
  <description>
    <ellipse x="-10" y="-10" width="20" height="20" style="line-style:normal;line-weight:normal;filling:none;color:black"/>
    <arc x="-10" y="-10" width="20" height="20" start="0" angle="180" style="line-style:normal;line-weight:thin;filling:none;color:red"/>
    <polygon x1="-18" y1="-6" x2="-14" y2="-6" x3="-14" y3="6" x4="-18" y4="6" closed="false" style="line-style:dashed;line-weight:thin;filling:none;color:black"/>
    <text text="HL" x="14" y="-14" rotation="0" font="Liberation Sans,7,-1,5,50,0,0,0,0,0,Regular" color="#000000"/>
    <terminal name="X1" x="0" y="-20" orientation="0" type="Generic"/>
    <terminal name="X2" x="0" y="20" orientation="2" type="Generic"/>
  </description>
</definition>`

const SVG_SYMBOL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" fill="none" stroke="#0f172a" stroke-width="2">
  <title>Changeover switch</title>
  <desc>test symbol</desc>
  <style>.unused { stroke: red; }</style>
  <script>alert('x')</script>
  <circle cx="14" cy="14" r="2.6" fill="#0f172a"/>
  <line x1="14" y1="17" x2="14" y2="24" onclick="alert(1)"/>
  <path d="M14 24 L46 30" stroke="red"/>
</svg>`

function symblrPack(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    manifest: {
      pack_id: 'org.example.test',
      schema_version: { major: 1, minor: 0 },
      version: '2.1.0',
      publisher: 'example',
      data_license: 'CC0-1.0',
      ...overrides,
    },
    symbols: [
      {
        id: 'example.fuse',
        name: 'Fuse',
        discipline: 'electrical',
        category: 'protection',
        standards: [{ organization: 'IEC', code: 'IEC 60617', edition: '2012', clause: 'S00236' }],
        geometry: {
          view_box: { min_x: 0, min_y: 0, width: 64, height: 64 },
          markup:
            '<line x1="32" y1="4" x2="32" y2="22"/><rect x="20" y="22" width="24" height="20"/>',
          default_stroke_width: 2,
        },
        ports: [
          { id: 'line', x: 0.5, y: 0.0625, nx: 0, ny: -1, label: 'Line' },
          { id: 'load', x: 0.5, y: 0.9375, nx: 0, ny: 1, label: 'Load' },
        ],
        tags: ['fuse', 'iec-60617'],
      },
      {
        id: 'example.pump',
        name: 'Hydraulic pump',
        discipline: 'hydraulic',
        category: 'pumps',
        geometry: {
          view_box: { min_x: 0, min_y: 0, width: 64, height: 64 },
          markup: '<circle cx="36" cy="32" r="14"/>',
        },
        ports: [
          { id: 'suction', x: 0.15, y: 0.5, nx: -1, ny: 0 },
          { id: 'pressure', x: 0.93, y: 0.5, nx: 1, ny: 0 },
        ],
      },
    ],
  })
}

describe('bulk import — helpers', () => {
  it('decodes XML entities and parses nested nodes', () => {
    expect(decodeXmlEntities('a &amp; b &lt;c&gt; &quot;d&quot; &#65; &#x42;')).toBe(
      'a & b <c> "d" A B',
    )
    const root = parseXml('<a x="1"><b>t</b><c/></a>')
    expect(root?.name).toBe('a')
    expect(root?.children.map((n) => n.name)).toEqual(['b', 'c'])
    expect(root?.children[0]?.text).toBe('t')
  })

  it('derives deterministic ids and distinguishes same basenames in different folders', () => {
    expect(deriveSymbolId('qet', 'coil.elmt')).toBe('qet_coil')
    expect(deriveSymbolId('svg', 'My Switch.SVG')).toBe('svg_my_switch')
    expect(deriveSymbolId('x', '123.elmt')).toBe('x_s_123')
    const a = importQetElement(MODERN_QET, { file: '10_electric/91_en_60617/07_01/coil.elmt' })
    const b = importQetElement(MODERN_QET, { file: '10_electric/91_en_60617/07_02/coil.elmt' })
    expect(a.symbols[0]?.id).not.toBe(b.symbols[0]?.id)
    expect(a.symbols[0]?.id).toMatch(/^qet_coil_[0-9a-f]{8}$/)
  })
})

describe('QElectroTech .elmt import', () => {
  it('imports a modern element with names, terminals, styles and provenance', () => {
    const result = importQetElement(MODERN_QET, {
      file: '10_electric/91_en_60617/07_03/coil.elmt',
      license: 'CC-BY-3.0',
      sourceUrl: 'https://example.org/qet',
    })
    expect(result.rejected).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.symbols).toHaveLength(1)
    const symbol = result.symbols[0]!
    expect(symbol.id).toMatch(/^qet_coil_[0-9a-f]{8}$/)
    expect(symbol.name).toBe('继电器线圈')
    expect(symbol.nameEn).toBe('Relay coil')
    expect(symbol.domain).toBe('power-secondary')
    expect(symbol.standard).toBe('IEC 60617')
    expect(symbol.width).toBe(40)
    expect(symbol.height).toBe(60)
    expect(symbol.ports.map((p) => [p.id, p.side, p.offset])).toEqual([
      ['Ta1', 'top', 0.5],
      ['Ta2', 'bottom', 0.5],
    ])
    expect(symbol.svgBody).toContain('translate(20 30)')
    expect(symbol.svgBody).toContain('<rect')
    expect(symbol.svgBody).toContain('stroke-dasharray')
    expect(symbol.svgBody).not.toContain('dynamic_text')
    expect(symbol.svgBody).not.toContain('%1')
    expect(symbol.aliases).toContain('Relay coil')
    expect(normalizeCustomSymbol(symbol).valid).toBe(true)
    const prov = result.provenance[0]!
    expect(prov.format).toBe('qet-elmt')
    expect(prov.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(prov.license).toBe('CC-BY-3.0')
    expect(prov.sourceUrl).toBe('https://example.org/qet')
    expect(prov.originalName).toBe('Relay coil')
  })

  it('respects preferLanguage=en and the category label', () => {
    const result = importQetElement(MODERN_QET, {
      file: 'coil.elmt',
      preferLanguage: 'en',
      categoryLabel: 'QET 导入',
    })
    expect(result.symbols[0]?.name).toBe('Relay coil')
    expect(result.symbols[0]?.nameEn).toBe('Relay coil')
    expect(result.symbols[0]?.category).toBe('QET 导入')
    expect(result.symbols[0]?.domain).toBe('hybrid')
    expect(result.symbols[0]?.standard).toBe('CUSTOM')
  })

  it('handles legacy 0.80 files: numeric orientations, arcs, open polygons and text', () => {
    const result = importQetElement(LEGACY_QET, { file: 'lamp-0.80.elmt' })
    expect(result.rejected).toEqual([])
    const symbol = result.symbols[0]!
    expect(symbol.name).toBe('指示灯')
    expect(symbol.nameEn).toBe('Indicator lamp')
    expect(symbol.ports.map((p) => [p.id, p.side])).toEqual([
      ['Tx1', 'top'],
      ['Tx2', 'bottom'],
    ])
    expect(symbol.svgBody).toContain('<path')
    expect(symbol.svgBody).toContain('<polyline')
    expect(symbol.svgBody).not.toContain('closed=')
    expect(symbol.svgBody).toContain('>HL</text>')
    expect(symbol.svgBody).toContain('#dc2626')
    expect(normalizeCustomSymbol(symbol).valid).toBe(true)
  })

  it('adds fallback ports when an element has no terminals and records a warning', () => {
    const noTerminal = MODERN_QET.replace(/<terminal[^>]*\/>/g, '')
    const result = importQetElement(noTerminal, { file: 'no-terminal.elmt' })
    expect(result.rejected).toEqual([])
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain('no-terminal.elmt')
    expect(result.symbols[0]?.ports.map((p) => [p.id, p.side])).toEqual([
      ['P1', 'left'],
      ['P2', 'right'],
    ])
  })

  it('rejects malformed or empty elements with specific codes', () => {
    expect(importQetElement('<svg/>', { file: 'a.elmt' }).rejected[0]?.code).toBe('QET_INVALID_XML')
    expect(
      importQetElement(
        '<definition version="0.1"><description><line x1="0" y1="0" x2="1" y2="1"/></description></definition>',
        {
          file: 'b.elmt',
        },
      ).rejected[0]?.code,
    ).toBe('QET_MISSING_DIMENSIONS')
    expect(
      importQetElement(
        '<definition width="40" height="40"><description><terminal name="1" x="0" y="0" orientation="n"/></description></definition>',
        {
          file: 'c.elmt',
        },
      ).rejected[0]?.code,
    ).toBe('QET_NO_GRAPHICS')
  })

  it('imports every example .elmt shipped in the repository', () => {
    for (const name of ['ground.elmt', 'coil.elmt', 'lamp-0.80.elmt']) {
      const content = readFileSync(resolve(EXAMPLES, 'qet', name), 'utf8')
      const result = importQetElement(content, { file: `examples/symbols/qet/${name}` })
      expect(result.rejected).toEqual([])
      expect(result.symbols).toHaveLength(1)
      expect(normalizeCustomSymbol(result.symbols[0]).valid).toBe(true)
    }
  })
})

describe('standalone SVG import', () => {
  it('extracts title, strips unsafe markup and inherits root presentation attributes', () => {
    const result = importSvgSymbol(SVG_SYMBOL, { file: 'switches/changeover-switch.svg' })
    expect(result.rejected).toEqual([])
    expect(result.warnings).toHaveLength(1)
    const symbol = result.symbols[0]!
    expect(symbol.id).toBe('svg_changeover_switch')
    expect(symbol.name).toBe('Changeover switch')
    expect(symbol.width).toBe(64)
    expect(symbol.height).toBe(64)
    expect(symbol.ports.map((p) => [p.id, p.side])).toEqual([
      ['P1', 'left'],
      ['P2', 'right'],
    ])
    expect(symbol.svgBody).toContain('fill="none" stroke="#0f172a" stroke-width="2"')
    expect(symbol.svgBody).not.toContain('<title')
    expect(symbol.svgBody).not.toContain('<desc')
    expect(symbol.svgBody).not.toContain('<style')
    expect(symbol.svgBody).not.toContain('<script')
    expect(symbol.svgBody).not.toContain('onclick')
    expect(symbol.svgBody).toContain('<circle')
    expect(symbol.svgBody).toContain('<path')
    expect(normalizeCustomSymbol(symbol).valid).toBe(true)
    expect(result.provenance[0]?.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('honours svgPorts hints, maxSize and custom id prefix', () => {
    const result = importSvgSymbol(SVG_SYMBOL, {
      file: 'switch.svg',
      idPrefix: 'vendor',
      maxSize: 32,
      svgPorts: [
        { id: 'common', label: 'COM', side: 'bottom', offset: 0.25 },
        { id: 'no1', label: '1', side: 'top', offset: 0.5 },
        { id: 'no2', side: 'top', offset: 0.75 },
      ],
    })
    expect(result.warnings).toEqual([])
    const symbol = result.symbols[0]!
    expect(symbol.id).toBe('vendor_switch')
    expect(symbol.width).toBe(32)
    expect(symbol.height).toBe(32)
    expect(symbol.ports.map((p) => [p.id, p.label, p.side, p.offset])).toEqual([
      ['common', 'COM', 'bottom', 0.25],
      ['no1', '1', 'top', 0.5],
      ['no2', '3', 'top', 0.75],
    ])
    expect(symbol.svgBody).toContain('scale(0.5)')
  })

  it('rejects invalid SVG inputs with specific codes', () => {
    expect(importSvgSymbol('<div/>', { file: 'a.svg' }).rejected[0]?.code).toBe('SVG_INVALID')
    expect(
      importSvgSymbol('<svg viewBox="0 0 10 10"></svg>', { file: 'a.svg' }).rejected[0]?.code,
    ).toBe('SVG_EMPTY')
    expect(
      importSvgSymbol('<svg><line x1="0" y1="0" x2="1" y2="1"/></svg>', { file: 'a.svg' })
        .rejected[0]?.code,
    ).toBe('SVG_MISSING_VIEWBOX')
    expect(
      importSvgSymbol('<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>', { file: 'a.svg' })
        .rejected[0]?.code,
    ).toBe('SVG_EMPTY')
  })
})

describe('symblr v1 pack import', () => {
  it('converts symbols, ports, standards and provenance', () => {
    const result = importSymblrPack(symblrPack(), { file: 'pack.json' })
    expect(result.rejected).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.symbols.map((s) => s.id)).toEqual(['symblr_example_fuse', 'symblr_example_pump'])
    const fuse = result.symbols[0]!
    expect(fuse.name).toBe('Fuse')
    expect(fuse.domain).toBe('power-secondary')
    expect(fuse.standard).toBe('IEC 60617')
    expect(fuse.category).toBe('导入符号 · protection')
    expect(fuse.width).toBe(160)
    expect(fuse.height).toBe(160)
    expect(fuse.svgBody).toContain('stroke-width="2"')
    expect(fuse.svgBody).toContain('<line')
    expect(fuse.ports.map((p) => [p.id, p.side, p.offset, p.electricalType])).toEqual([
      ['Tline', 'top', 0.5, 'generic'],
      ['Tload', 'bottom', 0.5, 'generic'],
    ])
    expect(fuse.keywords).toContain('iec-60617')
    const pump = result.symbols[1]!
    expect(pump.domain).toBe('hybrid')
    expect(pump.standard).toBe('CUSTOM')
    expect(pump.ports.map((p) => [p.id, p.side, p.offset])).toEqual([
      ['Tsuction', 'left', 0.5],
      ['Tpressure', 'right', 0.5],
    ])
    const prov = result.provenance[0]!
    expect(prov.format).toBe('symblr-pack')
    expect(prov.packId).toBe('org.example.test')
    expect(prov.packVersion).toBe('2.1.0')
    expect(prov.publisher).toBe('example')
    expect(prov.license).toBe('CC0-1.0')
    expect(prov.standards).toEqual(['IEC IEC 60617'])
    expect(prov.sha256).toMatch(/^[0-9a-f]{64}$/)
    for (const s of result.symbols) expect(normalizeCustomSymbol(s).valid).toBe(true)
  })

  it('filters by discipline and shrinks large view boxes to maxSize', () => {
    const only = importSymblrPack(symblrPack(), { file: 'pack.json', disciplines: ['hydraulic'] })
    expect(only.symbols.map((s) => s.id)).toEqual(['symblr_example_pump'])
    expect(only.rejected).toEqual([])
    const small = importSymblrPack(symblrPack(), { file: 'pack.json', maxSize: 32 })
    expect(small.symbols.map((s) => s.width)).toEqual([32, 32])
  })

  it('rejects bad JSON, bad packs, unsupported versions and invalid symbols', () => {
    expect(importSymblrPack('{nope', { file: 'p.json' }).rejected[0]?.code).toBe(
      'SYMBLR_INVALID_JSON',
    )
    expect(importSymblrPack('[]', { file: 'p.json' }).rejected[0]?.code).toBe('SYMBLR_INVALID_PACK')
    expect(importSymblrPack('{"symbols":[]}', { file: 'p.json' }).rejected[0]?.code).toBe(
      'SYMBLR_INVALID_PACK',
    )
    expect(
      importSymblrPack(symblrPack({ schema_version: { major: 2 } }), { file: 'p.json' }).rejected[0]
        ?.code,
    ).toBe('SYMBLR_UNSUPPORTED_VERSION')
    const mixed = JSON.parse(symblrPack())
    mixed.symbols.push(
      null,
      { id: 'no.geometry' },
      { id: 'zero.box', geometry: { view_box: { width: 0, height: 10 }, markup: '<line/>' } },
    )
    const result = importSymblrPack(JSON.stringify(mixed), { file: 'p.json' })
    expect(result.symbols).toHaveLength(2)
    expect(result.rejected.map((r) => r.code)).toEqual([
      'SYMBLR_INVALID_SYMBOL',
      'SYMBLR_INVALID_SYMBOL',
      'SYMBLR_INVALID_SYMBOL',
    ])
  })
})

describe('batch import and symbol packs', () => {
  it('dispatches by extension and rejects unsupported formats', () => {
    expect(importSymbolFile({ path: 'a.svg', content: SVG_SYMBOL }).symbols).toHaveLength(1)
    expect(importSymbolFile({ path: 'a.txt', content: 'x' }).rejected[0]?.code).toBe(
      'UNSUPPORTED_FORMAT',
    )
  })

  it('rejects duplicate derived ids across files', () => {
    const result = importSymbolFiles([
      { path: 'one/coil.elmt', content: MODERN_QET },
      { path: 'one/coil.elmt', content: MODERN_QET },
      { path: 'two/coil.elmt', content: MODERN_QET },
    ])
    expect(result.symbols).toHaveLength(2)
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0]?.code).toBe('DUPLICATE_ID')
    expect(result.provenance).toHaveLength(2)
  })

  it('builds a versioned pack consumable by the editor importer', () => {
    const result = importSymbolFiles([
      { path: 'qet/coil.elmt', content: MODERN_QET },
      { path: 'svg/switch.svg', content: SVG_SYMBOL },
    ])
    const pack = buildSymbolPack(result, {
      generator: 'test/1.0.0',
      generatedAt: '2026-01-01T00:00:00.000Z',
    })
    expect(pack.format).toBe('elecanvs-symbol-pack')
    expect(pack.formatVersion).toBe(1)
    expect(pack.generator).toBe('test/1.0.0')
    expect(pack.generatedAt).toBe('2026-01-01T00:00:00.000Z')
    expect(pack.symbols).toHaveLength(2)
    expect(pack.provenance).toHaveLength(2)
    expect(pack.rejected).toEqual([])
    expect(pack.warnings).toHaveLength(1)
    // Every symbol in the pack must pass the same validation the editor palette uses.
    for (const s of pack.symbols) expect(normalizeCustomSymbol(s).valid).toBe(true)
    // Round-trips through JSON unchanged.
    expect(JSON.parse(JSON.stringify(pack))).toEqual(pack)
  })

  it('ships a valid demo pack generated from the example sources', () => {
    const raw = readFileSync(
      resolve(HERE, '../../../examples/symbol-packs/demo-symbol-pack.json'),
      'utf8',
    )
    const pack = JSON.parse(raw) as {
      format: string
      formatVersion: number
      generator: string
      symbols: Array<{ id: string }>
      provenance: unknown[]
      rejected: unknown[]
    }
    expect(pack.format).toBe('elecanvs-symbol-pack')
    expect(pack.formatVersion).toBe(1)
    expect(pack.generator).toMatch(/^elecanvs-symbol-import\/\d+\.\d+\.\d+/)
    expect(pack.symbols.map((s) => s.id)).toEqual([
      'qet_coil_b59ed3eb',
      'qet_ground_fb44c6d3',
      'qet_lamp_0_80_efa38ac1',
      'svg_changeover_switch',
      'symblr_demo_electrical_fuse',
      'symblr_demo_hydraulic_pump',
    ])
    expect(pack.provenance).toHaveLength(pack.symbols.length)
    expect(pack.rejected).toEqual([])
    for (const s of pack.symbols) expect(normalizeCustomSymbol(s).valid).toBe(true)
    // The symblr demo pack also parses directly.
    const symblr = readFileSync(resolve(EXAMPLES, 'symblr/demo-pack.json'), 'utf8')
    const direct = importSymblrPack(symblr, { file: 'examples/symbols/symblr/demo-pack.json' })
    expect(direct.symbols).toHaveLength(2)
    expect(direct.rejected).toEqual([])
  })
})
