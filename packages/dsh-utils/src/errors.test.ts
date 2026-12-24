import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DshToolError,
  formatDshToolError,
  loadDoc,
  normalizeToolError,
  toModelErrorMessage,
} from './index.js'

describe('structured tool errors', () => {
  it('formats code, path, expected, actual and suggestion into one line', () => {
    const err = new DshToolError({
      code: 'FILE_NOT_FOUND',
      message: '文件不存在: a.elecanvs.json',
      path: 'a.elecanvs.json',
      expected: '存在的文件',
      actual: 'ENOENT',
      suggestion: '请检查路径',
    })
    expect(formatDshToolError(err)).toBe(
      '[FILE_NOT_FOUND] 文件不存在: a.elecanvs.json | path=a.elecanvs.json | expected=存在的文件 | actual=ENOENT | suggestion=请检查路径',
    )
    const bare = new DshToolError({ code: 'INTERNAL_ERROR', message: 'boom' })
    expect(formatDshToolError(bare)).toBe('[INTERNAL_ERROR] boom')
  })

  it('normalizes a DshToolError once and wraps unknown errors with fallback context', () => {
    const original = new DshToolError({
      code: 'PATH_OUTSIDE_ROOT',
      message: '路径越界: ../x',
      path: '../x',
      suggestion: '使用相对路径',
    })
    const normalized = normalizeToolError(original)
    expect(normalized).toBeInstanceOf(DshToolError)
    expect(normalized.code).toBe('PATH_OUTSIDE_ROOT')
    expect(normalized.message).toBe(
      '[PATH_OUTSIDE_ROOT] 路径越界: ../x | path=../x | suggestion=使用相对路径',
    )
    expect(normalized.message.match(/\[PATH_OUTSIDE_ROOT\]/g)).toHaveLength(1)
    expect(normalized.path).toBe('../x')
    expect(normalized.suggestion).toBe('使用相对路径')

    const wrapped = normalizeToolError(new TypeError('cannot read x'), {
      code: 'FILE_READ_FAILED',
      path: 'x.json',
    })
    expect(wrapped.code).toBe('FILE_READ_FAILED')
    expect(wrapped.message).toBe(
      '[FILE_READ_FAILED] cannot read x | path=x.json | suggestion=请检查参数与工作区状态后重试；若问题持续，请报告工具名与输入参数',
    )
    expect(toModelErrorMessage('plain string')).toContain('[INTERNAL_ERROR] plain string')
  })

  it('maps missing files, directories, invalid JSON and schema violations in loadDoc', async () => {
    const root = await mkdtemp(join(tmpdir(), 'elecanvs-err-root-'))
    try {
      await writeFile(join(root, 'bad.json'), '{ not json', 'utf8')
      await writeFile(join(root, 'empty.json'), '{}', 'utf8')
      await mkdir(join(root, 'dir'))

      await expect(loadDoc(root, 'missing.elecanvs.json')).rejects.toMatchObject({
        code: 'FILE_NOT_FOUND',
        path: 'missing.elecanvs.json',
        expected: '工作区内存在的 .elecanvs.json 文件',
        actual: 'ENOENT',
      })
      try {
        await loadDoc(root, 'missing.elecanvs.json')
      } catch (err) {
        expect(err).toBeInstanceOf(DshToolError)
        const message = formatDshToolError(err as DshToolError)
        expect(message).toContain('[FILE_NOT_FOUND]')
        expect(message).toContain('path=missing.elecanvs.json')
        expect(message).toContain('suggestion=')
      }

      await expect(loadDoc(root, 'dir')).rejects.toMatchObject({
        code: 'FILE_READ_FAILED',
        actual: 'EISDIR',
      })

      await expect(loadDoc(root, 'bad.json')).rejects.toMatchObject({
        code: 'DOCUMENT_INVALID',
        path: 'bad.json',
        expected: '合法的 UTF-8 JSON 文本',
      })

      try {
        await loadDoc(root, 'empty.json')
        throw new Error('expected loadDoc to fail')
      } catch (err) {
        const e = err as DshToolError
        expect(e).toBeInstanceOf(DshToolError)
        expect(e.code).toBe('DOCUMENT_INVALID')
        expect(e.expected).toContain('validateDocument')
        expect(e.actual).toMatch(/项结构问题/)
        expect(e.suggestion).toContain('examples/')
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
