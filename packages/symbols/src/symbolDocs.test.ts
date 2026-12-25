import { describe, expect, it } from 'vitest'
import {
  BUILT_IN_SYMBOL_IDS,
  SYMBOL_CATEGORY_LABELS,
  SYMBOL_DOCS,
  SYMBOL_LIBRARY,
  getCategoryLabel,
  getSymbol,
  normalizeCustomSymbol,
} from './index.js'

const CUSTOM = {
  id: 'custom_contactor',
  name: '自定义接触器',
  nameEn: 'Custom Contactor',
  defaultTagPrefix: 'KM',
  category: '自定义符号',
  domain: 'power-secondary',
  width: 96,
  height: 72,
  accent: '#0f172a',
  svgBody:
    '<rect x="4" y="4" width="88" height="64" rx="6" fill="#fff" stroke="#0f172a" stroke-width="2"/><line x1="12" y1="36" x2="84" y2="36" stroke="#0f172a" stroke-width="2"/>',
  ports: [
    { id: 'A1', label: 'A1', side: 'top', offset: 0.3, electricalType: 'coil' },
    { id: 'A2', label: 'A2', side: 'bottom', offset: 0.3, electricalType: 'coil' },
  ],
  descriptionZh: '示例自定义接触器。',
  descriptionEn: 'Sample custom contactor.',
  aliases: ['custom contactor'],
}

describe('bilingual symbol documentation', () => {
  it('documents every built-in symbol in Chinese and English', () => {
    const missing = SYMBOL_LIBRARY.filter((s) => !SYMBOL_DOCS[s.id]).map((s) => s.id)
    expect(missing).toEqual([])
    for (const symbol of SYMBOL_LIBRARY) {
      expect(symbol.nameEn, `${symbol.id} nameEn`).toBeTruthy()
      expect(symbol.descriptionZh, `${symbol.id} descriptionZh`).toBeTruthy()
      expect(symbol.descriptionEn, `${symbol.id} descriptionEn`).toBeTruthy()
      expect(symbol.aliases?.length, `${symbol.id} aliases`).toBeGreaterThan(0)
      // English name must be Latin script so the English UI is actually English.
      expect(/^[\x20-\x7E]+$/.test(symbol.nameEn ?? ''), `${symbol.id} nameEn ASCII`).toBe(true)
      // Chinese description should contain at least one CJK character.
      expect(/[\u4e00-\u9fff]/.test(symbol.descriptionZh ?? ''), `${symbol.id} zh`).toBe(true)
    }
    // No orphan docs for symbols that no longer exist.
    expect(Object.keys(SYMBOL_DOCS).sort()).toEqual(SYMBOL_LIBRARY.map((s) => s.id).sort())
  })

  it('has unique English names and category translations', () => {
    const names = SYMBOL_LIBRARY.map((s) => s.nameEn)
    expect(new Set(names).size).toBe(names.length)
    const categories = [...new Set(SYMBOL_LIBRARY.map((s) => s.category))]
    for (const category of categories) {
      expect(SYMBOL_CATEGORY_LABELS[category]?.en, category).toBeTruthy()
      expect(SYMBOL_CATEGORY_LABELS[category]?.zh, category).toBeTruthy()
    }
    expect(getCategoryLabel('电源与配电', 'en')).toBe('Power & Distribution')
    expect(getCategoryLabel('10kV 电源与母线', 'en')).toBe('Power & Distribution')
    expect(getCategoryLabel('机器人执行器', 'zh')).toBe('机器人系统')
    expect(getCategoryLabel('未登记分类', 'en')).toBe('未登记分类')
  })

  it('keeps a built-in id registry', () => {
    expect(BUILT_IN_SYMBOL_IDS.size).toBe(SYMBOL_LIBRARY.length)
    expect(BUILT_IN_SYMBOL_IDS.has('coil')).toBe(true)
    expect(BUILT_IN_SYMBOL_IDS.has('custom_contactor')).toBe(false)
  })
})

describe('normalizeCustomSymbol', () => {
  it('accepts a valid custom symbol and fills defaults', () => {
    const result = normalizeCustomSymbol(CUSTOM)
    expect(result.valid).toBe(true)
    expect(result.issues).toEqual([])
    expect(result.symbol?.id).toBe('custom_contactor')
    expect(result.symbol?.standard).toBe('CUSTOM')
    expect(result.symbol?.ports).toHaveLength(2)
    expect(result.symbol?.nameEn).toBe('Custom Contactor')
  })

  it('rejects a non-object or bad id', () => {
    expect(normalizeCustomSymbol(null).valid).toBe(false)
    expect(normalizeCustomSymbol([]).valid).toBe(false)
    const bad = normalizeCustomSymbol({ ...CUSTOM, id: 'Bad-ID!' })
    expect(bad.valid).toBe(false)
    expect(bad.issues.map((i) => i.code)).toContain('INVALID_ID')
  })

  it('rejects unsafe or malformed SVG fragments', () => {
    const codes = (svgBody: string) =>
      normalizeCustomSymbol({ ...CUSTOM, svgBody }).issues.map((i) => i.code)
    expect(codes('<script>alert(1)</script>')).toContain('UNSAFE_SVG_SCRIPT')
    expect(codes('<rect width="10" height="10" onclick="alert(1)"/>')).toContain('UNSAFE_SVG_EVENT')
    expect(codes('<a href="javascript:alert(1)"><rect width="4" height="4"/></a>')).toContain(
      'UNSAFE_SVG_URI',
    )
    expect(codes('<image href="https://example.com/x.png"/>')).toContain('UNSAFE_SVG_ELEMENT')
    expect(codes('<foreignObject><div>hi</div></foreignObject>')).toContain('UNSAFE_SVG_ELEMENT')
    expect(codes('<svg><rect width="4" height="4"/></svg>')).toContain('SVG_WRAPPER_NOT_ALLOWED')
    expect(codes('')).toContain('EMPTY_SVG_BODY')
    expect(codes('<rect width="4" height="4"/>'.repeat(2000))).toContain('SVG_TOO_LARGE')
  })

  it('requires at least one valid port and bounded dimensions', () => {
    const noPorts = normalizeCustomSymbol({ ...CUSTOM, ports: [] })
    expect(noPorts.valid).toBe(false)
    expect(noPorts.issues.map((i) => i.code)).toContain('NO_PORTS')
    const badPort = normalizeCustomSymbol({
      ...CUSTOM,
      ports: [{ id: 'A1', label: 'A1', side: 'diagonal', offset: 2, electricalType: 'coil' }],
    })
    expect(badPort.valid).toBe(false)
    expect(badPort.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['INVALID_PORT_SIDE', 'INVALID_PORT_OFFSET']),
    )
    const badSize = normalizeCustomSymbol({ ...CUSTOM, width: 4, height: 99999, accent: 'red' })
    expect(badSize.valid).toBe(false)
    expect(badSize.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['INVALID_WIDTH', 'INVALID_HEIGHT', 'INVALID_ACCENT']),
    )
  })

  it('does not mutate the built-in library', () => {
    const before = getSymbol('coil')?.ports.length
    normalizeCustomSymbol(CUSTOM)
    expect(getSymbol('coil')?.ports.length).toBe(before)
  })
})
