import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY, validateDocument } from '@elecanvs/ir'
import { createElecanvsTools } from './index.js'

const KICAD_SCH = `(kicad_sch (version 20250114) (generator elecanvs_test)
  (lib_symbols
    (symbol "Device:R"
      (rectangle (start -2 -1) (end 2 1))
      (pin passive line (at 0 0 0) (length 2)
        (name "~") (number "1"))
      (pin passive line (at 5 0 180) (length 2)
        (name "~") (number "2"))
    )
  )
  (symbol (lib_id "Device:R") (at 10 10 0) (unit 1)
    (property "Reference" "R1")
    (property "Value" "10k"))
  (wire (pts (xy 15 10) (xy 25 10)))
)`

describe('elecanvs KiCad tools', () => {
  it('exports a deterministic KiCad version E netlist when date is fixed', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-kicad-netlist-'))
    try {
      await writeFile(
        join(dir, '10kv.elecanvs.json'),
        JSON.stringify(SAMPLE_10KV_SECONDARY),
        'utf8',
      )
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
      const tool = tools.get('elecanvs_export_kicad_netlist')!
      expect(tool.parameters.required).toEqual(['path'])

      const args = {
        path: '10kv.elecanvs.json',
        source: 'unit-test',
        date: '2024-01-02T03:04:05Z',
        tool: 'elecanvs-test',
      }
      const first = (await tool.execute(args)) as { netlist: string }
      const second = (await tool.execute(args)) as { netlist: string }
      expect(first.netlist).toBe(second.netlist)
      expect(first.netlist.startsWith('(export (version "E")')).toBe(true)
      expect(first.netlist).toContain('(source "unit-test")')
      expect(first.netlist).toContain('(date "2024-01-02T03:04:05Z")')
      expect(first.netlist).toContain('(tool "elecanvs-test")')
      expect(first.netlist).toContain('(components')
      expect(first.netlist).toContain('(comp (ref "')
      expect(first.netlist).toContain('(nets')
      expect(first.netlist).toContain('(node (ref "')

      const blocks = tool.output.render(args, first)
      expect(blocks).toEqual([{ type: 'text', text: first.netlist }])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('imports a minimal .kicad_sch preview without writing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-kicad-preview-'))
    try {
      await writeFile(join(dir, 'mini.kicad_sch'), KICAD_SCH, 'utf8')
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
      const tool = tools.get('elecanvs_import_kicad')!
      expect(tool.parameters.required).toEqual(['kicadPath'])

      const preview = (await tool.execute({
        kicadPath: 'mini.kicad_sch',
        title: 'Custom KiCad',
        scale: 2,
      })) as {
        title: string
        written: boolean
        deviceCount: number
        wireCount: number
        warnings: string[]
        stats: Record<string, number>
        summary: Record<string, unknown>
        ercCount: number
        document: { devices: unknown[] }
      }
      expect(preview.written).toBe(false)
      expect(preview.title).toBe('Custom KiCad')
      expect(preview.deviceCount).toBe(1)
      expect(Array.isArray(preview.warnings)).toBe(true)
      expect(preview.stats).toMatchObject({ symbols: 1 })
      expect(preview.summary).toBeDefined()
      expect(typeof preview.ercCount).toBe('number')
      expect(preview.document.devices).toHaveLength(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('imports hierarchical KiCad sheets when sheetPaths are provided', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-kicad-hier-'))
    try {
      const fixtures = new URL('../../importers/test-fixtures/fidelity/', import.meta.url)
      await writeFile(
        join(dir, 'root.kicad_sch'),
        await readFile(new URL('kicad-hierarchy-root.kicad_sch', fixtures), 'utf8'),
        'utf8',
      )
      await writeFile(
        join(dir, 'kicad-hierarchy-power.kicad_sch'),
        await readFile(new URL('kicad-hierarchy-power.kicad_sch', fixtures), 'utf8'),
        'utf8',
      )
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
      const tool = tools.get('elecanvs_import_kicad')!
      const preview = (await tool.execute({
        kicadPath: 'root.kicad_sch',
        sheetPaths: ['kicad-hierarchy-power.kicad_sch'],
      })) as {
        deviceCount: number
        document: {
          sheets: Array<{ id: string; parentSheetId?: string }>
          devices: Array<{ meta?: Record<string, unknown> }>
        }
      }
      expect(preview.document.sheets.map((sheet) => sheet.id)).toEqual(['S1', 'S2'])
      expect(preview.document.sheets[1].parentSheetId).toBe('S1')
      expect(preview.deviceCount).toBe(5)
      expect(
        preview.document.devices.filter((device) => device.meta?.sheetInterface === true),
      ).toHaveLength(2)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('writes a new .json, refuses SAME_TARGET, and requires overwrite + expectedHash', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-kicad-write-'))
    try {
      await writeFile(join(dir, 'mini.kicad_sch'), KICAD_SCH, 'utf8')
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))
      const tool = tools.get('elecanvs_import_kicad')!

      await expect(
        tool.execute({ kicadPath: 'mini.kicad_sch', outPath: 'mini.kicad_sch' }),
      ).rejects.toThrow(/SAME_TARGET/)

      const first = (await tool.execute({
        kicadPath: 'mini.kicad_sch',
        outPath: 'out.elecanvs.json',
      })) as {
        written: boolean
        overwritten: boolean
        path: string
        hash: string
        document?: unknown
      }
      expect(first).toMatchObject({
        written: true,
        overwritten: false,
        path: 'out.elecanvs.json',
      })
      expect(first.hash).toMatch(/^[a-f0-9]{64}$/)
      expect(first.document).toBeUndefined()
      const persisted = JSON.parse(await readFile(join(dir, 'out.elecanvs.json'), 'utf8'))
      expect(validateDocument(persisted).valid).toBe(true)
      expect(persisted.devices).toHaveLength(1)

      let conflict = ''
      try {
        await tool.execute({ kicadPath: 'mini.kicad_sch', outPath: 'out.elecanvs.json' })
      } catch (err) {
        conflict = err instanceof Error ? err.message : String(err)
      }
      expect(conflict).toContain('TARGET_EXISTS')
      expect(conflict).toContain('currentHash=' + first.hash)

      await expect(
        tool.execute({
          kicadPath: 'mini.kicad_sch',
          outPath: 'out.elecanvs.json',
          overwrite: true,
        }),
      ).rejects.toThrow(/EXPECTED_HASH_REQUIRED/)

      const overwritten = (await tool.execute({
        kicadPath: 'mini.kicad_sch',
        outPath: 'out.elecanvs.json',
        overwrite: true,
        expectedHash: first.hash,
      })) as { written: boolean; overwritten: boolean; backupPath?: string }
      expect(overwritten).toMatchObject({ written: true, overwritten: true })
      expect(overwritten.backupPath).toBeTruthy()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
