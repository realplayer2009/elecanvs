#!/usr/bin/env node
/**
 * Bulk-import external symbols into an `elecanvs-symbol-pack` JSON file.
 *
 *   node scripts/import-symbols.mjs <file-or-directory...> --out <pack.json> [options]
 *
 * Supported inputs: QElectroTech `.elmt`, standalone `.svg`, symblr v1 packs (`.json`),
 * KiCad 6–10 `.kicad_sym` libraries (classic files or a KiCad 10 `.kicad_symdir` folder).
 * The output file can be loaded in the editor: 符号库 → 导入自定义符号 → 选择该 JSON。
 * See docs/SYMBOL_IMPORT.md for the format, licensing notes and examples.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSymbolPack, importSymbolFiles } from '../packages/symbols/dist/bulkImport.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VERSION = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version
const MAX_FILE_BYTES = 4 * 1024 * 1024
const MAX_KICAD_BYTES = 32 * 1024 * 1024

function usage() {
  console.log(`elecanvs 外部符号批量导入 ${VERSION}

用法:
  node scripts/import-symbols.mjs <文件或目录...> --out <pack.json> [选项]

选项:
  -o, --out <file>        输出 elecanvs-symbol-pack JSON（必需）
      --license <spdx>    来源许可证，写入溯源信息（如 CC-BY-3.0 / CC0-1.0）
      --source-url <url>  来源地址，写入溯源信息
      --category <name>   元件库分类名（默认「导入符号」）
      --prefix <prefix>   自定义 id 前缀（默认 qet / svg / symblr）
      --max-size <n>      导入后最长边，默认 160，最小 16
      --discipline <a,b>  仅 symblr：只导入指定 discipline（如 electrical）
      --lang <zh|en>      QET 元件的首选名称语言（默认 zh，缺失时回退 en）
      --kicad-units <all|first>  KiCad 多单元符号：all=每个单元一个符号（默认），first=只导首单元
      --limit <n>         最多读取 n 个文件（调试用）
      --merge <pack.json> 合并进已有 pack；已存在的同 id 符号跳过
      --strict            有任何文件被拒绝时以退出码 1 结束
      --json              额外输出机器可读摘要
      --list              只列出将被读取的文件，不写输出
  -h, --help              显示本帮助

示例:
  node scripts/import-symbols.mjs examples/symbols --out examples/symbol-packs/demo-symbol-pack.json
  node scripts/import-symbols.mjs ~/qelectrotech-elements/10_electric/91_en_60617 \\
      --out qet-iec.elecanvs-symbols.json --license CC-BY-3.0 --category "QET IEC 60617"
  node scripts/import-symbols.mjs ~/kicad-symbols/Device.kicad_sym \
      --out kicad-device.elecanvs-symbols.json --license CC-BY-SA-4.0 --prefix kicad
`)
}

function parseArgs(argv) {
  const opts = {
    inputs: [],
    out: null,
    license: undefined,
    sourceUrl: undefined,
    category: undefined,
    prefix: undefined,
    maxSize: undefined,
    disciplines: undefined,
    lang: undefined,
    kicadUnits: undefined,
    limit: undefined,
    merge: null,
    strict: false,
    json: false,
    list: false,
    help: false,
  }
  const need = (flag, value) => {
    if (value === undefined || value.startsWith('--')) {
      console.error(`选项 ${flag} 缺少参数值`)
      process.exit(2)
    }
    return value
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    switch (arg) {
      case '-h':
      case '--help':
        opts.help = true
        break
      case '-o':
      case '--out':
        opts.out = need(arg, argv[++i])
        break
      case '--license':
        opts.license = need(arg, argv[++i])
        break
      case '--source-url':
        opts.sourceUrl = need(arg, argv[++i])
        break
      case '--category':
        opts.category = need(arg, argv[++i])
        break
      case '--prefix':
        opts.prefix = need(arg, argv[++i])
        break
      case '--max-size':
        opts.maxSize = Number(need(arg, argv[++i]))
        break
      case '--discipline':
      case '--disciplines':
        opts.disciplines = need(arg, argv[++i])
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        break
      case '--lang':
        opts.lang = need(arg, argv[++i])
        break
      case '--kicad-units':
        opts.kicadUnits = need(arg, argv[++i])
        break
      case '--limit':
        opts.limit = Number(need(arg, argv[++i]))
        break
      case '--merge':
        opts.merge = need(arg, argv[++i])
        break
      case '--strict':
        opts.strict = true
        break
      case '--json':
        opts.json = true
        break
      case '--list':
        opts.list = true
        break
      default:
        if (arg.startsWith('-')) {
          console.error(`未知选项 ${arg}`)
          process.exit(2)
        }
        opts.inputs.push(arg)
    }
  }
  return opts
}

const SUPPORTED = new Set(['.elmt', '.svg', '.json', '.kicad_sym'])

function looksLikeSymblrPack(text) {
  try {
    const parsed = JSON.parse(text)
    return Boolean(
      parsed && typeof parsed === 'object' && parsed.manifest && Array.isArray(parsed.symbols),
    )
  } catch {
    return false
  }
}

function walkDirectory(dir, out) {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      walkDirectory(full, out)
      continue
    }
    if (!entry.isFile()) continue
    const ext = extname(entry.name).toLowerCase()
    if (!SUPPORTED.has(ext)) continue
    if (ext === '.json') {
      // Only symblr packs are symbols; ignore unrelated JSON files when walking a tree.
      const text = readFileSync(full, 'utf8')
      if (!looksLikeSymblrPack(text)) continue
    }
    out.push(full)
  }
}

function collectFiles(inputs) {
  const files = []
  for (const input of inputs) {
    const abs = resolve(process.cwd(), input)
    if (!existsSync(abs)) {
      console.error(`输入不存在: ${input}`)
      process.exit(2)
    }
    const stat = statSync(abs)
    if (stat.isDirectory()) walkDirectory(abs, files)
    else files.push(abs)
  }
  return [...new Set(files)]
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    usage()
    return
  }
  if (opts.inputs.length === 0) {
    usage()
    process.exit(2)
  }
  if (!opts.list && !opts.out) {
    console.error('缺少 --out <pack.json>')
    process.exit(2)
  }
  if (opts.maxSize !== undefined && (!Number.isFinite(opts.maxSize) || opts.maxSize < 16)) {
    console.error('--max-size 必须是不小于 16 的数字')
    process.exit(2)
  }
  if (opts.lang !== undefined && opts.lang !== 'zh' && opts.lang !== 'en') {
    console.error('--lang 只能是 zh 或 en')
    process.exit(2)
  }
  if (opts.kicadUnits !== undefined && opts.kicadUnits !== 'all' && opts.kicadUnits !== 'first') {
    console.error('--kicad-units 只能是 all 或 first')
    process.exit(2)
  }

  let paths = collectFiles(opts.inputs)
  if (opts.limit !== undefined) paths = paths.slice(0, Math.max(0, opts.limit))
  if (paths.length === 0) {
    console.error('未找到可导入的文件（.elmt / .svg / symblr pack .json / .kicad_sym）')
    process.exit(1)
  }
  if (opts.list) {
    for (const p of paths) console.log(relative(process.cwd(), p))
    console.log(`共 ${paths.length} 个文件`)
    return
  }

  const files = []
  const skipped = []
  for (const abs of paths) {
    const stat = statSync(abs)
    const display = relative(process.cwd(), abs).replace(/\\/g, '/')
    const limit = extname(abs).toLowerCase() === '.kicad_sym' ? MAX_KICAD_BYTES : MAX_FILE_BYTES
    if (stat.size > limit) {
      skipped.push({ file: display, reason: `larger than ${limit} bytes` })
      continue
    }
    files.push({ path: display, content: readFileSync(abs, 'utf8').replace(/^\uFEFF/, '') })
  }

  const options = {}
  if (opts.prefix) options.idPrefix = opts.prefix
  if (opts.category) options.categoryLabel = opts.category
  if (opts.maxSize !== undefined) options.maxSize = opts.maxSize
  if (opts.license) options.license = opts.license
  if (opts.sourceUrl) options.sourceUrl = opts.sourceUrl
  if (opts.lang) options.preferLanguage = opts.lang
  if (opts.kicadUnits) options.kicadUnits = opts.kicadUnits
  if (opts.disciplines && opts.disciplines.length > 0) options.disciplines = opts.disciplines

  const result = importSymbolFiles(files, options)

  let existing = null
  if (opts.merge) {
    const mergePath = resolve(process.cwd(), opts.merge)
    if (!existsSync(mergePath)) {
      console.error(`--merge 文件不存在: ${opts.merge}`)
      process.exit(2)
    }
    existing = JSON.parse(readFileSync(mergePath, 'utf8'))
    if (
      !existing ||
      existing.format !== 'elecanvs-symbol-pack' ||
      !Array.isArray(existing.symbols)
    ) {
      console.error('--merge 文件不是 elecanvs-symbol-pack（format 字段不匹配）')
      process.exit(2)
    }
    const known = new Set(existing.symbols.map((s) => s.id))
    const freshSymbols = []
    const freshProvenance = []
    let skippedExisting = 0
    for (let i = 0; i < result.symbols.length; i++) {
      const symbol = result.symbols[i]
      if (known.has(symbol.id)) {
        skippedExisting++
        continue
      }
      known.add(symbol.id)
      freshSymbols.push(symbol)
      if (result.provenance[i]) freshProvenance.push(result.provenance[i])
    }
    result.symbols = freshSymbols
    result.provenance = freshProvenance
    result.warnings.push(`${skippedExisting} symbols already present in ${opts.merge} were skipped`)
  }

  const pack = buildSymbolPack(result, {
    generator: `elecanvs-symbol-import/${VERSION}`,
    ...(opts.license ? { license: opts.license } : {}),
    ...(opts.sourceUrl ? { sourceUrl: opts.sourceUrl } : {}),
  })
  if (existing) {
    pack.symbols = [...existing.symbols, ...pack.symbols]
    pack.provenance = [...(existing.provenance ?? []), ...pack.provenance]
    pack.rejected = [...(existing.rejected ?? []), ...pack.rejected]
    pack.warnings = [...(existing.warnings ?? []), ...pack.warnings]
  }
  if (skipped.length > 0) {
    pack.warnings.push(...skipped.map((s) => `${s.file}: skipped (${s.reason})`))
  }

  const outPath = resolve(process.cwd(), opts.out)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, `${JSON.stringify(pack, null, 2)}\n`)

  const byCode = {}
  for (const r of result.rejected) byCode[r.code] = (byCode[r.code] ?? 0) + 1
  const summary = {
    files: files.length,
    skipped: skipped.length,
    imported: result.symbols.length,
    rejected: result.rejected.length,
    rejectedByCode: byCode,
    warnings: result.warnings.length,
    totalSymbolsInPack: pack.symbols.length,
    out: relative(process.cwd(), outPath) || opts.out,
  }
  if (opts.json) {
    console.log(
      JSON.stringify(
        { summary, rejected: result.rejected.slice(0, 50), warnings: result.warnings.slice(0, 20) },
        null,
        2,
      ),
    )
  } else {
    console.log(
      `读取文件: ${summary.files}${summary.skipped ? `（跳过 ${summary.skipped} 个过大文件）` : ''}`,
    )
    console.log(`成功导入: ${summary.imported} 个符号`)
    console.log(
      `被拒绝:   ${summary.rejected} 条${result.rejected.length ? ` ${JSON.stringify(byCode)}` : ''}`,
    )
    if (result.warnings.length > 0)
      console.log(`警告:     ${result.warnings.length} 条（如缺少 terminal 已回退默认端口）`)
    for (const r of result.rejected.slice(0, 10)) {
      console.log(
        `  - ${r.file}${r.originalId ? `#${r.originalId}` : ''}: [${r.code}] ${r.message}`,
      )
    }
    if (result.rejected.length > 10)
      console.log(`  … 其余 ${result.rejected.length - 10} 条见输出文件 rejected[]`)
    console.log(
      `输出:     ${summary.out}（共 ${summary.totalSymbolsInPack} 个符号，${(JSON.stringify(pack).length / 1024).toFixed(1)} KB）`,
    )
  }

  if (result.symbols.length === 0 && existing === null) {
    console.error('没有任何符号被导入')
    process.exit(1)
  }
  if (opts.strict && result.rejected.length > 0) process.exit(1)
}

main()
