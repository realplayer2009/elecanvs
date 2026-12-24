/**
 * Atomic file writing with SHA-256 hashing and optimistic concurrency checks.
 */

import { createHash, randomBytes } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DshToolError } from './errors.js'

export interface WriteDocumentOptions {
  expectedRevision?: string
  expectedHash?: string
}

export type WriteDocumentResult =
  | { ok: true; path: string; hash: string; revision?: string }
  | {
      ok: false
      code: 'REVISION_CONFLICT' | 'HASH_CONFLICT' | 'WRITE_FAILED'
      message: string
      currentRevision?: string
      currentHash?: string
    }

export function computeDocumentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

function extractRevisionFromObject(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const metadata = (value as Record<string, unknown>).metadata
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return undefined
  const revision = (metadata as Record<string, unknown>).revision
  return typeof revision === 'string' ? revision : undefined
}

function extractRevisionFromJson(content: string): string | undefined {
  try {
    return extractRevisionFromObject(JSON.parse(content))
  } catch {
    return undefined
  }
}

function getErrCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: unknown }).code)
    : undefined
}

function isIgnorableSyncError(err: unknown): boolean {
  const code = getErrCode(err)
  return code === 'EINVAL' || code === 'ENOTSUP' || code === 'EROFS' || code === 'EBADF'
}

async function atomicWriteFile(filePath: string, content: string): Promise<string> {
  const dir = dirname(filePath)
  await mkdir(dir, { recursive: true })
  const tmpPath = join(dir, `.tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
  let handle: FileHandle | undefined

  try {
    handle = await open(tmpPath, 'wx')
    await handle.writeFile(content, 'utf8')
    try {
      await handle.sync()
    } catch (syncErr) {
      if (!isIgnorableSyncError(syncErr)) {
        throw syncErr
      }
    }
    await handle.close()
    handle = undefined
    await rename(tmpPath, filePath)
    return computeDocumentHash(content)
  } catch (err) {
    if (handle) {
      await handle.close().catch(() => {})
    }
    await rm(tmpPath, { force: true }).catch(() => {})
    throw err
  }
}

/**
 * Atomically write a JSON document (or pre-serialized string) using a same-directory temp file,
 * fsync, and rename. When `expectedHash` or `expectedRevision` is specified and the target
 * file already exists with a different hash/revision, returns a conflict without overwriting.
 */
export async function writeDocumentAtomic(
  filePath: string,
  contentOrDoc: unknown,
  options?: WriteDocumentOptions,
): Promise<WriteDocumentResult> {
  if (options?.expectedHash !== undefined || options?.expectedRevision !== undefined) {
    let existing: string | undefined
    try {
      existing = await readFile(filePath, 'utf8')
    } catch (err) {
      if (getErrCode(err) !== 'ENOENT') {
        return {
          ok: false,
          code: 'WRITE_FAILED',
          message: `读取目标文件失败: ${err instanceof Error ? err.message : String(err)}`,
        }
      }
    }

    if (existing !== undefined) {
      const currentHash = computeDocumentHash(existing)
      const currentRevision = extractRevisionFromJson(existing)

      if (options.expectedHash !== undefined && currentHash !== options.expectedHash) {
        return {
          ok: false,
          code: 'HASH_CONFLICT',
          message: `文件哈希冲突：期望 ${options.expectedHash}，当前为 ${currentHash}`,
          currentHash,
          ...(currentRevision !== undefined ? { currentRevision } : {}),
        }
      }
      if (options.expectedRevision !== undefined && currentRevision !== options.expectedRevision) {
        return {
          ok: false,
          code: 'REVISION_CONFLICT',
          message: `文档版本冲突：期望 ${options.expectedRevision}，当前为 ${currentRevision ?? '<无>'}`,
          currentHash,
          ...(currentRevision !== undefined ? { currentRevision } : {}),
        }
      }
    }
  }

  let serialized: string
  let revision: string | undefined
  try {
    if (typeof contentOrDoc === 'string') {
      serialized = contentOrDoc
      revision = extractRevisionFromJson(contentOrDoc)
    } else {
      serialized = JSON.stringify(contentOrDoc, null, 2)
      revision = extractRevisionFromObject(contentOrDoc)
    }
  } catch (err) {
    return {
      ok: false,
      code: 'WRITE_FAILED',
      message: `序列化文档失败: ${err instanceof Error ? err.message : String(err)}`,
    }
  }

  try {
    const hash = await atomicWriteFile(filePath, serialized)
    return {
      ok: true,
      path: filePath,
      hash,
      ...(revision !== undefined ? { revision } : {}),
    }
  } catch (err) {
    return {
      ok: false,
      code: 'WRITE_FAILED',
      message: `原子写入失败: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}

/**
 * Atomically write UTF-8 text content (e.g. SVG / HTML / CSV / Markdown exports).
 */
export async function writeTextAtomic(
  filePath: string,
  content: string,
): Promise<{ ok: true; hash: string }> {
  try {
    const hash = await atomicWriteFile(filePath, content)
    return { ok: true, hash }
  } catch (err) {
    throw new DshToolError({
      code: 'WRITE_FAILED',
      message: `原子写入文本失败: ${err instanceof Error ? err.message : String(err)}`,
      path: filePath,
      cause: err,
    })
  }
}
