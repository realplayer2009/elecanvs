import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildSymbolPack,
  decodeXmlEntities,
  deriveSymbolId,
  importKicadSymbolLib,
  importQetElement,
  importSvgSymbol,
  importSymblrPack,
  importSymbolFile,
  importSymbolFiles,
  parseSExpr,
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

// ---------------------------------------------------------------------------
// KiCad .kicad_sym
// ---------------------------------------------------------------------------

const KICAD_LIB = `(kicad_symbol_lib
  (version 20241229)
  (generator "elecanvs-test")
  (symbol "Resistor"
    (property "Reference" "R" (at 2.54 0 90) (effects (font (size 1.27 1.27))))
    (property "Value" "Resistor" (at 0 0 90))
    (property "Description" "Fixed resistor" (at 0 0 0))
    (property "ki_keywords" "R resistor" (at 0 0 0))
    (symbol "Resistor_0_1"
      (rectangle (start -1.016 -2.54) (end 1.016 2.54) (stroke (width 0.254) (type default)) (fill (type none)))
    )
    (symbol "Resistor_1_1"
      (pin passive line (at 0 3.81 270) (length 1.27) (name "~") (number "1"))
      (pin passive line (at 0 -3.81 90) (length 1.27) (name "~") (number "2"))
    )
  )
  (symbol "DualAmp"
    (property "Reference" "U" (at 0 0 0))
    (property "Value" "DualAmp" (at 0 0 0))
    (property "Description" "Dual amplifier" (at 0 0 0))
    (property "ki_keywords" "opamp dual" (at 0 0 0))
    (symbol "DualAmp_0_1"
      (rectangle (start -3 -3) (end 3 3) (stroke (width 0.254) (type default)) (fill (type background)))
    )
    (symbol "DualAmp_1_1"
      (pin input inverted (at -6 2 0) (length 3) (name "+") (number "1"))
      (pin input line (at -6 -2 0) (length 3) (name "-") (number "2"))
      (pin output line (at 6 0 180) (length 3) (name "OUT") (number "3"))
    )
    (symbol "DualAmp_2_1"
      (pin input line (at -6 0 0) (length 3) (name "IN") (number "5"))
      (pin output line (at 6 0 180) (length 3) (name "OUT") (number "6"))
    )
    (symbol "DualAmp_3_1"
      (pin power_in line (at 0 5.08 270) (length 2.54) (name "V+") (number "8"))
      (pin power_in line (at 0 -5.08 90) (length 2.54) (name "V-") (number "4"))
      (pin no_connect line (at 2.54 0 180) (length 1.27) (hide yes) (name "NC") (number "9"))
    )
  )
  (symbol "Label&<Test>"
    (property "Reference" "J" (at 0 0 0))
    (property "Value" "A & <B>" (at 0 0 0))
    (property "Description" "desc" (at 0 0 0))
    (symbol "Label&<Test>_1_1"
      (text "A & <B>" (at 0 0 90) (effects (font (size 1.27 1.27)) (justify left)))
      (pin passive line (at -2.54 0 0) (length 2.54) (name "~") (number "1"))
    )
  )
  (symbol "Base"
    (property "Reference" "U" (at 0 0 0))
    (property "Value" "Base" (at 0 0 0))
    (property "Description" "Base description" (at 0 0 0))
    (symbol "Base_0_1"
      (circle (center 0 0) (radius 2) (stroke (width 0.5) (type dash)) (fill (type none)))
    )
    (symbol "Base_1_1"
      (pin input line (at -5 0 0) (length 3) (name "IN") (number "1"))
      (pin output line (at 5 0 180) (length 3) (name "OUT") (number "2"))
    )
  )
  (symbol "Child"
    (extends "Base")
    (property "Value" "Child" (at 0 0 0))
    (property "Description" "Child description" (at 0 0 0))
    (symbol "Child_1_1"
      (pin output line (at 5 2.54 180) (length 3) (name "OUT2") (number "3"))
    )
  )
)`

describe('KiCad .kicad_sym import', () => {
  it('parses S-expressions with quotes, escapes and comments, and rejects malformed input', () => {
    const parsed = parseSExpr('(a "x \\"y\\"" (b 1 2) ; comment\n (c "tab\\there"))')
    expect(parsed).toEqual(['a', 'x "y"', ['b', '1', '2'], ['c', 'tab\there']])
    expect(parseSExpr('(a (b 1)')).toBeNull()
    expect(parseSExpr('(a "unterminated)')).toBeNull()
    expect(parseSExpr('')).toBeNull()
  })

  it('imports a single-unit symbol with clamped strokes, ports and provenance', () => {
    const r = importKicadSymbolLib(KICAD_LIB, {
      file: 'demo.kicad_sym',
      license: 'CC-BY-SA-4.0',
      sourceUrl: 'https://example.test/kicad',
    })
    const resistor = r.symbols.find((s) => s.id === 'kicad_resistor')!
    expect(resistor).toBeDefined()
    expect(resistor.name).toBe('Resistor')
    expect(resistor.nameEn).toBe('Resistor')
    expect(resistor.defaultTagPrefix).toBe('R')
    expect(resistor.category).toBe('导入符号')
    expect(resistor.standard).toBe('CUSTOM')
    expect(resistor.domain).toBe('hybrid')
    expect(resistor.height).toBe(160)
    expect(resistor.width).toBeLessThanOrEqual(160)
    expect(resistor.ports.map((p) => `${p.id}:${p.side}:${p.offset}`)).toEqual([
      'T1:top:0.5',
      'T2:bottom:0.5',
    ])
    expect(resistor.ports[0]?.pinNumber).toBe('1')
    expect(resistor.ports[0]?.electricalType).toBe('generic')
    expect(resistor.svgBody).toContain('<rect')
    expect(resistor.svgBody).toContain('<line')
    expect(resistor.svgBody).toContain('scale(1 -1)')
    // The 0.254 mm KiCad stroke would become ~5 px at this scale; it is clamped to 2.2 px.
    const scale = Number(/^<g transform="scale\(([0-9.]+)\)/.exec(resistor.svgBody)?.[1])
    const stroke = Number(/<rect [^>]*stroke-width="([0-9.]+)"/.exec(resistor.svgBody)?.[1])
    expect(scale).toBeGreaterThan(10)
    expect(stroke * scale).toBeLessThanOrEqual(2.21)
    expect(stroke * scale).toBeGreaterThan(2.1)
    expect(resistor.descriptionZh).toBe('从 KiCad 符号库导入：Resistor')
    expect(resistor.descriptionEn).toBe('Fixed resistor')
    expect(resistor.keywords).toEqual(expect.arrayContaining(['kicad', 'imported', 'resistor']))
    expect(normalizeCustomSymbol(resistor).valid).toBe(true)
    const prov = r.provenance.find((p) => p.symbolId === 'kicad_resistor')!
    expect(prov.format).toBe('kicad-sym')
    expect(prov.originalId).toBe('Resistor')
    expect(prov.originalName).toBe('Resistor')
    expect(prov.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(prov.license).toBe('CC-BY-SA-4.0')
    expect(prov.sourceUrl).toBe('https://example.test/kicad')
    expect(r.rejected).toEqual([])
    // The same fixture also holds DualAmp, whose hidden power pin is skipped with a warning.
    expect(r.warnings).toEqual(['demo.kicad_sym#DualAmp: skipped 1 hidden pin(s)'])
  })

  it('splits multi-unit symbols into one symbol per unit and skips hidden pins', () => {
    const r = importKicadSymbolLib(KICAD_LIB, { file: 'demo.kicad_sym' })
    const units = r.symbols.filter((s) => s.id.startsWith('kicad_dualamp'))
    expect(units.map((s) => s.id)).toEqual([
      'kicad_dualamp',
      'kicad_dualamp_u2',
      'kicad_dualamp_u3',
    ])
    expect(units.map((s) => s.name)).toEqual([
      'DualAmp (unit 1/3)',
      'DualAmp (unit 2/3)',
      'DualAmp (unit 3/3)',
    ])
    const [u1, u2, u3] = units
    // Unit 1: inverted input gets a bubble and an inversion circle on the pin.
    expect(u1!.ports.map((p) => `${p.id}:${p.side}:${p.offset}:${p.label}`)).toEqual([
      'T1:left:0.1667:+',
      'T2:left:0.8333:-',
      'T3:right:0.5:OUT',
    ])
    expect(u1!.svgBody).toContain('<circle')
    expect(u1!.svgBody).toContain('fill="none" stroke-width=')
    // Shared unit-0 rectangle with background fill is inherited by every unit.
    expect(u1!.svgBody).toContain('fill="#fef3c7"')
    expect(u2!.svgBody).toContain('fill="#fef3c7"')
    expect(u2!.ports.map((p) => `${p.id}:${p.side}:${p.offset}`)).toEqual([
      'T5:left:0.5',
      'T6:right:0.5',
    ])
    // Unit 3 is pin-only: the hidden NC pin is dropped and the other two stay on top/bottom.
    expect(u3!.ports.map((p) => `${p.id}:${p.side}:${p.offset}`)).toEqual([
      'T8:top:0.5',
      'T4:bottom:0.5',
    ])
    expect(u3!.width).toBeLessThan(u3!.height)
    expect(r.warnings).toContain('demo.kicad_sym#DualAmp: skipped 1 hidden pin(s)')
    for (const s of units) expect(normalizeCustomSymbol(s).valid).toBe(true)

    const firstOnly = importKicadSymbolLib(KICAD_LIB, {
      file: 'demo.kicad_sym',
      kicadUnits: 'first',
    })
    expect(
      firstOnly.symbols.filter((s) => s.id.startsWith('kicad_dualamp')).map((s) => s.id),
    ).toEqual(['kicad_dualamp'])
    expect(firstOnly.warnings.some((w) => w.includes('multi-unit symbol'))).toBe(true)
  })

  it('escapes text primitives, rotates them with the symbol and honours justify', () => {
    const r = importKicadSymbolLib(KICAD_LIB, { file: 'demo.kicad_sym' })
    const label = r.symbols.find((s) => s.id === 'kicad_label_test')!
    expect(label.name).toBe('A & <B>')
    expect(label.defaultTagPrefix).toBe('J')
    expect(label.svgBody).toContain('<text transform="translate(0 0) scale(1 -1) rotate(-90)"')
    expect(label.svgBody).toContain('text-anchor="start"')
    expect(label.svgBody).toContain('stroke="none">A &amp; &lt;B&gt;</text>')
    // "~" pin names mean "no name" → the pin number becomes the label.
    expect(label.ports[0]?.label).toBe('1')
    expect(normalizeCustomSymbol(label).valid).toBe(true)
  })

  it('resolves extends: inherits properties, graphics and pins, child overrides win', () => {
    const r = importKicadSymbolLib(KICAD_LIB, { file: 'demo.kicad_sym' })
    const child = r.symbols.find((s) => s.id === 'kicad_child')!
    expect(child).toBeDefined()
    expect(child.name).toBe('Child')
    expect(child.defaultTagPrefix).toBe('U')
    expect(child.descriptionEn).toBe('Child description')
    expect(child.ports.map((p) => `${p.id}:${p.side}:${p.offset}:${p.label}`)).toEqual([
      // Child adds a pin at y=2.54, so the bbox spans y -2..2.54 and offsets are measured from it.
      'T1:left:0.5595:IN',
      'T2:right:0.5595:OUT',
      'T3:right:0:OUT2',
    ])
    expect(child.svgBody).toContain('<circle')
    expect(child.svgBody).toContain('stroke-dasharray=')
    expect(r.symbols.find((s) => s.id === 'kicad_base')!.ports).toHaveLength(2)
    expect(r.rejected).toEqual([])
  })

  it('rejects legacy, malformed, empty and unresolvable libraries with specific codes', () => {
    const codes = (content: string) =>
      importKicadSymbolLib(content, { file: 'bad.kicad_sym' }).rejected.map((x) => x.code)
    expect(codes('EESchema-LIBRARY Version 2.4\n#encoding utf-8\n')).toEqual([
      'KICAD_LEGACY_FORMAT',
    ])
    expect(codes('(kicad_symbol_lib (symbol "X"')).toEqual(['KICAD_INVALID_SEXPR'])
    expect(codes('(not_a_lib (x))')).toEqual(['KICAD_INVALID_LIBRARY'])
    expect(codes('(kicad_symbol_lib (version 1))')).toEqual(['KICAD_NO_SYMBOLS'])
    expect(codes('(kicad_symbol_lib (symbol "Hollow" (property "Reference" "U")))')).toEqual([
      'KICAD_EMPTY_SYMBOL',
    ])
    const unresolved = importKicadSymbolLib(
      '(kicad_symbol_lib (symbol "Kid" (extends "Missing") (property "Value" "Kid")))',
      { file: 'bad.kicad_sym' },
    )
    expect(unresolved.rejected[0]?.code).toBe('KICAD_UNRESOLVED_EXTENDS')
    expect(unresolved.rejected[0]?.message).toContain('not available')
    const cycle = importKicadSymbolLib(
      '(kicad_symbol_lib (symbol "A" (extends "B")) (symbol "B" (extends "A")))',
      { file: 'bad.kicad_sym' },
    )
    expect(cycle.rejected.map((x) => x.code)).toEqual([
      'KICAD_EXTENDS_CYCLE',
      'KICAD_EXTENDS_CYCLE',
    ])
  })

  it('resolves extends across files of a KiCad 10 .kicad_symdir folder', () => {
    const parent = `(kicad_symbol_lib (symbol "Parent"
      (property "Reference" "U") (property "Value" "Parent") (property "Description" "Parent desc")
      (symbol "Parent_1_1"
        (rectangle (start -2 -2) (end 2 2) (stroke (width 0.254) (type default)) (fill (type none)))
        (pin input line (at -4 0 0) (length 2) (name "A") (number "1"))
      )))`
    const kid = `(kicad_symbol_lib (symbol "Kid" (extends "Parent")
      (property "Value" "Kid") (property "Description" "Kid desc")))`
    const r = importSymbolFiles(
      [
        { path: 'Device.kicad_symdir/Parent.kicad_sym', content: parent },
        { path: 'Device.kicad_symdir/Kid.kicad_sym', content: kid },
      ],
      { license: 'CC-BY-SA-4.0' },
    )
    expect(r.rejected).toEqual([])
    expect(r.symbols.map((s) => s.id)).toEqual(['kicad_parent', 'kicad_kid'])
    expect(r.symbols[1]?.descriptionEn).toBe('Kid desc')
    expect(r.symbols[1]?.ports).toHaveLength(1)
    expect(r.symbols[1]?.svgBody).toContain('<rect')
    // Importing only the child cannot see its parent and explains how to fix it.
    const alone = importSymbolFiles([{ path: 'Device.kicad_symdir/Kid.kicad_sym', content: kid }])
    expect(alone.rejected[0]?.code).toBe('KICAD_UNRESOLVED_EXTENDS')
    expect(alone.rejected[0]?.message).toContain('.kicad_symdir')
  })

  it('keeps ids unique when KiCad names differ only by punctuation and dispatches .kicad_sym', () => {
    const lib = `(kicad_symbol_lib
      (symbol "D_Bridge_+AA-" (property "Value" "D_Bridge_+AA-")
        (symbol "D_Bridge_+AA-_1_1" (rectangle (start -1 -1) (end 1 1)) (pin passive line (at -2 0 0) (length 1) (name "1") (number "1"))))
      (symbol "D_Bridge_-AA+" (property "Value" "D_Bridge_-AA+")
        (symbol "D_Bridge_-AA+_1_1" (rectangle (start -1 -1) (end 1 1)) (pin passive line (at -2 0 0) (length 1) (name "1") (number "1"))))
    )`
    const one = importSymbolFile({ path: 'x/bridge.kicad_sym', content: lib })
    expect(one.symbols).toHaveLength(2)
    expect(one.rejected).toEqual([])
    expect(one.symbols[0]?.id).toBe('kicad_d_bridge_aa')
    expect(one.symbols[1]?.id).toMatch(/^kicad_d_bridge_aa_[0-9a-f]{8}$/)
    expect(one.symbols[1]?.name).toBe('D_Bridge_-AA+')
  })

  it('imports every example KiCad library and ships a matching demo pack', () => {
    const files = ['opamp-dual.kicad_sym', 'passives.kicad_sym'].map((name) => ({
      path: `examples/symbols/kicad/${name}`,
      content: readFileSync(resolve(EXAMPLES, 'kicad', name), 'utf8'),
    }))
    const r = importSymbolFiles(files)
    expect(r.rejected).toEqual([])
    expect(r.warnings).toEqual([])
    expect(r.symbols.map((s) => s.id)).toEqual([
      'kicad_opamp_dual',
      'kicad_opamp_dual_u2',
      'kicad_opamp_dual_u3',
      'kicad_opamp_single',
      'kicad_resistor',
      'kicad_capacitor_polarized',
      'kicad_thermistor_ntc',
    ])
    for (const s of r.symbols) expect(normalizeCustomSymbol(s).valid).toBe(true)
    const raw = readFileSync(
      resolve(HERE, '../../../examples/symbol-packs/kicad-demo-pack.json'),
      'utf8',
    )
    const pack = JSON.parse(raw) as {
      format: string
      formatVersion: number
      symbols: Array<{ id: string; svgBody: string; descriptionEn?: string }>
      provenance: Array<{ format: string }>
      rejected: unknown[]
      warnings: unknown[]
    }
    expect(pack.format).toBe('elecanvs-symbol-pack')
    expect(pack.formatVersion).toBe(1)
    expect(pack.symbols.map((s) => s.id)).toEqual(r.symbols.map((s) => s.id))
    expect(pack.symbols.map((s) => s.svgBody)).toEqual(r.symbols.map((s) => s.svgBody))
    expect(pack.provenance).toHaveLength(7)
    expect(pack.provenance.every((p) => p.format === 'kicad-sym')).toBe(true)
    expect(pack.rejected).toEqual([])
    expect(pack.warnings).toEqual([])
    for (const s of pack.symbols) expect(normalizeCustomSymbol(s).valid).toBe(true)
  })
})
