import * as fs from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computeDocumentHash, writeDocumentAtomic, writeTextAtomic } from './atomic.js'

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    mkdir: vi.fn(actual.mkdir),
    open: vi.fn(actual.open),
    readFile: vi.fn(actual.readFile),
    rename: vi.fn(actual.rename),
    rm: vi.fn(actual.rm),
  }
})

function fakeHandle(overrides: Partial<FileHandle> = {}): FileHandle {
  return {
    writeFile: vi.fn().mockResolvedValue(undefined),
    sync: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as FileHandle
}

describe('atomic writes: additional edge cases', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('hashes empty, Unicode, and large text deterministically', () => {
    expect(computeDocumentHash('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    )
    expect(computeDocumentHash('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
    expect(computeDocumentHash('电气图 ⚡')).toBe(computeDocumentHash('电气图 ⚡'))
    expect(computeDocumentHash('x'.repeat(2 * 1024 * 1024))).toMatch(/^[a-f0-9]{64}$/)
  })

  it('creates nested directories, overwrites files, and accepts empty text', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-extra-'))
    try {
      const target = join(dir, 'a', 'b', 'export.svg')
      expect(await writeTextAtomic(target, '<svg>first</svg>')).toEqual({
        ok: true,
        hash: computeDocumentHash('<svg>first</svg>'),
      })
      expect(await writeTextAtomic(target, '')).toEqual({
        ok: true,
        hash: computeDocumentHash(''),
      })
      expect(await fs.readFile(target, 'utf8')).toBe('')
      expect(
        (await fs.readdir(join(dir, 'a', 'b'))).filter((name) => name.startsWith('.tmp-')),
      ).toEqual([])
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('writes string documents and extracts only valid string revisions', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-revisions-'))
    try {
      const withRevision = await writeDocumentAtomic(
        join(dir, 'with.json'),
        '{"metadata":{"revision":"r1"}}',
      )
      expect(withRevision).toMatchObject({ ok: true, revision: 'r1' })

      const withoutRevision = [
        'not-json',
        'null',
        '[]',
        '{"metadata":null}',
        '{"metadata":[]}',
        '{"metadata":{"revision":42}}',
      ]
      for (const [index, content] of withoutRevision.entries()) {
        const result = await writeDocumentAtomic(join(dir, `without-${index}.json`), content)
        expect(result.ok).toBe(true)
        expect(result).not.toHaveProperty('revision')
      }

      const objectResult = await writeDocumentAtomic(join(dir, 'object.json'), {
        metadata: { revision: 'object-r1' },
      })
      expect(objectResult).toMatchObject({ ok: true, revision: 'object-r1' })
      const objectWithoutRevision = await writeDocumentAtomic(join(dir, 'object-no-rev.json'), {
        metadata: null,
      })
      expect(objectWithoutRevision).not.toHaveProperty('revision')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('returns WRITE_FAILED for serialization errors without touching the filesystem', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-serialization-'))
    try {
      const circular: Record<string, unknown> = {}
      circular.self = circular
      await expect(
        writeDocumentAtomic(join(dir, 'circular.json'), circular),
      ).resolves.toMatchObject({
        ok: false,
        code: 'WRITE_FAILED',
        message: expect.stringContaining('序列化文档失败'),
      })
      await expect(
        writeDocumentAtomic(join(dir, 'bigint.json'), { value: 1n }),
      ).resolves.toMatchObject({ ok: false, code: 'WRITE_FAILED' })
      expect(await fs.readdir(dir)).toEqual([])
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('allows optimistic writes to missing files and reports missing current revisions', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-optimistic-'))
    try {
      const missing = join(dir, 'missing.json')
      await expect(
        writeDocumentAtomic(missing, '{"metadata":{"revision":"new"}}', {
          expectedHash: 'expected',
          expectedRevision: 'old',
        }),
      ).resolves.toMatchObject({ ok: true, revision: 'new' })

      const noRevision = join(dir, 'no-revision.json')
      await fs.writeFile(noRevision, '{"title":"original"}', 'utf8')
      const conflict = await writeDocumentAtomic(noRevision, '{"title":"changed"}', {
        expectedRevision: 'old',
      })
      expect(conflict).toMatchObject({ ok: false, code: 'REVISION_CONFLICT' })
      expect(conflict).not.toHaveProperty('currentRevision')
      expect(await fs.readFile(noRevision, 'utf8')).toBe('{"title":"original"}')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('returns WRITE_FAILED when reading the existing target fails', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-read-error-'))
    try {
      vi.mocked(fs.readFile).mockRejectedValueOnce(
        Object.assign(new Error('permission denied'), { code: 'EACCES' }),
      )
      await expect(
        writeDocumentAtomic(join(dir, 'doc.json'), '{}', { expectedHash: 'x' }),
      ).resolves.toMatchObject({
        ok: false,
        code: 'WRITE_FAILED',
        message: expect.stringContaining('读取目标文件失败'),
      })

      vi.mocked(fs.readFile).mockRejectedValueOnce('non-error failure')
      await expect(
        writeDocumentAtomic(join(dir, 'doc.json'), '{}', { expectedRevision: 'x' }),
      ).resolves.toMatchObject({
        ok: false,
        code: 'WRITE_FAILED',
        message: expect.stringContaining('non-error failure'),
      })
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('wraps directory creation failures in DshToolError for text writes', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-mkdir-error-'))
    try {
      vi.mocked(fs.mkdir).mockRejectedValueOnce(
        Object.assign(new Error('read-only filesystem'), { code: 'EROFS' }),
      )
      await expect(writeTextAtomic(join(dir, 'blocked', 'out.txt'), 'x')).rejects.toMatchObject({
        name: 'DshToolError',
        code: 'WRITE_FAILED',
        path: join(dir, 'blocked', 'out.txt'),
      })
      vi.mocked(fs.mkdir).mockRejectedValueOnce(
        Object.assign(new Error('read-only filesystem'), { code: 'EROFS' }),
      )
      await expect(
        writeDocumentAtomic(join(dir, 'blocked', 'out.json'), '{}'),
      ).resolves.toMatchObject({ ok: false, code: 'WRITE_FAILED' })
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('cleans up temporary files when opening or writing fails', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-open-error-'))
    try {
      vi.mocked(fs.open).mockRejectedValueOnce(
        Object.assign(new Error('denied'), { code: 'EACCES' }),
      )
      await expect(writeTextAtomic(join(dir, 'out.txt'), 'x')).rejects.toMatchObject({
        code: 'WRITE_FAILED',
      })

      const brokenHandle = fakeHandle({
        writeFile: vi.fn().mockRejectedValue(new Error('disk full')),
      } as Partial<FileHandle>)
      vi.mocked(fs.open).mockResolvedValueOnce(brokenHandle)
      await expect(writeTextAtomic(join(dir, 'out.txt'), 'x')).rejects.toMatchObject({
        code: 'WRITE_FAILED',
      })
      expect(brokenHandle.close).toHaveBeenCalled()
      expect((await fs.readdir(dir)).filter((name) => name.startsWith('.tmp-'))).toEqual([])
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it.each(['EINVAL', 'ENOTSUP', 'EROFS', 'EBADF'])('ignores fsync error %s', async (code) => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-fsync-'))
    try {
      const handle = fakeHandle({
        sync: vi.fn().mockRejectedValue(Object.assign(new Error('fsync unsupported'), { code })),
      } as Partial<FileHandle>)
      vi.mocked(fs.open).mockResolvedValueOnce(handle)
      vi.mocked(fs.rename).mockResolvedValueOnce(undefined)
      await expect(writeTextAtomic(join(dir, 'out.txt'), 'x')).resolves.toEqual({
        ok: true,
        hash: computeDocumentHash('x'),
      })
      expect(handle.sync).toHaveBeenCalledOnce()
      expect(handle.close).toHaveBeenCalledOnce()
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('does not ignore unexpected fsync errors and still closes the handle', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-fsync-error-'))
    try {
      const handle = fakeHandle({
        sync: vi.fn().mockRejectedValue(new Error('fsync failed')),
      } as Partial<FileHandle>)
      vi.mocked(fs.open).mockResolvedValueOnce(handle)
      await expect(writeTextAtomic(join(dir, 'out.txt'), 'x')).rejects.toMatchObject({
        code: 'WRITE_FAILED',
        message: expect.stringContaining('fsync failed'),
      })
      expect(handle.close).toHaveBeenCalled()
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('cleans up after close and rename failures, even if cleanup also fails', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-atomic-rename-error-'))
    try {
      const closeFailure = fakeHandle({
        close: vi.fn().mockRejectedValue(new Error('close failed')),
      } as Partial<FileHandle>)
      vi.mocked(fs.open).mockResolvedValueOnce(closeFailure)
      await expect(writeTextAtomic(join(dir, 'close.txt'), 'x')).rejects.toMatchObject({
        code: 'WRITE_FAILED',
        message: expect.stringContaining('close failed'),
      })

      vi.mocked(fs.rename).mockRejectedValueOnce(new Error('rename failed'))
      await expect(writeTextAtomic(join(dir, 'rename.txt'), 'x')).rejects.toMatchObject({
        code: 'WRITE_FAILED',
        message: expect.stringContaining('rename failed'),
      })
      expect((await fs.readdir(dir)).filter((name) => name.startsWith('.tmp-'))).toEqual([])

      vi.mocked(fs.open).mockRejectedValueOnce(new Error('open failed'))
      vi.mocked(fs.rm).mockRejectedValueOnce(new Error('cleanup failed'))
      await expect(writeTextAtomic(join(dir, 'cleanup.txt'), 'x')).rejects.toThrow(/open failed/)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})
