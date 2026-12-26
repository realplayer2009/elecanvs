#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { verifyRealWorldExamples } from './verify-examples.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const QUIET = process.argv.includes('--quiet')
const stats = {
  files: 0,
  links: 0,
  anchors: 0,
  structures: 0,
  commands: 0,
  examples: 0,
  toolNames: 0,
}
const failures = []

function display(path) {
  return relative(ROOT, path) || '.'
}

function pass(message) {
  if (!QUIET) console.log(`✅ ${message}`)
}

function fail(message, detail = '') {
  failures.push({ message, detail })
  console.log(`❌ ${message}${detail ? `\n   ${detail}` : ''}`)
}

function read(path) {
  return readFileSync(path, 'utf8')
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

const tutorialFiles = [
  'README.md',
  '01-first-diagram.md',
  '02-multi-sheet.md',
  '03-terminal-strip.md',
  '04-ai-workflow.md',
  '05-import-export.md',
  'en/README.md',
  'en/01-first-diagram.md',
  'en/02-multi-sheet.md',
  'en/03-terminal-strip.md',
  'en/04-ai-workflow.md',
  'en/05-import-export.md',
].map((name) => resolve(ROOT, 'docs/tutorials', name))
const README = resolve(ROOT, 'README.md')
const docs = [...tutorialFiles, README]
const planningDocs = new Set()
for (const extra of [
  'docs/MCP.md',
  'docs/ROADMAP.md',
  'docs/LONG_TERM_PLAN.md',
  'docs/EXAMPLES.md',
  'examples/README.md',
  'skills/README.md',
]) {
  const path = resolve(ROOT, extra)
  if (existsSync(path)) {
    docs.push(path)
    planningDocs.add(path)
  }
}
const skillsDir = resolve(ROOT, 'skills')
if (existsSync(skillsDir)) {
  for (const path of walk(skillsDir)) if (path.endsWith('.md')) docs.push(path)
}
// RFC directories are optional while drafts are in progress.
for (const dir of ['docs/rfc', 'docs/rfcs']) {
  const rfcDir = resolve(ROOT, dir)
  if (!existsSync(rfcDir)) continue
  for (const path of walk(rfcDir)) {
    if (path.endsWith('.md')) {
      docs.push(path)
      planningDocs.add(path)
    }
  }
}

const sections = {
  zh: [
    /^##\s+目标\s*$/m,
    /^##\s+前置条件\s*$/m,
    /^##\s+编号步骤\s*$/m,
    /^##\s+预期结果\s*$/m,
    /^##\s+常见问题/m,
    /^##\s+相关文档\s*$/m,
  ],
  en: [
    /^##\s+Goal\s*$/m,
    /^##\s+Prerequisites\s*$/m,
    /^##\s+Numbered steps\s*$/m,
    /^##\s+Expected result\s*$/m,
    /^##\s+Troubleshooting/m,
    /^##\s+Related documentation\s*$/m,
  ],
}

console.log('📚 elecanvs documentation verification\n')

for (const path of tutorialFiles) {
  if (!existsSync(path)) {
    fail(`Missing tutorial: ${display(path)}`)
    continue
  }
  const text = read(path)
  stats.files++
  if (!text.trim()) {
    fail(`Empty tutorial: ${display(path)}`)
    continue
  }
  const english = path.includes(`${'en'}/`)
  if (path.endsWith(`${english ? 'en/' : ''}README.md`)) {
    const indexPattern = english ? /^##\s+Tutorial index\s*$/m : /^##\s+教程索引\s*$/m
    if (!indexPattern.test(text)) fail(`Tutorial index has no index section: ${display(path)}`)
  } else {
    const missing = (english ? sections.en : sections.zh).filter((pattern) => !pattern.test(text))
    if (missing.length > 0)
      fail(
        `Missing required sections: ${display(path)}`,
        `Expected goal, prerequisites, numbered steps, expected result, troubleshooting, and related docs (${missing.length} missing).`,
      )
  }
  if (text.trim().length >= 300) pass(`Tutorial structure: ${display(path)}`)
}

function parseFences(text) {
  const fences = []
  const lines = text.split(/\r?\n/)
  let open = null
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^\s*(`{3,}|~{3,})\s*(.*?)\s*$/)
    if (!open && match) {
      open = { marker: match[1], info: match[2].trim(), line: i + 1, body: [] }
    } else if (
      open &&
      match &&
      match[1][0] === open.marker[0] &&
      match[1].length >= open.marker.length &&
      !match[2].trim()
    ) {
      fences.push({ ...open, endLine: i + 1 })
      open = null
    } else if (open) {
      open.body.push(lines[i])
    }
  }
  return fences
}

function inFence(lineNumber, fences) {
  return fences.some((fence) => lineNumber > fence.line && lineNumber < fence.endLine)
}

const contents = new Map()
for (const path of docs) {
  if (existsSync(path)) contents.set(path, read(path))
}

function markdownAnchors(text) {
  const anchors = new Set()
  const used = new Map()
  for (const line of text.split(/\r?\n/)) {
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)
    const html = line.match(/<a\s+(?:[^>]*\s)?id=["']([^"']+)["']/i)
    if (html) anchors.add(html[1])
    if (!heading) continue
    const slug = heading[1]
      .replace(/<[^>]*>/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\-\s]/gu, '')
      .trim()
      .replace(/\s/g, '-')
    const count = used.get(slug) ?? 0
    anchors.add(count === 0 ? slug : `${slug}-${count}`)
    used.set(slug, count + 1)
  }
  return anchors
}

for (const relativePath of ['docs/LONG_TERM_PLAN.md']) {
  const path = resolve(ROOT, relativePath)
  if (!existsSync(path)) continue
  const text = read(path)
  const lines = text.split(/\r?\n/)
  const fences = parseFences(text)
  let expected = null
  const malformed = []
  const taskIds = new Set()
  for (let i = 0; i < lines.length; i++) {
    if (inFence(i + 1, fences)) continue
    const line = lines[i].trim()
    if (!line.startsWith('|') || !line.endsWith('|')) {
      expected = null
      continue
    }
    const cells = line.slice(1, -1).split(/(?<!\\)\|/)
    expected ??= cells.length
    if (cells.length !== expected)
      malformed.push(`line ${i + 1}: expected ${expected}, found ${cells.length}`)
    const taskId = line.match(/^\|\s*(?:✅\s*)?(E\d+)\s*\|/)?.[1]
    if (taskId) taskIds.add(taskId)
  }
  if (malformed.length > 0) {
    fail(`Malformed task table: ${relativePath}`, malformed.join('; '))
  } else {
    stats.structures++
    pass(`Task tables have consistent columns: ${relativePath}`)
  }
  const missingTaskIds = Array.from({ length: 12 }, (_, index) => `E${index + 1}`).filter(
    (taskId) => !taskIds.has(taskId),
  )
  if (missingTaskIds.length > 0) {
    fail(`Missing E1–E12 task rows: ${relativePath}`, missingTaskIds.join(', '))
  } else {
    stats.structures++
    pass(`Ecology task rows are parseable: ${relativePath}`)
  }
}

for (const relativePath of ['docs/ROADMAP.md']) {
  const path = resolve(ROOT, relativePath)
  if (!existsSync(path)) continue
  const text = read(path)
  const missing = Array.from({ length: 7 }, (_, index) => `T${index + 1}`).filter(
    (topic) => !new RegExp(`^###\\s+${topic}\\s+[·.]`, 'm').test(text),
  )
  if (missing.length > 0) fail(`Roadmap topics are missing: ${relativePath}`, missing.join(', '))
  else {
    stats.structures++
    pass(`T1–T7 topic headings are present: ${relativePath}`)
  }
}

const rootPackage = JSON.parse(read(resolve(ROOT, 'package.json')))
const workspacePackages = new Map()
for (const group of readdirSync(resolve(ROOT, 'packages'), { withFileTypes: true })) {
  if (!group.isDirectory()) continue
  const manifest = resolve(ROOT, 'packages', group.name, 'package.json')
  if (existsSync(manifest)) workspacePackages.set(JSON.parse(read(manifest)).name, manifest)
}

for (const [path, text] of contents) {
  const fences = parseFences(text)
  const lines = text.split(/\r?\n/)

  const linkTargets = []
  for (let i = 0; i < lines.length; i++) {
    if (inFence(i + 1, fences)) continue
    for (const match of lines[i].matchAll(
      /!?\[[^\]\n]*\]\(\s*(<[^>]+>|[^\s)]+)(?:\s+["'][^)]*["'])?\s*\)/g,
    )) {
      linkTargets.push({ raw: match[1].replace(/^<|>$/g, ''), line: i + 1 })
    }
    const reference = lines[i].match(/^\s{0,3}\[[^\]]+\]:\s*(<[^>]+>|[^\s]+)/)
    if (reference) linkTargets.push({ raw: reference[1].replace(/^<|>$/g, ''), line: i + 1 })
  }
  for (const { raw, line } of linkTargets) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(raw)) continue
    const target = decodeURIComponent(raw.split('#')[0].split('?')[0])
    if (!target) continue
    stats.links++
    const absolute = resolve(dirname(path), target)
    if (!existsSync(absolute)) {
      fail(`Broken relative link: ${display(path)}:${line}`, `${raw} → ${display(absolute)}`)
      continue
    }
    const anchor = raw.split('#')[1]
    if (!anchor || !planningDocs.has(path)) continue
    stats.anchors++
    const fragment = decodeURIComponent(anchor)
    // Only Markdown anchors have a stable, repository-owned slug contract.
    if (absolute.endsWith('.md') && statSync(absolute).isFile()) {
      const targetText = contents.get(absolute) ?? read(absolute)
      if (!markdownAnchors(targetText).has(fragment)) {
        fail(
          `Broken Markdown anchor: ${display(path)}:${line}`,
          `${raw} → ${display(absolute)}#${fragment}`,
        )
      }
    }
  }

  const commandLines = []
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*(?:#|$)/.test(lines[i])) commandLines.push({ text: lines[i], line: i + 1 })
  }
  for (const fence of fences.filter((item) =>
    /^(?:bash|sh|shell|console|zsh)(?:\s|$)/i.test(item.info),
  )) {
    for (const body of fence.body
      .join('\n')
      .replace(/\\\r?\n\s*/g, ' ')
      .split('\n')) {
      if (!/^\s*(?:#|$)/.test(body)) commandLines.push({ text: body, line: fence.line })
    }
  }

  for (const { text: command, line } of commandLines) {
    for (const run of command.matchAll(/\bpnpm\s+run\s+([a-z0-9:_-]+)/gi)) {
      const name = run[1]
      stats.commands++
      if (!Object.hasOwn(rootPackage.scripts ?? {}, name))
        fail(`Unknown root script in command: ${display(path)}:${line}`, `pnpm run ${name}`)
    }

    for (const nodeScript of command.matchAll(/\bnode\s+(scripts\/[a-z0-9_./-]+\.mjs)/gi)) {
      stats.commands++
      if (!existsSync(resolve(ROOT, nodeScript[1])))
        fail(`Missing Node script in command: ${display(path)}:${line}`, nodeScript[1])
    }

    for (const filter of command.matchAll(/\bpnpm\s+--filter\s+([^\s;&|`]+)\s+([a-z0-9:_-]+)/gi)) {
      stats.commands++
      const [, packageName, action] = filter
      const manifest = workspacePackages.get(packageName)
      if (!manifest) {
        fail(`Unknown workspace package in command: ${display(path)}:${line}`, packageName)
      } else if (
        !['exec', 'dlx', 'remove', 'add', 'install', 'update', 'publish', 'pack', 'link'].includes(
          action,
        )
      ) {
        const scripts = JSON.parse(read(manifest)).scripts ?? {}
        if (!Object.hasOwn(scripts, action))
          fail(
            `Unknown workspace script in command: ${display(path)}:${line}`,
            `${packageName} → ${action}`,
          )
      }
    }
  }
}

pass(
  `Checked ${docs.filter((path) => existsSync(path)).length} Markdown files, ${stats.links} relative links, ${stats.anchors} anchors, ${stats.structures} structures, and ${stats.commands} commands`,
)

const irEntry = resolve(ROOT, 'packages/ir/dist/index.js')
let ir = null
if (!existsSync(irEntry)) {
  fail(
    'IR build output is missing; executable examples cannot run',
    'Run: pnpm --filter @elecanvs/ir build',
  )
} else {
  try {
    ir = await import(pathToFileURL(irEntry).href)
  } catch (error) {
    fail('Cannot import @elecanvs/ir build output', `${irEntry}: ${error.message}`)
  }
}

if (ir) {
  const library = await verifyRealWorldExamples({ ir })
  if (library.failures.length > 0) {
    for (const detail of library.failures) fail('Real-world example library failed', detail)
  } else {
    pass(
      `Validated ${library.files} de-identified real-world examples (${library.devices} devices, ${library.wires} wires)`,
    )
  }
  let patchExamples = 0
  let documentExamples = 0
  for (const path of tutorialFiles.filter(
    (item) => item.endsWith('.md') && !item.endsWith('README.md'),
  )) {
    if (!existsSync(path)) continue
    const text = read(path)
    for (const fence of parseFences(text).filter(
      (item) =>
        /^json\s+elecanvs-(?:patch|doc)$/.test(item.info) ||
        /^elecanvs-(?:patch|doc)$/.test(item.info),
    )) {
      const isPatch = fence.info.includes('elecanvs-patch')
      const body = fence.body.join('\n').trim()
      stats.examples++
      let value
      try {
        value = JSON.parse(body)
      } catch (error) {
        fail(`Invalid JSON example: ${display(path)}:${fence.line}`, error.message)
        continue
      }
      if (isPatch) {
        patchExamples++
        if (!Array.isArray(value) || value.length === 0) {
          fail(`Patch example must be a non-empty array: ${display(path)}:${fence.line}`)
          continue
        }
        const sample = ir.SAMPLE_CABINET_WIRING ?? ir.sampleCabinetWiring
        if (!sample) {
          fail('IR build does not export SAMPLE_CABINET_WIRING; cannot execute patch examples')
          break
        }
        let result
        try {
          result = ir.applyPatchAtomic(structuredClone(sample), value)
        } catch (error) {
          fail(`Patch example threw: ${display(path)}:${fence.line}`, error.message)
          continue
        }
        if (result.errors?.length !== 0 || result.applied !== value.length) {
          fail(
            `Patch example failed: ${display(path)}:${fence.line}`,
            JSON.stringify({
              errors: result.errors,
              applied: result.applied,
              expected: value.length,
            }),
          )
        } else {
          pass(`Executable patch (${value.length} ops): ${display(path)}:${fence.line}`)
        }
      } else {
        documentExamples++
        let schema
        try {
          schema = ir.validateDocumentSchema(value)
        } catch (error) {
          fail(`Document example threw: ${display(path)}:${fence.line}`, error.message)
          continue
        }
        if (!schema.valid) {
          fail(
            `Document schema example failed: ${display(path)}:${fence.line}`,
            JSON.stringify(schema.issues),
          )
        } else {
          pass(`Schema-valid document: ${display(path)}:${fence.line}`)
        }
      }
    }
  }
  if (patchExamples < 2)
    fail('At least two executable elecanvs-patch examples are required', `Found ${patchExamples}`)
  if (documentExamples < 1)
    fail('At least one executable elecanvs-doc example is required', `Found ${documentExamples}`)
}

const toolSources = [
  resolve(ROOT, 'cordis.patch.yml'),
  resolve(ROOT, 'packages/dsh-plugin/src/index.ts'),
  resolve(ROOT, 'packages/terminal-plugin/src/dsh.ts'),
]
const knownTools = new Set()
for (const path of toolSources) {
  if (!existsSync(path)) continue
  const text = read(path)
  for (const match of text.matchAll(/\bname\s*:\s*['"`]((?:elecanvs|terminal)_[a-z0-9_]+)['"`]/g))
    knownTools.add(match[1])
}
const mentionedTools = new Set()
for (const path of tutorialFiles.filter((item) => item.endsWith('.md'))) {
  if (!existsSync(path)) continue
  for (const match of read(path).matchAll(/\b((?:elecanvs|terminal)_[a-z0-9_]+)\b/g))
    mentionedTools.add(match[1])
}
stats.toolNames = mentionedTools.size
for (const tool of [...mentionedTools].sort()) {
  if (!knownTools.has(tool)) fail(`Documented dsh tool is not declared: ${tool}`)
}
if (knownTools.size >= 22)
  pass(
    `Verified ${mentionedTools.size} documented dsh tool names against ${knownTools.size} declarations`,
  )
else
  fail('Expected at least 22 dsh tool declarations in plugin sources', `Found ${knownTools.size}`)

console.log('\n📊 Summary')
console.log(
  `   Files: ${stats.files} | Links: ${stats.links} | Anchors: ${stats.anchors} | Structures: ${stats.structures} | Commands: ${stats.commands} | Examples: ${stats.examples} | Tool names: ${stats.toolNames}`,
)
if (failures.length > 0) {
  console.log(`\n❌ ${failures.length} check(s) failed.`)
  process.exitCode = 1
} else {
  console.log('\n✅ All documentation checks passed.')
}
