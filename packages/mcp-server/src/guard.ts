import { createHash } from 'node:crypto'
import path from 'node:path'
import { AuditLogger, ApprovalService } from './approval.js'
import { OperationError } from './errors.js'
import {
  approvalRequest,
  classifyRisk,
  targetPath,
  TOOL_POLICIES,
  type ApprovalMode,
  type AuditRecord,
} from './policy.js'
import type {
  ApplyPatchInput,
  CreateInput,
  ExportInput,
  ImportInput,
  Operations,
  ServerOptions,
  TerminalAppendInput,
  TerminalAutoRenumberInput,
  TerminalBridgeInput,
  TerminalConfigureInput,
  TerminalCreateInput,
  TerminalExportInput,
  TerminalShortingInput,
  ToolPayload,
} from './types.js'
import type { Workspace } from './workspace.js'

export interface GuardOptions extends ServerOptions {
  approvalMode?: ApprovalMode
  approvalsFile?: string
  approvalHook?: string
  approvalHookTimeoutMs?: number
  auditLog?: string
}

export function defaultAuditLog(root: string): string {
  if (process.env.ELECANVS_MCP_AUDIT_LOG) return path.resolve(process.env.ELECANVS_MCP_AUDIT_LOG)
  const id = createHash('sha256').update(root).digest('hex').slice(0, 12)
  return path.join(
    process.env.XDG_STATE_HOME ?? path.join(process.env.HOME ?? '/tmp', '.local', 'state'),
    'elecanvs-mcp',
    `audit-${id}.jsonl`,
  )
}

async function hashFile(workspace: Workspace, target: string | null): Promise<string | null> {
  if (target === null) return null
  try {
    return (await workspace.readText(target)).hash
  } catch {
    return null
  }
}

/** Apply the same risk/approval/audit policy to MCP, stdio and CLI operations. */
export function guardOperations(
  operations: Operations,
  workspace: Workspace,
  options: GuardOptions = {},
): Operations {
  const approvals = new ApprovalService({
    mode: options.approvalMode,
    file: options.approvalsFile,
    hook: options.approvalHook,
    hookTimeoutMs: options.approvalHookTimeoutMs,
  })
  const audit = new AuditLogger(options.auditLog ?? defaultAuditLog(workspace.root))

  const wrap = <T>(tool: string, run: (input: T) => Promise<ToolPayload>) => {
    return async (input: T): Promise<ToolPayload> => {
      const args = input as unknown as Record<string, unknown>
      const risk = classifyRisk(tool, args)
      if (risk === 'read') return run(input)
      const target = targetPath(args)
      const hashBefore = await hashFile(workspace, target)
      const base: AuditRecord = {
        ts: new Date().toISOString(),
        tool,
        path: target,
        hashBefore,
        hashAfter: null,
        write: risk === 'write' || risk === 'destructive',
        risk,
        decision: 'not-required',
        approvedBy: null,
        outcome: 'error',
      }
      let approvedBy: string | null = null
      let request = approvalRequest(tool, args, target ?? '', risk, hashBefore)
      try {
        if (workspace.readOnly) {
          workspace.assertWritable()
        }
        const approval = await approvals.check(request)
        approvedBy = approval.approvedBy
        base.decision = approvals.requiresApproval(risk) ? 'approved' : 'not-required'
        base.approvedBy = approvedBy
        await audit.prepare()
        const result = await run(input)
        base.hashAfter =
          (await hashFile(workspace, target)) ?? (result.hash as string | null) ?? null
        base.outcome = result.written === true ? 'success' : 'preview'
        if (result.code !== undefined || result.ok === false || result.valid === false) {
          base.outcome = 'error'
          base.code = result.code
        }
        await audit.append(base)
        return { ...result, risk }
      } catch (error) {
        const code = error instanceof OperationError ? error.code : 'OPERATION_FAILED'
        if (workspace.readOnly && code === 'READ_ONLY') {
          base.decision = 'read-only'
          base.approvedBy = null
          base.hashAfter = base.hashBefore
        } else if (code.startsWith('APPROVAL_') || code === 'AUDIT_FAILED') {
          if (code !== 'AUDIT_FAILED')
            base.decision = code === 'APPROVAL_DENIED' ? 'denied' : 'failed'
          if (code.startsWith('APPROVAL_')) base.hashAfter = base.hashBefore
          const details = error instanceof OperationError ? error.details : undefined
          base.approvedBy =
            typeof details?.approvedBy === 'string' ? details.approvedBy : approvedBy
          request = { ...request, requestId: String(details?.requestId ?? request.requestId) }
          base.requestId = request.requestId
        } else if (base.decision !== 'approved' && base.decision !== 'not-required') {
          base.decision = 'failed'
        }
        base.outcome =
          code.startsWith('APPROVAL_') || base.decision === 'denied' ? 'denied' : 'error'
        base.code = code
        base.message = error instanceof Error ? error.message : String(error)
        await audit.append(base).catch(() => undefined)
        throw error
      }
    }
  }

  return {
    summary: (input) => operations.summary(input),
    validate: (input) => operations.validate(input),
    erc: (input) => operations.erc(input),
    trace: (input) => operations.trace(input),
    explainDevice: (input) => operations.explainDevice(input),
    searchSymbols: (input) => operations.searchSymbols(input),
    listTemplates: () => operations.listTemplates(),
    listDocuments: (input) => operations.listDocuments(input),
    create: wrap<CreateInput>('elecanvs_create', (input) => operations.create(input)),
    applyPatch: wrap<ApplyPatchInput>('elecanvs_apply_patch', (input) =>
      operations.applyPatch(input),
    ),
    export: wrap<ExportInput>('elecanvs_export', (input) => operations.export(input)),
    import: wrap<ImportInput>('elecanvs_import', (input) => operations.import(input)),
    terminalList: (input) => operations.terminalList(input),
    terminalInspect: (input) => operations.terminalInspect(input),
    terminalCheck: (input) => operations.terminalCheck(input),
    terminalShorting: wrap<TerminalShortingInput>('terminal_shorting', (input) =>
      operations.terminalShorting(input),
    ),
    terminalCreate: wrap<TerminalCreateInput>('terminal_create', (input) =>
      operations.terminalCreate(input),
    ),
    terminalConfigure: wrap<TerminalConfigureInput>('terminal_configure', (input) =>
      operations.terminalConfigure(input),
    ),
    terminalAppend: wrap<TerminalAppendInput>('terminal_append', (input) =>
      operations.terminalAppend(input),
    ),
    terminalBridge: wrap<TerminalBridgeInput>('terminal_bridge', (input) =>
      operations.terminalBridge(input),
    ),
    terminalAutoRenumber: wrap<TerminalAutoRenumberInput>('terminal_auto_renumber', (input) =>
      operations.terminalAutoRenumber(input),
    ),
    terminalExport: wrap<TerminalExportInput>('terminal_export', (input) =>
      operations.terminalExport(input),
    ),
  }
}

export { TOOL_POLICIES }
