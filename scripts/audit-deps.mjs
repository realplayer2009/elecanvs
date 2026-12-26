#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Conservative OSI allow-list: permissive and weak-copyleft licenses only.
export const APPROVED_LICENSES = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BSD-3-Clause-Clear',
  'BSL-1.0',
  'CC0-1.0',
  'CDDL-1.0',
  'CDDL-1.1',
  'EPL-1.0',
  'EPL-2.0',
  'ISC',
  'LGPL-2.1-only',
  'LGPL-2.1-or-later',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'MIT',
  'MIT-0',
  'MPL-2.0',
  'MS-PL',
  'NCSA',
  'PostgreSQL',
  'Python-2.0',
  'Unicode-3.0',
  'Unicode-DFS-2016',
  'Unlicense',
  'Zlib',
])

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
]

function tokenize(expression) {
  return expression.match(/\(|\)|[^\s()]+/g) ?? []
}

/** Evaluate a small SPDX expression subset: AND, OR, WITH and parentheses. */
export function isApprovedLicenseExpression(expression) {
  if (typeof expression !== 'string' || !expression.trim()) return false
  const tokens = tokenize(expression)
  let index = 0
  let valid = true

  function parseTerm() {
    const token = tokens[index]
    if (!token) {
      valid = false
      return false
    }
    if (token === '(') {
      index += 1
      const value = parseOr()
      if (tokens[index] !== ')') {
        valid = false
        return false
      }
      index += 1
      return value
    }
    if (token === ')' || token === 'AND' || token === 'OR' || token === 'WITH') {
      valid = false
      return false
    }
    index += 1
    if (tokens[index] === 'WITH') {
      index += 1
      const exception = tokens[index]
      if (!exception || exception === ')' || exception === '(') {
        valid = false
        return false
      }
      index += 1
    }
    return APPROVED_LICENSES.has(token)
  }

  function parseAnd() {
    let value = parseTerm()
    while (tokens[index] === 'AND') {
      index += 1
      const right = parseTerm()
      value = value && right
    }
    return value
  }

  function parseOr() {
    let value = parseAnd()
    while (tokens[index] === 'OR') {
      index += 1
      const right = parseAnd()
      value = value || right
    }
    return value
  }

  const result = parseOr()
  return valid && result && index === tokens.length
}

export function normalizeLicense(raw) {
  if (typeof raw === 'string') return raw.trim()
  if (raw && typeof raw === 'object' && typeof raw.type === 'string') {
    return raw.type.trim()
  }
  if (Array.isArray(raw) && raw.length > 0) {
    const licenses = raw.map(normalizeLicense).filter(Boolean)
    return licenses.length === raw.length ? `(${licenses.join(' AND ')})` : null
  }
  return null
}

export function isApprovedLicense(raw) {
  const expression = normalizeLicense(raw)
  return expression ? isApprovedLicenseExpression(expression) : false
}

export async function discoverManifests(repoRoot) {
  const paths = [join(repoRoot, 'package.json')]
  const packagesDir = join(repoRoot, 'packages')
  if (existsSync(packagesDir)) {
    const entries = await readdir(packagesDir, { withFileTypes: true })
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue
      const manifestPath = join(packagesDir, entry.name, 'package.json')
      if (existsSync(manifestPath)) paths.push(manifestPath)
    }
  }
  return paths
}

async function findInstalledManifest(name, ownerManifest, repoRoot) {
  const candidates = new Set([
    join(dirname(ownerManifest), 'node_modules', name, 'package.json'),
    join(repoRoot, 'node_modules', name, 'package.json'),
  ])
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }

  // pnpm may keep a direct dependency in a virtual store rather than next to the
  // declaring package. Resolve its entry point, then walk up to its manifest.
  try {
    const require = createRequire(ownerManifest)
    let entry
    try {
      entry = require.resolve(`${name}/package.json`)
    } catch {
      entry = require.resolve(name)
    }
    let current = dirname(entry)
    while (true) {
      const candidate = join(current, 'package.json')
      if (existsSync(candidate)) {
        const parsed = JSON.parse(await readFile(candidate, 'utf8'))
        if (parsed.name === name) return candidate
      }
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
  } catch {
    // A missing dependency is reported as an issue below.
  }
  return null
}

export async function auditLicenses(repoRoot) {
  const root = resolve(repoRoot)
  const manifestPaths = await discoverManifests(root)
  const manifests = await Promise.all(
    manifestPaths.map(async (path) => ({
      path,
      data: JSON.parse(await readFile(path, 'utf8')),
    })),
  )
  const workspaceNames = new Set(manifests.map(({ data }) => data.name).filter(Boolean))
  const declarations = []

  for (const { path, data } of manifests) {
    for (const field of DEPENDENCY_FIELDS) {
      const dependencies = data[field] ?? {}
      for (const [name, range] of Object.entries(dependencies)) {
        if (workspaceNames.has(name) || /^workspace:/.test(range)) continue
        const installedManifest = await findInstalledManifest(name, path, root)
        let rawLicense
        let installedName
        let installedVersion
        if (installedManifest) {
          const installed = JSON.parse(await readFile(installedManifest, 'utf8'))
          rawLicense = normalizeLicense(installed.license ?? installed.licenses)
          installedName = installed.name
          installedVersion = installed.version
        }
        const approved = Boolean(rawLicense && isApprovedLicense(rawLicense))
        declarations.push({
          owner: data.name ?? path,
          ownerManifest: path.slice(root.length + 1),
          field,
          name,
          declaredRange: range,
          installedName,
          installedVersion,
          license: rawLicense,
          status: !installedManifest
            ? 'not-installed'
            : !rawLicense
              ? 'missing-license'
              : approved
                ? 'approved'
                : 'not-approved',
        })
      }
    }
  }

  const issues = declarations.filter(({ status }) => status !== 'approved')
  const uniqueDependencies = new Set(declarations.map(({ name }) => name))
  return {
    summary: {
      manifestCount: manifests.length,
      declarationCount: declarations.length,
      uniqueDependencyCount: uniqueDependencies.size,
      approvedDeclarationCount: declarations.length - issues.length,
      issueCount: issues.length,
    },
    declarations,
    issues,
  }
}

export function summarizeAudit(payload) {
  if (!payload || typeof payload !== 'object') return { advisoryCount: 0, counts: {} }
  const counts = {}
  const advisories = Array.isArray(payload.advisories)
    ? payload.advisories
    : Object.values(payload.advisories ?? {})
  for (const advisory of advisories) {
    const severity = advisory?.severity ?? advisory?.metadata?.severity
    if (typeof severity === 'string') {
      const key = severity.toLowerCase()
      counts[key] = (counts[key] ?? 0) + 1
    }
  }
  const metadata = payload.metadata?.vulnerabilities ?? {}
  for (const severity of ['info', 'low', 'moderate', 'high', 'critical']) {
    const count = Number(metadata[severity] ?? 0)
    if (Number.isFinite(count) && count > 0) {
      counts[severity] = advisories.length ? (counts[severity] ?? 0) : count
    }
  }
  const advisoryCount = advisories.length || Object.values(counts).reduce((a, b) => a + b, 0)
  return { advisoryCount, counts }
}

function collectAdvisories(payload) {
  const advisories = Array.isArray(payload?.advisories)
    ? payload.advisories
    : Object.values(payload?.advisories ?? {})
  return advisories.slice(0, 100).map((advisory) => ({
    module: advisory.module_name ?? advisory.name ?? '(unknown)',
    severity: advisory.severity ?? advisory.metadata?.severity ?? 'unknown',
    title: advisory.title ?? advisory.overview ?? '(no title)',
    vulnerableVersions: advisory.vulnerable_versions,
    patchedVersions: advisory.patched_versions,
    paths: advisory.findings?.flatMap((finding) => finding.paths ?? []) ?? advisory.paths ?? [],
    url: advisory.url,
  }))
}

export function runPnpmAudit(repoRoot, { timeoutMs = 60_000, env = process.env } = {}) {
  const result = spawnSync(
    process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    ['audit', '--json'],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
      env,
    },
  )
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
  if (result.error || result.signal || !output) {
    return {
      status: 'unavailable',
      reason:
        result.error?.code === 'ETIMEDOUT'
          ? 'pnpm audit timed out'
          : result.error?.code === 'ENOENT'
            ? 'pnpm executable was not found'
            : result.signal
              ? `pnpm audit terminated by ${result.signal}`
              : 'pnpm audit produced no JSON output',
      advisoryCount: 0,
      counts: {},
    }
  }

  let payload
  try {
    payload = JSON.parse(output)
  } catch {
    const start = output.indexOf('{')
    const end = output.lastIndexOf('}')
    try {
      if (start < 0 || end <= start) throw new Error('no JSON object')
      payload = JSON.parse(output.slice(start, end + 1))
    } catch {
      return {
        status: 'unavailable',
        reason:
          'pnpm audit did not return valid JSON; check network/registry access and pnpm output',
        advisoryCount: 0,
        counts: {},
      }
    }
  }
  if (payload.error) {
    return {
      status: 'unavailable',
      reason: `pnpm audit reported: ${typeof payload.error === 'string' ? payload.error : JSON.stringify(payload.error)}`,
      advisoryCount: 0,
      counts: {},
    }
  }
  return {
    status: 'completed',
    exitCode: result.status,
    ...summarizeAudit(payload),
    advisories: collectAdvisories(payload),
  }
}

function printHelp() {
  console.log(`Usage: node scripts/audit-deps.mjs [--json] [--skip-audit] [--root <dir>]

Check direct workspace dependencies against the OSI license allow-list and run
pnpm audit --json. Network/tooling failures produce a warning, not a crash.

Exit codes: 0 = passed; 1 = license issues or known vulnerabilities;
            2 = invalid arguments or an unexpected runtime error.`)
}

function parseArgs(argv) {
  const options = { json: false, skipAudit: false, root: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--json') options.json = true
    else if (arg === '--skip-audit') options.skipAudit = true
    else if (arg === '--root') {
      options.root = argv[++index]
      if (!options.root) throw new Error('--root requires a directory')
    } else if (arg.startsWith('--root=')) {
      options.root = arg.slice('--root='.length)
      if (!options.root) throw new Error('--root requires a directory')
    } else if (arg === '--help' || arg === '-h') options.help = true
    else throw new Error(`Unknown argument: ${arg}`)
  }
  return options
}

function printHuman(report) {
  const { summary } = report.licenses
  console.log(
    `Dependency license audit: ${summary.approvedDeclarationCount}/${summary.declarationCount} declarations approved`,
  )
  console.log(
    `Manifests: ${summary.manifestCount}; unique dependencies: ${summary.uniqueDependencyCount}`,
  )
  for (const issue of report.licenses.issues) {
    const license = issue.license ?? '(missing)'
    console.error(`- ${issue.owner}: ${issue.name} [${issue.status}] license=${license}`)
  }
  if (report.audit.status === 'completed') {
    const counts = Object.entries(report.audit.counts)
      .map(([severity, count]) => `${severity}=${count}`)
      .join(', ')
    console.log(
      `pnpm audit: ${report.audit.advisoryCount} advisory/advisory-affected package(s)${counts ? ` (${counts})` : ''}`,
    )
    for (const advisory of report.audit.advisories ?? []) {
      const fix = advisory.patchedVersions ? `; fix ${advisory.patchedVersions}` : ''
      console.error(`- ${advisory.module} [${advisory.severity}]: ${advisory.title}${fix}`)
    }
  } else if (report.audit.status === 'skipped') {
    console.log('pnpm audit: skipped')
  } else {
    console.error(`WARNING: vulnerability audit unavailable: ${report.audit.reason}`)
  }
  const verdict = !report.ok
    ? 'FAIL'
    : report.audit.status === 'unavailable'
      ? 'INCOMPLETE (license checks passed; vulnerability audit unavailable)'
      : 'PASS'
  console.log(`Result: ${verdict}`)
}

async function main(argv = process.argv.slice(2)) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
    return
  }
  if (options.help) {
    printHelp()
    return
  }
  const repoRoot = options.root
    ? resolve(options.root)
    : resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const licenses = await auditLicenses(repoRoot)
  const audit = options.skipAudit
    ? { status: 'skipped', advisoryCount: 0, counts: {} }
    : runPnpmAudit(repoRoot)
  const ok = licenses.summary.issueCount === 0 && audit.advisoryCount === 0
  const report = {
    ok,
    generatedAt: new Date().toISOString(),
    approvedLicenses: [...APPROVED_LICENSES].sort(),
    licenses,
    audit,
  }
  if (options.json) console.log(JSON.stringify(report, null, 2))
  else printHuman(report)
  process.exitCode = ok ? 0 : 1
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(
      `Dependency audit failed to run: ${error instanceof Error ? error.message : String(error)}`,
    )
    process.exitCode = 2
  })
}
