import { describe, expect, it } from 'vitest'
import {
  basenameOf,
  listKicadSheetReferences,
  planKicadImport,
  type KicadImportFile,
} from './kicadImportFiles'

function sheetBlock(file: string): string {
  return `(sheet (at 0 0) (size 10 10) (property "Sheetname" "子图") (property "Sheetfile" "${file}"))`
}

function file(name: string, body = ''): KicadImportFile {
  return { name, text: `(kicad_sch (version 20231120) ${body})` }
}

describe('kicadImportFiles', () => {
  it('uses basename for nested paths', () => {
    expect(basenameOf('a/b/power.kicad_sch')).toBe('power.kicad_sch')
    expect(basenameOf('C:\\proj\\power.kicad_sch')).toBe('power.kicad_sch')
    expect(basenameOf('power.kicad_sch')).toBe('power.kicad_sch')
  })

  it('lists Sheetfile properties and de-duplicates them', () => {
    const text = `(kicad_sch ${sheetBlock('a.kicad_sch')} ${sheetBlock('a.kicad_sch')} ${sheetBlock('dir/b.kicad_sch')})`
    expect(listKicadSheetReferences(text)).toEqual(['a.kicad_sch', 'dir/b.kicad_sch'])
  })

  it('returns the only file as root when a single schematic is selected', () => {
    const only = file('root.kicad_sch')
    const plan = planKicadImport([only])
    expect(plan.root).toBe(only)
    expect(plan.sheetFiles).toEqual({})
    expect(plan.childCount).toBe(0)
    expect(plan.unusedFiles).toEqual([])
  })

  it('picks the unreferenced file as root regardless of selection order', () => {
    const root = file('root.kicad_sch', sheetBlock('power.kicad_sch'))
    const child = file('power.kicad_sch')
    for (const files of [
      [root, child],
      [child, root],
    ]) {
      const plan = planKicadImport(files)
      expect(plan.root).toBe(root)
      expect(Object.keys(plan.sheetFiles)).toEqual(['power.kicad_sch'])
      expect(plan.sheetFiles['power.kicad_sch']).toBe(child.text)
      expect(plan.childCount).toBe(1)
      expect(plan.unusedFiles).toEqual([])
    }
  })

  it('handles three levels and directory-qualified Sheetfile values', () => {
    const root = file('top.kicad_sch', sheetBlock('sub/mid.kicad_sch'))
    const mid = file('mid.kicad_sch', sheetBlock('leaf.kicad_sch'))
    const leaf = file('leaf.kicad_sch')
    const plan = planKicadImport([leaf, mid, root])
    expect(plan.root).toBe(root)
    expect(plan.sheetFiles).toEqual({
      'mid.kicad_sch': mid.text,
      'leaf.kicad_sch': leaf.text,
    })
    expect(plan.childCount).toBe(2)
  })

  it('falls back to the file with the most references when every file is referenced', () => {
    const a = file('a.kicad_sch', sheetBlock('b.kicad_sch'))
    const b = file('b.kicad_sch', sheetBlock('a.kicad_sch'))
    const plan = planKicadImport([b, a])
    // Both reference one another equally: the first candidate in selection order wins.
    expect(plan.root).toBe(b)
    expect(plan.childCount).toBe(1)
    expect(planKicadImport([a, b]).root).toBe(a)
  })

  it('prefers the candidate that references more selected files', () => {
    const a = file('a.kicad_sch', sheetBlock('shared.kicad_sch'))
    const b = file('b.kicad_sch')
    const shared = file('shared.kicad_sch')
    const plan = planKicadImport([b, a, shared])
    expect(plan.root).toBe(a)
    expect(plan.unusedFiles).toEqual(['b.kicad_sch'])
  })

  it('reports duplicate basenames and keeps the first selection', () => {
    const first = file('dup.kicad_sch', ';first')
    const second = file('dir/dup.kicad_sch', ';second')
    const root = file('root.kicad_sch', sheetBlock('dup.kicad_sch'))
    const plan = planKicadImport([root, first, second])
    expect(plan.root).toBe(root)
    expect(plan.duplicates).toEqual(['dup.kicad_sch'])
    expect(plan.sheetFiles['dup.kicad_sch']).toBe(first.text)
  })

  it('ignores non-schematic files and throws when none are selected', () => {
    expect(() => planKicadImport([{ name: 'notes.txt', text: '' }])).toThrow()
    const root = file('root.kicad_sch')
    const plan = planKicadImport([{ name: 'README.md', text: '' }, root])
    expect(plan.root).toBe(root)
  })

  it('handles escaped quotes in Sheetfile values', () => {
    const text = `(property "Sheetfile" "a\\"b.kicad_sch")`
    expect(listKicadSheetReferences(text)).toEqual(['a"b.kicad_sch'])
  })
})
