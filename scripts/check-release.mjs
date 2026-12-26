#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE_VERSION =
  /^[~^]?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

function usage() {
  console.log(`Usage: node scripts/check-release.mjs [--skip-dist] [--allow-dirty] [--json]

Options:
  --skip-dist    Skip packages/editor/dist checks (use before a build)
  --allow-dirty  Skip the git working-tree warning
  --json         Print machine-readable JSON results
  --help         Show this help`)
}

function relative(path) {
  return path.slice(ROOT.length + 1)
}

function discoverPackages() {
  const packagesDir = join(ROOT, 'packages')
  if (!existsSync(packagesDir)) return []
  return readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(packagesDir, entry.name, 'package.json'))
    .filter((path) => existsSync(path))
    .sort()
}

function readManifest(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    return { error: error.message }
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--')
  if (args.includes('--help') || args.includes('-h')) {
    usage()
    return
  }
  const supported = new Set(['--skip-dist', '--allow-dirty', '--json'])
  const unknown = args.find((arg) => !supported.has(arg))
  if (unknown) {
    console.error(`Error: Unknown option: ${unknown}`)
    process.exitCode = 1
    return
  }

  const skipDist = args.includes('--skip-dist')
  const allowDirty = args.includes('--allow-dirty')
  const json = args.includes('--json')
  const checks = []
  const add = (name, status, detail) => checks.push({ name, status, detail })

  const rootPath = join(ROOT, 'package.json')
  const root = readManifest(rootPath)
  const version = root.version
  if (root.error) {
    add('Root package.json', 'fail', root.error)
  } else if (!PACKAGE_VERSION.test(version ?? '')) {
    add(
      'Root package version',
      'fail',
      `Expected publishable SemVer x.y.z or x.y.z-rc.1, got ${JSON.stringify(version)}.`,
    )
  } else {
    add('Root package version', 'pass', version)
  }

  const packagePaths = discoverPackages()
  if (packagePaths.length === 0) {
    add('Workspace packages discovered', 'fail', 'No packages/*/package.json files found.')
  } else {
    add('Workspace packages discovered', 'pass', `${packagePaths.length} package(s)`)
  }

  const manifests = packagePaths.map((path) => ({ path, manifest: readManifest(path) }))
  const mismatches = []
  for (const { path, manifest } of manifests) {
    if (manifest.error) {
      mismatches.push(`${relative(path)}: ${manifest.error}`)
    } else if (manifest.version !== version) {
      mismatches.push(
        `${relative(path)}: ${JSON.stringify(manifest.version)} (expected ${JSON.stringify(version)})`,
      )
    }
  }
  add(
    'Workspace versions match root',
    mismatches.length === 0 ? 'pass' : 'fail',
    mismatches.length === 0 ? `All package manifests use ${version}.` : mismatches.join('; '),
  )

  const changelogPath = join(ROOT, 'CHANGELOG.md')
  if (!existsSync(changelogPath)) {
    add('Changelog release section', 'fail', 'CHANGELOG.md is missing.')
  } else {
    const changelog = readFileSync(changelogPath, 'utf8')
    const releasePattern = new RegExp(`^## \\[${escapeRegExp(version ?? '')}\\][^\\r\\n]*$`, 'm')
    const headings = [...changelog.matchAll(/^## \[[^\]\r\n]+\][^\r\n]*$/gm)]
    const unreleasedIndex = headings.findIndex((heading) =>
      heading[0].startsWith('## [Unreleased]'),
    )
    const unreleasedBody =
      unreleasedIndex === -1
        ? ''
        : changelog.slice(
            headings[unreleasedIndex].index + headings[unreleasedIndex][0].length,
            headings[unreleasedIndex + 1]?.index ?? changelog.length,
          )
    const hasReleaseSection = typeof version === 'string' && releasePattern.test(changelog)
    const hasUnreleasedContent = Boolean(unreleasedBody.trim())
    if (hasReleaseSection) {
      add('Changelog release section', 'pass', `Found ## [${version}].`)
    } else if (hasUnreleasedContent) {
      add(
        'Changelog release section',
        'warn',
        `No ## [${version}]; non-empty ## [Unreleased] is present. Run pnpm run version:bump ${version}.`,
      )
    } else {
      add(
        'Changelog release section',
        'fail',
        `Missing ## [${version}] and non-empty ## [Unreleased]. Run pnpm run version:bump ${version}.`,
      )
    }
  }

  for (const path of ['LICENSE', 'README.md', 'docs/RELEASE.md', 'cordis.patch.yml']) {
    const exists = existsSync(join(ROOT, path))
    add(`Required file: ${path}`, exists ? 'pass' : 'fail', exists ? 'Present.' : 'Missing.')
  }

  const dependencyIssues = []
  for (const { path, manifest } of manifests) {
    if (manifest.error) continue
    for (const field of ['dependencies', 'peerDependencies']) {
      for (const [name, range] of Object.entries(manifest[field] ?? {})) {
        if (!name.startsWith('@elecanvs/')) continue
        if (
          range !== 'workspace:*' &&
          (typeof range !== 'string' || !PUBLISHABLE_VERSION.test(range))
        ) {
          dependencyIssues.push(`${relative(path)} ${field}.${name}: ${JSON.stringify(range)}`)
        }
      }
    }
  }
  add(
    'Internal @elecanvs dependency ranges',
    dependencyIssues.length === 0 ? 'pass' : 'fail',
    dependencyIssues.length === 0
      ? 'Only workspace:* or publishable SemVer ranges found.'
      : `Use workspace:* or a valid SemVer range: ${dependencyIssues.join('; ')}`,
  )

  if (skipDist) {
    add('Editor dist artifacts', 'skip', 'Skipped via --skip-dist.')
  } else {
    const indexHtml = join(ROOT, 'packages/editor/dist/index.html')
    const assets = join(ROOT, 'packages/editor/dist/assets')
    const missing = []
    if (!existsSync(indexHtml) || !statSync(indexHtml).isFile())
      missing.push('packages/editor/dist/index.html')
    if (!existsSync(assets) || !statSync(assets).isDirectory())
      missing.push('packages/editor/dist/assets')
    add(
      'Editor dist artifacts',
      missing.length === 0 ? 'pass' : 'fail',
      missing.length === 0
        ? 'index.html and assets directory are present.'
        : `Missing ${missing.join(' and ')}. 先运行 pnpm run build`,
    )

    const dshManifest = readManifest(join(ROOT, 'packages/dsh-plugin/package.json'))
    const clientEntry = dshManifest?.exports?.['./client']?.default
    const clientIssues = []
    if (dshManifest?.dsh?.client?.platform !== 'web')
      clientIssues.push('dsh.client.platform 应为 web')
    if (typeof clientEntry !== 'string' || !clientEntry.includes('client.bundle.js')) {
      clientIssues.push('exports["./client"].default 未指向 client.bundle.js')
    }
    for (const path of [
      'packages/dsh-plugin/dist/client.bundle.js',
      'packages/dsh-plugin/dist/client.d.ts',
    ]) {
      if (!existsSync(join(ROOT, path))) clientIssues.push(`缺少 ${path}`)
    }
    add(
      'DSH client artifacts',
      clientIssues.length === 0 ? 'pass' : 'fail',
      clientIssues.length === 0
        ? 'manifest and built client bundle/declarations are present.'
        : `${clientIssues.join('; ')}。先运行 pnpm run build`,
    )
  }

  if (allowDirty) {
    add('Git working tree', 'skip', 'Skipped via --allow-dirty.')
  } else {
    const result = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
    if (result.error || result.status !== 0) {
      add(
        'Git working tree',
        'warn',
        `Could not inspect git status: ${result.error?.message ?? result.stderr?.trim() ?? 'unknown error'}`,
      )
    } else {
      const changed = result.stdout.split(/\r?\n/).filter(Boolean)
      add(
        'Git working tree',
        changed.length === 0 ? 'pass' : 'warn',
        changed.length === 0
          ? 'Clean.'
          : `${changed.length} changed path(s); commit them before tagging. CI release jobs run from a clean checkout.`,
      )
    }
  }

  const failed = checks.filter((check) => check.status === 'fail').length
  const warned = checks.filter((check) => check.status === 'warn').length
  const passed = checks.filter((check) => check.status === 'pass').length
  const skipped = checks.filter((check) => check.status === 'skip').length
  const result = { ok: failed === 0, version, passed, failed, warned, skipped, checks }

  if (json) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    console.log(`Release preflight for elecanvs ${version ?? '(unknown version)'}\n`)
    const icons = { pass: '✅', fail: '❌', warn: '⚠️', skip: '⏭️' }
    for (const check of checks) {
      console.log(`${icons[check.status]} ${check.name}: ${check.detail}`)
    }
    console.log(
      `\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed, ${skipped} skipped, ${warned} warning(s).`,
    )
  }
  if (failed > 0) process.exitCode = 1
}

try {
  main()
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
