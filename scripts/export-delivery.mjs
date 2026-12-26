#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  buildDeliveryPackage,
  canonicalJson,
  parseProjectPackage,
  sha256Hex,
} from '../packages/ir/dist/index.js'
import { buildTerminalStripSvg } from '../packages/terminal-plugin/dist/index.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function usage(message) {
  if (message) console.error(`错误：${message}`)
  console.error(
    '用法：node scripts/export-delivery.mjs <input.elecanvs|.json> --out <dir> [--date YYYY-MM-DD] [--pdf] [--chrome <path>] [--xlsx-bom] [--card-template <json>] [--card-svg]',
  )
  process.exit(message ? 1 : 0)
}

function parseArgs(argv) {
  const options = {
    input: undefined,
    out: undefined,
    date: '1970-01-01',
    pdf: false,
    xlsxBom: false,
    cardTemplate: undefined,
    cardSvg: false,
    chrome: undefined,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') usage()
    if (arg === '--pdf') {
      options.pdf = true
      continue
    }
    if (arg === '--xlsx-bom') {
      options.xlsxBom = true
      continue
    }
    if (arg === '--card-svg') {
      options.cardSvg = true
      continue
    }
    if (!['--out', '--date', '--chrome', '--card-template'].includes(arg)) {
      if (!options.input && !arg.startsWith('--')) {
        options.input = arg
        continue
      }
      usage(`未知参数：${arg}`)
    }
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) usage(`${arg} 缺少值`)
    if (arg === '--out') options.out = value
    if (arg === '--date') options.date = value
    if (arg === '--chrome') options.chrome = value
    if (arg === '--card-template') options.cardTemplate = value
    index += 1
  }
  if (!options.input || !options.out) usage('必须提供输入文件和 --out 输出目录')
  return options
}

function loadDocument(inputPath) {
  const text = readFileSync(inputPath, 'utf8').replace(/^\uFEFF/, '')
  if (/\.elecanvs$/i.test(inputPath)) {
    const parsed = parseProjectPackage(text)
    if (!parsed.ok) {
      throw new Error(parsed.issues.map((issue) => `${issue.code}: ${issue.message}`).join('; '))
    }
    return parsed.project.document
  }
  return JSON.parse(text)
}

function safeTarget(root, filePath) {
  if (isAbsolute(filePath)) throw new Error(`交付文件必须使用相对路径：${filePath}`)
  const target = resolve(root, filePath)
  const fromRoot = relative(root, target)
  if (!fromRoot || fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    throw new Error(`交付文件路径越界：${filePath}`)
  }
  return target
}

function findChrome(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.ELECANVS_CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) {
    throw new Error('未找到 Chrome/Chromium；请用 --chrome <path> 或 ELECANVS_CHROME 指定')
  }
  return found
}

/** Keep Chromium's variable PDF dates/IDs byte-stable without breaking xref offsets. */
function normalizePdfBytes(buffer, date) {
  const text = buffer.toString('latin1')
  const fixedDate = `D:${date.replaceAll('-', '')}000000`
  const fixedPdfDate = (length) => {
    const targetLength = length + 'D:'.length
    if (targetLength === fixedDate.length + 1) return `${fixedDate}Z`
    if (targetLength === fixedDate.length + 7) return `${fixedDate}+00'00'`
    if (targetLength > fixedDate.length + 7) {
      return `${fixedDate}+00'00'${'0'.repeat(targetLength - fixedDate.length - 7)}`
    }
    throw new Error('PDF 日期字段长度异常，无法固定日期')
  }
  const normalized = text
    .replace(/\/CreationDate\s*\(D:([^)]*)\)/g, (match, value) => {
      return `/CreationDate (${fixedPdfDate(value.length)})`
    })
    .replace(/\/ModDate\s*\(D:([^)]*)\)/g, (match, value) => {
      return `/ModDate (${fixedPdfDate(value.length)})`
    })
    .replace(/\/ID\[\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\]/g, (match, first, second) => {
      const pad = (hex) => '0'.repeat(hex.length)
      return `/ID[<${pad(first)}><${pad(second)}>]`
    })
  return Buffer.from(normalized, 'latin1')
}

async function renderPdf(outDir, date, chromePath) {
  const chrome = findChrome(chromePath)
  const pdfPath = resolve(outDir, 'schematic.pdf')
  const profileDir = mkdtempSync(resolve(tmpdir(), 'elecanvs-delivery-pdf-'))
  try {
    const htmlUrl = pathToFileURL(resolve(outDir, 'schematic.html')).href
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-background-networking',
      '--disable-extensions',
      '--no-first-run',
      '--no-pdf-header-footer',
      `--user-data-dir=${profileDir}`,
      `--print-to-pdf=${pdfPath}`,
      htmlUrl,
    ]
    const result = spawnSync(chrome, args, {
      encoding: 'utf8',
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
    })
    if (result.error) throw result.error
    if (result.status !== 0) {
      throw new Error(
        `Chrome PDF 导出失败（${result.status}）：${result.stderr || result.stdout || '无输出'}`,
      )
    }
    if (!existsSync(pdfPath)) throw new Error('Chrome 未生成 schematic.pdf')
    const bytes = readFileSync(pdfPath)
    writeFileSync(pdfPath, normalizePdfBytes(bytes, date))
    return {
      path: 'schematic.pdf',
      content: '',
      mediaType: 'application/pdf',
      size: bytes.length,
      sha256: sha256Hex(normalizePdfBytes(bytes, date)),
    }
  } finally {
    rmSync(profileDir, { recursive: true, force: true })
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const doc = loadDocument(resolve(options.input))
  const terminalCardTemplate = options.cardTemplate
    ? JSON.parse(readFileSync(resolve(options.cardTemplate), 'utf8').replace(/^\uFEFF/, ''))
    : undefined
  const result = buildDeliveryPackage(doc, {
    date: options.date,
    bomXlsx: options.xlsxBom,
    terminalCardTemplate: terminalCardTemplate ?? (options.cardSvg ? {} : undefined),
    terminalCardSvg:
      options.cardSvg || terminalCardTemplate
        ? undefined
        : (devices, renderOptions) =>
            devices.map((device) => buildTerminalStripSvg(device, renderOptions)).join('\n'),
  })
  const outDir = resolve(options.out)
  const targets = result.files.map((file) => ({ file, target: safeTarget(outDir, file.path) }))
  for (const { target } of targets) mkdirSync(dirname(target), { recursive: true })
  for (const { file, target } of targets) writeFileSync(target, file.bytes ?? file.content)

  if (options.pdf) {
    const pdf = await renderPdf(outDir, options.date, options.chrome)
    result.manifest.files.push(pdf)
    result.manifest.files.sort((left, right) =>
      left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
    )
    result.manifest.filesSha256 = sha256Hex(canonicalJson(result.manifest.files))
    writeFileSync(resolve(outDir, 'manifest.json'), `${canonicalJson(result.manifest)}\n`, 'utf8')
  }

  console.log(`已生成 ${result.manifest.files.length} 个文件：${outDir}`)
  console.log(`日期：${result.manifest.date}；清单 SHA-256：${result.manifest.filesSha256}`)
  console.log(
    `ERC：错误 ${result.manifest.erc.error}，警告 ${result.manifest.erc.warning}，提示 ${result.manifest.erc.info}`,
  )
  if (options.pdf) console.log(`PDF：${resolve(outDir, 'schematic.pdf')}`)
}

main().catch((error) => {
  console.error(`交付包生成失败：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
