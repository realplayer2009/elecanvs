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
      const preview = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'rev.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-OK' }],
        write: false,
      })) as { hash: string }
      expect(preview.hash).toMatch(/^[a-f0-9]{64}$/)

      const missingHash = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'rev.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-NO-HASH' }],
        write: true,
      })) as { written: boolean; code: string }
      expect(missingHash.written).toBe(false)
      expect(missingHash.code).toBe('EXPECTED_HASH_REQUIRED')
      expect(await readFile(join(dir, 'rev.elecanvs.json'), 'utf8')).toBe(revRaw)

      const conflictRes = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'rev.elecanvs.json',
        ops: [{ op: 'rename_wire_label', id: 'w1', label: '101-CONFLICT' }],
        write: true,
        expectedHash: preview.hash,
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
        expectedHash: preview.hash,
        expectedRevision: 'v1',
      })) as { written: boolean; applied: number }
      expect(okWrite.written).toBe(true)
      expect(okWrite.applied).toBe(1)
      expect((await readdir(dir)).filter((f) => f.startsWith('.tmp-'))).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('reports sheetTree and hierarchyCycles in elecanvs_summary for nested and flat documents', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-plugin-summary-tree-'))
    try {
      // 1. Backward-compatible flat document (no explicit sheets)
      await writeFile(
        join(dir, 'flat.elecanvs.json'),
        JSON.stringify(SAMPLE_10KV_SECONDARY),
        'utf8',
      )
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
      const summaryTool = tools.get('elecanvs_summary')!

      expect(summaryTool.parameters.required).toEqual(['path'])
      const summaryProps = summaryTool.parameters.properties as Record<string, unknown>
      expect(summaryProps).toHaveProperty('sheetId')
      const outProps = summaryTool.output.schema.properties as Record<
        string,
        Record<string, unknown>
      >
      expect(outProps.sheetTree.type).toBe('array')
      expect(outProps.sheetTree.items).toBeDefined()
      expect(outProps.hierarchyCycles.type).toBe('integer')

      const flatSummary = (await summaryTool.execute({ path: 'flat.elecanvs.json' })) as {
        deviceCount: number
        sheetTree: Array<{
          id: string
          name: string
          parentId: string | null
          depth: number
          itemCount: number
          childSheetCount: number
          pathNames: string[]
        }>
        hierarchyCycles: number
      }
      expect(flatSummary.deviceCount).toBe(SAMPLE_10KV_SECONDARY.devices.length)
      expect(flatSummary.hierarchyCycles).toBe(0)
      expect(flatSummary.sheetTree).toHaveLength(1)
      expect(flatSummary.sheetTree[0]).toMatchObject({
        id: 'S1',
        parentId: null,
        depth: 0,
        childSheetCount: 0,
      })
      const flatBlocks = summaryTool.output.render({ path: 'flat.elecanvs.json' }, flatSummary)
      expect(flatBlocks).toHaveLength(1)
      expect(JSON.parse(flatBlocks[0].text)).toMatchObject({
        deviceCount: SAMPLE_10KV_SECONDARY.devices.length,
        hierarchyCycles: 0,
      })

      // 2. 3-layer nested document: S1 (overview) -> S2 (subdiagram) -> S3 (detail)
      const baseDevices = SAMPLE_10KV_SECONDARY.devices.slice(0, 3)
      const nestedDoc = {
        ...SAMPLE_10KV_SECONDARY,
        sheets: [
          {
            id: 'S1',
            name: '系统总览',
            folioNumber: '01',
            sheetKind: 'overview',
            order: 0,
          },
          {
            id: 'S2',
            name: '保护子图',
            folioNumber: '02',
            parentSheetId: 'S1',
            sheetKind: 'subdiagram',
            order: 0,
          },
          {
            id: 'S3',
            name: '跳闸详图',
            folioNumber: '03',
            parentSheetId: 'S2',
            sheetKind: 'detail',
            order: 0,
          },
        ],
        devices: [
          { ...baseDevices[0], sheetId: 'S1' },
          { ...baseDevices[1], sheetId: 'S2' },
          { ...baseDevices[2], sheetId: 'S3' },
        ],
        wires: [],
      }
      await writeFile(join(dir, 'nested.elecanvs.json'), JSON.stringify(nestedDoc), 'utf8')

      const nestedSummary = (await summaryTool.execute({ path: 'nested.elecanvs.json' })) as {
        deviceCount: number
        sheetTree: Array<{
          id: string
          name: string
          folioNumber?: string
          parentId: string | null
          depth: number
          sheetKind?: string
          itemCount: number
          childSheetCount: number
          pathNames: string[]
        }>
        hierarchyCycles: number
      }
      expect(nestedSummary.deviceCount).toBe(3)
      expect(nestedSummary.hierarchyCycles).toBe(0)
      expect(nestedSummary.sheetTree).toEqual([
        {
          id: 'S1',
          name: '系统总览',
          folioNumber: '01',
          parentId: null,
          depth: 0,
          sheetKind: 'overview',
          itemCount: 1,
          childSheetCount: 1,
          pathNames: ['系统总览'],
        },
        {
          id: 'S2',
          name: '保护子图',
          folioNumber: '02',
          parentId: 'S1',
          depth: 1,
          sheetKind: 'subdiagram',
          itemCount: 1,
          childSheetCount: 1,
          pathNames: ['系统总览', '保护子图'],
        },
        {
          id: 'S3',
          name: '跳闸详图',
          folioNumber: '03',
          parentId: 'S2',
          depth: 2,
          sheetKind: 'detail',
          itemCount: 1,
          childSheetCount: 0,
          pathNames: ['系统总览', '保护子图', '跳闸详图'],
        },
      ])

      const nestedBlocks = summaryTool.output.render(
        { path: 'nested.elecanvs.json' },
        nestedSummary,
      )
      expect(nestedBlocks).toHaveLength(2)
      expect(nestedBlocks[0].text).toContain('图纸层级（3 页）')
      expect(nestedBlocks[0].text).toContain('- S1 #01 系统总览 [overview]')
      expect(nestedBlocks[0].text).toContain('  - S2 #02 保护子图 [subdiagram]')
      expect(nestedBlocks[0].text).toContain('    - S3 #03 跳闸详图 [detail]')
      expect(JSON.parse(nestedBlocks[1].text)).toEqual(nestedSummary)

      // 3. Filtering by sheetId summarizes only that sheet while keeping full sheetTree
      const s2Summary = (await summaryTool.execute({
        path: 'nested.elecanvs.json',
        sheetId: 'S2',
      })) as {
        deviceCount: number
        devices: Array<{ id: string }>
        sheetTree: Array<{ id: string }>
        hierarchyCycles: number
      }
      expect(s2Summary.deviceCount).toBe(1)
      expect(s2Summary.devices[0].id).toBe(baseDevices[1].id)
      expect(s2Summary.sheetTree.map((n) => n.id)).toEqual(['S1', 'S2', 'S3'])
      expect(s2Summary.hierarchyCycles).toBe(0)

      await expect(
        summaryTool.execute({ path: 'nested.elecanvs.json', sheetId: 'NO_SUCH_SHEET' }),
      ).rejects.toThrow(/\[INVALID_ARGUMENT\]/)

      // 4. Cycle detection count surfaced when parentSheetId forms a cycle
      const cyclicDoc = {
        ...nestedDoc,
        sheets: [
          { id: 'S1', name: 'A', parentSheetId: 'S2' },
          { id: 'S2', name: 'B', parentSheetId: 'S1' },
        ],
        devices: [{ ...baseDevices[0], sheetId: 'S1' }],
      }
      await writeFile(join(dir, 'cyclic.elecanvs.json'), JSON.stringify(cyclicDoc), 'utf8')
      const cyclicSummary = (await summaryTool.execute({ path: 'cyclic.elecanvs.json' })) as {
        hierarchyCycles: number
        sheetTree: Array<{ id: string }>
      }
      expect(cyclicSummary.hierarchyCycles).toBe(1)
      expect(cyclicSummary.sheetTree).toHaveLength(2)
      const cyclicBlocks = summaryTool.output.render(
        { path: 'cyclic.elecanvs.json' },
        cyclicSummary,
      )
      expect(cyclicBlocks[0].text).toContain('检测到 1 处图纸层级循环')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
