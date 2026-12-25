/**
 * Helpers for importing a hierarchical KiCad schematic from the editor.
 *
 * A hierarchy lives in several `.kicad_sch` files: the root schematic holds
 * `(sheet ... (property "Sheetfile" "child.kicad_sch"))` blocks that point at
 * child files. `importKicadSchematic(text, { sheetFiles })` already accepts a
 * map of child texts; this module only decides which of the selected files is
 * the root and how to key the rest.
 */

export interface KicadImportFile {
  name: string
  text: string
}

export interface KicadImportPlan {
  /** The schematic to pass to `importKicadSchematic` as the top-level text. */
  root: KicadImportFile
  /** Child texts keyed by the selected file name (basename). */
  sheetFiles: Record<string, string>
  /** Number of selected sub-sheet files (all files except the root). */
  childCount: number
  /** Selected files that no selected schematic references (kept in sheetFiles, just reported). */
  unusedFiles: string[]
  /** Basenames that occurred more than once (the first selection wins). */
  duplicates: string[]
}

export function basenameOf(name: string): string {
  const parts = name.split(/[\\/]/)
  return parts[parts.length - 1] || name
}

/** Collect `Sheetfile` property values of `(sheet ...)` blocks (order preserved, de-duplicated). */
export function listKicadSheetReferences(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const re = /\(property\s+"Sheetfile"\s+"((?:\\.|[^"\\])*)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const value = match[1].replace(/\\(["\\])/g, '$1')
    if (!value || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

/**
 * Pick the root schematic among the selected files and build the `sheetFiles`
 * map. The root is the selected file that no other selected file references
 * (when several qualify, prefer the one that references the most selected
 * files; ties keep the original order). When every file is referenced (a
 * cycle), fall back to the file with the most outgoing references.
 */
export function planKicadImport(files: KicadImportFile[]): KicadImportPlan {
  const kicad = files.filter((file) => file.name.toLowerCase().endsWith('.kicad_sch'))
  if (kicad.length === 0) throw new Error('没有可导入的 .kicad_sch 文件')

  const duplicates: string[] = []
  const byBase = new Map<string, KicadImportFile>()
  for (const file of kicad) {
    const base = basenameOf(file.name)
    if (byBase.has(base)) duplicates.push(base)
    else byBase.set(base, file)
  }

  const references = new Map<KicadImportFile, string[]>()
  const referenced = new Set<string>()
  for (const file of kicad) {
    const refs = listKicadSheetReferences(file.text).map(basenameOf)
    references.set(file, refs)
    for (const ref of refs) referenced.add(ref)
  }

  const knownBases = new Set(kicad.map((f) => basenameOf(f.name)))
  const outDegree = (file: KicadImportFile) =>
    (references.get(file) ?? []).filter((ref) => knownBases.has(ref)).length

  let candidates = kicad.filter((file) => !referenced.has(basenameOf(file.name)))
  if (candidates.length === 0) candidates = [...kicad]
  let root = candidates[0]
  let best = outDegree(root)
  for (const file of candidates.slice(1)) {
    const degree = outDegree(file)
    if (degree > best) {
      root = file
      best = degree
    }
  }

  const sheetFiles: Record<string, string> = {}
  const unusedFiles: string[] = []
  for (const file of kicad) {
    if (file === root) continue
    const base = basenameOf(file.name)
    if (!(base in sheetFiles)) sheetFiles[base] = file.text
    if (!referenced.has(base)) unusedFiles.push(file.name)
  }

  return { root, sheetFiles, childCount: kicad.length - 1, unusedFiles, duplicates }
}
