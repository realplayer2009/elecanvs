#!/usr/bin/env node

import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VERSION_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/

function usage() {
  console.log(`Usage: node scripts/version.mjs <version|major|minor|patch> [--dry-run] [--no-changelog]

Arguments:
  version        Exact SemVer: x.y.z or x.y.z-rc.1 (no v prefix or build metadata)
  major/minor/patch  Increment the corresponding part of the root package version

Options:
  --dry-run      Print planned changes without writing files
  --no-changelog Update package manifests only
  --help         Show this help

By default, an existing ## [Unreleased] changelog section becomes the new release
section and a fresh ## [Unreleased] section is inserted above it.`)
}

function fail(message) {
  console.error(`Error: ${message}`)
  process.exit(1)
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    fail(`Cannot read valid JSON from ${path}: ${error.message}`)
  }
}

function discoverPackages() {
  const packagesDir = join(ROOT, 'packages')
  let entries
  try {
    entries = readdirSync(packagesDir, { withFileTypes: true })
  } catch (error) {
    fail(`Cannot list ${packagesDir}: ${error.message}`)
  }

  const manifests = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(packagesDir, entry.name, 'package.json'))
    .filter((path) => {
      try {
        readFileSync(path)
        return true
      } catch {
        return false
      }
    })
    .sort()

  if (manifests.length === 0) {
    fail(`No packages/*/package.json files found under ${packagesDir}`)
  }
  return manifests
}

function replaceManifestVersion(source, version, path) {
  const pattern = /^([ \t]*"version"[ \t]*:[ \t]*")[^"]+("[ \t]*,?[ \t]*\r?)$/m
  const match = source.match(pattern)
  if (!match) {
    fail(`Cannot find a top-level "version" field in ${path}`)
  }
  const updated = source.replace(pattern, `$1${version}$2`)
  try {
    if (JSON.parse(updated).version !== version) {
      throw new Error('the resulting version does not match')
    }
  } catch (error) {
    fail(`Version replacement would produce invalid package metadata in ${path}: ${error.message}`)
  }
  return updated
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function updateChangelog(source, version) {
  const unreleased = /^## \[Unreleased\](?:[ \t]*-[^\r\n]*)?[ \t]*\r?$/m
  const match = source.match(unreleased)
  if (!match) {
    console.warn('Warning: CHANGELOG.md has no ## [Unreleased] section; leaving it unchanged.')
    return source
  }

  const releaseHeading = new RegExp(
    `^## \\[${escapeRegExp(version)}\\](?:[ \\t]*-[^\\r\\n]*)?[ \\t]*\\r?$`,
    'm',
  )
  if (releaseHeading.test(source)) {
    console.warn(`Warning: CHANGELOG.md already contains ## [${version}]; leaving it unchanged.`)
    return source
  }

  const date = new Date()
  const localDate = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
  return source.replace(unreleased, `## [Unreleased]\n\n## [${version}] - ${localDate}`)
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--')
  if (args.includes('--help') || args.includes('-h')) {
    usage()
    return
  }

  const dryRun = args.includes('--dry-run')
  const updateChangelogEnabled = !args.includes('--no-changelog')
  const unknownOption = args.find(
    (arg) => arg.startsWith('-') && !['--dry-run', '--no-changelog'].includes(arg),
  )
  if (unknownOption) fail(`Unknown option: ${unknownOption}`)
  const positional = args.filter((arg) => !arg.startsWith('-'))
  if (positional.length !== 1) {
    usage()
    fail('Expected exactly one version, major, minor, or patch argument.')
  }

  const request = positional[0]
  const rootManifestPath = join(ROOT, 'package.json')
  const rootManifest = readJson(rootManifestPath)
  const current = rootManifest.version
  let nextVersion

  if (['major', 'minor', 'patch'].includes(request)) {
    const match = current?.match(VERSION_PATTERN)
    if (!match)
      fail(`Root package version ${JSON.stringify(current)} is not a stable x.y.z version.`)
    const numbers = match.slice(1, 4).map(Number)
    const index = { major: 0, minor: 1, patch: 2 }[request]
    numbers[index] += 1
    for (let i = index + 1; i < numbers.length; i += 1) numbers[i] = 0
    nextVersion = numbers.join('.')
  } else {
    if (!VERSION_PATTERN.test(request)) {
      fail(
        `Invalid version "${request}". Use x.y.z or x.y.z-rc.1 form (no v prefix or build metadata).`,
      )
    }
    nextVersion = request
  }

  const packagePaths = [rootManifestPath, ...discoverPackages()]
  const changes = []
  const versions = []

  for (const path of packagePaths) {
    const manifest = path === rootManifestPath ? rootManifest : readJson(path)
    const previous = manifest.version
    versions.push(previous)
    if (previous !== current) {
      console.warn(
        `Warning: ${path} has version ${JSON.stringify(previous)}, expected root version ${JSON.stringify(current)}.`,
      )
    }
    if (typeof previous !== 'string') {
      fail(`Missing string "version" field in ${path}`)
    }
    if (previous === nextVersion) {
      console.log(`Unchanged: ${path} (${nextVersion})`)
      continue
    }
    const source = readFileSync(path, 'utf8')
    const updated = replaceManifestVersion(source, nextVersion, path)
    changes.push({ path, previous, next: nextVersion, content: updated })
  }

  const changelogPath = join(ROOT, 'CHANGELOG.md')
  if (updateChangelogEnabled) {
    let changelog
    try {
      changelog = readFileSync(changelogPath, 'utf8')
    } catch (error) {
      console.warn(
        `Warning: Cannot read CHANGELOG.md (${error.message}); skipping changelog update.`,
      )
    }
    if (changelog !== undefined) {
      const updated = updateChangelog(changelog, nextVersion)
      if (updated !== changelog) {
        changes.push({
          path: changelogPath,
          previous: 'Unreleased',
          next: `${nextVersion} + new Unreleased`,
          content: updated,
        })
      }
    }
  }

  console.log(dryRun ? '\nDry run — no files written:' : '\nUpdated files:')
  if (changes.length === 0) console.log('  (none)')
  for (const change of changes) {
    const relative = change.path.slice(ROOT.length + 1)
    if (change.path === changelogPath) {
      console.log(`  ${relative}: ${change.previous} → ${change.next}`)
    } else {
      console.log(`  ${relative}: ${change.previous} → ${change.next}`)
    }
  }

  if (!dryRun) {
    for (const change of changes) writeFileSync(change.path, change.content)
    console.log(`\nVersion set to ${nextVersion} across ${packagePaths.length} package manifests.`)
  } else {
    console.log(
      `\nWould set version to ${nextVersion} across ${packagePaths.length} package manifests.`,
    )
  }

  const mismatches = versions.filter((version) => version !== current)
  if (mismatches.length > 0) {
    console.warn(
      `Warning: reconciled ${mismatches.length} package version mismatch(es) with the root version.`,
    )
  }
}

try {
  main()
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
