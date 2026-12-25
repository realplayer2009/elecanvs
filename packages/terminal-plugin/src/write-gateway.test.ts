import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY, applyPatch } from '@elecanvs/ir'
import { apply, createTerminalTools } from './dsh.js'
import { inspectTerminalStrip } from './index.js'

async function fileHash(path: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(path, 'utf8'))
    .digest('hex')
}

describe('terminal-plugin write gateway', () => {
  it('returns a preview hash, requires it for write, and records backup + audit', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-gateway-'))
    try {
      const file = join(dir, '10kv.elecanvs.json')
      const original = JSON.stringify(SAMPLE_10KV_SECONDARY, null, 2)
      await writeFile(file, original, 'utf8')
      const tools = new Map(createTerminalTools({ rootDir: dir }).map((t) => [t.name, t]))
      const create = tools.get('terminal_create')!

      const preview = (await create.execute({
        path: '10kv.elecanvs.json',
        tag: 'X90',
        unitCount: 3,
        write: false,
      })) as { written: boolean; hash: string }
      expect(preview.written).toBe(false)
      expect(preview.hash).toBe(await fileHash(file))

      const missing = (await create.execute({
        path: '10kv.elecanvs.json',
        tag: 'X90',
        unitCount: 3,
        write: true,
      })) as { written: boolean; code: string; conflict: boolean }
      expect(missing).toMatchObject({ written: false, code: 'EXPECTED_HASH_REQUIRED' })
      expect(await readFile(file, 'utf8')).toBe(original)

      const written = (await create.execute({
        path: '10kv.elecanvs.json',
        tag: 'X90',
        unitCount: 3,
        write: true,
        expectedHash: preview.hash,
      })) as {
        written: boolean
        overwritten: boolean
        hash: string
        backupPath: string
        auditId: string
      }
      expect(written).toMatchObject({ written: true, overwritten: true })
      expect(written.hash).not.toBe(preview.hash)
      expect(written.auditId).toBeTruthy()
      expect(await readFile(join(dir, written.backupPath), 'utf8')).toBe(original)
      const persisted = JSON.parse(await readFile(file, 'utf8'))
      expect(inspectTerminalStrip(persisted, 'X90')!.totalUnits).toBe(3)
      const audit = (await readFile(join(dir, '.elecanvs/write-audit.jsonl'), 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      expect(audit.at(-1)).toMatchObject({
        id: written.auditId,
        tool: 'terminal_create',
        path: '10kv.elecanvs.json',
        beforeHash: preview.hash,
        afterHash: written.hash,
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('blocks terminal writes when the document has ERC errors unless explicitly overridden', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-erc-gate-'))
    try {
      const shortDoc = applyPatch(SAMPLE_10KV_SECONDARY, [
        {
          op: 'add_wire',
          wire: {
            id: 'w_short',
            label: 'SHORT_TEST',
            source: { deviceId: 'dev_pkm', portId: 'P1' },
            target: { deviceId: 'dev_nkm', portId: 'N1' },
            signalType: 'dc_control',
            gauge: '1.5mm²',
          },
        },
      ]).document
      const file = join(dir, 'short.elecanvs.json')
      const raw = JSON.stringify(shortDoc, null, 2)
      await writeFile(file, raw, 'utf8')
      const tools = new Map(createTerminalTools({ rootDir: dir }).map((t) => [t.name, t]))
      const create = tools.get('terminal_create')!

      const blocked = (await create.execute({
        path: 'short.elecanvs.json',
        tag: 'X91',
        unitCount: 2,
        write: true,
        expectedHash: await fileHash(file),
      })) as { written: boolean; code: string }
      expect(blocked).toMatchObject({ written: false, code: 'ERC_BLOCKED' })
      expect(await readFile(file, 'utf8')).toBe(raw)

      const override = (await create.execute({
        path: 'short.elecanvs.json',
        tag: 'X91',
        unitCount: 2,
        write: true,
        expectedHash: await fileHash(file),
        allowErcErrors: true,
      })) as { written: boolean; hash: string }
      expect(override.written).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('guards terminal_export outPath with overwrite + expectedHash and validates extensions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-export-gate-'))
    try {
      const file = join(dir, '10kv.elecanvs.json')
      await writeFile(file, JSON.stringify(SAMPLE_10KV_SECONDARY), 'utf8')
      const tools = new Map(createTerminalTools({ rootDir: dir }).map((t) => [t.name, t]))
      const exp = tools.get('terminal_export')!

      const preview = (await exp.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        format: 'svg',
      })) as { written: boolean; content: string }
      expect(preview.written).toBe(false)
      expect(preview.content).toContain('<svg')

      const first = (await exp.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        format: 'svg',
        outPath: 'strip.svg',
      })) as { written: boolean; overwritten: boolean; hash: string }
      expect(first).toMatchObject({ written: true, overwritten: false })
      const oldContent = await readFile(join(dir, 'strip.svg'), 'utf8')

      let conflict: { code?: string; actual?: string; message?: string } = {}
      try {
        await exp.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          format: 'svg',
          outPath: 'strip.svg',
        })
      } catch (err) {
        conflict = err as { code?: string; actual?: string; message?: string }
      }
      expect(conflict.code).toBe('TARGET_EXISTS')
      expect(conflict.actual).toContain('currentHash=')
      expect(await readFile(join(dir, 'strip.svg'), 'utf8')).toBe(oldContent)

      const overwritten = (await exp.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        format: 'svg',
        outPath: 'strip.svg',
        overwrite: true,
        expectedHash: first.hash,
      })) as { written: boolean; overwritten: boolean; backupPath: string }
      expect(overwritten).toMatchObject({ written: true, overwritten: true })
      expect(await readFile(join(dir, overwritten.backupPath), 'utf8')).toBe(oldContent)

      let badExt: { code?: string } = {}
      try {
        await exp.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          format: 'svg',
          outPath: 'strip.csv',
        })
      } catch (err) {
        badExt = err as { code?: string }
      }
      expect(badExt.code).toBe('INVALID_EXTENSION')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('registers the write approval listener through apply()', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-approval-'))
    try {
      let listener:
        | ((
            exec: { name?: string; arguments?: Record<string, unknown> },
            next: () => Promise<{ kind: 'allow' }>,
          ) => Promise<{ kind: string }>)
        | undefined
      const ctx = {
        tools: { register: () => undefined },
        on: (event: string, fn: typeof listener) => {
          if (event === 'tools/pre-execute') listener = fn
        },
      }
      apply(ctx, { rootDir: dir })
      expect(listener).toBeDefined()
      const decision = await listener!(
        { name: 'terminal_shorting', arguments: { path: 'x.json', write: true } },
        async () => ({ kind: 'allow' }),
      )
      expect(decision.kind).toBe('ask')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
