import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { classifyFsError, WriteGateway } from './gateway.js'
import { loadDoc } from './document.js'

function sampleDoc() {
  return JSON.parse(JSON.stringify(SAMPLE_10KV_SECONDARY)) as typeof SAMPLE_10KV_SECONDARY
}

describe('WriteGateway size and filesystem hardening', () => {
  it('rejects oversized output before writing or backing up', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-size-'))
    try {
      const gateway = new WriteGateway({ rootDir: dir, maxDocumentBytes: 32, maxTextBytes: 8 })
      const docResult = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: sampleDoc(),
        mode: 'create',
      })
      expect(docResult).toMatchObject({ ok: false, code: 'OUTPUT_TOO_LARGE' })
      expect(docResult.message).not.toContain(dir)

      const textResult = await gateway.writeText({
        tool: 'test_export',
        path: 'out.txt',
        content: '123456789',
        allowedExtensions: ['.txt'],
      })
      expect(textResult).toMatchObject({ ok: false, code: 'OUTPUT_TOO_LARGE' })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('refuses to overwrite a target larger than the configured limit', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-target-size-'))
    try {
      const file = join(dir, 'doc.elecanvs.json')
      const original = JSON.stringify(sampleDoc(), null, 2)
      await writeFile(file, `${original}${' '.repeat(100)}`, 'utf8')
      const gateway = new WriteGateway({
        rootDir: dir,
        maxDocumentBytes: Buffer.byteLength(original, 'utf8') + 10,
        maxTextBytes: 3,
      })

      expect(
        await gateway.writeDocument({
          tool: 'test_tool',
          path: 'doc.elecanvs.json',
          document: sampleDoc(),
          mode: 'mutation',
          expectedHash: 'x',
        }),
      ).toMatchObject({ ok: false, code: 'FILE_TOO_LARGE' })
      expect(await readFile(file, 'utf8')).toBe(`${original}${' '.repeat(100)}`)

      await writeFile(join(dir, 'out.txt'), '1234', 'utf8')
      expect(
        await gateway.writeText({
          tool: 'test_export',
          path: 'out.txt',
          content: 'x',
          allowedExtensions: ['.txt'],
          mode: 'create',
          overwrite: true,
          expectedHash: 'x',
        }),
      ).toMatchObject({ ok: false, code: 'FILE_TOO_LARGE' })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('maps permission errors to PERMISSION_DENIED without host paths', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-permission-'))
    try {
      const file = join(dir, 'doc.elecanvs.json')
      const original = JSON.stringify(sampleDoc(), null, 2)
      await writeFile(file, original, 'utf8')
      await chmod(file, 0o000)
      const gateway = new WriteGateway({ rootDir: dir })
      const result = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: sampleDoc(),
        mode: 'mutation',
        expectedHash: 'x',
      })
      expect(result).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' })
      expect(result.message).not.toContain(dir)
      await chmod(file, 0o644)
      expect(await readFile(file, 'utf8')).toBe(original)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects writing through a symlink that escapes rootDir', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-symlink-'))
    const outside = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-outside-'))
    try {
      const secret = join(outside, 'secret.txt')
      await writeFile(secret, 'original', 'utf8')
      await symlink(secret, join(dir, 'link.txt'))
      const gateway = new WriteGateway({ rootDir: dir })
      expect(
        await gateway.writeText({
          tool: 'test_export',
          path: 'link.txt',
          content: 'overwritten',
          allowedExtensions: ['.txt'],
          mode: 'create',
          overwrite: true,
          expectedHash: 'x',
        }),
      ).toMatchObject({ ok: false, code: 'PATH_OUTSIDE_ROOT' })
      expect(await readFile(secret, 'utf8')).toBe('original')
    } finally {
      await rm(dir, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('classifies errno failures for structured tool errors', () => {
    expect(classifyFsError({ code: 'EACCES' })).toBe('PERMISSION_DENIED')
    expect(classifyFsError({ code: 'EROFS' })).toBe('PERMISSION_DENIED')
    expect(classifyFsError({ code: 'ENOSPC' })).toBe('DISK_FULL')
    expect(classifyFsError({ code: 'EDQUOT' })).toBe('DISK_FULL')
    expect(classifyFsError({ code: 'EIO' })).toBe('WRITE_FAILED')
    expect(classifyFsError(new Error('disk full'))).toBe('WRITE_FAILED')
  })
})

describe('loadDoc size and message hardening', () => {
  it('rejects documents above maxBytes and hides JSON parser details', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-loaddoc-hardening-'))
    try {
      await writeFile(join(dir, 'large.elecanvs.json'), JSON.stringify(sampleDoc()), 'utf8')
      await expect(loadDoc(dir, 'large.elecanvs.json', { maxBytes: 10 })).rejects.toMatchObject({
        code: 'FILE_TOO_LARGE',
        message: '文档超过 10 字节上限: large.elecanvs.json',
      })

      await writeFile(join(dir, 'bad.elecanvs.json'), '{bad', 'utf8')
      const error = await loadDoc(dir, 'bad.elecanvs.json').catch((err: unknown) => err)
      expect(error).toMatchObject({
        code: 'DOCUMENT_INVALID',
        message: '无效的 JSON 文档（JSON 语法错误）',
      })
      expect(String((error as Error).message)).not.toContain('position')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
