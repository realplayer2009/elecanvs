import { spawn } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { OperationError } from './errors.js'
import {
  approvalMode,
  type ApprovalMode,
  type ApprovalRequest,
  type AuditRecord,
  type OperationRisk,
} from './policy.js'

interface Grant {
  requestId: string
  approved?: boolean
  approvedBy?: string
  expiresAt?: string
}

interface ApprovalFile {
  version?: number
  grants?: Grant[]
}

export interface ApprovalResult {
  approvedBy: string
}

export class ApprovalService {
  readonly mode: ApprovalMode

  constructor(
    private readonly options: {
      mode?: ApprovalMode
      file?: string
      hook?: string
      hookTimeoutMs?: number
    } = {},
  ) {
    this.mode = options.mode ?? approvalMode()
    this.file = options.file ?? process.env.ELECANVS_MCP_APPROVALS_FILE
    this.hook = options.hook ?? process.env.ELECANVS_MCP_APPROVAL_HOOK
    this.hookTimeoutMs = options.hookTimeoutMs ?? 5_000
    if (this.mode !== 'off' && !this.file && !this.hook) {
      throw new OperationError('APPROVAL_NOT_CONFIGURED', '审批模式已启用，但未配置审批文件或 hook')
    }
  }

  private readonly file?: string
  private readonly hook?: string
  private readonly hookTimeoutMs: number

  requiresApproval(risk: OperationRisk): boolean {
    return this.mode === 'required' || (this.mode === 'destructive' && risk === 'destructive')
  }

  async check(request: ApprovalRequest): Promise<ApprovalResult> {
    if (!this.requiresApproval(request.risk)) return { approvedBy: 'policy' }
    // A configured hook is authoritative; otherwise consult the local approval file.
    if (this.hook) return this.checkHook(request)
    return this.checkFile(request)
  }

  private async checkFile(request: ApprovalRequest): Promise<ApprovalResult> {
    let parsed: ApprovalFile
    try {
      parsed = JSON.parse(await readFile(this.file!, 'utf8')) as ApprovalFile
    } catch (error) {
      throw new OperationError('APPROVAL_UNAVAILABLE', '无法读取审批文件，已拒绝写入', {
        requestId: request.requestId,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.grants)
    ) {
      throw new OperationError('APPROVAL_INVALID', '审批文件必须为 version:1 + grants 数组')
    }
    if (
      parsed.grants.some(
        (item) =>
          item === null ||
          typeof item !== 'object' ||
          typeof item.requestId !== 'string' ||
          (item.approved !== undefined && typeof item.approved !== 'boolean') ||
          (item.approvedBy !== undefined && typeof item.approvedBy !== 'string'),
      )
    ) {
      throw new OperationError('APPROVAL_INVALID', '审批记录字段类型无效')
    }
    const grant = parsed.grants.find((item) => item.requestId === request.requestId)
    if (!grant) {
      throw new OperationError('APPROVAL_REQUIRED', '此写入尚无审批记录', {
        requestId: request.requestId,
        risk: request.risk,
        hashBefore: request.hashBefore,
        written: false,
      })
    }
    if (grant.approved !== true) {
      throw new OperationError('APPROVAL_DENIED', '审批记录拒绝此写入', {
        requestId: request.requestId,
        approvedBy: grant.approvedBy ?? 'approval-file',
        risk: request.risk,
        written: false,
      })
    }
    if (grant.expiresAt !== undefined && !Number.isFinite(Date.parse(grant.expiresAt))) {
      throw new OperationError('APPROVAL_INVALID', '审批记录 expiresAt 不是有效时间')
    }
    if (grant.expiresAt !== undefined && Date.parse(grant.expiresAt) <= Date.now()) {
      throw new OperationError('APPROVAL_EXPIRED', '审批记录已过期', {
        requestId: request.requestId,
      })
    }
    return { approvedBy: grant.approvedBy ?? 'approval-file' }
  }

  private async checkHook(request: ApprovalRequest): Promise<ApprovalResult> {
    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        const child = spawn(this.hook!, [], { shell: false, stdio: ['pipe', 'pipe', 'pipe'] })
        const chunks: Buffer[] = []
        let size = 0
        let settled = false
        const finish = (error?: Error) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          child.stdin.destroy()
          if (error) reject(error)
          else resolve(Buffer.concat(chunks).toString('utf8'))
        }
        const timer = setTimeout(() => {
          child.kill('SIGTERM')
          finish(new Error(`审批 hook 超时（${this.hookTimeoutMs}ms）`))
        }, this.hookTimeoutMs)
        child.stdout.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > 64 * 1024) {
            child.kill('SIGTERM')
            finish(new Error('审批 hook 输出超过 64 KiB'))
          } else chunks.push(chunk)
        })
        child.stderr.resume()
        child.once('error', (error) => finish(error))
        child.once('close', (code) =>
          finish(code === 0 ? undefined : new Error(`审批 hook 退出码 ${code}`)),
        )
        child.stdin.once('error', (error) => finish(error))
        child.stdin.end(JSON.stringify(request))
      })
      const result = JSON.parse(stdout.trim()) as {
        approved?: unknown
        approvedBy?: unknown
        reason?: unknown
      }
      if (result.approved === true) {
        return {
          approvedBy: typeof result.approvedBy === 'string' ? result.approvedBy : 'approval-hook',
        }
      }
      throw new OperationError('APPROVAL_DENIED', '审批 hook 拒绝此写入', {
        requestId: request.requestId,
        approvedBy: typeof result.approvedBy === 'string' ? result.approvedBy : 'approval-hook',
        reason: typeof result.reason === 'string' ? result.reason : undefined,
        risk: request.risk,
        written: false,
      })
    } catch (error) {
      if (error instanceof OperationError) throw error
      throw new OperationError('APPROVAL_UNAVAILABLE', '审批 hook 执行失败，已拒绝写入', {
        requestId: request.requestId,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }
}

export class AuditLogger {
  constructor(private readonly file?: string) {}

  get enabled(): boolean {
    return this.file !== undefined
  }

  /** Fail before mutation when the audit destination cannot be opened. */
  async prepare(): Promise<void> {
    if (!this.file) return
    try {
      await mkdir(path.dirname(path.resolve(this.file)), { recursive: true })
      const { open } = await import('node:fs/promises')
      const handle = await open(this.file, 'a', 0o600)
      await handle.close()
    } catch (error) {
      throw new OperationError('AUDIT_FAILED', '审计日志写入失败', {
        path: this.file,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async append(record: AuditRecord): Promise<void> {
    if (!this.file) return
    try {
      await mkdir(path.dirname(path.resolve(this.file)), { recursive: true })
      const { appendFile } = await import('node:fs/promises')
      await appendFile(this.file, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 })
    } catch (error) {
      throw new OperationError('AUDIT_FAILED', '审计日志写入失败', {
        path: this.file,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }
}
