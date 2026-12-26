#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLISHABLE_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/

function readManifest(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function exportTargets(value) {
  if (typeof value === 'string') return [value]
  if (!value || typeof value !== 'object') return []
  return Object.values(value).flatMap(exportTargets)
}

function parsePackJson(stdout) {
  const start = stdout.indexOf('[\n')
  const end = stdout.lastIndexOf(']')
  if (start === -1 || end < start) throw new Error(`npm pack did not return JSON: ${stdout.trim()}`)
  const parsed = JSON.parse(stdout.slice(start, end + 1))
  if (!Array.isArray(parsed) || parsed.length !== 1) throw new Error('Expected one npm pack result')
  return parsed[0]
}

function checkManifest(manifest, path, version) {
  const errors = []
  if (!PUBLISHABLE_VERSION.test(manifest.version ?? ''))
    errors.push(`invalid version ${manifest.version}`)
  else if (manifest.version !== version)
    errors.push(`version ${manifest.version} != root ${version}`)
  if (manifest.license !== 'MIT') errors.push('license must be MIT')
  if (manifest.publishConfig?.access !== 'public')
    errors.push('publishConfig.access must be public')
  if (manifest.repository?.url !== 'git+https://github.com/realplayer2009/elecanvs.git') {
    errors.push('repository.url must point at the elecanvs repository')
  }
  const directory = relative(ROOT, dirname(path)).replaceAll('\\', '/')
  if (manifest.repository?.directory !== directory)
    errors.push(`repository.directory must be ${directory}`)
  if (!Array.isArray(manifest.files) || !manifest.files.includes('dist'))
    errors.push('files must include dist')
  for (const required of ['README.md', 'LICENSE']) {
    if (!manifest.files.includes(required)) errors.push(`files must include ${required}`)
  }
  return errors
}

function requiredFiles(manifest) {
  const required = new Set(['README.md', 'LICENSE'])
  for (const target of [...exportTargets(manifest.exports), manifest.main, manifest.types]) {
    if (typeof target === 'string') required.add(target.replace(/^\.\//, ''))
  }
  for (const target of Object.values(manifest.bin ?? {})) required.add(target.replace(/^\.\//, ''))
  if (manifest.name === '@elecanvs/ir') required.add('schema/elecanvs-document.schema.json')
  if (manifest.name === 'create-elecanvs') {
    required.add('dist/editor/index.html')
    required.add('dist/server.mjs')
    required.add('dist/templates/starter.json')
    required.add('dist/templates/10kv.json')
    required.add('dist/templates/robot.json')
  }
  return [...required]
}

function main() {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    console.log(
      'Usage: node scripts/publish-check.mjs [--json]\n\nValidates metadata and runs npm pack --dry-run for every public workspace package.',
    )
    return
  }
  if (args.some((arg) => arg !== '--json'))
    throw new Error(`Unknown option: ${args.find((arg) => arg !== '--json')}`)
  const json = args.includes('--json')
  const root = readManifest(join(ROOT, 'package.json'))
  const packagePaths = readdirSync(join(ROOT, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(ROOT, 'packages', entry.name, 'package.json'))
    .filter((path) => existsSync(path))
    .sort()
  const results = []

  for (const path of packagePaths) {
    const manifest = readManifest(path)
    const packagePath = dirname(path)
    const label = relative(ROOT, packagePath)
    if (manifest.private) {
      results.push({
        package: manifest.name,
        path: label,
        status: 'skipped',
        reason: 'private package',
      })
      continue
    }
    const errors = checkManifest(manifest, path, root.version)
    const required = requiredFiles(manifest)
    const missing = required.filter((file) => !existsSync(join(packagePath, file)))
    if (missing.length) errors.push(`missing on disk: ${missing.join(', ')}`)
    const packArgs = ['pack', '--dry-run', '--json']
    // create-elecanvs prepack assembles dist/ from the editor build; the other
    // packages must be checked as-is, without arbitrary lifecycle side effects.
    if (manifest.name !== 'create-elecanvs') packArgs.push('--ignore-scripts')
    const packed = spawnSync('npm', packArgs, {
      cwd: packagePath,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    })
    if (packed.error || packed.status !== 0) {
      errors.push(
        `npm pack failed: ${packed.error?.message ?? packed.stderr?.trim() ?? `exit ${packed.status}`}`,
      )
      results.push({ package: manifest.name, path: label, status: 'failed', errors })
      continue
    }
    let pack
    try {
      pack = parsePackJson(packed.stdout)
    } catch (error) {
      errors.push(error.message)
      results.push({ package: manifest.name, path: label, status: 'failed', errors })
      continue
    }
    const files = new Set(pack.files.map((file) => file.path))
    const absent = required.filter((file) => !files.has(file))
    if (absent.length) errors.push(`missing from tarball: ${absent.join(', ')}`)
    for (const file of files) {
      if (isAbsolute(file) || file.split('/').includes('..'))
        errors.push(`unsafe tarball path: ${file}`)
    }
    if (pack.name !== manifest.name || pack.version !== manifest.version)
      errors.push('packed name/version mismatch')
    results.push({
      package: pack.name,
      path: label,
      status: errors.length ? 'failed' : 'passed',
      version: pack.version,
      files: pack.entryCount ?? pack.files.length,
      packedBytes: pack.size,
      unpackedBytes: pack.unpackedSize,
      errors,
    })
  }

  const publicPackages = results.filter((result) => result.status !== 'skipped')
  const failed = results.filter((result) => result.status === 'failed')
  const report = {
    ok: failed.length === 0 && publicPackages.length > 0,
    checked: publicPackages.length,
    passed: results.filter((result) => result.status === 'passed').length,
    failed: failed.length,
    skipped: results.filter((result) => result.status === 'skipped').length,
    results,
  }
  if (json) console.log(JSON.stringify(report, null, 2))
  else {
    console.log(`npm publish preflight (${report.checked} public packages)\n`)
    for (const result of results) {
      if (result.status === 'skipped') console.log(`⏭️  ${result.package}: ${result.reason}`)
      else if (result.status === 'failed')
        console.log(`❌ ${result.package}: ${result.errors.join('; ')}`)
      else
        console.log(
          `✅ ${result.package}@${result.version}: ${result.files} files, ${(result.packedBytes / 1024).toFixed(0)} KiB packed, ${(result.unpackedBytes / 1024).toFixed(0)} KiB unpacked`,
        )
    }
    console.log(
      `\n${report.ok ? 'PASS' : 'FAIL'}: ${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped.`,
    )
  }
  if (!report.ok) process.exitCode = 1
}

try {
  main()
} catch (error) {
  console.error(`publish-check: ${error.message}`)
  process.exitCode = 1
}
