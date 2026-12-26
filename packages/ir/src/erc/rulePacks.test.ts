import { describe, expect, it } from 'vitest'
import {
  ELECANVS_SCHEMA_VERSION,
  ERC_RULE_CATALOG,
  RULE_PACKS,
  BUILTIN_ERC_RULES,
  getRulePack,
  parseRulePack,
  rulePackToProfile,
  runErc,
  runErcWithRulePack,
  type Device,
  type DevicePort,
  type ElecanvsDocument,
  type ElectricalType,
  type RulePack,
  type Wire,
} from '../index.js'

function port(
  id: string,
  electricalType: ElectricalType = 'generic',
  optional = false,
): DevicePort {
  return { id, label: id, side: 'left', offset: 0.5, electricalType, optional }
}

function device(id: string, ports: DevicePort[], overrides: Partial<Device> = {}): Device {
  return {
    id,
    tag: id.toUpperCase(),
    symbolId: 'generic_component',
    name: id,
    category: '测试',
    width: 80,
    height: 50,
    x: 0,
    y: 0,
    ports,
    ...overrides,
  }
}

function wire(
  id: string,
  source: [string, string],
  target: [string, string],
  overrides: Partial<Wire> = {},
): Wire {
  return {
    id,
    label: `W-${id}`,
    netId: `net-${id}`,
    source: { deviceId: source[0], portId: source[1] },
    target: { deviceId: target[0], portId: target[1] },
    signalType: 'generic',
    gauge: '1mm²',
    ...overrides,
  }
}

function makeDoc(
  devices: Device[] = [],
  wires: Wire[] = [],
  overrides: Partial<ElecanvsDocument> = {},
): ElecanvsDocument {
  return {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: 'rule-pack-fixture',
    title: '规则包 fixture',
    domain: 'hybrid',
    standard: 'GB/T 4728',
    metadata: { project: 'rule-pack-test' },
    devices,
    nets: [],
    wires,
    harnesses: [],
    ...overrides,
  }
}

function onlyRule(ruleId: string): RulePack {
  return {
    id: `only-${ruleId}`,
    name: `仅 ${ruleId}`,
    description: 'fixture 隔离规则',
    rules: Object.fromEntries(
      BUILTIN_ERC_RULES.map((rule) => [rule.id, { enabled: rule.id === ruleId }]),
    ),
  }
}

function canDoc(terminators: number): ElecanvsDocument {
  const devices = [
    device('controller', [port('H', 'can_h'), port('L', 'can_l')]),
    device('drv', [port('H', 'can_h'), port('L', 'can_l')]),
  ]
  const wires = [
    wire('can-h', ['controller', 'H'], ['drv', 'H'], { signalType: 'can_bus', netId: 'can' }),
    wire('can-l', ['controller', 'L'], ['drv', 'L'], { signalType: 'can_bus', netId: 'can' }),
  ]
  for (let index = 1; index <= terminators; index++) {
    const id = `rt${index}`
    devices.push(
      device(id, [port('H', 'can_h'), port('L', 'can_l')], { symbolId: 'can_terminator' }),
    )
    wires.push(
      wire(`${id}-h`, ['controller', 'H'], [id, 'H'], { signalType: 'can_bus', netId: 'can' }),
      wire(`${id}-l`, ['controller', 'L'], [id, 'L'], { signalType: 'can_bus', netId: 'can' }),
    )
  }
  return makeDoc(devices, wires)
}

function ctDoc(options: { open?: boolean; grounded?: boolean } = {}): ElecanvsDocument {
  const devices = [
    device('ct', [port('S1', 'ct_s1'), port('S2', 'ct_s2')], { symbolId: 'current_transformer' }),
    device('meter', [port('A', 'generic'), port('B', 'generic')]),
  ]
  const wires = [wire('ct-s1', ['ct', 'S1'], ['meter', 'A'])]
  if (!options.open) wires.push(wire('ct-s2', ['ct', 'S2'], ['meter', 'B']))
  if (options.grounded) {
    devices.push(device('ground', [port('PE', 'ground')], { symbolId: 'ground_symbol' }))
    wires.push(wire('ct-ground', ['meter', 'B'], ['ground', 'PE']))
  }
  return makeDoc(devices, wires)
}

interface RuleFixture {
  ruleId: string
  codes: readonly string[]
  positive: () => ElecanvsDocument
  negative: () => ElecanvsDocument
}

// One positive and one negative document per built-in rule. Tests below also assert
// that this table covers every rule configured by every built-in pack.
const RULE_FIXTURES: readonly RuleFixture[] = [
  {
    ruleId: 'invalid-endpoint',
    codes: ['ERR_INVALID_ENDPOINT'],
    positive: () =>
      makeDoc(
        [device('a', [port('A')]), device('b', [port('B')])],
        [wire('bad', ['a', 'A'], ['b', 'MISSING'])],
      ),
    negative: () =>
      makeDoc(
        [device('a', [port('A')]), device('b', [port('B')])],
        [wire('good', ['a', 'A'], ['b', 'B'])],
      ),
  },
  {
    ruleId: 'dc-short',
    codes: ['ERR_DC_SHORT'],
    positive: () =>
      makeDoc(
        [device('pos', [port('P', 'power_pos')]), device('neg', [port('N', 'power_neg')])],
        [wire('short', ['pos', 'P'], ['neg', 'N'])],
      ),
    negative: () =>
      makeDoc(
        [device('pos', [port('P', 'power_pos')]), device('load', [port('A', 'generic')])],
        [wire('load', ['pos', 'P'], ['load', 'A'])],
      ),
  },
  {
    ruleId: 'missing-gauge',
    codes: ['WARN_MISSING_GAUGE'],
    positive: () =>
      makeDoc(
        [device('a', [port('A')]), device('b', [port('B')])],
        [wire('no-gauge', ['a', 'A'], ['b', 'B'], { gauge: undefined })],
      ),
    negative: () =>
      makeDoc(
        [device('a', [port('A')]), device('b', [port('B')])],
        [wire('with-gauge', ['a', 'A'], ['b', 'B'])],
      ),
  },
  {
    ruleId: 'unassigned-net',
    codes: ['INFO_UNASSIGNED_NET'],
    positive: () =>
      makeDoc(
        [device('a', [port('A')]), device('b', [port('B')])],
        [wire('no-net', ['a', 'A'], ['b', 'B'], { netId: undefined })],
      ),
    negative: () =>
      makeDoc(
        [device('a', [port('A')]), device('b', [port('B')])],
        [wire('with-net', ['a', 'A'], ['b', 'B'], { netId: 'N1' })],
      ),
  },
  {
    ruleId: 'duplicate-wire-label',
    codes: ['WARN_DUPLICATE_WIRE_LABEL'],
    positive: () =>
      makeDoc(
        [device('a', [port('A'), port('B')]), device('b', [port('A'), port('B')])],
        [
          wire('dup-a', ['a', 'A'], ['b', 'A'], { label: '101', netId: 'N1' }),
          wire('dup-b', ['a', 'B'], ['b', 'B'], { label: '101', netId: 'N2' }),
        ],
      ),
    negative: () =>
      makeDoc(
        [device('a', [port('A'), port('B')]), device('b', [port('A'), port('B')])],
        [
          wire('unique-a', ['a', 'A'], ['b', 'A'], { label: '101', netId: 'N1' }),
          wire('unique-b', ['a', 'B'], ['b', 'B'], { label: '102', netId: 'N2' }),
        ],
      ),
  },
  {
    ruleId: 'ct-open-circuit',
    codes: ['WARN_CT_OPEN_CIRCUIT'],
    positive: () => ctDoc({ open: true }),
    negative: () => ctDoc(),
  },
  {
    ruleId: 'dangling-pin',
    codes: ['WARN_DANGLING_PIN'],
    positive: () => makeDoc([device('a', [port('A')])]),
    negative: () => makeDoc([device('a', [port('A', 'generic', true)])]),
  },
  {
    ruleId: 'ct-ungrounded',
    codes: ['WARN_CT_UNGROUNDED'],
    positive: () => ctDoc(),
    negative: () => ctDoc({ grounded: true }),
  },
  {
    ruleId: 'can-termination',
    codes: ['WARN_CAN_NO_TERMINATION'],
    positive: () => canDoc(0),
    negative: () => canDoc(2),
  },
  {
    ruleId: 'sheet-hierarchy',
    codes: ['ERR_SHEET_CYCLE'],
    positive: () =>
      makeDoc([], [], {
        sheets: [
          { id: 'S1', name: '一', parentSheetId: 'S2' },
          { id: 'S2', name: '二', parentSheetId: 'S1' },
        ],
      }),
    negative: () =>
      makeDoc([], [], {
        sheets: [
          { id: 'S1', name: '一' },
          { id: 'S2', name: '二', parentSheetId: 'S1' },
        ],
      }),
  },
  {
    ruleId: 'cross-sheet-reference',
    codes: ['ERR_INVALID_ENDPOINT', 'WARN_REFERENCE_TARGET_SHEET'],
    positive: () =>
      makeDoc([], [], {
        sheets: [{ id: 'S1', name: '一' }],
        references: [
          {
            id: 'ref-bad',
            targetSheetId: 'MISSING',
            signal: '',
            x: 0,
            y: 0,
            width: 80,
            height: 30,
          },
        ],
      }),
    negative: () =>
      makeDoc([], [], {
        sheets: [
          { id: 'S1', name: '一' },
          { id: 'S2', name: '二' },
        ],
        references: [
          {
            id: 'ref-good',
            targetSheetId: 'S2',
            signal: '101',
            x: 0,
            y: 0,
            width: 80,
            height: 30,
          },
        ],
      }),
  },
]

describe('ERC rule packs', () => {
  it('documents every built-in rule with its default severity and emitted codes', () => {
    expect(ERC_RULE_CATALOG.map((entry) => entry.id)).toEqual(
      BUILTIN_ERC_RULES.map((rule) => rule.id),
    )
    for (const rule of BUILTIN_ERC_RULES) {
      const entry = ERC_RULE_CATALOG.find((candidate) => candidate.id === rule.id)
      expect(entry?.defaultSeverity).toBe(rule.severity)
      expect(entry?.description).toBe(rule.description)
      expect(entry?.codes.length).toBeGreaterThan(0)
    }
  })

  it('exports three complete, immutable presets', () => {
    expect(Object.keys(RULE_PACKS)).toEqual(['10kv', 'robot', 'general-cabinet'])
    for (const pack of Object.values(RULE_PACKS)) {
      expect(Object.keys(pack.rules).sort()).toEqual(BUILTIN_ERC_RULES.map((r) => r.id).sort())
      expect(Object.isFrozen(pack)).toBe(true)
      expect(Object.isFrozen(pack.rules)).toBe(true)
      expect(getRulePack(pack.id)).toBe(pack)
    }
  })

  it.each(RULE_FIXTURES)('$ruleId has a triggering and a non-triggering fixture', (fixture) => {
    const positive = runErcWithRulePack(fixture.positive(), onlyRule(fixture.ruleId))
    const negative = runErcWithRulePack(fixture.negative(), onlyRule(fixture.ruleId))
    expect(positive.length).toBeGreaterThan(0)
    expect(positive.every((issue) => fixture.codes.includes(issue.code))).toBe(true)
    expect(negative).toEqual([])
  })

  it('applies every configured severity in all three presets', () => {
    for (const pack of Object.values(RULE_PACKS)) {
      for (const fixture of RULE_FIXTURES) {
        const config = pack.rules[fixture.ruleId]
        const issues = runErcWithRulePack(fixture.positive(), pack).filter((issue) =>
          fixture.codes.includes(issue.code),
        )
        if (config.enabled === false) {
          expect(issues, `${pack.id}/${fixture.ruleId} should be disabled`).toEqual([])
        } else {
          expect(issues.length, `${pack.id}/${fixture.ruleId} should trigger`).toBeGreaterThan(0)
          expect(
            issues.every((issue) => issue.severity === config.severity),
            `${pack.id}/${fixture.ruleId} severity`,
          ).toBe(true)
        }
      }
    }
  })

  it('strengthens 10kV CT/gauge/duplicate-label checks and disables CAN', () => {
    const ctIssues = runErcWithRulePack(ctDoc({ open: true }), '10kv').filter((issue) =>
      issue.code.startsWith('WARN_CT'),
    )
    expect(ctIssues.map((issue) => issue.severity)).toEqual(['error', 'error'])
    const missingGauge = RULE_FIXTURES.find((fixture) => fixture.ruleId === 'missing-gauge')!
    expect(runErcWithRulePack(missingGauge.positive(), '10kv')[0].severity).toBe('error')
    expect(
      runErcWithRulePack(canDoc(0), '10kv').filter((i) => i.code.startsWith('WARN_CAN')),
    ).toEqual([])
  })

  it('strengthens robot CAN checks and disables CT rules', () => {
    expect(runErcWithRulePack(canDoc(0), 'robot')[0].severity).toBe('error')
    const ctIssues = runErcWithRulePack(ctDoc({ open: true }), 'robot')
    expect(ctIssues.filter((issue) => issue.code.startsWith('WARN_CT'))).toEqual([])
  })

  it('lowers general-cabinet dangling pins to info and disables CT rules', () => {
    expect(runErcWithRulePack(RULE_FIXTURES[6].positive(), 'general-cabinet')[0].severity).toBe(
      'info',
    )
    const ctIssues = runErcWithRulePack(ctDoc({ open: true }), 'general-cabinet')
    expect(ctIssues.filter((issue) => issue.code.startsWith('WARN_CT'))).toEqual([])
  })

  it('keeps default runErc behavior when a custom pack has no overrides', () => {
    const doc = makeDoc(
      [device('a', [port('A')]), device('b', [port('B')])],
      [wire('plain', ['a', 'A'], ['b', 'B'], { netId: undefined, gauge: undefined })],
    )
    const noOverrides: RulePack = {
      id: 'default-equivalent',
      name: '默认等价',
      description: '不改变内置默认策略',
      rules: {},
    }
    expect(runErcWithRulePack(doc, noOverrides)).toEqual(runErc(doc))
    expect(rulePackToProfile(noOverrides)).toEqual({
      id: 'default-equivalent',
      description: noOverrides.description,
      disabledRules: [],
      severityOverrides: {},
    })
  })

  it('rejects unknown built-in pack ids instead of silently falling back', () => {
    expect(() => getRulePack('typo-pack')).toThrow('未知规则包 "typo-pack"')
    expect(() => runErcWithRulePack(makeDoc(), 'typo-pack')).toThrow(RangeError)
  })

  it('rejects unknown rules, invalid severities and malformed custom configuration', () => {
    const base: RulePack = { id: 'custom', name: '自定义', description: '测试', rules: {} }
    expect(() => parseRulePack({ ...base, rules: { unknown: {} } })).toThrow('未知规则 "unknown"')
    expect(() => parseRulePack({ ...base, rules: { 'dc-short': { severity: 'fatal' } } })).toThrow(
      'severity 必须是 error、warning 或 info',
    )
    expect(() => parseRulePack({ ...base, rules: { 'dc-short': { enabled: 'yes' } } })).toThrow(
      'enabled 必须是布尔值',
    )
    expect(() => parseRulePack({ ...base, rules: [] })).toThrow('rules 必须是对象')
    expect(() => parseRulePack({ ...base, id: '' })).toThrow('id 必须是非空字符串')
    expect(() => parseRulePack(null)).toThrow('规则包必须是 JSON 对象')
    expect(() => parseRulePack({ ...base, rules: { 'dc-short': { typo: true } } })).toThrow(
      '配置字段 "typo" 不受支持',
    )
  })

  it('returns a normalized immutable custom pack without mutating input', () => {
    const input = {
      id: 'custom',
      name: '自定义',
      description: '测试',
      rules: { 'dc-short': { enabled: true, severity: 'warning' } },
    }
    const snapshot = structuredClone(input)
    const parsed = parseRulePack(input)
    expect(input).toEqual(snapshot)
    expect(parsed).toEqual(input)
    expect(Object.isFrozen(parsed.rules['dc-short'])).toBe(true)
    expect(rulePackToProfile(parsed).severityOverrides).toEqual({ 'dc-short': 'warning' })
  })
})
