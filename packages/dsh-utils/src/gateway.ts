/**
 * Single write gateway for dsh tools.
 *
 * Every model-driven write goes through the same guard chain:
 *   safe path -> schema/integrity -> ERC gate -> expectedHash/CAS -> cross-process lock
 *   -> backup -> atomic rename -> audit record.
 *
 * Failures returned here are intentionally generic: they never include absolute paths,
 * parser fragments, or stack traces. Callers map them to structured tool errors.
 */

import { createHash, randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { appendFile, mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import { validateDocumentIntegrity, validateDocumentSchema } from '@elecanvs/ir'
import { writeDocumentAtomic } from './atomic.js'
import type { DshErrorCode } from './errors.js'
import { DEFAULT_MAX_DOCUMENT_BYTES, DEFAULT_MAX_TEXT_BYTES } from './limits.js'
import { assertSafePath } from './paths.js'

export type WriteGatewayMode = 'mutation' | 'create'

export interface WriteGatewayOptions {
  rootDir: string
  /** Directory for backups and write-audit.jsonl. Defaults to <rootDir>/.elecanvs. */
  stateDir?: string
  /** How long to wait for another writer holding the target lock. */
  lockTimeoutMs?: number
  /** Locks older than this are considered abandoned. */
  lockStaleMs?: number
  /** Maximum serialized document / existing document size in bytes. */
  maxDocumentBytes?: number
  /** Maximum text export / existing text target size in bytes. */
  maxTextBytes?: number
}

export interface DocumentWriteRequest {
  tool: string
  path: string
  document: unknown
  mode?: WriteGatewayMode
  expectedHash?: string
  expectedRevision?: string
  /** Required for create mode when the target already exists. */
  overwrite?: boolean
  allowedExtensions?: readonly string[]
  ercErrors?: number
  allowErcErrors?: boolean
}

export interface TextWriteRequest {
  tool: string
  path: string
  content: string
  mode?: WriteGatewayMode
  expectedHash?: string
  expectedRevision?: string
  overwrite?: boolean
  allowedExtensions?: readonly string[]
  /** Absolute source paths that must never be overwritten by this export. */
  forbidSameAs?: readonly string[]
}

export interface WriteGatewaySuccess {
  ok: true
  /** Workspace-relative POSIX path. */
  path: string
  hash: string
  revision?: string
  written: true
  overwritten: boolean
  backupPath?: string
  auditId: string
  auditWarning?: string
}

export interface WriteGatewayFailure {
  ok: false
  code: DshErrorCode
  message: string
  currentHash?: string
  currentRevision?: string
}

export type WriteGatewayResult = WriteGatewaySuccess | WriteGatewayFailure

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function errnoCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: unknown }).code)
    : undefined
}

/** Map filesystem/path failures to stable model-facing codes without exposing errno text. */
export function classifyFsError(err: unknown): DshErrorCode {
  const code = errnoCode(err)
  if (code === 'PATH_OUTSIDE_ROOT' || code === 'INVALID_PATH') return code
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return 'PERMISSION_DENIED'
  }
  if (code === 'ENOSPC' || code === 'EDQUOT') return 'DISK_FULL'
  return 'WRITE_FAILED'
}

function fsFailure(err: unknown, action: string): WriteGatewayFailure {
  const code = classifyFsError(err)
  if (code === 'PATH_OUTSIDE_ROOT' || code === 'INVALID_PATH') {
    return failure(code, err instanceof Error ? err.message : '路径不合法')
  }
  if (code === 'PERMISSION_DENIED') return failure(code, `${action}：权限不足`)
  if (code === 'DISK_FULL') return failure(code, `${action}：磁盘空间不足`)
  return failure('WRITE_FAILED', action)
}

function revisionOfObject(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const metadata = (value as Record<string, unknown>).metadata
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return undefined
  const revision = (metadata as Record<string, unknown>).revision
  return typeof revision === 'string' ? revision : undefined
}

function revisionOfJson(content: string): string | undefined {
  try {
    return revisionOfObject(JSON.parse(content))
  } catch {
    return undefined
  }
}

function toPosixPath(rootDir: string, absPath: string): string {
  return relative(resolve(rootDir), absPath).split(sep).join('/')
}

function canonicalPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

function safeName(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80)
  return cleaned.length > 0 ? cleaned : 'document'
}

function failure(
  code: DshErrorCode,
  message: string,
  extra?: Partial<WriteGatewayFailure>,
): WriteGatewayFailure {
  return { ok: false, code, message, ...extra }
}

interface CurrentFile {
  raw: string
  hash: string
  revision?: string
}

interface PreparedWrite {
  kind: 'document' | 'text'
  tool: string
  absPath: string
  relPath: string
  serialized: string
  expectedHash?: string
  expectedRevision?: string
  mode: WriteGatewayMode
  overwrite?: boolean
  ercErrors?: number
  allowErcErrors?: boolean
  revisionHint?: string
}

export class WriteGateway {
  readonly rootDir: string
  readonly stateDir: string
  private readonly lockTimeoutMs: number
  private readonly lockStaleMs: number
  private readonly maxDocumentBytes: number
  private readonly maxTextBytes: number

  constructor(options: WriteGatewayOptions) {
    this.rootDir = canonicalPath(options.rootDir)
    this.stateDir = resolve(options.stateDir ?? join(this.rootDir, '.elecanvs'))
    this.lockTimeoutMs = options.lockTimeoutMs ?? 2000
    this.lockStaleMs = options.lockStaleMs ?? 30_000
    this.maxDocumentBytes =
      options.maxDocumentBytes && options.maxDocumentBytes > 0
        ? options.maxDocumentBytes
        : DEFAULT_MAX_DOCUMENT_BYTES
    this.maxTextBytes =
      options.maxTextBytes && options.maxTextBytes > 0
        ? options.maxTextBytes
        : DEFAULT_MAX_TEXT_BYTES
  }

  async writeDocument(request: DocumentWriteRequest): Promise<WriteGatewayResult> {
    const schema = validateDocumentSchema(request.document)
    if (!schema.valid) {
      const first = schema.issues[0]
      return failure(
        'DOCUMENT_INVALID',
        `文档结构校验失败: ${first?.path ?? '$'} ${first?.message ?? '结构不合法'}`,
      )
    }
    const integrity = validateDocumentIntegrity(request.document)
    if (!integrity.valid) {
      const first = integrity.issues[0]
      return failure(
        'DOCUMENT_INVALID',
        `文档引用完整性校验失败: ${first?.path ?? '$'} ${first?.message ?? '引用不完整'}`,
      )
    }
    if ((request.ercErrors ?? 0) > 0 && request.allowErcErrors !== true) {
      return failure(
        'ERC_BLOCKED',
        `ERC 存在 ${request.ercErrors} 个错误，默认禁止落盘；请先修复，或显式传入 allowErcErrors: true 并在审批中确认`,
      )
    }
    let absPath: string
    try {
      absPath = assertSafePath(this.rootDir, request.path)
    } catch (err) {
      const code = errnoCode(err) ?? 'INVALID_PATH'
      return failure(code as DshErrorCode, err instanceof Error ? err.message : '路径不合法')
    }
    if (request.allowedExtensions && !hasAllowedExtension(absPath, request.allowedExtensions)) {
      return failure(
        'INVALID_EXTENSION',
        `输出文件扩展名不受支持（需要 ${request.allowedExtensions.join(' / ')}）`,
      )
    }
    let serialized: string
    try {
      serialized = JSON.stringify(request.document, null, 2)
    } catch {
      return failure('WRITE_FAILED', '文档序列化失败')
    }
    if (Buffer.byteLength(serialized, 'utf8') > this.maxDocumentBytes) {
      return failure(
        'OUTPUT_TOO_LARGE',
        `生成文档超过 ${this.maxDocumentBytes} 字节上限，已拒绝写入`,
      )
    }
    return this.commit({
      kind: 'document',
      tool: request.tool,
      absPath,
      relPath: toPosixPath(this.rootDir, absPath),
      serialized,
      expectedHash: request.expectedHash,
      expectedRevision: request.expectedRevision,
      mode: request.mode ?? 'mutation',
      overwrite: request.overwrite,
      ercErrors: request.ercErrors,
      allowErcErrors: request.allowErcErrors,
      revisionHint: revisionOfObject(request.document),
    })
  }

  async writeText(request: TextWriteRequest): Promise<WriteGatewayResult> {
    let absPath: string
    try {
      absPath = assertSafePath(this.rootDir, request.path)
    } catch (err) {
      const code = errnoCode(err) ?? 'INVALID_PATH'
      return failure(code as DshErrorCode, err instanceof Error ? err.message : '路径不合法')
    }
    if (request.allowedExtensions && !hasAllowedExtension(absPath, request.allowedExtensions)) {
      return failure(
        'INVALID_EXTENSION',
        `输出文件扩展名不受支持（需要 ${request.allowedExtensions.join(' / ')}）`,
      )
    }
    for (const source of request.forbidSameAs ?? []) {
      if (canonicalPath(source) === absPath) {
        return failure('SAME_TARGET', '输出路径不能与输入文件相同')
      }
    }
    if (Buffer.byteLength(request.content, 'utf8') > this.maxTextBytes) {
      return failure('OUTPUT_TOO_LARGE', `生成文本超过 ${this.maxTextBytes} 字节上限，已拒绝写入`)
    }
    return this.commit({
      kind: 'text',
      tool: request.tool,
      absPath,
      relPath: toPosixPath(this.rootDir, absPath),
      serialized: request.content,
      expectedHash: request.expectedHash,
      expectedRevision: request.expectedRevision,
      mode: request.mode ?? 'create',
      overwrite: request.overwrite,
    })
  }

  private async commit(input: PreparedWrite): Promise<WriteGatewayResult> {
    let release: (() => Promise<void>) | undefined
    try {
      release = await this.acquireLock(input.absPath)
    } catch (err) {
      return fsFailure(err, '无法获取写入锁')
    }
    if (!release) {
      return failure('WRITE_LOCKED', '目标文件正被其他写入者占用，请稍后重试')
    }
    try {
      try {
        const lockedPath = assertSafePath(this.rootDir, input.absPath)
        if (lockedPath !== input.absPath) {
          return failure('INVALID_PATH', '目标路径在写入前发生变化，请重试')
        }
      } catch (err) {
        return fsFailure(err, '写入前路径校验失败')
      }
      let current: CurrentFile | undefined
      try {
        const info = await stat(input.absPath)
        const limit = input.kind === 'document' ? this.maxDocumentBytes : this.maxTextBytes
        if (info.size > limit) {
          return failure('FILE_TOO_LARGE', `目标文件超过 ${limit} 字节上限，拒绝覆盖`)
        }
        const raw = await readFile(input.absPath, 'utf8')
        current = {
          raw,
          hash: sha256(raw),
          ...(revisionOfJson(raw) !== undefined ? { revision: revisionOfJson(raw) } : {}),
        }
      } catch (err) {
        if (errnoCode(err) !== 'ENOENT') return fsFailure(err, '读取目标文件失败')
      }

      const mode = input.mode
      if (mode === 'mutation') {
        if (!current) return failure('TARGET_ABSENT', '目标文件不存在，无法写回')
        if (!input.expectedHash) {
          return failure(
            'EXPECTED_HASH_REQUIRED',
            '写回必须提供 expectedHash（可先用 write=false 预览获取）',
          )
        }
        if (input.expectedHash !== current.hash) {
          return failure('HASH_CONFLICT', '目标文件已变化，提交被拒绝', {
            currentHash: current.hash,
            ...(current.revision !== undefined ? { currentRevision: current.revision } : {}),
          })
        }
        if (input.expectedRevision !== undefined && input.expectedRevision !== current.revision) {
          return failure('REVISION_CONFLICT', '文档版本已变化，提交被拒绝', {
            currentHash: current.hash,
            ...(current.revision !== undefined ? { currentRevision: current.revision } : {}),
          })
        }
      } else {
        if (current) {
          if (input.overwrite !== true) {
            return failure('TARGET_EXISTS', '目标文件已存在；如需覆盖请显式传入 overwrite: true', {
              currentHash: current.hash,
              ...(current.revision !== undefined ? { currentRevision: current.revision } : {}),
            })
          }
          if (!input.expectedHash) {
            return failure('EXPECTED_HASH_REQUIRED', '覆盖已有文件必须提供 expectedHash', {
              currentHash: current.hash,
              ...(current.revision !== undefined ? { currentRevision: current.revision } : {}),
            })
          }
          if (input.expectedHash !== current.hash) {
            return failure('HASH_CONFLICT', '目标文件已变化，覆盖被拒绝', {
              currentHash: current.hash,
              ...(current.revision !== undefined ? { currentRevision: current.revision } : {}),
            })
          }
          if (input.expectedRevision !== undefined && input.expectedRevision !== current.revision) {
            return failure('REVISION_CONFLICT', '文档版本已变化，覆盖被拒绝', {
              currentHash: current.hash,
              ...(current.revision !== undefined ? { currentRevision: current.revision } : {}),
            })
          }
        } else if (input.expectedHash !== undefined) {
          return failure('HASH_CONFLICT', '目标文件已不存在，基于旧预览的提交被拒绝')
        }
      }

      let backupPath: string | undefined
      if (current) {
        try {
          const backupDir = join(this.stateDir, 'backups')
          await mkdir(backupDir, { recursive: true })
          const backupAbs = join(
            backupDir,
            `${Date.now()}-${randomUUID().slice(0, 8)}-${safeName(basename(input.absPath))}.${
              input.kind === 'document' ? 'json' : 'txt'
            }`,
          )
          await writeFile(backupAbs, current.raw, { encoding: 'utf8', mode: 0o600 })
          backupPath = toPosixPath(this.rootDir, backupAbs)
        } catch (err) {
          return fsFailure(err, '覆盖前备份失败，已取消写入')
        }
      }

      const writeRes = await writeDocumentAtomic(
        input.absPath,
        input.serialized,
        current ? { expectedHash: current.hash } : undefined,
      )
      if (!writeRes.ok) {
        if (
          writeRes.code !== 'HASH_CONFLICT' &&
          writeRes.code !== 'REVISION_CONFLICT' &&
          writeRes.errno !== undefined
        ) {
          return fsFailure({ code: writeRes.errno }, '写入目标文件失败')
        }
        return failure(
          writeRes.code === 'HASH_CONFLICT' || writeRes.code === 'REVISION_CONFLICT'
            ? writeRes.code
            : 'WRITE_FAILED',
          writeRes.code === 'HASH_CONFLICT' || writeRes.code === 'REVISION_CONFLICT'
            ? '目标文件已变化，提交被拒绝'
            : '写入目标文件失败',
          writeRes.currentHash !== undefined ? { currentHash: writeRes.currentHash } : undefined,
        )
      }

      const auditId = randomUUID()
      let auditWarning: string | undefined
      try {
        await mkdir(this.stateDir, { recursive: true })
        const record = {
          id: auditId,
          at: new Date().toISOString(),
          tool: input.tool,
          kind: input.kind,
          path: input.relPath,
          overwritten: Boolean(current),
          beforeHash: current?.hash,
          afterHash: writeRes.hash,
          ...(backupPath !== undefined ? { backupPath } : {}),
          ...(input.ercErrors !== undefined ? { ercErrors: input.ercErrors } : {}),
          ...(input.allowErcErrors === true ? { ercOverride: true } : {}),
        }
        await appendFile(join(this.stateDir, 'write-audit.jsonl'), `${JSON.stringify(record)}\n`, {
          encoding: 'utf8',
          mode: 0o600,
        })
      } catch {
        auditWarning = '写入成功但审计记录追加失败'
      }

      return {
        ok: true,
        path: input.relPath,
        hash: writeRes.hash,
        ...(writeRes.revision !== undefined ? { revision: writeRes.revision } : {}),
        written: true,
        overwritten: Boolean(current),
        ...(backupPath !== undefined ? { backupPath } : {}),
        auditId,
        ...(auditWarning !== undefined ? { auditWarning } : {}),
      }
    } finally {
      await release()
    }
  }

  private async acquireLock(absPath: string): Promise<(() => Promise<void>) | undefined> {
    const lockDir = join(tmpdir(), 'elecanvs-write-locks')
    await mkdir(lockDir, { recursive: true })
    const lockPath = join(lockDir, `${sha256(absPath)}.lock`)
    const started = Date.now()
    for (;;) {
      try {
        const handle = await open(lockPath, 'wx')
        await handle.writeFile(
          JSON.stringify({ pid: process.pid, at: Date.now(), target: basename(absPath) }),
          'utf8',
        )
        await handle.close()
        return async () => {
          await rm(lockPath, { force: true }).catch(() => {})
        }
      } catch (err) {
        if (errnoCode(err) !== 'EEXIST') throw err
        try {
          const info = await stat(lockPath)
          if (Date.now() - info.mtimeMs > this.lockStaleMs) {
            await rm(lockPath, { force: true })
            continue
          }
        } catch {
          continue
        }
        if (Date.now() - started >= this.lockTimeoutMs) return undefined
        await new Promise((resolveWait) => setTimeout(resolveWait, 15))
      }
    }
  }
}

export function hasAllowedExtension(path: string, allowed: readonly string[]): boolean {
  const lower = path.toLowerCase()
  return allowed.some((ext) => lower.endsWith(ext.toLowerCase()))
}

export function extensionOf(path: string): string {
  return extname(path).toLowerCase()
}
