// Architecture guardrails for the elecanvs monorepo.
// Usage: node scripts/check-architecture.mjs [--root PATH]
// Exits 1 when a browser-safe package imports Node builtins or a forbidden
// dependency/browser boundary is crossed.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FORBIDDEN_DEPENDENCY = /^(tldraw|@tldraw\/|jointjs|gojs|yfiles)/i
const BROWSER_PACKAGES = [
  'ir',
  'symbols',
  'importers',
  'bridge-protocol',
  'editor',
  'terminal-plugin',
]
const NODE_IMPORT = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]node:[^'"]+['"]/
const ALLOWED_NODE_FILES = new Set(['dsh.ts'])
const IMPORT_SPECIFIER = /(?:from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g
// Hard line budgets (complexity proxy) for the known God components and
// domain engines. Raising a budget must be an explicit review decision.
const FILE_LINE_BUDGETS = new Map([
  // 2027-01-01: shortcuts moved to useEditorShortcuts.ts and palette items to commandItems.tsx; budget lowered.
  ['packages/editor/src/App.tsx', 2000],
  ['packages/editor/src/i18n.tsx', 900],
  // 2026-12-28: hidden wire-label gating in wireToX6Edge; reviewed.
  // 2026-12-28: chunked first render slices (DocumentRenderSlice) in renderDocumentToGraph; reviewed.
  // 2027-01-01: annotation/group/reference/powerBus builders moved to x6AnnotationNodes.ts; budget lowered.
  ['packages/editor/src/x6Adapter.ts', 1050],
  // 2027-01-01: entity/typography/params/subdiagram sections split out; budget lowered.
  ['packages/editor/src/components/panels/PropsPanel.tsx', 1020],
  // 2026-12-29: V14-6 — shorting text parser moved to shortingText.ts; budget lowered.
  ['packages/terminal-plugin/src/engine.ts', 1540],
  // 2026-12-29: V14-6 — budget lowered after review.
  ['packages/terminal-plugin/src/dsh.ts', 1290],
  // v1.2.0: +ensureSubdiagramInterfaceDevices for subsheet_view (added ~240 lines); reviewed for 1.2.0.
  // 2026-12-29: V14-6 — budget lowered after review.
  ['packages/ir/src/hierarchy.ts', 1530],
  // 7 domain templates of data definitions (M11 added 4); reviewed for v1.0.0.
  // 2026-12-29: V14-6 — budget lowered after review.
  ['packages/ir/src/domainTemplates.ts', 2280],
])

function workspaceName(specifier) {
  if (!specifier.startsWith('@elecanvs/')) return null
  return specifier.split('/').slice(0, 2).join('/')
}

function listFiles(dir, extensions = ['.ts', '.tsx']) {
  const result = []
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return result
  }
  for (const entry of entries) {
    const file = path.join(dir, entry)
    if (statSync(file).isDirectory()) result.push(...listFiles(file, extensions))
    else if (extensions.some((ext) => file.endsWith(ext))) result.push(file)
  }
  return result
}

function relative(root, file) {
  return path.relative(root, file)
}

function packageJson(root, pkg) {
  return JSON.parse(readFileSync(path.join(root, 'packages', pkg, 'package.json'), 'utf8'))
}

export function checkArchitecture(root = ROOT) {
  const issues = []
  const manifests = new Map()

  // 1. Dependency policy for every package and the root manifest.
  for (const manifestPath of [
    path.join(root, 'package.json'),
    ...listFiles(path.join(root, 'packages'), ['.json']).filter((f) => f.endsWith('package.json')),
  ]) {
    let manifest
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    } catch {
      continue
    }
    if (manifest.name) manifests.set(manifest.name, manifest)
    for (const field of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
    ]) {
      for (const name of Object.keys(manifest[field] ?? {})) {
        if (FORBIDDEN_DEPENDENCY.test(name)) {
          issues.push(`${relative(root, manifestPath)}: forbidden dependency "${name}" (${field})`)
        }
      }
    }
  }

  // 2. Browser-safe packages must not import Node builtins; only the explicit
  //    ./dsh entry may. (dsh-plugin/dsh-utils are Node-only by design.)
  for (const pkg of BROWSER_PACKAGES) {
    for (const file of listFiles(path.join(root, 'packages', pkg, 'src'))) {
      if (
        file.endsWith('.test.ts') ||
        (pkg === 'terminal-plugin' && ALLOWED_NODE_FILES.has(path.basename(file)))
      )
        continue
      const text = readFileSync(file, 'utf8')
      if (NODE_IMPORT.test(text))
        issues.push(`${relative(root, file)}: Node builtin import in browser-facing source`)
    }
  }

  // 3. Package boundary: editor is a browser app and must stay independent of
  //    the DSH Node plugin/runtime. Browser-safe packages never import upward.
  const editorManifest = packageJson(root, 'editor')
  for (const field of ['dependencies', 'devDependencies']) {
    for (const name of Object.keys(editorManifest[field] ?? {})) {
      if (['@elecanvs/dsh-plugin', '@elecanvs/dsh-utils'].includes(name)) {
        issues.push(`packages/editor/package.json: editor must not depend on "${name}"`)
      }
    }
  }
  for (const file of listFiles(path.join(root, 'packages', 'editor', 'src'))) {
    if (file.endsWith('.test.ts')) continue
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(IMPORT_SPECIFIER)) {
      const specifier = match[1]
      if (
        specifier === '@elecanvs/dsh-plugin' ||
        specifier === '@elecanvs/dsh-utils' ||
        specifier === '@elecanvs/terminal-plugin/dsh' ||
        specifier.startsWith('@elecanvs/terminal-plugin/dsh/')
      ) {
        issues.push(`${relative(root, file)}: editor imports Node-only module "${specifier}"`)
      }
    }
  }
  const lowerPackages = ['ir', 'symbols', 'importers', 'bridge-protocol']
  const forbiddenUpward = new Set([
    '@elecanvs/editor',
    '@elecanvs/dsh-plugin',
    '@elecanvs/dsh-utils',
    '@elecanvs/terminal-plugin/dsh',
  ])
  for (const pkg of lowerPackages) {
    for (const file of listFiles(path.join(root, 'packages', pkg, 'src'))) {
      if (file.endsWith('.test.ts')) continue
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(IMPORT_SPECIFIER)) {
        const specifier = match[1]
        if (
          forbiddenUpward.has(specifier) ||
          specifier.startsWith('@elecanvs/terminal-plugin/dsh')
        ) {
          issues.push(`${relative(root, file)}: browser-safe package imports upward "${specifier}"`)
        }
      }
    }
  }

  // 3b. terminal-plugin keeps a browser-only tsconfig with no Node ambient
  //     types; the Node ./dsh entry is excluded from that program.
  const terminalManifest = path.join(root, 'packages', 'terminal-plugin', 'package.json')
  if (existsSync(terminalManifest)) {
    const browserConfig = path.join(root, 'packages', 'terminal-plugin', 'tsconfig.browser.json')
    if (!existsSync(browserConfig)) {
      issues.push('packages/terminal-plugin: missing browser-only tsconfig.browser.json')
    } else {
      try {
        const config = JSON.parse(readFileSync(browserConfig, 'utf8'))
        const types = config.compilerOptions?.types
        if (!Array.isArray(types) || types.length > 0) {
          issues.push(
            'packages/terminal-plugin/tsconfig.browser.json: compilerOptions.types must be [] (no Node types)',
          )
        }
        const includes = config.include ?? []
        if (
          !Array.isArray(includes) ||
          includes.some((entry) => entry.includes('dsh.ts') || entry.includes('**/*'))
        ) {
          issues.push(
            'packages/terminal-plugin/tsconfig.browser.json: must list browser entry files explicitly, not dsh.ts',
          )
        }
      } catch (error) {
        issues.push(
          `packages/terminal-plugin/tsconfig.browser.json: invalid JSON (${error.message})`,
        )
      }
    }
  }

  // 4. Workspace graph: declared dependencies, no cycles, no cross-package
  //    relative imports, and every @elecanvs/* import must be declared.
  for (const [name, manifest] of manifests) {
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
      for (const dep of Object.keys(manifest[field] ?? {})) {
        if (dep.startsWith('@elecanvs/') && !manifests.has(dep)) {
          issues.push(`${name}: workspace dependency "${dep}" is not a package in this repository`)
        }
      }
    }
  }
  const graph = new Map()
  for (const [name, manifest] of manifests) {
    graph.set(
      name,
      Object.keys(manifest.dependencies ?? {}).filter(
        (dep) => dep.startsWith('@elecanvs/') && manifests.has(dep),
      ),
    )
  }
  const visiting = new Set()
  const visited = new Set()
  const visit = (name, trail) => {
    if (visiting.has(name)) {
      issues.push(`workspace dependency cycle: ${[...trail, name].join(' -> ')}`)
      return
    }
    if (visited.has(name)) return
    visiting.add(name)
    for (const dep of graph.get(name) ?? []) visit(dep, [...trail, name])
    visiting.delete(name)
    visited.add(name)
  }
  for (const name of graph.keys()) visit(name, [])

  for (const pkg of [...BROWSER_PACKAGES, 'dsh-plugin', 'dsh-utils']) {
    const manifestPath = path.join(root, 'packages', pkg, 'package.json')
    if (!existsSync(manifestPath)) continue
    const manifest = packageJson(root, pkg)
    const declared = new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
    ])
    const pkgRoot = path.join(root, 'packages', pkg)
    for (const file of listFiles(path.join(pkgRoot, 'src'))) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(IMPORT_SPECIFIER)) {
        const specifier = match[1]
        const imported = workspaceName(specifier)
        if (imported && imported !== manifest.name && !declared.has(imported)) {
          issues.push(
            `${relative(root, file)}: imports undeclared workspace dependency "${imported}"`,
          )
        }
        if (specifier.startsWith('.') && !file.endsWith('.test.ts')) {
          const resolved = path.resolve(path.dirname(file), specifier)
          const examplesRoot = path.join(root, 'examples')
          const allowedExamples =
            resolved === examplesRoot || resolved.startsWith(`${examplesRoot}${path.sep}`)
          if (
            !allowedExamples &&
            !resolved.startsWith(`${pkgRoot}${path.sep}`) &&
            resolved !== pkgRoot
          ) {
            issues.push(`${relative(root, file)}: cross-package relative import "${specifier}"`)
          }
        }
      }
    }
  }

  // 5. File line budgets: prevent God components from silently growing back.
  for (const [file, budget] of FILE_LINE_BUDGETS) {
    const full = path.join(root, file)
    if (!existsSync(full)) continue
    const lines = readFileSync(full, 'utf8').split('\n').length
    if (lines > budget) {
      issues.push(`${file}: ${lines} lines exceeds line budget ${budget}`)
    }
  }

  return issues
}

function main() {
  const rootArg = process.argv.indexOf('--root')
  const root = rootArg >= 0 ? path.resolve(process.argv[rootArg + 1] ?? '') : ROOT
  const issues = checkArchitecture(root)
  if (issues.length > 0) {
    console.error(
      `Architecture check failed (${issues.length} issue${issues.length === 1 ? '' : 's'}):`,
    )
    for (const issue of issues) console.error(`  - ${issue}`)
    process.exitCode = 1
    return
  }
  console.log(
    `Architecture check passed: ${BROWSER_PACKAGES.length} browser-safe packages, forbidden deps and upward imports clean.`,
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
