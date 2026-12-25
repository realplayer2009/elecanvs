import { AsyncLocalStorage } from 'node:async_hooks'
import { isAbsolute } from 'node:path'
import { DshToolError } from './errors.js'

/**
 * Legacy DSH working-directory service shape. DSH 0.3.0-rc.5 no longer
 * provides this service; its authoritative per-session workspace is
 * `exec.agent.session.header.cwd`. Kept for direct callers and older hosts.
 */
export interface DshWorkingDirectoryLike {
  get(session: unknown): string
  host(session: unknown): { readonly id: string; readonly cwd: string } | undefined
}

export interface DshWorkingDirectoryContextLike {
  workingDirectory?: DshWorkingDirectoryLike
}

export interface DshToolExecutionContextLike {
  agent?: { session?: unknown }
}

export interface ResolveSessionRootOptions {
  context?: DshWorkingDirectoryContextLike
  session?: unknown
  fallbackRootDir: string
  /**
   * When true (used by `apply()`), a missing agent/session or a remote
   * execution host is rejected instead of silently using the configured
   * fallback directory.
   */
  requireSession?: boolean
}

/**
 * Resolve the workspace root for one tool execution.
 *
 * DSH 0.3.0-rc.5 keeps the authoritative workspace on
 * `exec.agent.session.header.cwd` (the same source its native file tools use).
 * Older hosts exposed a `workingDirectory` service; when present it still
 * takes precedence and its remote-host check is preserved. The static plugin
 * config is only a fallback for direct/programmatic use of
 * `createElecanvsTools` (unit tests, scripts) with `requireSession: false`.
 */
export function resolveSessionRoot(options: ResolveSessionRootOptions): string {
  if (options.session === undefined) {
    if (options.requireSession === true) {
      throw new DshToolError({
        code: 'WORKING_DIRECTORY_UNAVAILABLE',
        message: '无法确定当前会话的工作区，elecanvs 工具已拒绝执行',
        expected: '由 DSH 会话注入的 agent.session（其 header.cwd 为本地绝对路径）',
        suggestion: '请通过带工作区的 DSH 会话调用该工具；无会话上下文的调用不会回退到 rootDir',
      })
    }
    return options.fallbackRootDir
  }
  const workingDirectory = options.context?.workingDirectory
  let root: unknown
  if (workingDirectory !== undefined) {
    const remote = workingDirectory.host(options.session)
    if (remote !== undefined) {
      throw new DshToolError({
        code: 'WORKING_DIRECTORY_UNAVAILABLE',
        message: '当前会话使用远程执行主机，elecanvs 仅支持本地工作区文件',
        expected: '本地工作区（workingDirectory.host 返回 undefined）',
        actual: remote.id,
        suggestion: '请切换到本地工作区会话后重试；远程主机文件系统尚未接入',
      })
    }
    root = workingDirectory.get(options.session)
  } else {
    root = readSessionHeaderCwd(options.session)
  }
  if (typeof root !== 'string' || root.trim().length === 0 || !isAbsolute(root)) {
    throw new DshToolError({
      code: 'WORKING_DIRECTORY_UNAVAILABLE',
      message: '当前会话的工作区路径无效或缺失（session.header.cwd）',
      expected: 'DSH 会话的 agent.session.header.cwd 为非空绝对路径',
      actual: typeof root === 'string' ? root : typeof root,
      suggestion: '请在带本地工作区的 DSH 会话中重试；会话没有 cwd 时不会回退到 rootDir',
    })
  }
  return root
}

/** Read DSH 0.3.x `exec.agent.session.header.cwd` without trusting its shape. */
function readSessionHeaderCwd(session: unknown): string | undefined {
  if (typeof session !== 'object' || session === null) return undefined
  const header = (session as { header?: unknown }).header
  if (typeof header !== 'object' || header === null) return undefined
  const cwd = (header as { cwd?: unknown }).cwd
  return typeof cwd === 'string' ? cwd : undefined
}

/**
 * Per-execution root scope backed by AsyncLocalStorage. Concurrent tool calls
 * in different sessions keep their own root while existing helper functions
 * can still read `current()` without threading a parameter through every call.
 */
export class ToolRootScope {
  private readonly storage = new AsyncLocalStorage<string>()

  constructor(private readonly fallbackRootDir: string) {}

  current(): string {
    return this.storage.getStore() ?? this.fallbackRootDir
  }

  run<T>(rootDir: string, fn: () => Promise<T>): Promise<T> {
    return this.storage.run(rootDir, fn)
  }
}
