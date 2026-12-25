import type { ElecanvsDocument, ErcIssue } from '../types.js'
import { buildNetlist } from '../netlist.js'
import { buildPortConnectionMap } from '../query.js'
import { buildConnectivityGraph } from '../connectivity.js'
import { BUILTIN_ERC_RULES, type ErcContext, type ErcProfile, type ErcRule } from './rules.js'

export const DEFAULT_ERC_PROFILES: Record<string, ErcProfile> = {
  default: {
    id: 'default',
    description: '默认全规则 ERC 检查（10kV 二次 + 机器人线束 + 柜内接线）',
  },
  'power-secondary': {
    id: 'power-secondary',
    description: '电力二次回路专用配置（保留 CT/直流校验，关闭 CAN 终端规则）',
    disabledRules: ['can-termination'],
  },
  'robotics-harness': {
    id: 'robotics-harness',
    description: '机器人线束专用配置（启用 CAN 拓扑校验，关闭 CT 二次规则）',
    disabledRules: ['ct-open-circuit', 'ct-ungrounded'],
  },
}

/**
 * Run ERC with a named profile (or custom profile object) and optional extra rules.
 */
export function runErcWithProfile(
  doc: ElecanvsDocument,
  profileOrId?: string | ErcProfile,
  extraRules: ErcRule[] = [],
): ErcIssue[] {
  const profile: ErcProfile =
    typeof profileOrId === 'string'
      ? (DEFAULT_ERC_PROFILES[profileOrId] ?? DEFAULT_ERC_PROFILES.default)
      : (profileOrId ?? DEFAULT_ERC_PROFILES.default)

  const enabledSet = profile.enabledRules ? new Set(profile.enabledRules) : null
  const disabledSet = new Set(profile.disabledRules ?? [])

  const connectivity = buildConnectivityGraph(doc)
  const ctx: ErcContext = {
    doc,
    netlist: buildNetlist(doc, connectivity),
    connMap: buildPortConnectionMap(doc, connectivity),
    connectivity,
  }

  const allRules: readonly ErcRule[] = [...BUILTIN_ERC_RULES, ...extraRules]
  const issues: ErcIssue[] = []
  let seq = 1

  for (const rule of allRules) {
    if (enabledSet && !enabledSet.has(rule.id)) continue
    if (disabledSet.has(rule.id)) continue
    if (!rule.domains.includes('*') && !rule.domains.includes(doc.domain)) continue

    const overrideSeverity = profile.severityOverrides?.[rule.id]
    for (const issue of rule.check(ctx)) {
      issues.push({
        ...issue,
        id: `erc_${seq++}`,
        ...(overrideSeverity ? { severity: overrideSeverity } : {}),
      })
    }
  }

  return issues
}
