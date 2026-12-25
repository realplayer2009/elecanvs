import { lstat, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { realpathSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import {
  DshToolError,
  assertSafePath,
  compileParameterSchema,
  computeDocumentHash,
  createRootDirConfig,
  loadDoc,
  resolveSafePath,
  writeDocumentAtomic,
  writeTextAtomic,
  writeValidatedDocumentAtomic,
} from './index.js'

describe('@elecanvs/dsh-utils', () => {
  it('validates safe paths, rejects traversal, symlink escape, and escaped future paths', async () => {
    const root = await mkdtemp(join(tmpdir(), 'elecanvs-utils-root-'))
    const outside = await mkdtemp(join(tmpdir(), 'elecanvs-utils-out-'))
    try {
      const secretFile = join(outside, 'secret.json')
      await writeFile(secretFile, '{"secret":true}', 'utf8')
      const localFile = join(root, 'a.json')
      await writeFile(localFile, '{}', 'utf8')

      // Normal existing file
      const okExisting = resolveSafePath(root, 'a.json')
      expect(okExisting.ok).toBe(true)
      if (okExisting.ok) {
        expect(okExisting.path).toBe(realpathSync(localFile))
      }

      // Non-existent nested file inside rootDir
      const okFuture = resolveSafePath(root, 'nested/dir/new-file.json')
      expect(okFuture.ok).toBe(true)
      if (okFuture.ok) {
        expect(okFuture.path).toBe(join(realpathSync(root), 'nested/dir/new-file.json'))
      }

      // Empty / whitespace / null byte
      expect(resolveSafePath(root, '')).toMatchObject({ ok: false, code: 'INVALID_PATH' })
      expect(resolveSafePath(root, '   ')).toMatchObject({ ok: false, code: 'INVALID_PATH' })
      expect(resolveSafePath(root, 'a\0b.json')).toMatchObject({ ok: false, code: 'INVALID_PATH' })
      expect(resolveSafePath('', 'a.json')).toMatchObject({ ok: false, code: 'INVALID_PATH' })

      // Relative traversal
      const traversal = resolveSafePath(root, '../escape.json')
      expect(traversal.ok).toBe(false)
      if (!traversal.ok) {
        expect(traversal.code).toBe('PATH_OUTSIDE_ROOT')
        expect(traversal.message).toMatch(/路径越界/)
      }
      expect(() => assertSafePath(root, '../../etc/passwd')).toThrow(/路径越界/)
      try {
        assertSafePath(root, '../../etc/passwd')
      } catch (err) {
        expect(err).toBeInstanceOf(DshToolError)
        expect((err as DshToolError).code).toBe('PATH_OUTSIDE_ROOT')
      }

      // Symlink pointing to existing file outside root
      const linkToFile = join(root, 'escape-link.json')
      await symlink(secretFile, linkToFile)
      const escapedFile = resolveSafePath(root, 'escape-link.json')
      expect(escapedFile.ok).toBe(false)
      if (!escapedFile.ok) {
        expect(escapedFile.code).toBe('PATH_OUTSIDE_ROOT')
        expect(escapedFile.message).toMatch(/路径越界/)
      }
      expect(() => assertSafePath(root, 'escape-link.json')).toThrow(/路径越界/)

      // Symlink directory pointing outside root, with non-existent child file
      const linkToDir = join(root, 'escape-dir')
      await symlink(outside, linkToDir)
      const escapedFuture = resolveSafePath(root, 'escape-dir/sub/future.json')
      expect(escapedFuture.ok).toBe(false)
      if (!escapedFuture.ok) {
        expect(escapedFuture.code).toBe('PATH_OUTSIDE_ROOT')
        expect(escapedFuture.message).toMatch(/路径越界/)
      }

      // Dangling symlink pointing to non-existent file outside root
      const danglingLink = join(root, 'dangling.json')
      await symlink(join(outside, 'does-not-exist.json'), danglingLink)
      expect((await lstat(danglingLink)).isSymbolicLink()).toBe(true)
      const escapedDangling = resolveSafePath(root, 'dangling.json')
      expect(escapedDangling.ok).toBe(false)
      if (!escapedDangling.ok) {
        expect(escapedDangling.code).toBe('PATH_OUTSIDE_ROOT')
        expect(escapedDangling.message).toMatch(/路径越界/)
      }
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('compiles parameter schemas, enforces array items, and validates rootDir config', () => {
    const compiled = compileParameterSchema({
      path: { type: 'string', required: true, description: 'doc path' },
      ops: {
        type: 'array',
        required: true,
        items: { type: 'object', additionalProperties: true },
        description: 'patch ops',
      },
      dryRun: { type: 'boolean', description: 'preview only' },
    })

    expect(compiled.type).toBe('object')
    expect(compiled.required).toEqual(['path', 'ops'])
    const props = compiled.properties as Record<string, Record<string, unknown>>
    for (const prop of Object.values(props)) {
      expect(prop).not.toHaveProperty('required')
    }
    expect(props.ops.items).toEqual({ type: 'object', additionalProperties: true })

    // Array without items must fail fast
    expect(() =>
      compileParameterSchema({
        bad: { type: 'array', description: 'missing items' },
      }),
    ).toThrow(/items/)

    // Standard Schema v1 rootDir config
    const cfg = createRootDirConfig('test-vendor')
    expect(cfg['~standard'].version).toBe(1)
    expect(cfg['~standard'].vendor).toBe('test-vendor')
    expect(cfg['~standard'].validate({ rootDir: '  /tmp/work  ' })).toEqual({
      value: { rootDir: '/tmp/work' },
    })
    expect(cfg['~standard'].validate({})).toHaveProperty('issues')
    expect(cfg['~standard'].validate({ rootDir: '   ' })).toHaveProperty('issues')
    expect(cfg['~standard'].validate(null)).toHaveProperty('issues')
    expect(cfg['~standard'].validate(['/tmp'])).toHaveProperty('issues')
  })

  it('loads valid IR documents with hash/revision and rejects invalid JSON or IR', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-utils-doc-'))
    try {
      const docWithRev = {
        ...SAMPLE_10KV_SECONDARY,
        metadata: { ...SAMPLE_10KV_SECONDARY.metadata, revision: 'r1' },
      }
      const raw = JSON.stringify(docWithRev, null, 2)
      await writeFile(join(dir, 'ok.elecanvs.json'), raw, 'utf8')
      await writeFile(join(dir, 'bad-json.elecanvs.json'), '{not-json', 'utf8')
      await writeFile(join(dir, 'bad-ir.elecanvs.json'), JSON.stringify({ hello: 'world' }), 'utf8')
      const dangling = structuredClone(SAMPLE_10KV_SECONDARY)
      dangling.wires[0].target.deviceId = 'dev_missing_loader_integrity'
      await writeFile(join(dir, 'dangling.elecanvs.json'), JSON.stringify(dangling), 'utf8')

      const loaded = await loadDoc(dir, 'ok.elecanvs.json')
      expect(loaded.doc.id).toBe(SAMPLE_10KV_SECONDARY.id)
      expect(loaded.hash).toBe(computeDocumentHash(raw))
      expect(loaded.revision).toBe('r1')
      expect(loaded.absPath).toBe(realpathSync(join(dir, 'ok.elecanvs.json')))

      await expect(loadDoc(dir, 'bad-json.elecanvs.json')).rejects.toMatchObject({
        name: 'DshToolError',
        code: 'DOCUMENT_INVALID',
      })
      await expect(loadDoc(dir, 'bad-ir.elecanvs.json')).rejects.toMatchObject({
        name: 'DshToolError',
        code: 'DOCUMENT_INVALID',
      })
      await expect(loadDoc(dir, 'dangling.elecanvs.json')).rejects.toMatchObject({
        name: 'DshToolError',
        code: 'DOCUMENT_INVALID',
        message: expect.stringContaining('wires[0].target.deviceId'),
      })
      const diagnostic = await loadDoc(dir, 'dangling.elecanvs.json', {
        allowIntegrityIssues: true,
      })
      expect(diagnostic.doc.wires[0].target.deviceId).toBe('dev_missing_loader_integrity')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects schema- or integrity-invalid documents before writing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-utils-validated-write-'))
    try {
      const target = join(dir, 'doc.elecanvs.json')
      const schemaInvalid = structuredClone(SAMPLE_10KV_SECONDARY)
      schemaInvalid.title = ''
      const schemaResult = await writeValidatedDocumentAtomic(target, schemaInvalid)
      expect(schemaResult).toMatchObject({ ok: false, code: 'DOCUMENT_INVALID' })
      expect(schemaResult.ok ? '' : schemaResult.message).toContain('title')

      const dangling = structuredClone(SAMPLE_10KV_SECONDARY)
      dangling.wires[0].target.deviceId = 'dev_missing_writer_integrity'
      const integrityResult = await writeValidatedDocumentAtomic(target, dangling)
      expect(integrityResult).toMatchObject({ ok: false, code: 'DOCUMENT_INVALID' })
      expect(integrityResult.ok ? '' : integrityResult.message).toContain(
        'wires[0].target.deviceId',
      )
      await expect(readFile(target, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })

      const valid = await writeValidatedDocumentAtomic(target, SAMPLE_10KV_SECONDARY)
      expect(valid.ok).toBe(true)
      expect(JSON.parse(await readFile(target, 'utf8'))).toEqual(SAMPLE_10KV_SECONDARY)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('writes documents atomically with conflict detection and survives concurrent writes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-utils-atomic-'))
    try {
      const target = join(dir, 'doc.elecanvs.json')
      const initialDoc = {
        ...SAMPLE_10KV_SECONDARY,
        metadata: { ...SAMPLE_10KV_SECONDARY.metadata, revision: 'rev-1' },
      }

      const first = await writeDocumentAtomic(target, initialDoc)
      expect(first.ok).toBe(true)
      if (!first.ok) throw new Error('expected ok')
      expect(first.revision).toBe('rev-1')
      expect((await readdir(dir)).filter((f) => f.startsWith('.tmp-'))).toEqual([])

      const originalContent = await readFile(target, 'utf8')
      expect(first.hash).toBe(computeDocumentHash(originalContent))

      // Hash conflict must refuse write and leave original intact
      const hashConflict = await writeDocumentAtomic(
        target,
        { ...initialDoc, title: 'SHOULD_NOT_WRITE' },
        { expectedHash: 'deadbeef' },
      )
      expect(hashConflict).toMatchObject({
        ok: false,
        code: 'HASH_CONFLICT',
        currentHash: first.hash,
        currentRevision: 'rev-1',
      })
      expect(await readFile(target, 'utf8')).toBe(originalContent)

      // Revision conflict must refuse write and leave original intact
      const revConflict = await writeDocumentAtomic(
        target,
        { ...initialDoc, title: 'SHOULD_NOT_WRITE' },
        { expectedRevision: 'rev-999' },
      )
      expect(revConflict).toMatchObject({
        ok: false,
        code: 'REVISION_CONFLICT',
        currentHash: first.hash,
        currentRevision: 'rev-1',
      })
      expect(await readFile(target, 'utf8')).toBe(originalContent)

      // Matching expectedHash + expectedRevision succeeds
      const updated = await writeDocumentAtomic(
        target,
        { ...initialDoc, metadata: { ...initialDoc.metadata, revision: 'rev-2' } },
        { expectedHash: first.hash, expectedRevision: 'rev-1' },
      )
      expect(updated.ok).toBe(true)
      if (updated.ok) expect(updated.revision).toBe('rev-2')

      // Concurrent writes via Promise.all must leave complete valid JSON and no temp files
      const writes = await Promise.all(
        Array.from({ length: 12 }, (_, idx) =>
          writeDocumentAtomic(target, {
            ...initialDoc,
            title: `Concurrent Title #${idx}`,
            metadata: { ...initialDoc.metadata, revision: `c-${idx}` },
          }),
        ),
      )
      expect(writes.every((w) => w.ok)).toBe(true)
      expect((await readdir(dir)).filter((f) => f.startsWith('.tmp-'))).toEqual([])
      const finalParsed = JSON.parse(await readFile(target, 'utf8')) as { title: string }
      expect(finalParsed.title).toMatch(/^Concurrent Title #\d+$/)

      // writeTextAtomic works cleanly and leaves no temp files
      const svgPath = join(dir, 'exports', 'strip.svg')
      const textRes = await writeTextAtomic(svgPath, '<svg></svg>')
      expect(textRes.ok).toBe(true)
      expect(textRes.hash).toBe(computeDocumentHash('<svg></svg>'))
      expect(await readFile(svgPath, 'utf8')).toBe('<svg></svg>')
      expect((await readdir(join(dir, 'exports'))).filter((f) => f.startsWith('.tmp-'))).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
