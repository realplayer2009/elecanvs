import { describe, expect, it } from 'vitest'
import {
  BUILT_IN_SYMBOL_IDS,
  SYMBOL_LIBRARY,
  SYMBOL_MAP,
  createSymbolRegistry,
  getCustomSymbols,
  type SymbolDefinition,
} from './index.js'
import { createSymbolRegistry as createRegistryDirect } from './registry.js'

const makeCustom = (id: string, extra: Record<string, unknown> = {}): SymbolDefinition =>
  ({
    id,
    name: `项目符号 ${id}`,
    defaultTagPrefix: 'PX',
    category: '项目自定义',
    domain: 'power-secondary',
    standard: 'CUSTOM',
    width: 80,
    height: 60,
    accent: '#0f172a',
    svgBody: '<rect x="4" y="4" width="72" height="52" fill="#fff" stroke="#0f172a"/>',
    ports: [
      { id: 'A1', label: 'A1', side: 'top', offset: 0.5, electricalType: 'coil' },
      { id: 'A2', label: 'A2', side: 'bottom', offset: 0.5, electricalType: 'coil' },
    ],
    ...extra,
  }) as SymbolDefinition

describe('built-in symbol immutability', () => {
  it('deeply freezes SYMBOL_LIBRARY, every symbol, ports array, port objects and aliases', () => {
    expect(Object.isFrozen(SYMBOL_LIBRARY)).toBe(true)
    for (const symbol of SYMBOL_LIBRARY) {
      expect(Object.isFrozen(symbol)).toBe(true)
      expect(Object.isFrozen(symbol.ports)).toBe(true)
      for (const port of symbol.ports) expect(Object.isFrozen(port)).toBe(true)
      if (symbol.aliases) expect(Object.isFrozen(symbol.aliases)).toBe(true)
      if (symbol.keywords) expect(Object.isFrozen(symbol.keywords)).toBe(true)
    }

    const coil = SYMBOL_MAP.get('coil')
    expect(coil).toBeDefined()
    expect(Object.isFrozen(coil)).toBe(true)
    expect(Object.isFrozen(coil?.ports)).toBe(true)
    expect(Object.isFrozen(coil?.ports[0])).toBe(true)
    expect(Object.isFrozen(coil?.aliases)).toBe(true)

    expect(() => {
      ;(coil as { name: string }).name = 'mutated'
    }).toThrow()
    expect(coil?.name).not.toBe('mutated')
  })

  it('keeps BUILT_IN_SYMBOL_IDS and SYMBOL_MAP consistent with SYMBOL_LIBRARY', () => {
    expect(BUILT_IN_SYMBOL_IDS.size).toBe(SYMBOL_LIBRARY.length)
    expect(SYMBOL_MAP.size).toBe(SYMBOL_LIBRARY.length)
    for (const symbol of SYMBOL_LIBRARY) {
      expect(BUILT_IN_SYMBOL_IDS.has(symbol.id)).toBe(true)
      expect(SYMBOL_MAP.get(symbol.id)).toBe(symbol)
    }
  })
})

describe('createSymbolRegistry isolation', () => {
  it('keeps two registry instances independent and isolated from the global helpers', () => {
    const first = createSymbolRegistry()
    const second = createSymbolRegistry()

    expect(first.register(makeCustom('project_alpha')).valid).toBe(true)

    expect(first.getCustomSymbols().map((s) => s.id)).toEqual(['project_alpha'])
    expect(first.resolve('project_alpha')).toBeDefined()
    expect(second.getCustomSymbols()).toEqual([])
    expect(second.resolve('project_alpha')).toBeUndefined()
    expect(getCustomSymbols().some((s) => s.id === 'project_alpha')).toBe(false)

    expect(second.register(makeCustom('project_beta')).valid).toBe(true)
    expect(first.resolve('project_beta')).toBeUndefined()
    expect(second.resolve('project_beta')).toBeDefined()

    first.clear()
    expect(second.resolve('project_beta')).toBeDefined()
  })

  it('is usable when imported directly from registry.ts', () => {
    const registry = createRegistryDirect([makeCustom('direct_custom')])
    expect(registry.resolve('direct_custom')?.id).toBe('direct_custom')
    expect(registry.resolve('coil')?.id).toBe('coil')
  })
})

describe('register()', () => {
  it('rejects ids that conflict with built-in symbols (CUSTOM_ID_CONFLICT)', () => {
    const registry = createSymbolRegistry()
    const result = registry.register(makeCustom('coil'))
    expect(result.valid).toBe(false)
    expect(result.symbol).toBeUndefined()
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]).toMatchObject({
      code: 'CUSTOM_ID_CONFLICT',
      path: 'id',
      symbolId: 'coil',
    })
    expect(registry.resolve('coil')?.name).toBe(SYMBOL_MAP.get('coil')?.name)
    expect(registry.getCustomSymbols()).toEqual([])
  })

  it('validates through normalizeCustomSymbol and stores a defensive copy', () => {
    const registry = createSymbolRegistry()
    const input = makeCustom('project_copy')
    const result = registry.register(input)
    expect(result.valid).toBe(true)
    expect(result.symbol?.id).toBe('project_copy')

    // Mutating the returned/input objects must not affect the registry.
    if (result.symbol) {
      result.symbol.ports[0]!.label = 'MUTATED'
      ;(result.symbol as { name: string }).name = 'MUTATED'
    }
    input.ports[0]!.label = 'INPUT_MUTATED'

    const stored = registry.resolve('project_copy')
    expect(stored?.name).not.toBe('MUTATED')
    expect(stored?.ports[0]?.label).toBe('A1')
  })
})

describe('legacy custom symbol frames', () => {
  it('darkens the old light generic-component frame when normalizing stored symbols', () => {
    const registry = createSymbolRegistry()
    const result = registry.register(
      makeCustom('legacy_generic', {
        svgBody:
          '<rect x="3" y="3" width="74" height="54" rx="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.25"/><text x="40" y="32">旧模块</text>',
      }),
    )

    expect(result.valid).toBe(true)
    expect(result.symbol?.svgBody).toContain('stroke="#0f172a" stroke-width="1.5"')
    expect(result.symbol?.svgBody).not.toContain('#cbd5e1')
    expect(result.symbol?.svgBody).toContain('旧模块')
  })
})

describe('replace()', () => {
  it('removes previously registered custom symbols before applying new ones', () => {
    const registry = createSymbolRegistry([makeCustom('old_symbol')])
    expect(registry.getCustomSymbols().map((s) => s.id)).toEqual(['old_symbol'])

    const { added, issues } = registry.replace([
      makeCustom('new_symbol_a'),
      makeCustom('new_symbol_b'),
    ])
    expect(issues).toEqual([])
    expect(added.map((s) => s.id)).toEqual(['new_symbol_a', 'new_symbol_b'])
    expect(registry.getCustomSymbols().map((s) => s.id)).toEqual(['new_symbol_a', 'new_symbol_b'])
    expect(registry.resolve('old_symbol')).toBeUndefined()
  })

  it('collects issues for invalid and conflicting inputs without throwing', () => {
    const registry = createSymbolRegistry([makeCustom('initial_symbol')])
    let outcome: ReturnType<typeof registry.replace> | undefined
    expect(() => {
      outcome = registry.replace([{ id: 'bad_id' }, makeCustom('coil'), makeCustom('valid_symbol')])
    }).not.toThrow()
    expect(outcome?.issues.length).toBeGreaterThan(0)
    expect(outcome?.issues.some((issue) => issue.code === 'CUSTOM_ID_CONFLICT')).toBe(true)
    expect(outcome?.added.map((s) => s.id)).toEqual(['valid_symbol'])
    expect(registry.getCustomSymbols().map((s) => s.id)).toEqual(['valid_symbol'])
    expect(registry.resolve('initial_symbol')).toBeUndefined()
  })

  it('registers collisions between two custom symbols by keeping the last one', () => {
    const registry = createSymbolRegistry()
    const { added, issues } = registry.replace([
      makeCustom('dup_symbol', { name: 'first' }),
      makeCustom('dup_symbol', { name: 'second' }),
    ])
    expect(issues).toEqual([])
    expect(added.length).toBe(2)
    expect(registry.getCustomSymbols()).toHaveLength(1)
    expect(registry.resolve('dup_symbol')?.name).toBe('second')
  })
})

describe('unregister() and clear()', () => {
  it('unregisters a custom symbol and reports whether it existed', () => {
    const registry = createSymbolRegistry()
    registry.register(makeCustom('temp_symbol'))
    expect(registry.unregister('temp_symbol')).toBe(true)
    expect(registry.unregister('temp_symbol')).toBe(false)
    expect(registry.resolve('temp_symbol')).toBeUndefined()
  })

  it('clear() removes all custom symbols while keeping built-ins', () => {
    const registry = createSymbolRegistry([makeCustom('one'), makeCustom('two')])
    registry.clear()
    expect(registry.getCustomSymbols()).toEqual([])
    expect(registry.getAllSymbols()).toHaveLength(SYMBOL_LIBRARY.length)
    expect(registry.resolve('coil')).toBeDefined()
  })
})

describe('resolve(), getAllSymbols() and instantiateDevice()', () => {
  it('resolves built-in and custom symbols and returns defensive copies', () => {
    const registry = createSymbolRegistry()
    registry.register(makeCustom('custom_sensor'))

    const builtIn = registry.resolve('coil')
    expect(builtIn?.id).toBe('coil')
    expect(builtIn?.ports.length).toBeGreaterThan(0)

    const custom = registry.resolve('custom_sensor')
    expect(custom?.id).toBe('custom_sensor')
    expect(registry.resolve('missing_symbol')).toBeUndefined()

    // Mutating resolved copies must not leak back into the registry or built-ins.
    if (builtIn) {
      builtIn.ports[0]!.label = 'MUTATED'
      ;(builtIn as { name: string }).name = 'MUTATED'
    }
    if (custom) {
      custom.ports[0]!.label = 'MUTATED'
      custom.aliases?.push('mutated')
    }
    expect(registry.resolve('coil')?.ports[0]?.label).not.toBe('MUTATED')
    expect(registry.resolve('coil')?.name).toBe(SYMBOL_MAP.get('coil')?.name)
    expect(registry.resolve('custom_sensor')?.ports[0]?.label).toBe('A1')
  })

  it('lists built-ins followed by custom symbols', () => {
    const registry = createSymbolRegistry()
    registry.register(makeCustom('custom_one'))
    const all = registry.getAllSymbols()
    expect(all).toHaveLength(SYMBOL_LIBRARY.length + 1)
    expect(all.at(-1)?.id).toBe('custom_one')
    expect(all.slice(0, SYMBOL_LIBRARY.length).map((s) => s.id)).toEqual(
      SYMBOL_LIBRARY.map((s) => s.id),
    )

    // Mutating the returned array/copies must not affect the registry.
    all.pop()
    expect(registry.getAllSymbols()).toHaveLength(SYMBOL_LIBRARY.length + 1)
    expect(registry.getCustomSymbols()).toHaveLength(1)
  })

  it('instantiates devices for built-in and custom symbols in both locales', () => {
    const registry = createSymbolRegistry()
    registry.register(makeCustom('custom_device', { name: '自定义设备', nameEn: 'Custom Device' }))

    const coil = registry.instantiateDevice('coil', 3, 120, 240)
    expect(coil.symbolId).toBe('coil')
    expect(coil.tag).toBe('K3')
    expect(coil.x).toBe(120)
    expect(coil.y).toBe(240)
    expect(coil.name).toBe(SYMBOL_MAP.get('coil')?.name)
    expect(coil.ports).toEqual(SYMBOL_MAP.get('coil')?.ports)
    expect(coil.ports).not.toBe(SYMBOL_MAP.get('coil')?.ports)
    expect(coil.ports[0]).not.toBe(SYMBOL_MAP.get('coil')?.ports[0])

    const enDevice = registry.instantiateDevice('generic_component', 1, 0, 0, 'en')
    expect(enDevice.name).toBe('Configurable Custom Component')

    const custom = registry.instantiateDevice('custom_device', 2, 10, 20, 'en')
    expect(custom.name).toBe('Custom Device')
    expect(custom.tag).toBe('PX2')
    expect(() => registry.instantiateDevice('does_not_exist', 1, 0, 0)).toThrow(
      /Unknown symbol: does_not_exist/,
    )
  })
})
