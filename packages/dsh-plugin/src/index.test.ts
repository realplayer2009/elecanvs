import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY, SAMPLE_ROBOTICS_HARNESS } from '@elecanvs/ir'
import { Config, createElecanvsTools } from './index.js'

describe('@elecanvs/dsh-plugin', () => {
  it('runs summary, trace, erc, patch preview, and path traversal guard', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-plugin-'))
    try {
      await writeFile(
        join(dir, '10kv.elecanvs.json'),
        JSON.stringify(SAMPLE_10KV_SECONDARY),
        'utf8',
      )
      await writeFile(
        join(dir, 'robot.elecanvs.json'),
        JSON.stringify(SAMPLE_ROBOTICS_HARNESS),
        'utf8',
      )

      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))

      for (const tool of tools.values()) {
        expect(tool.parameters.type).toBe('object')
        const properties = tool.parameters.properties as Record<string, Record<string, unknown>>
        for (const property of Object.values(properties)) {
          expect(property).not.toHaveProperty('required')
        }
      }
      expect(tools.get('elecanvs_summary')!.parameters.required).toEqual(['path'])

      const summary = (await tools
        .get('elecanvs_summary')!
        .execute({ path: '10kv.elecanvs.json' })) as { deviceCount: number }
      expect(summary.deviceCount).toBe(SAMPLE_10KV_SECONDARY.devices.length)

      const erc = (await tools.get('elecanvs_erc')!.execute({ path: 'robot.elecanvs.json' })) as {
        warnings: number
      }
      expect(erc.warnings).toBeGreaterThanOrEqual(1)

      const patchRes = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-NEW' }],
        write: false,
      })) as { applied: number; written: boolean; diff: { modifiedWireIds: string[] } }
      expect(patchRes.applied).toBe(1)
      expect(patchRes.written).toBe(false)
      expect(patchRes.diff.modifiedWireIds).toEqual(['w1'])

      await expect(
        tools.get('elecanvs_summary')!.execute({ path: '../../etc/passwd' }),
      ).rejects.toThrow(/路径越界/)

      const dxf = (await tools
        .get('elecanvs_export_dxf')!
        .execute({ path: '10kv.elecanvs.json' })) as { dxf: string }
      expect(dxf.dxf).toContain('AC1009')

      const wv = (await tools
        .get('elecanvs_export_wireviz')!
        .execute({ path: 'robot.elecanvs.json' })) as { yaml: string }
      await writeFile(join(dir, 'robot.yml'), wv.yaml, 'utf8')
      const imported = (await tools.get('elecanvs_import_wireviz')!.execute({
        yamlPath: 'robot.yml',
        outPath: 'robot_from_yaml.elecanvs.json',
      })) as { written: boolean; deviceCount: number }
      expect(imported.written).toBe(true)
      expect(imported.deviceCount).toBeGreaterThanOrEqual(6)

      // Standard Schema v1 Config validation
      expect(Config['~standard'].validate({ rootDir: dir })).toEqual({ value: { rootDir: dir } })
      expect(Config['~standard'].validate({ rootDir: '   ' })).toHaveProperty('issues')

      // Symlink escape guard
      const outside = await mkdtemp(join(tmpdir(), 'elecanvs-plugin-out-'))
      try {
        const secret = join(outside, 'secret.elecanvs.json')
        await writeFile(secret, JSON.stringify(SAMPLE_10KV_SECONDARY), 'utf8')
        await symlink(secret, join(dir, 'link.elecanvs.json'))
        await expect(
          tools.get('elecanvs_summary')!.execute({ path: 'link.elecanvs.json' }),
        ).rejects.toThrow(/路径越界/)
      } finally {
        await rm(outside, { recursive: true, force: true })
      }

      // Optimistic concurrency conflict guard on elecanvs_apply_patch write
      const docWithRev = {
        ...SAMPLE_10KV_SECONDARY,
        metadata: { ...SAMPLE_10KV_SECONDARY.metadata, revision: 'v1' },
      }
      const revRaw = JSON.stringify(docWithRev, null, 2)
      await writeFile(join(dir, 'rev.elecanvs.json'), revRaw, 'utf8')
      const conflictRes = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'rev.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-CONFLICT' }],
        write: true,
        expectedRevision: 'v999',
      })) as { written: boolean; code: string; currentRevision: string }
      expect(conflictRes.written).toBe(false)
      expect(conflictRes.code).toBe('REVISION_CONFLICT')
      expect(conflictRes.currentRevision).toBe('v1')
      expect(await readFile(join(dir, 'rev.elecanvs.json'), 'utf8')).toBe(revRaw)

      const hashConflict = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'rev.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-CONFLICT' }],
        write: true,
        expectedHash: 'bad-hash',
      })) as { written: boolean; code: string }
      expect(hashConflict.written).toBe(false)
      expect(hashConflict.code).toBe('HASH_CONFLICT')
      expect(await readFile(join(dir, 'rev.elecanvs.json'), 'utf8')).toBe(revRaw)

      const okWrite = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'rev.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-OK' }],
        write: true,
        expectedRevision: 'v1',
      })) as { written: boolean; applied: number }
      expect(okWrite.written).toBe(true)
      expect(okWrite.applied).toBe(1)
      expect((await readdir(dir)).filter((f) => f.startsWith('.tmp-'))).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
