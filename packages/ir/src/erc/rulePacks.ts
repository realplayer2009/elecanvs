import type { ElecanvsDocument, ErcIssue, ErcSeverity } from '../types.js'
import { runErcWithProfile } from './registry.js'
import { BUILTIN_ERC_RULES, type ErcProfile } from './rules.js'

/** One rule's project-specific policy. Omitted fields inherit the built-in defaults. */
export interface RulePackRuleConfig {
  enabled?: boolean
  severity?: ErcSeverity
}

/** A serializable, deterministic ERC policy. Rule ids are stable ErcRule.id values. */
export interface RulePack {
  id: string
  name: string
  description: string
  rules: Readonly<Record<string, RulePackRuleConfig>>
}

export type RulePackInput = string | RulePack

export interface ErcRuleDocumentation {
  id: string
  codes: readonly ErcIssue['code'][]
  defaultSeverity: ErcSeverity
  description: string
}

const BUILTIN_RULE_IDS = new Set(BUILTIN_ERC_RULES.map((rule) => rule.id))
const SEVERITIES = new Set<ErcSeverity>(['error', 'warning', 'info'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Documentation catalog shared by tests, tooling and docs/RULE_PACKS.md. */
export const ERC_RULE_CATALOG: readonly ErcRuleDocumentation[] = Object.freeze([
  {
    id: 'invalid-endpoint',
    codes: ['ERR_INVALID_ENDPOINT'],
    defaultSeverity: 'error',
    description: '检查导线是否指向不存在的设备、母线或引脚',
  },
  {
    id: 'dc-short',
    codes: ['ERR_DC_SHORT'],
    defaultSeverity: 'error',
    description: '检测电源正负极直连短路风险',
  },
  {
    id: 'missing-gauge',
    codes: ['WARN_MISSING_GAUGE'],
    defaultSeverity: 'warning',
    description: '检查导线是否缺少线径/截面积规格',
  },
  {
    id: 'unassigned-net',
    codes: ['INFO_UNASSIGNED_NET'],
    defaultSeverity: 'info',
    description: '提示未绑定逻辑网络（netId）的导线',
  },
  {
    id: 'duplicate-wire-label',
    codes: ['WARN_DUPLICATE_WIRE_LABEL'],
    defaultSeverity: 'warning',
    description: '检查跨不同网络重复使用的线号',
  },
  {
    id: 'ct-open-circuit',
    codes: ['WARN_CT_OPEN_CIRCUIT'],
    defaultSeverity: 'warning',
    description: '检查 10kV CT 二次侧开路风险',
  },
  {
    id: 'dangling-pin',
    codes: ['WARN_DANGLING_PIN'],
    defaultSeverity: 'warning',
    description: '检查设备及母线上非可选的悬空引脚',
  },
  {
    id: 'ct-ungrounded',
    codes: ['WARN_CT_UNGROUNDED'],
    defaultSeverity: 'warning',
    description: '检查 CT 二次侧 S2 是否具备一点接地路径',
  },
  {
    id: 'can-termination',
    codes: [
      'WARN_CAN_NO_TERMINATION',
      'INFO_CAN_SINGLE_TERMINATION',
      'WARN_CAN_EXCESS_TERMINATION',
    ],
    defaultSeverity: 'warning',
    description: '基于 Netlist 检查 CAN 总线终端电阻拓扑（0 / 1 / 2 / >2）',
  },
  {
    id: 'sheet-hierarchy',
    codes: ['ERR_SHEET_CYCLE', 'ERR_BROKEN_CHILD_SHEET', 'WARN_UNBOUND_SHEET_PORT'],
    defaultSeverity: 'error',
    description: '检查多层级图纸循环、失效子图链接与跨层接口端口绑定',
  },
  {
    id: 'cross-sheet-reference',
    codes: ['ERR_INVALID_ENDPOINT', 'WARN_REFERENCE_TARGET_SHEET'],
    defaultSeverity: 'warning',
    description: '检查多页图纸跨图引用完整性',
  },
])

/** Validate an untrusted JSON rule pack without mutating it. */
export function validateRulePack(input: unknown): asserts input is RulePack {
  if (!isRecord(input)) {
    throw new TypeError('规则包必须是 JSON 对象')
  }
  for (const field of ['id', 'name', 'description'] as const) {
    if (typeof input[field] !== 'string' || !input[field].trim()) {
      throw new TypeError(`规则包 ${field} 必须是非空字符串`)
    }
  }
  if (!isRecord(input.rules)) {
    throw new TypeError(`规则包 "${input.id}" 的 rules 必须是对象`)
  }
  for (const [ruleId, rawConfig] of Object.entries(input.rules)) {
    if (!BUILTIN_RULE_IDS.has(ruleId)) {
      throw new TypeError(`规则包 "${input.id}" 引用了未知规则 "${ruleId}"`)
    }
    if (!isRecord(rawConfig)) {
      throw new TypeError(`规则 "${ruleId}" 的配置必须是对象`)
    }
    for (const key of Object.keys(rawConfig)) {
      if (key !== 'enabled' && key !== 'severity') {
        throw new TypeError(`规则 "${ruleId}" 的配置字段 "${key}" 不受支持`)
      }
    }
    if (rawConfig.enabled !== undefined && typeof rawConfig.enabled !== 'boolean') {
      throw new TypeError(`规则 "${ruleId}" 的 enabled 必须是布尔值`)
    }
    if (
      rawConfig.severity !== undefined &&
      (typeof rawConfig.severity !== 'string' || !SEVERITIES.has(rawConfig.severity as ErcSeverity))
    ) {
      throw new TypeError(`规则 "${ruleId}" 的 severity 必须是 error、warning 或 info`)
    }
  }
}

function freezeRulePack(pack: RulePack): RulePack {
  const rules = Object.freeze(
    Object.fromEntries(
      Object.entries(pack.rules).map(([ruleId, config]) => [ruleId, Object.freeze({ ...config })]),
    ),
  )
  return Object.freeze({ ...pack, rules })
}

/** Parse an untrusted JSON rule pack and return an immutable, normalized copy. */
export function parseRulePack(input: unknown): RulePack {
  validateRulePack(input)
  return freezeRulePack(input)
}

function defineRulePack(pack: RulePack): RulePack {
  return parseRulePack(pack)
}

export const RULE_PACKS: Readonly<Record<'10kv' | 'robot' | 'general-cabinet', RulePack>> =
  Object.freeze({
    '10kv': defineRulePack({
      id: '10kv',
      name: '10 kV 二次回路',
      description:
        '适用于开关柜保护、测量与控制二次回路；强化 CT 安全与线号唯一性，关闭 CAN 规则。',
      rules: {
        'invalid-endpoint': { severity: 'error' },
        'dc-short': { severity: 'error' },
        'missing-gauge': { severity: 'error' },
        'unassigned-net': { severity: 'info' },
        'duplicate-wire-label': { severity: 'error' },
        'ct-open-circuit': { severity: 'error' },
        'dangling-pin': { severity: 'warning' },
        'ct-ungrounded': { severity: 'error' },
        'can-termination': { enabled: false },
        'sheet-hierarchy': { severity: 'error' },
        'cross-sheet-reference': { severity: 'warning' },
      },
    }),
    robot: defineRulePack({
      id: 'robot',
      name: '机器人线束',
      description: '适用于机器人控制柜与线束；强化 CAN 终端拓扑检查，关闭不相关的 CT 二次规则。',
      rules: {
        'invalid-endpoint': { severity: 'error' },
        'dc-short': { severity: 'error' },
        'missing-gauge': { severity: 'warning' },
        'unassigned-net': { severity: 'info' },
        'duplicate-wire-label': { severity: 'warning' },
        'ct-open-circuit': { enabled: false },
        'dangling-pin': { severity: 'warning' },
        'ct-ungrounded': { enabled: false },
        'can-termination': { severity: 'error' },
        'sheet-hierarchy': { severity: 'error' },
        'cross-sheet-reference': { severity: 'warning' },
      },
    }),
    'general-cabinet': defineRulePack({
      id: 'general-cabinet',
      name: '通用控制柜',
      description:
        '适用于通用配电与控制柜；保留常规接线检查，将备用引脚悬空降为提示，关闭 CT 专用规则。',
      rules: {
        'invalid-endpoint': { severity: 'error' },
        'dc-short': { severity: 'error' },
        'missing-gauge': { severity: 'warning' },
        'unassigned-net': { severity: 'info' },
        'duplicate-wire-label': { severity: 'warning' },
        'ct-open-circuit': { enabled: false },
        'dangling-pin': { severity: 'info' },
        'ct-ungrounded': { enabled: false },
        'can-termination': { severity: 'warning' },
        'sheet-hierarchy': { severity: 'error' },
        'cross-sheet-reference': { severity: 'warning' },
      },
    }),
  })

/** Look up a built-in pack. Unknown ids fail loudly instead of silently falling back. */
export function getRulePack(id: string): RulePack {
  if (!Object.hasOwn(RULE_PACKS, id)) {
    throw new RangeError(`未知规则包 "${id}"；可用值：${Object.keys(RULE_PACKS).join(', ')}`)
  }
  return RULE_PACKS[id as keyof typeof RULE_PACKS]
}

function resolveRulePack(packOrId: RulePackInput): RulePack {
  return typeof packOrId === 'string' ? getRulePack(packOrId) : parseRulePack(packOrId)
}

/** Convert a validated rule pack to the existing ErcProfile execution contract. */
export function rulePackToProfile(packOrId: RulePackInput): ErcProfile {
  const pack = resolveRulePack(packOrId)
  const disabledRules: string[] = []
  const severityOverrides: Record<string, ErcSeverity> = {}
  for (const [ruleId, config] of Object.entries(pack.rules)) {
    if (config.enabled === false) disabledRules.push(ruleId)
    if (config.severity !== undefined) severityOverrides[ruleId] = config.severity
  }
  return {
    id: pack.id,
    description: pack.description,
    disabledRules,
    severityOverrides,
  }
}

/**
 * Run deterministic ERC under a built-in or custom rule pack.
 * Rule ids (not issue-code prefixes) select rules, so a rule may emit multiple codes.
 */
export function runErcWithRulePack(doc: ElecanvsDocument, packOrId: RulePackInput): ErcIssue[] {
  return runErcWithProfile(doc, rulePackToProfile(packOrId))
}
