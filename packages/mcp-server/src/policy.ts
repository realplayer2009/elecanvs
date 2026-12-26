import { createHash } from 'node:crypto'

export type OperationRisk = 'read' | 'preview' | 'write' | 'destructive'
export type ApprovalMode = 'off' | 'required' | 'destructive'

export interface ApprovalRequest {
  requestId: string
  tool: string
  path: string
  risk: Exclude<OperationRisk, 'read'>
  hashBefore: string | null
  input: Record<string, unknown>
}

export interface AuditRecord {
  ts: string
  tool: string
  path: string | null
  hashBefore: string | null
  hashAfter: string | null
  write: boolean
  risk: OperationRisk
  decision: 'not-required' | 'approved' | 'denied' | 'read-only' | 'failed'
  approvedBy: string | null
  outcome: 'success' | 'preview' | 'denied' | 'error'
  requestId?: string
  code?: string
  message?: string
}

export interface ToolPolicy {
  tool: string
  readOnly: boolean
  /** Highest risk this tool can reach, used for static MCP annotations. */
  destructive: boolean
}

export const TOOL_POLICIES: Record<string, ToolPolicy> = Object.fromEntries(
  [
    ['elecanvs_summary', true, false],
    ['elecanvs_validate', true, false],
    ['elecanvs_erc', true, false],
    ['elecanvs_trace', true, false],
    ['elecanvs_explain_device', true, false],
    ['elecanvs_search_symbols', true, false],
    ['elecanvs_list_templates', true, false],
    ['elecanvs_list_documents', true, false],
    ['elecanvs_create', false, false],
    ['elecanvs_apply_patch', false, true],
    ['elecanvs_export', false, true],
    ['elecanvs_import', false, true],
    ['terminal_list', true, false],
    ['terminal_inspect', true, false],
    ['terminal_check', true, false],
    ['terminal_shorting', false, true],
    ['terminal_create', false, false],
    ['terminal_configure', false, true],
    ['terminal_append', false, false],
    ['terminal_bridge', false, true],
    ['terminal_auto_renumber', false, false],
    ['terminal_export', false, true],
  ].map(([tool, readOnly, destructive]) => [tool, { tool, readOnly, destructive }]),
) as Record<string, ToolPolicy>

export function approvalMode(value = process.env.ELECANVS_MCP_APPROVAL): ApprovalMode {
  if (value === undefined || value === '') return 'off'
  if (value === 'off' || value === 'required' || value === 'destructive') return value
  throw new Error('ELECANVS_MCP_APPROVAL 必须是 off、required 或 destructive')
}

export function targetPath(input: Record<string, unknown>): string | null {
  const value = input.outPath ?? input.path ?? input.inputPath
  return typeof value === 'string' ? value : null
}

export function classifyRisk(tool: string, input: Record<string, unknown>): OperationRisk {
  const policy = TOOL_POLICIES[tool]
  if (!policy) throw new Error(`未知工具策略: ${tool}`)
  if (policy.readOnly) return 'read'
  const writes = tool === 'elecanvs_create' || input.write === true || input.outPath !== undefined
  if (!writes) return 'preview'
  if (input.overwrite === true) return 'destructive'
  if (tool === 'elecanvs_apply_patch' && Array.isArray(input.ops)) {
    if (input.ops.some((op) => (op as { op?: string })?.op?.startsWith('remove_'))) {
      return 'destructive'
    }
  }
  // Changing unitCount can shrink an existing strip and remove terminals.
  if (tool === 'terminal_configure' && input.unitCount !== undefined) return 'destructive'
  if (
    (tool === 'terminal_shorting' && ['remove', 'clear'].includes(String(input.action))) ||
    (tool === 'terminal_bridge' && input.action === 'remove')
  ) {
    return 'destructive'
  }
  return 'write'
}

export function approvalRequest(
  tool: string,
  input: Record<string, unknown>,
  path: string,
  risk: Exclude<OperationRisk, 'read'>,
  hashBefore: string | null,
): ApprovalRequest {
  const requestId = createHash('sha256')
    .update(JSON.stringify([tool, path, risk, hashBefore, input]))
    .digest('hex')
  return { requestId, tool, path, risk, hashBefore, input }
}
