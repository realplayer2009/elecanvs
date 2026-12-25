/**
 * DSH `tools/pre-execute` approval gate for model-facing writes.
 *
 * The listener asks only after the normal permission pipeline allowed the call.
 * Deny/cancel decisions from earlier listeners are never upgraded to ask.
 */

export type WriteApprovalDecision =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string }
  | { kind: 'cancel' }
  | {
      kind: 'ask'
      reason?: string
      displayReason?: { en: string; zh: string }
    }

export interface PreToolExecutionLike {
  name?: string
  arguments?: Record<string, unknown>
}

export type PreToolDecisionLike = WriteApprovalDecision

export interface WriteApprovalRequest {
  reason: string
  displayReason: { en: string; zh: string }
}

export type WriteApprovalClassifier = (
  name: string,
  args: Record<string, unknown>,
) => WriteApprovalRequest | undefined

const ELCANVS_WRITE_TOOLS = new Set([
  'elecanvs_apply_patch',
  'elecanvs_import_wireviz',
  'elecanvs_import_qet',
  'elecanvs_import_kicad',
])

const TERMINAL_WRITE_TOOLS = new Set([
  'terminal_create',
  'terminal_configure',
  'terminal_append',
  'terminal_bridge',
  'terminal_shorting',
  'terminal_auto_renumber',
  'terminal_export',
])

function nonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function approvalRequest(name: string, args: Record<string, unknown>): WriteApprovalRequest {
  const riskyErc = args.allowErcErrors === true
  const riskyOverwrite = args.overwrite === true
  const target = nonEmptyString(args.outPath) ? String(args.outPath) : String(args.path ?? '')
  if (riskyErc) {
    return {
      reason: `允许 ERC 错误落盘并写入 ${target}：这是高风险覆盖操作，需要单独确认`,
      displayReason: {
        en: `Write ${target} with ERC errors (explicit override)`,
        zh: `允许 ERC 错误落盘并写入 ${target}`,
      },
    }
  }
  if (riskyOverwrite) {
    return {
      reason: `覆盖已有文件 ${target}：需要确认 overwrite 与 expectedHash 绑定`,
      displayReason: {
        en: `Overwrite existing file ${target}`,
        zh: `覆盖已有文件 ${target}`,
      },
    }
  }
  return {
    reason: `${name} 将写入 ${target}：请确认目标路径与内容`,
    displayReason: {
      en: `${name} will write ${target}`,
      zh: `${name} 将写入 ${target}`,
    },
  }
}

/** Classify only calls that would actually write; read-only previews return undefined. */
export const classifyElecanvsWrite: WriteApprovalClassifier = (name, args) => {
  if (ELCANVS_WRITE_TOOLS.has(name)) {
    if (name === 'elecanvs_apply_patch') {
      return args.write === true ? approvalRequest(name, args) : undefined
    }
    return nonEmptyString(args.outPath) ? approvalRequest(name, args) : undefined
  }
  if (TERMINAL_WRITE_TOOLS.has(name)) {
    if (name === 'terminal_export') {
      return nonEmptyString(args.outPath) ? approvalRequest(name, args) : undefined
    }
    return args.write === true ? approvalRequest(name, args) : undefined
  }
  return undefined
}

/**
 * Build a `tools/pre-execute` listener. It calls `next()` first so permission presets
 * and earlier deny/cancel decisions keep their authority.
 */
export function createWriteApprovalListener(
  classify: WriteApprovalClassifier = classifyElecanvsWrite,
): (
  exec: PreToolExecutionLike,
  next: () => Promise<PreToolDecisionLike> | PreToolDecisionLike,
) => Promise<PreToolDecisionLike> {
  return async (exec, next) => {
    const decision = await next()
    if (decision.kind !== 'allow') return decision
    const args = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {}
    const request = classify(String(exec.name ?? ''), args)
    if (!request) return decision
    return {
      kind: 'ask',
      reason: request.reason,
      displayReason: request.displayReason,
    }
  }
}
