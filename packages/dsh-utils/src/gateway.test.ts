import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { computeDocumentHash } from './atomic.js'
import { WriteGateway } from './gateway.js'
import { classifyElecanvsWrite, createWriteApprovalListener } from './writeApproval.js'

function sampleDoc() {
  return JSON.parse(JSON.stringify(SAMPLE_10KV_SECONDARY)) as typeof SAMPLE_10KV_SECONDARY
}

describe('WriteGateway', () => {
  it('requires expectedHash for mutation, writes atomically, and records backup + audit', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-'))
    try {
      const file = join(dir, 'doc.elecanvs.json')
      const original = JSON.stringify(sampleDoc(), null, 2)
      await writeFile(file, original, 'utf8')
      const gateway = new WriteGateway({ rootDir: dir })
      const doc = sampleDoc()
      doc.title = 'changed by gateway'

      const missing = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: doc,
        mode: 'mutation',
      })
      expect(missing).toMatchObject({ ok: false, code: 'EXPECTED_HASH_REQUIRED' })
      expect(await readFile(file, 'utf8')).toBe(original)

      const result = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: doc,
        mode: 'mutation',
        expectedHash: computeDocumentHash(original),
      })
      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(result.overwritten).toBe(true)
      expect(result.backupPath).toMatch(/^\.elecanvs\/backups\//)
      expect(result.auditId).toBeTruthy()
      expect(await readFile(join(dir, result.backupPath!), 'utf8')).toBe(original)
      expect(JSON.parse(await readFile(file, 'utf8')).title).toBe('changed by gateway')
      expect(result.hash).toBe(computeDocumentHash(await readFile(file, 'utf8')))

      const audit = (await readFile(join(dir, '.elecanvs/write-audit.jsonl'), 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      expect(audit.at(-1)).toMatchObject({
        id: result.auditId,
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        overwritten: true,
        beforeHash: computeDocumentHash(original),
        afterHash: result.hash,
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects stale hashes, ERC errors by default, and invalid documents', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-guard-'))
    try {
      const file = join(dir, 'doc.elecanvs.json')
      const original = JSON.stringify(sampleDoc(), null, 2)
      await writeFile(file, original, 'utf8')
      const gateway = new WriteGateway({ rootDir: dir })
      const hash = computeDocumentHash(original)
      const doc = sampleDoc()
      doc.title = 'guarded'

      const stale = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: doc,
        expectedHash: '0'.repeat(64),
      })
      expect(stale).toMatchObject({ ok: false, code: 'HASH_CONFLICT', currentHash: hash })

      const ercBlocked = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: doc,
        expectedHash: hash,
        ercErrors: 2,
      })
      expect(ercBlocked).toMatchObject({ ok: false, code: 'ERC_BLOCKED' })
      expect(await readFile(file, 'utf8')).toBe(original)

      const ercOverride = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: doc,
        expectedHash: hash,
        ercErrors: 2,
        allowErcErrors: true,
      })
      expect(ercOverride.ok).toBe(true)

      const invalid = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: { ...sampleDoc(), devices: 'not-an-array' },
        expectedHash: hash,
      })
      expect(invalid).toMatchObject({ ok: false, code: 'DOCUMENT_INVALID' })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('serializes concurrent writers: only the first CAS succeeds', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-race-'))
    try {
      const file = join(dir, 'doc.elecanvs.json')
      const original = JSON.stringify(sampleDoc(), null, 2)
      await writeFile(file, original, 'utf8')
      const gateway = new WriteGateway({ rootDir: dir, lockTimeoutMs: 3000 })
      const hash = computeDocumentHash(original)
      const a = sampleDoc()
      a.title = 'A'
      const b = sampleDoc()
      b.title = 'B'
      const [ra, rb] = await Promise.all([
        gateway.writeDocument({
          tool: 'test_tool',
          path: 'doc.elecanvs.json',
          document: a,
          expectedHash: hash,
        }),
        gateway.writeDocument({
          tool: 'test_tool',
          path: 'doc.elecanvs.json',
          document: b,
          expectedHash: hash,
        }),
      ])
      expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1)
      expect([ra, rb].find((r) => !r.ok)).toMatchObject({ ok: false, code: 'HASH_CONFLICT' })
      expect(['A', 'B']).toContain(JSON.parse(await readFile(file, 'utf8')).title)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('returns WRITE_LOCKED while another writer holds the target lock', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-lock-'))
    const lockDir = join(tmpdir(), 'elecanvs-write-locks')
    try {
      const file = join(dir, 'doc.elecanvs.json')
      const original = JSON.stringify(sampleDoc(), null, 2)
      await writeFile(file, original, 'utf8')
      await mkdir(lockDir, { recursive: true })
      const lockPath = join(
        lockDir,
        `${createHash('sha256').update(realpathSync(file)).digest('hex')}.lock`,
      )
      await writeFile(lockPath, '{}', 'utf8')
      const gateway = new WriteGateway({ rootDir: dir, lockTimeoutMs: 40 })
      const result = await gateway.writeDocument({
        tool: 'test_tool',
        path: 'doc.elecanvs.json',
        document: sampleDoc(),
        expectedHash: computeDocumentHash(original),
      })
      expect(result).toMatchObject({ ok: false, code: 'WRITE_LOCKED' })
      expect(await readFile(file, 'utf8')).toBe(original)
      await rm(lockPath, { force: true })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('WriteGateway text exports', () => {
  it('rejects extension mismatch and same target; overwrite needs overwrite + expectedHash', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-gateway-text-'))
    try {
      const source = join(dir, 'source.elecanvs.json')
      const target = join(dir, 'out.svg')
      await writeFile(source, '{"kind":"source"}', 'utf8')
      await writeFile(target, 'old-svg', 'utf8')
      const gateway = new WriteGateway({ rootDir: dir })

      expect(
        await gateway.writeText({
          tool: 'test_export',
          path: 'out.csv',
          content: 'x',
          allowedExtensions: ['.svg'],
        }),
      ).toMatchObject({ ok: false, code: 'INVALID_EXTENSION' })

      expect(
        await gateway.writeText({
          tool: 'test_export',
          path: 'out.svg',
          content: 'new-svg',
          mode: 'create',
          allowedExtensions: ['.svg'],
          forbidSameAs: [source],
        }),
      ).toMatchObject({ ok: false, code: 'TARGET_EXISTS' })

      expect(
        await gateway.writeText({
          tool: 'test_export',
          path: 'out.svg',
          content: 'new-svg',
          mode: 'create',
          overwrite: true,
          allowedExtensions: ['.svg'],
        }),
      ).toMatchObject({ ok: false, code: 'EXPECTED_HASH_REQUIRED' })

      const written = await gateway.writeText({
        tool: 'test_export',
        path: 'out.svg',
        content: 'new-svg',
        mode: 'create',
        overwrite: true,
        expectedHash: computeDocumentHash('old-svg'),
        allowedExtensions: ['.svg'],
      })
      expect(written.ok).toBe(true)
      if (written.ok) {
        expect(written.overwritten).toBe(true)
        expect(await stat(join(dir, written.backupPath!))).toBeTruthy()
        expect(await readFile(join(dir, written.backupPath!), 'utf8')).toBe('old-svg')
      }
      expect(await readFile(target, 'utf8')).toBe('new-svg')

      expect(
        await gateway.writeText({
          tool: 'test_export',
          path: 'source.elecanvs.json',
          content: 'x',
          mode: 'create',
          forbidSameAs: [source],
        }),
      ).toMatchObject({ ok: false, code: 'SAME_TARGET' })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('write approval listener', () => {
  it('only upgrades an allow decision for actual writes and preserves deny/cancel', async () => {
    const listener = createWriteApprovalListener()
    const allow = () => Promise.resolve({ kind: 'allow' as const })
    const ask = await listener(
      { name: 'elecanvs_apply_patch', arguments: { path: 'x.json', write: true } },
      allow,
    )
    expect(ask.kind).toBe('ask')
    expect(
      await listener(
        { name: 'elecanvs_apply_patch', arguments: { path: 'x.json', write: false } },
        allow,
      ),
    ).toEqual({ kind: 'allow' })
    expect(
      await listener({ name: 'elecanvs_summary', arguments: { path: 'x.json' } }, allow),
    ).toEqual({ kind: 'allow' })
    const deny = { kind: 'deny' as const, reason: 'policy' }
    expect(
      await listener(
        { name: 'elecanvs_apply_patch', arguments: { path: 'x.json', write: true } },
        () => Promise.resolve(deny),
      ),
    ).toEqual(deny)
    expect(
      await listener({ name: 'terminal_export', arguments: { outPath: 'x.svg' } }, () =>
        Promise.resolve({ kind: 'cancel' as const }),
      ),
    ).toEqual({ kind: 'cancel' })
  })

  it('classifies overwrite and ERC override as distinct high-risk reasons', () => {
    expect(
      classifyElecanvsWrite('elecanvs_apply_patch', { path: 'x.json', write: true }),
    ).toBeDefined()
    expect(
      classifyElecanvsWrite('elecanvs_apply_patch', {
        path: 'x.json',
        write: true,
        allowErcErrors: true,
      })?.reason,
    ).toContain('ERC')
    expect(
      classifyElecanvsWrite('elecanvs_import_wireviz', {
        yamlPath: 'in.yml',
        outPath: 'out.json',
        overwrite: true,
      })?.reason,
    ).toContain('覆盖')
    expect(
      classifyElecanvsWrite('elecanvs_import_kicad', { kicadPath: 'a.kicad_sch' }),
    ).toBeUndefined()
    expect(
      classifyElecanvsWrite('elecanvs_import_kicad', {
        kicadPath: 'a.kicad_sch',
        outPath: 'out.json',
      })?.reason,
    ).toContain('写入')
    expect(classifyElecanvsWrite('terminal_export', { format: 'svg' })).toBeUndefined()
    expect(classifyElecanvsWrite('terminal_shorting', { write: false })).toBeUndefined()
  })
})
