import { describe, expect, it } from 'vitest'
import { EXTENSION_SYMBOL_IDS, EXTENSION_SYMBOL_PACKS } from './extensionPacks.js'
import {
  SYMBOL_LIBRARY,
  buildDeviceSvgDataUrl,
  normalizeCustomSymbol,
  validateSymbolDefinition,
  validateSymbolLibrary,
  type SymbolDefinition,
} from './index.js'

const ALL_SYMBOLS = EXTENSION_SYMBOL_PACKS.flatMap((pack) => pack.symbols)
const ALLOWED_CATEGORIES = new Set([
  '电源与配电',
  '开关与保护',
  '主令电器',
  '信号与报警',
  '动力设备',
  '传感与测量',
  '电力一次设备',
  '测量与保护',
  '电子元件',
  '机器人系统',
  '端子与接地',
  '柜内通用图元',
  '端子接线图',
])
const ALLOWED_ELECTRICAL_TYPES = new Set([
  'power_pos',
  'power_neg',
  'ac_phase',
  'ac_neutral',
  'ct_s1',
  'ct_s2',
  'vt_sec',
  'coil',
  'contact_no',
  'contact_nc',
  'signal_io',
  'can_h',
  'can_l',
  'ethercat',
  'rs485',
  'shield',
  'ground',
  'terminal',
  'generic',
])
const MODULE_IDS = new Set([
  'rcd_breaker',
  'ovp_protector',
  'ups',
  'plc_cpu',
  'plc_di',
  'plc_do',
  'plc_ai',
  'plc_ao',
  'plc_comm',
  'hmi_touchscreen',
  'industrial_switch',
  'braking_unit',
  'vision_camera',
  'io_link_master',
  'motor_protector',
  'phase_sequence_relay',
])

function eachTag(svgBody: string, tagName: string, visit: (attributes: string) => void): void {
  const pattern = new RegExp(`<${tagName}\\b([^>]*?)\\/?>`, 'g')
  for (const match of svgBody.matchAll(pattern)) visit(match[1] ?? '')
}

function attribute(attributes: string, name: string): string | undefined {
  return attributes.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`))?.[1]
}

function numberAttribute(attributes: string, name: string): number {
  const raw = attribute(attributes, name)
  expect(raw, `missing numeric attribute ${name}`).toBeDefined()
  return Number(raw)
}

function pointKey(x: number, y: number): string {
  return `${x.toFixed(4)},${y.toFixed(4)}`
}

function lineEndpoints(svgBody: string): Set<string> {
  const endpoints = new Set<string>()
  eachTag(svgBody, 'line', (attributes) => {
    endpoints.add(pointKey(numberAttribute(attributes, 'x1'), numberAttribute(attributes, 'y1')))
    endpoints.add(pointKey(numberAttribute(attributes, 'x2'), numberAttribute(attributes, 'y2')))
  })
  return endpoints
}

/** Minimal strict XML check for the generated SVG subset (no DOM dependency). */
function expectWellFormedSvgFragment(svgBody: string): void {
  const tagPattern = /<\s*(\/?)\s*([A-Za-z][\w:-]*)([^>]*?)(\/?)\s*>/g
  const stack: string[] = []
  let cursor = 0
  let match: RegExpExecArray | null

  while ((match = tagPattern.exec(svgBody)) !== null) {
    expect(svgBody.slice(cursor, match.index), 'stray markup before tag').not.toContain('<')
    const closing = match[1] === '/'
    const tagName = match[2]!
    const rawAttributes = match[3] ?? ''
    const selfClosing = match[4] === '/'

    if (closing) {
      expect(selfClosing, `closing tag ${tagName} must not self-close`).toBe(false)
      expect(stack.pop(), `closing tag ${tagName}`).toBe(tagName)
    } else {
      const attrPattern = /([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g
      let attrCursor = 0
      let attrMatch: RegExpExecArray | null
      while ((attrMatch = attrPattern.exec(rawAttributes)) !== null) {
        expect(
          rawAttributes.slice(attrCursor, attrMatch.index).trim(),
          `${tagName} attributes`,
        ).toBe('')
        attrCursor = attrPattern.lastIndex
      }
      expect(rawAttributes.slice(attrCursor).trim(), `${tagName} attributes must be quoted`).toBe(
        '',
      )
      if (!selfClosing) stack.push(tagName)
    }
    cursor = tagPattern.lastIndex
  }

  expect(svgBody.slice(cursor), 'stray markup after final tag').not.toContain('<')
  expect(stack, 'unclosed SVG tags').toEqual([])
}

function expectCoordinatesWithinViewBox(symbol: SymbolDefinition): void {
  const epsilon = 0.001
  const expectCoordinate = (value: number, axis: 'x' | 'y') => {
    const maximum = axis === 'x' ? symbol.width : symbol.height
    expect(value, `${symbol.id} ${axis} coordinate`).toBeGreaterThanOrEqual(-epsilon)
    expect(value, `${symbol.id} ${axis} coordinate`).toBeLessThanOrEqual(maximum + epsilon)
  }

  eachTag(symbol.svgBody, 'line', (attributes) => {
    expectCoordinate(numberAttribute(attributes, 'x1'), 'x')
    expectCoordinate(numberAttribute(attributes, 'y1'), 'y')
    expectCoordinate(numberAttribute(attributes, 'x2'), 'x')
    expectCoordinate(numberAttribute(attributes, 'y2'), 'y')
  })
  eachTag(symbol.svgBody, 'rect', (attributes) => {
    const x = numberAttribute(attributes, 'x')
    const y = numberAttribute(attributes, 'y')
    const width = numberAttribute(attributes, 'width')
    const height = numberAttribute(attributes, 'height')
    expectCoordinate(x, 'x')
    expectCoordinate(y, 'y')
    expectCoordinate(x + width, 'x')
    expectCoordinate(y + height, 'y')
  })
  eachTag(symbol.svgBody, 'circle', (attributes) => {
    const cx = numberAttribute(attributes, 'cx')
    const cy = numberAttribute(attributes, 'cy')
    const radius = numberAttribute(attributes, 'r')
    expectCoordinate(cx - radius, 'x')
    expectCoordinate(cx + radius, 'x')
    expectCoordinate(cy - radius, 'y')
    expectCoordinate(cy + radius, 'y')
  })
  eachTag(symbol.svgBody, 'text', (attributes) => {
    expectCoordinate(numberAttribute(attributes, 'x'), 'x')
    expectCoordinate(numberAttribute(attributes, 'y'), 'y')
  })
  eachTag(symbol.svgBody, 'polyline', (attributes) => {
    const points = (attribute(attributes, 'points') ?? '')
      .match(/[-+]?(?:\d+\.?\d*|\.\d+)/g)
      ?.map(Number)
    expect(points, `${symbol.id} polyline points`).toBeDefined()
    expect(points!.length % 2, `${symbol.id} polyline points`).toBe(0)
    for (let index = 0; index < points!.length; index += 2) {
      expectCoordinate(points![index]!, 'x')
      expectCoordinate(points![index + 1]!, 'y')
    }
  })
  eachTag(symbol.svgBody, 'path', (attributes) => {
    const values = (attribute(attributes, 'd') ?? '')
      .match(/[-+]?(?:\d+\.?\d*|\.\d+)/g)
      ?.map(Number)
    expect(values, `${symbol.id} path data`).toBeDefined()
    for (const value of values!) {
      expect(value, `${symbol.id} path coordinate`).toBeGreaterThanOrEqual(-epsilon)
      expect(value, `${symbol.id} path coordinate`).toBeLessThanOrEqual(
        Math.max(symbol.width, symbol.height) + epsilon,
      )
    }
  })
}

function expectPortsTouchBoundary(symbol: SymbolDefinition): void {
  const endpoints = lineEndpoints(symbol.svgBody)
  for (const entry of symbol.ports) {
    const x =
      entry.side === 'left'
        ? 0
        : entry.side === 'right'
          ? symbol.width
          : entry.offset * symbol.width
    const y =
      entry.side === 'top'
        ? 0
        : entry.side === 'bottom'
          ? symbol.height
          : entry.offset * symbol.height
    expect(
      endpoints.has(pointKey(x, y)),
      `${symbol.id}/${entry.id} has no lead ending at the node boundary`,
    ).toBe(true)
  }
}

describe('one-click extension symbol packs', () => {
  it('provides two distinct packs with at least 45 unique symbols', () => {
    expect(EXTENSION_SYMBOL_PACKS.length).toBeGreaterThanOrEqual(2)
    expect(ALL_SYMBOLS.length).toBeGreaterThanOrEqual(45)
    expect(EXTENSION_SYMBOL_PACKS.map((pack) => pack.id)).toEqual([
      'general-electrical',
      'industrial-control',
    ])
    expect(EXTENSION_SYMBOL_PACKS.map((pack) => pack.symbols.length)).toEqual([28, 22])

    const packIds = EXTENSION_SYMBOL_PACKS.map((pack) => pack.id)
    expect(new Set(packIds).size).toBe(packIds.length)
    for (const pack of EXTENSION_SYMBOL_PACKS) {
      expect(pack.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/)
      expect(pack.version).toMatch(/^\d+\.\d+\.\d+$/)
      expect(pack.nameZh).toMatch(/[\u4e00-\u9fff]/)
      expect(pack.nameEn).toMatch(/^[\x20-\x7E]+$/)
      expect(pack.descriptionZh).toMatch(/[\u4e00-\u9fff]/)
      expect(pack.descriptionEn.length).toBeGreaterThan(10)
    }
  })

  it('keeps every pack and symbol id globally unique and separate from built-ins', () => {
    const builtInIds = new Set(SYMBOL_LIBRARY.map((symbol) => symbol.id))
    const symbolIds = ALL_SYMBOLS.map((symbol) => symbol.id)
    expect(new Set(symbolIds).size).toBe(symbolIds.length)
    expect(EXTENSION_SYMBOL_IDS.size).toBe(symbolIds.length)

    for (const symbol of ALL_SYMBOLS) {
      expect(symbol.id).toMatch(/^[a-z][a-z0-9_]{1,63}$/)
      expect(builtInIds.has(symbol.id), `${symbol.id} collides with a built-in symbol`).toBe(false)
      expect(EXTENSION_SYMBOL_IDS.has(symbol.id)).toBe(true)
    }
  })

  it('passes both structural validation and the editor custom-symbol installation path', () => {
    expect(validateSymbolLibrary(ALL_SYMBOLS)).toEqual({ valid: true, issues: [] })
    for (const symbol of ALL_SYMBOLS) {
      expect(validateSymbolDefinition(symbol), symbol.id).toEqual({ valid: true, issues: [] })
      const normalized = normalizeCustomSymbol(symbol)
      expect(normalized, symbol.id).toEqual({
        valid: true,
        issues: [],
        symbol: expect.any(Object),
      })
      expect(normalized.symbol?.id).toBe(symbol.id)
      expect(normalized.symbol?.nameEn).toBe(symbol.nameEn)
      expect(normalized.symbol?.descriptionZh).toBe(symbol.descriptionZh)
      expect(normalized.symbol?.ports).toEqual(symbol.ports)
    }
  })

  it('documents every symbol bilingually and uses the agreed taxonomy', () => {
    for (const symbol of ALL_SYMBOLS) {
      expect(symbol.name, symbol.id).toMatch(/[\u4e00-\u9fff]/)
      expect(symbol.nameEn, symbol.id).toMatch(/^[\x20-\x7E]+$/)
      expect(symbol.descriptionZh, symbol.id).toMatch(/[\u4e00-\u9fff]/)
      expect(symbol.descriptionEn, symbol.id).toMatch(/^[\x20-\x7E]+$/)
      expect(symbol.defaultTagPrefix, symbol.id).not.toBe('')
      expect(symbol.defaultSpec, symbol.id).toBeTruthy()
      expect(symbol.aliases?.length, symbol.id).toBeGreaterThanOrEqual(2)
      expect(symbol.keywords?.length, symbol.id).toBeGreaterThanOrEqual(2)
      expect(ALLOWED_CATEGORIES.has(symbol.category), symbol.id).toBe(true)
      expect(['power-secondary', 'robotics-harness', 'hybrid']).toContain(symbol.domain)
      expect(['GB/T 4728', 'IEC 60617']).toContain(symbol.standard)
    }
  })

  it('keeps geometry compact and ports unique, well spaced and on the boundary', () => {
    for (const symbol of ALL_SYMBOLS) {
      expect(symbol.width, symbol.id).toBeGreaterThanOrEqual(32)
      expect(symbol.width, symbol.id).toBeLessThanOrEqual(110)
      expect(symbol.height, symbol.id).toBeGreaterThanOrEqual(32)
      expect(symbol.height, symbol.id).toBeLessThanOrEqual(80)
      expect(symbol.ports.length, symbol.id).toBeGreaterThanOrEqual(2)
      expect(symbol.ports.length, symbol.id).toBeLessThanOrEqual(8)
      expect(new Set(symbol.ports.map((entry) => entry.id)).size, symbol.id).toBe(
        symbol.ports.length,
      )

      for (const side of ['top', 'bottom', 'left', 'right'] as const) {
        const offsets = symbol.ports
          .filter((entry) => entry.side === side)
          .map((entry) => entry.offset)
          .sort((a, b) => a - b)
        expect(new Set(offsets).size, `${symbol.id} ${side}`).toBe(offsets.length)
        for (let index = 1; index < offsets.length; index++) {
          expect(
            offsets[index]! - offsets[index - 1]!,
            `${symbol.id} ${side} port spacing`,
          ).toBeGreaterThanOrEqual(0.2 - 1e-9)
        }
      }

      for (const entry of symbol.ports) {
        expect(entry.label, `${symbol.id}/${entry.id}`).not.toBe('')
        expect(entry.offset, `${symbol.id}/${entry.id}`).toBeGreaterThanOrEqual(0)
        expect(entry.offset, `${symbol.id}/${entry.id}`).toBeLessThanOrEqual(1)
        expect(ALLOWED_ELECTRICAL_TYPES.has(entry.electricalType), `${symbol.id}/${entry.id}`).toBe(
          true,
        )
      }
      expectPortsTouchBoundary(symbol)
    }
  })

  it('uses safe, well-formed inline SVG without decorative full-size rounded frames', () => {
    for (const symbol of ALL_SYMBOLS) {
      expect(symbol.svgBody.length, symbol.id).toBeLessThanOrEqual(24_000)
      expect(symbol.svgBody, symbol.id).not.toMatch(/<\s*(?:svg|html|body|!doctype)\b/i)
      expect(symbol.svgBody, symbol.id).not.toMatch(
        /<\s*(?:script|style|foreignObject|iframe|object|embed|image|audio|video)\b/i,
      )
      expect(symbol.svgBody, symbol.id).not.toMatch(/\son[a-z]+\s*=/i)
      expect(symbol.svgBody, symbol.id).not.toMatch(/\bstyle\s*=/i)
      expect(symbol.svgBody, symbol.id).not.toMatch(/(?:xlink:)?href\s*=/i)
      expect(symbol.svgBody, symbol.id).not.toMatch(/javascript\s*:/i)
      expectWellFormedSvgFragment(symbol.svgBody)
      expectCoordinatesWithinViewBox(symbol)

      eachTag(symbol.svgBody, 'rect', (attributes) => {
        const rx = Number(attribute(attributes, 'rx') ?? 0)
        const width = numberAttribute(attributes, 'width')
        const height = numberAttribute(attributes, 'height')
        if (rx >= 4) {
          expect(
            width < symbol.width * 0.85 || height < symbol.height * 0.85,
            `${symbol.id} has a decorative rounded background rectangle`,
          ).toBe(true)
        }
      })
    }
  })

  it('renders every extension symbol as an SVG data URL', () => {
    for (const symbol of ALL_SYMBOLS) {
      const dataUrl = buildDeviceSvgDataUrl(symbol, 'TEST1')
      expect(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,'), symbol.id).toBe(true)
      const svg = decodeURIComponent(dataUrl.slice('data:image/svg+xml;charset=utf-8,'.length))
      expect(svg).toContain(`viewBox="0 0 ${symbol.width} ${symbol.height}"`)
      expect(svg).toContain(symbol.svgBody)
      expect(svg).toContain('</svg>')
    }
  })

  it('keeps module bodies compact and reserves rectangular bodies for actual devices', () => {
    for (const symbol of ALL_SYMBOLS) {
      const rectangles: Array<{ width: number; height: number; rx: number }> = []
      eachTag(symbol.svgBody, 'rect', (attributes) => {
        rectangles.push({
          width: numberAttribute(attributes, 'width'),
          height: numberAttribute(attributes, 'height'),
          rx: Number(attribute(attributes, 'rx') ?? 0),
        })
      })
      if (MODULE_IDS.has(symbol.id)) {
        expect(rectangles.length, symbol.id).toBeGreaterThan(0)
        for (const rectangle of rectangles) {
          expect(rectangle.width, symbol.id).toBeLessThanOrEqual(80)
          expect(rectangle.height, symbol.id).toBeLessThanOrEqual(64)
          expect(rectangle.rx, symbol.id).toBeLessThanOrEqual(2)
        }
      }
    }
  })
})
