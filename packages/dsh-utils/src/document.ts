/**
 * Shared loader for validated `.elecanvs.json` documents.
 */

import { readFile, stat } from 'node:fs/promises'
import { validateDocument, validateDocumentIntegrity } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { computeDocumentHash } from './atomic.js'
import { DshToolError } from './errors.js'
import { DEFAULT_MAX_DOCUMENT_BYTES } from './limits.js'
import { assertSafePath } from './paths.js'

export interface LoadedDocument {
  absPath: string
  doc: ElecanvsDocument
  hash: string
  revision?: string
}

export interface LoadDocOptions {
  /** Read-only diagnostics may inspect invalid references instead of refusing to open. */
  allowIntegrityIssues?: boolean
  /** Maximum document file size in bytes (defaults to 16 MiB). */
  maxBytes?: number
}

/**
 * Safely resolve `filePath` inside `rootDir`, read UTF-8 content, parse JSON,
 * validate against `@elecanvs/ir`, and return document + SHA-256 hash + revision.
 */
export async function loadDoc(
  rootDir: string,
  filePath: string,
  options: LoadDocOptions = {},
): Promise<LoadedDocument> {
  const absPath = assertSafePath(rootDir, filePath)
  const maxBytes =
    options.maxBytes && options.maxBytes > 0 ? options.maxBytes : DEFAULT_MAX_DOCUMENT_BYTES
  try {
    const info = await stat(absPath)
    if (info.isFile() && info.size > maxBytes) {
      throw new DshToolError({
        code: 'FILE_TOO_LARGE',
        message: `文档超过 ${maxBytes} 字节上限: ${filePath}`,
        path: filePath,
        expected: `不超过 ${maxBytes} 字节的 .elecanvs.json`,
        actual: `${info.size} bytes`,
        suggestion: '请拆分图纸或移除不必要的内嵌资源后重试',
      })
    }
  } catch (err) {
    if (err instanceof DshToolError) throw err
    // Let readFile below produce the canonical missing/directory/permission error.
  }
  let raw: string
  try {
    raw = await readFile(absPath, 'utf8')
  } catch (err) {
    const errCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : undefined
    if (errCode === 'ENOENT' || errCode === 'ENOTDIR') {
      throw new DshToolError({
        code: 'FILE_NOT_FOUND',
        message: `文件不存在: ${filePath}`,
        path: filePath,
        expected: '工作区内存在的 .elecanvs.json 文件',
        actual: errCode,
        suggestion: '请先用文件列表确认路径拼写；相对路径以 rootDir 为基准',
        cause: err,
      })
    }
    if (errCode === 'EISDIR') {
      throw new DshToolError({
        code: 'FILE_READ_FAILED',
        message: `目标是目录而非文件: ${filePath}`,
        path: filePath,
        expected: '一个 .elecanvs.json 文件',
        actual: 'EISDIR',
        suggestion: '请在目录后补全具体的 .elecanvs.json 文件名',
        cause: err,
      })
    }
    if (errCode === 'EACCES' || errCode === 'EPERM' || errCode === 'EROFS') {
      throw new DshToolError({
        code: 'PERMISSION_DENIED',
        message: `没有读取权限: ${filePath}`,
        path: filePath,
        expected: '工作区内可读的 UTF-8 文件',
        actual: errCode,
        suggestion: '请检查文件权限后重试',
        cause: err,
      })
    }
    throw new DshToolError({
      code: 'FILE_READ_FAILED',
      message: `读取文件失败: ${filePath}`,
      path: filePath,
      expected: '工作区内可读的 UTF-8 文件',
      actual: errCode ?? 'unknown',
      suggestion: '请检查文件权限与编码后重试',
      cause: err,
    })
  }
  const hash = computeDocumentHash(raw)

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new DshToolError({
      code: 'DOCUMENT_INVALID',
      message: '无效的 JSON 文档（JSON 语法错误）',
      path: filePath,
      expected: '合法的 UTF-8 JSON 文本',
      actual: err instanceof Error ? err.name : 'parse error',
      suggestion: '请确认文件是合法的 UTF-8 JSON 格式（不要包含注释或尾随逗号）',
      cause: err,
    })
  }

  const res = validateDocument(parsed)
  if (!res.valid || !res.document) {
    throw new DshToolError({
      code: 'DOCUMENT_INVALID',
      message: `无效的 elecanvs 文档: ${res.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`,
      path: filePath,
      expected: '通过 @elecanvs/ir validateDocument 校验的 ElecanvsDocument',
      actual: `${res.issues.length} 项结构问题（首项 ${res.issues[0]?.path ?? '?'}）`,
      suggestion: '请先修复文档结构问题后再重试；可从 examples/ 复制一份合法示例重新开始',
    })
  }

  const integrity = validateDocumentIntegrity(res.document)
  if (!integrity.valid && !options.allowIntegrityIssues) {
    throw new DshToolError({
      code: 'DOCUMENT_INVALID',
      message: `无效的 elecanvs 文档（引用完整性）: ${integrity.issues
        .map((i) => `${i.path}: ${i.message}`)
        .join('; ')}`,
      path: filePath,
      expected: '通过 @elecanvs/ir validateDocumentIntegrity 校验的 ElecanvsDocument',
      actual: `${integrity.issues.length} 项引用完整性问题（首项 ${integrity.issues[0]?.path ?? '?'}）`,
      suggestion: '请修复悬空设备/端口/网络引用后再重试；可从 examples/ 复制合法示例重新开始',
    })
  }

  const revision =
    typeof res.document.metadata?.revision === 'string' ? res.document.metadata.revision : undefined

  return {
    absPath,
    doc: res.document,
    hash,
    ...(revision !== undefined ? { revision } : {}),
  }
}
