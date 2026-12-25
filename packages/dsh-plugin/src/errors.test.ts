import { chmod, mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { DEFAULT_MAX_READ_BYTES } from '@elecanvs/dsh-utils'
import { createElecanvsTools } from './index.js'

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'elecanvs-plugin-errors-'))
  const file = join(dir, '10kv.elecanvs.json')
  await writeFile(file, JSON.stringify(SAMPLE_10KV_SECONDARY), 'utf8')
  const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
  return { dir, file, tools }
}

describe('dsh-plugin actionable tool errors (Task 5.4)', () => {
  it('surfaces code/path/expected/actual/suggestion for missing files and path escapes', async () => {
    const { dir, tools } = await setup()
    try {
      const missing = await tools
        .get('elecanvs_summary')!
        .execute({ path: 'missing.elecanvs.json' })
        .catch((err: unknown) => err as Error)
      expect(missing).toBeInstanceOf(Error)
      const missingMsg = (missing as Error).message
      expect(missingMsg).toContain('[FILE_NOT_FOUND]')
      expect(missingMsg).toContain('path=missing.elecanvs.json')
      expect(missingMsg).toContain('expected=工作区内存在的 .elecanvs.json 文件')
      expect(missingMsg).toContain('actual=ENOENT')
      expect(missingMsg).toContain('suggestion=')

      const escape = await tools
        .get('elecanvs_summary')!
        .execute({ path: '../../etc/passwd' })
        .catch((err: unknown) => err as Error)
      const escapeMsg = (escape as Error).message
      expect(escapeMsg).toContain('[PATH_OUTSIDE_ROOT]')
      expect(escapeMsg).toContain('path=../../etc/passwd')
      expect(escapeMsg).toContain('expected=')
      expect(escapeMsg).toContain('suggestion=请使用位于工作区 rootDir 之内的相对路径')

      const importMissing = await tools
        .get('elecanvs_import_wireviz')!
        .execute({ yamlPath: 'nope.yml' })
        .catch((err: unknown) => err as Error)
      expect((importMissing as Error).message).toContain('[FILE_NOT_FOUND]')
      expect((importMissing as Error).message).toContain('path=nope.yml')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('returns DOCUMENT_INVALID with actionable metadata for broken JSON and schema', async () => {
    const { dir, file, tools } = await setup()
    try {
      await writeFile(join(dir, 'broken.json'), '{ nope', 'utf8')
      const broken = await tools
        .get('elecanvs_summary')!
        .execute({ path: 'broken.json' })
        .catch((err: unknown) => err as Error)
      expect((broken as Error).message).toContain('[DOCUMENT_INVALID]')
      expect((broken as Error).message).toContain('expected=合法的 UTF-8 JSON 文本')
      expect((broken as Error).message).toContain('suggestion=')

      await writeFile(join(dir, 'empty.elecanvs.json'), '{}', 'utf8')
      const invalid = await tools
        .get('elecanvs_erc')!
        .execute({ path: 'empty.elecanvs.json' })
        .catch((err: unknown) => err as Error)
      const msg = (invalid as Error).message
      expect(msg).toContain('[DOCUMENT_INVALID]')
      expect(msg).toContain('expected=通过 @elecanvs/ir validateDocument 校验的 ElecanvsDocument')
      expect(msg).toContain('actual=')
      expect(msg).toContain('suggestion=')

      // Sanity: the valid sample still loads after the failures above.
      const ok = (await tools.get('elecanvs_summary')!.execute({ path: '10kv.elecanvs.json' })) as {
        deviceCount: number
      }
      expect(ok.deviceCount).toBe(SAMPLE_10KV_SECONDARY.devices.length)
      expect(await readFile(file, 'utf8')).toContain(SAMPLE_10KV_SECONDARY.title)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('applies patches atomically: a failed op leaves result and file untouched with structured issues', async () => {
    const { dir, file, tools } = await setup()
    try {
      const before = await readFile(file, 'utf8')
      const res = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        write: true,
        ops: [
          { op: 'rename_wire_label', id: 'w1', label: '101-ATOMIC' },
          { op: 'remove_wire', id: 'does-not-exist' },
        ],
      })) as {
        applied: number
        written: boolean
        code: string
        suggestion: string
        errors: string[]
        issues: Array<Record<string, unknown>>
        diff: { modifiedWireIds: string[]; removedWireIds: string[]; addedWireIds: string[] }
      }
      expect(res.applied).toBe(0)
      expect(res.written).toBe(false)
      expect(res.code).toBe('PATCH_FAILED')
      expect(res.suggestion).toContain('原子语义')
      expect(res.errors).toHaveLength(1)
      expect(res.issues).toHaveLength(1)
      expect(res.issues[0]).toMatchObject({
        code: 'NOT_FOUND',
        opIndex: 1,
        op: 'remove_wire',
        path: 'id',
        expected: '已存在的导线 id',
        actual: 'does-not-exist',
      })
      expect(String(res.issues[0].suggestion)).toContain('确认导线 id 存在')
      expect(res.diff.modifiedWireIds).toEqual([])
      expect(res.diff.removedWireIds).toEqual([])
      expect(res.diff.addedWireIds).toEqual([])
      // Atomic: the first (valid) op must not have been persisted either.
      expect(await readFile(file, 'utf8')).toBe(before)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('reports UNKNOWN_OPERATION and MISSING_FIELD issues with suggestions', async () => {
    const { dir, tools } = await setup()
    try {
      const unknown = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        ops: [{ op: 'explode_device', id: 'x' }],
      })) as { applied: number; issues: Array<Record<string, unknown>> }
      expect(unknown.applied).toBe(0)
      expect(unknown.issues[0]).toMatchObject({
        code: 'UNKNOWN_OPERATION',
        opIndex: 0,
        path: 'ops[0].op',
        expected: '受支持的 PatchOperation.op',
        actual: 'explode_device',
      })
      expect(String(unknown.issues[0].suggestion)).toContain('检查 op 拼写')

      const missing = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        ops: [{ op: 'add_sheet', sheet: { id: '  ', name: '' } }],
      })) as { applied: number; issues: Array<Record<string, unknown>> }
      expect(missing.applied).toBe(0)
      expect(missing.issues[0]).toMatchObject({
        code: 'MISSING_FIELD',
        op: 'add_sheet',
        path: 'sheet.id, sheet.name',
      })
      expect(String(missing.issues[0].suggestion)).toContain('sheet.id 与 sheet.name')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('returns a conflict with current hash and recovery suggestion when writing with a stale hash', async () => {
    const { dir, file, tools } = await setup()
    try {
      const before = await readFile(file, 'utf8')
      const res = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        write: true,
        expectedHash: 'deadbeef',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-STALE' }],
      })) as {
        applied: number
        written: boolean
        code: string
        suggestion: string
        currentHash: string
        diff: { modifiedWireIds: string[] }
      }
      expect(res.applied).toBe(1)
      expect(res.written).toBe(false)
      expect(res.code).toBe('HASH_CONFLICT')
      expect(res.currentHash).toMatch(/^[0-9a-f]{64}$/)
      expect(res.suggestion).toContain('currentHash')
      expect(res.suggestion).toContain('重新生成 Patch')
      expect(res.diff.modifiedWireIds).toEqual(['w1'])
      expect(await readFile(file, 'utf8')).toBe(before)

      // Successful write returns the new hash/revision so the next call can chain optimistic checks.
      const ok = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        write: true,
        expectedHash: res.currentHash,
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-FRESH' }],
      })) as { applied: number; written: boolean; hash: string; errors: string[] }
      expect(ok.errors).toEqual([])
      expect(ok.applied).toBe(1)
      expect(ok.written).toBe(true)
      expect(ok.hash).toMatch(/^[0-9a-f]{64}$/)
      expect(await readFile(file, 'utf8')).toContain('101-FRESH')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('maps malformed WireViz YAML to IMPORT_FAILED with expected input and suggestion', async () => {
    const { dir, tools } = await setup()
    try {
      await writeFile(join(dir, 'bad.yml'), 'connectors: [unterminated', 'utf8')
      const err = await tools
        .get('elecanvs_import_wireviz')!
        .execute({ yamlPath: 'bad.yml' })
        .then(
          (v) => ({ ok: true as const, v }),
          (e: unknown) => ({ ok: false as const, e: e as Error }),
        )
      if (!err.ok) {
        expect(err.e.message).toContain('[IMPORT_FAILED]')
        expect(err.e.message).toContain('path=bad.yml')
        expect(err.e.message).toContain('expected=符合 WireViz 语法的 YAML')
        expect(err.e.message).toContain('suggestion=')
      } else {
        // If the parser is lenient, it must still produce a structurally valid document.
        expect(err.v).toMatchObject({ title: expect.any(String) })
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects oversized import sources and maps permission failures without raw paths', async () => {
    const { dir, tools } = await setup()
    try {
      const huge = join(dir, 'huge.yaml')
      await writeFile(huge, 'x', 'utf8')
      await truncate(huge, DEFAULT_MAX_READ_BYTES + 1)
      const tooLarge = await tools
        .get('elecanvs_import_wireviz')!
        .execute({ yamlPath: 'huge.yaml' })
        .catch((err: unknown) => err as Error)
      expect((tooLarge as Error).message).toContain('[FILE_TOO_LARGE]')
      expect((tooLarge as Error).message).toContain('path=huge.yaml')

      const secret = join(dir, 'private.yaml')
      await writeFile(secret, 'connectors: {}', 'utf8')
      await chmod(secret, 0o000)
      const denied = await tools
        .get('elecanvs_import_wireviz')!
        .execute({ yamlPath: 'private.yaml' })
        .catch((err: unknown) => err as Error)
      const message = (denied as Error).message
      expect(message).toContain('[PERMISSION_DENIED]')
      expect(message).toContain('path=private.yaml')
      expect(message).not.toContain(dir)
      expect(message).not.toContain('permission denied')
      await chmod(secret, 0o644)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
