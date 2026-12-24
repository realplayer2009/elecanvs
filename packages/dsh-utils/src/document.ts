/**
 * Shared loader for validated `.elecanvs.json` documents.
 */

import { readFile } from 'node:fs/promises'
import { validateDocument } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { computeDocumentHash } from './atomic.js'
import { DshToolError } from './errors.js'
import { assertSafePath } from './paths.js'

export interface LoadedDocument {
  absPath: string
  doc: ElecanvsDocument
  hash: string
  revision?: string
}

/**
 * Safely resolve `filePath` inside `rootDir`, read UTF-8 content, parse JSON,
 * validate against `@elecanvs/ir`, and return document + SHA-256 hash + revision.
 */
export async function loadDoc(rootDir: string, filePath: string): Promise<LoadedDocument> {
  const absPath = assertSafePath(rootDir, filePath)
  const raw = await readFile(absPath, 'utf8')
  const hash = computeDocumentHash(raw)

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new DshToolError({
      code: 'DOCUMENT_INVALID',
      message: `无效的 JSON 文档: ${err instanceof Error ? err.message : String(err)}`,
      path: filePath,
      suggestion: '请确认文件是合法的 UTF-8 JSON 格式',
      cause: err,
    })
  }

  const res = validateDocument(parsed)
  if (!res.valid || !res.document) {
    throw new DshToolError({
      code: 'DOCUMENT_INVALID',
      message: `无效的 elecanvs 文档: ${res.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`,
      path: filePath,
      suggestion: '请先修复文档结构问题后再重试',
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
