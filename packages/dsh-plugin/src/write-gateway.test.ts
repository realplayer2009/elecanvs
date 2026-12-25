import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY, applyPatch } from '@elecanvs/ir'
import { apply, createElecanvsTools } from './index.js'

const SAMPLE = JSON.stringify(SAMPLE_10KV_SECONDARY, null, 2)

describe('dsh write gateway integration', () => {
  it('binds apply_patch writes to a preview hash and records backup + audit', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-dsh-gateway-'))
    try {
      const file = join(dir, '10kv.elecanvs.json')
      await writeFile(file, SAMPLE, 'utf8')
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
      const ops = [{ op: 'rename_wire_label', id: 'w1', label: '101-GATEWAY' }]
      const preview = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        ops,
        write: false,
      })) as { hash: string; written: boolean }
      expect(preview.written).toBe(false)
      expect(preview.hash).toMatch(/^[a-f0-9]{64}$/)

      const written = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        ops,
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
      expect(written.auditId).toBeTruthy()
      expect(await readFile(join(dir, written.backupPath), 'utf8')).toBe(SAMPLE)
      expect(written.hash).not.toBe(preview.hash)
      const audit = (await readFile(join(dir, '.elecanvs/write-audit.jsonl'), 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      expect(audit.at(-1)).toMatchObject({
        id: written.auditId,
        tool: 'elecanvs_apply_patch',
        path: '10kv.elecanvs.json',
        beforeHash: preview.hash,
        afterHash: written.hash,
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('blocks ERC-error writes by default and allows them only with explicit override', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-dsh-erc-gate-'))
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
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
      const ops = [{ op: 'rename_wire_label', id: 'w1', label: '101-ERC' }]
      const preview = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'short.elecanvs.json',
        ops,
        write: false,
      })) as { hash: string }

      const blocked = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'short.elecanvs.json',
        ops,
        write: true,
        expectedHash: preview.hash,
      })) as { written: boolean; code: string }
      expect(blocked).toMatchObject({ written: false, code: 'ERC_BLOCKED' })
      expect(await readFile(file, 'utf8')).toBe(raw)

      const override = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'short.elecanvs.json',
        ops,
        write: true,
        expectedHash: preview.hash,
        allowErcErrors: true,
      })) as { written: boolean; hash: string }
      expect(override.written).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('requires overwrite + expectedHash before replacing an existing import outPath', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-dsh-import-overwrite-'))
    try {
      await writeFile(join(dir, '10kv.elecanvs.json'), SAMPLE, 'utf8')
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
      const wv = (await tools.get('elecanvs_export_wireviz')!.execute({
        path: '10kv.elecanvs.json',
      })) as { yaml: string }
      await writeFile(join(dir, 'in.yml'), wv.yaml, 'utf8')

      const first = (await tools.get('elecanvs_import_wireviz')!.execute({
        yamlPath: 'in.yml',
        outPath: 'imported.elecanvs.json',
      })) as { written: boolean; overwritten: boolean; hash: string }
      expect(first).toMatchObject({ written: true, overwritten: false })

      let conflictMessage = ''
      try {
        await tools.get('elecanvs_import_wireviz')!.execute({
          yamlPath: 'in.yml',
          outPath: 'imported.elecanvs.json',
        })
      } catch (err) {
        conflictMessage = err instanceof Error ? err.message : String(err)
      }
      expect(conflictMessage).toContain('TARGET_EXISTS')
      expect(conflictMessage).toContain('overwrite')
      const currentHash = /currentHash=([a-f0-9]{64})/.exec(conflictMessage)?.[1]
      expect(currentHash).toBe(first.hash)

      const overwritten = (await tools.get('elecanvs_import_wireviz')!.execute({
        yamlPath: 'in.yml',
        outPath: 'imported.elecanvs.json',
        overwrite: true,
        expectedHash: currentHash,
      })) as { written: boolean; overwritten: boolean; backupPath: string }
      expect(overwritten).toMatchObject({ written: true, overwritten: true })
      expect(await readFile(join(dir, overwritten.backupPath), 'utf8')).toContain(
        SAMPLE_10KV_SECONDARY.title,
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('registers the approval listener through apply()', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-dsh-approval-'))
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
        { name: 'elecanvs_apply_patch', arguments: { path: 'x.json', write: true } },
        async () => ({ kind: 'allow' }),
      )
      expect(decision.kind).toBe('ask')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
