import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { loadDoc } from './document.js'

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    readFile: vi.fn(actual.readFile),
  }
})

describe('loadDoc: additional file error branches', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('loads a valid document without a revision', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-document-no-revision-'))
    try {
      const doc = structuredClone(SAMPLE_10KV_SECONDARY)
      delete doc.metadata.revision
      await fs.writeFile(join(dir, 'doc.elecanvs.json'), JSON.stringify(doc), 'utf8')
      const loaded = await loadDoc(dir, 'doc.elecanvs.json')
      expect(loaded.doc.id).toBe(doc.id)
      expect(loaded).not.toHaveProperty('revision')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('maps missing files and non-directory path components to FILE_NOT_FOUND', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-document-missing-'))
    try {
      await expect(loadDoc(dir, 'missing.elecanvs.json')).rejects.toMatchObject({
        code: 'FILE_NOT_FOUND',
        actual: 'ENOENT',
      })
      await fs.writeFile(join(dir, 'plain.txt'), 'x', 'utf8')
      await expect(loadDoc(dir, 'plain.txt/child.json')).rejects.toMatchObject({
        code: 'FILE_NOT_FOUND',
        actual: 'ENOTDIR',
      })
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('reports directories as FILE_READ_FAILED with an EISDIR cause', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-document-directory-'))
    try {
      await fs.mkdir(join(dir, 'folder.elecanvs.json'))
      await expect(loadDoc(dir, 'folder.elecanvs.json')).rejects.toMatchObject({
        code: 'FILE_READ_FAILED',
        actual: 'EISDIR',
        suggestion: expect.stringContaining('补全'),
      })
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('wraps permission errors and non-Error thrown values as FILE_READ_FAILED', async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'elecanvs-document-read-error-'))
    try {
      vi.mocked(fs.readFile).mockRejectedValueOnce(
        Object.assign(new Error('permission denied'), { code: 'EACCES' }),
      )
      await expect(loadDoc(dir, 'doc.json')).rejects.toMatchObject({
        code: 'FILE_READ_FAILED',
        actual: 'EACCES',
        message: expect.stringContaining('permission denied'),
      })

      vi.mocked(fs.readFile).mockRejectedValueOnce('unexpected read failure')
      await expect(loadDoc(dir, 'doc.json')).rejects.toMatchObject({
        code: 'FILE_READ_FAILED',
        actual: 'unknown',
        message: expect.stringContaining('unexpected read failure'),
      })
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})
