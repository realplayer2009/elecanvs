import { createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { realpathSync } from 'node:fs'
import { access, mkdir, open, readFile, realpath, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { validateDocument, type ElecanvsDocument } from '@elecanvs/ir'
import { OperationError } from './errors.js'
import type { ServerOptions } from './types.js'

export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex')
}

export class Workspace {
  readonly root: string
  readonly readOnly: boolean

  constructor(options: ServerOptions = {}) {
    // Canonicalize root too (e.g. macOS /var -> /private/var) before comparing realpaths.
    this.root = realpathSync(
      path.resolve(options.root ?? process.env.ELECANVS_MCP_ROOT ?? process.cwd()),
    )
    this.readOnly = options.readOnly ?? process.env.ELECANVS_MCP_READ_ONLY === '1'
  }

  /** Resolve a user path and verify every existing ancestor stays under root (including symlinks). */
  async resolvePath(input: string): Promise<string> {
    if (!input || input.trim() === '') {
      throw new OperationError('INVALID_PATH', '路径不能为空', { path: input })
    }
    const candidate = path.isAbsolute(input)
      ? path.normalize(input)
      : path.resolve(this.root, input)
    const relative = path.relative(this.root, candidate)
    if (
      relative === '' ||
      (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
    ) {
      // Check the nearest existing ancestor through realpath to prevent symlink escapes.
      let cursor = candidate
      const suffix: string[] = []
      for (;;) {
        try {
          const real = await realpath(cursor)
          const resolved = path.join(real, ...suffix)
          const realRelative = path.relative(this.root, resolved)
          if (
            realRelative === '' ||
            realRelative === '..' ||
            realRelative.startsWith(`..${path.sep}`) ||
            path.isAbsolute(realRelative)
          ) {
            throw new OperationError('PATH_OUTSIDE_ROOT', '路径解析到工作区 root 之外', {
              path: input,
              suggestion: '请使用 root 内的相对路径，不要通过符号链接指向外部目录。',
            })
          }
          return resolved
        } catch (error) {
          if (error instanceof OperationError) throw error
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          const parent = path.dirname(cursor)
          if (parent === cursor) throw error
          suffix.unshift(path.basename(cursor))
          cursor = parent
        }
      }
    }
    throw new OperationError('PATH_OUTSIDE_ROOT', '路径超出工作区 root', {
      path: input,
      suggestion: '请使用 root 内的相对路径，不要使用 .. 越界。',
    })
  }

  relativePath(absolute: string): string {
    const relative = path.relative(this.root, absolute)
    return relative.split(path.sep).join('/') || '.'
  }

  assertWritable(): void {
    if (this.readOnly) {
      throw new OperationError('READ_ONLY', '服务器运行在只读模式，拒绝写入')
    }
  }

  async readText(input: string): Promise<{ absolute: string; text: string; hash: string }> {
    const absolute = await this.resolvePath(input)
    try {
      const text = await readFile(absolute, 'utf8')
      return { absolute, text, hash: sha256(text) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new OperationError('FILE_NOT_FOUND', '文件不存在', { path: input })
      }
      throw error
    }
  }

  async loadDocument(input: string): Promise<{
    absolute: string
    text: string
    hash: string
    doc: ElecanvsDocument
  }> {
    const loaded = await this.readText(input)
    let parsed: unknown
    try {
      parsed = JSON.parse(loaded.text)
    } catch (error) {
      throw new OperationError('INVALID_JSON', '文件不是有效 JSON', {
        path: input,
        message: error instanceof Error ? error.message : String(error),
      })
    }
    const validation = validateDocument(parsed)
    if (!validation.valid || !validation.document) {
      throw new OperationError('INVALID_DOCUMENT', '文件不是合法 ElecanvsDocument', {
        path: input,
        issues: validation.issues,
      })
    }
    return { ...loaded, doc: validation.document }
  }

  checkConcurrency(
    currentHash: string,
    doc: ElecanvsDocument,
    expectedHash?: string,
    expectedRevision?: string,
  ): void {
    const currentRevision = doc.metadata.revision
    if (expectedHash !== undefined && expectedHash !== currentHash) {
      throw new OperationError('HASH_CONFLICT', '文件哈希与 expectedHash 不匹配', {
        currentHash,
        expectedHash,
        written: false,
      })
    }
    if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
      throw new OperationError('REVISION_CONFLICT', '文档版本与 expectedRevision 不匹配', {
        currentRevision,
        expectedRevision,
        written: false,
      })
    }
  }

  async exists(absolute: string): Promise<boolean> {
    try {
      await access(absolute, fsConstants.F_OK)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }

  async writeDocument(
    input: string,
    doc: ElecanvsDocument,
    options: { overwrite?: boolean; expectedHash?: string; expectedRevision?: string } = {},
  ): Promise<{ outPath: string; hash: string; revision?: string; bytes: number }> {
    this.assertWritable()
    const absolute = await this.resolvePath(input)
    const currentHash = await this.hashIfExists(absolute)
    if (currentHash !== null && options.overwrite !== true) {
      throw new OperationError('FILE_EXISTS', '目标文件已存在', { path: input })
    }
    if (currentHash !== null) {
      const loaded = await this.loadDocument(absolute)
      this.checkConcurrency(loaded.hash, loaded.doc, options.expectedHash, options.expectedRevision)
    } else if (options.expectedHash !== undefined || options.expectedRevision !== undefined) {
      throw new OperationError('FILE_NOT_FOUND', '目标文件不存在，无法校验并发版本', {
        path: input,
      })
    }
    const text = `${JSON.stringify(doc, null, 2)}\n`
    const hash = sha256(text)
    await mkdir(path.dirname(absolute), { recursive: true })
    const temporary = path.join(
      path.dirname(absolute),
      `.${path.basename(absolute)}.${process.pid}.${Date.now()}.tmp`,
    )
    try {
      const handle = await open(temporary, 'wx')
      try {
        await handle.writeFile(text, 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      // The target could appear after the preflight; never silently overwrite in create mode.
      if (options.overwrite !== true && (await this.exists(absolute))) {
        throw new OperationError('FILE_EXISTS', '目标文件已存在', { path: input })
      }
      await rename(temporary, absolute)
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
    return {
      outPath: this.relativePath(absolute),
      hash,
      revision: doc.metadata.revision,
      bytes: Buffer.byteLength(text),
    }
  }

  async writeText(
    input: string,
    text: string,
    options: { overwrite?: boolean } = {},
  ): Promise<{ outPath: string; hash: string; bytes: number }> {
    this.assertWritable()
    const absolute = await this.resolvePath(input)
    if (options.overwrite !== true && (await this.exists(absolute))) {
      throw new OperationError('FILE_EXISTS', '目标文件已存在', { path: input })
    }
    await mkdir(path.dirname(absolute), { recursive: true })
    const temporary = path.join(
      path.dirname(absolute),
      `.${path.basename(absolute)}.${process.pid}.${Date.now()}.tmp`,
    )
    try {
      const handle = await open(temporary, 'wx')
      try {
        await handle.writeFile(text, 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      if (options.overwrite !== true && (await this.exists(absolute))) {
        throw new OperationError('FILE_EXISTS', '目标文件已存在', { path: input })
      }
      await rename(temporary, absolute)
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
    return {
      outPath: this.relativePath(absolute),
      hash: sha256(text),
      bytes: Buffer.byteLength(text),
    }
  }

  private async hashIfExists(absolute: string): Promise<string | null> {
    try {
      return sha256(await readFile(absolute))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }
}

export async function assertRegularFile(absolute: string): Promise<void> {
  const info = await stat(absolute)
  if (!info.isFile()) throw new OperationError('NOT_A_FILE', '目标不是普通文件', { path: absolute })
}
