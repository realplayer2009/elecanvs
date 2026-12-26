#!/usr/bin/env node
/**
 * Read an elecanvs update manifest and report whether a newer desktop artifact
 * exists for this platform/architecture. This command never downloads or
 * installs anything: upgrade and rollback remain explicit user actions.
 */
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MAX_MANIFEST_BYTES = 1024 * 1024
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

export function parseVersion(version) {
  if (typeof version !== 'string') throw new Error('version must be a string')
  const match = SEMVER.exec(version)
  if (!match) throw new Error(`invalid semantic version: ${version}`)
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function comparePrerelease(left, right) {
  if (left.length === 0 && right.length === 0) return 0
  if (left.length === 0) return 1
  if (right.length === 0) return -1
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    if (left[index] === undefined) return -1
    if (right[index] === undefined) return 1
    const a = left[index]
    const b = right[index]
    if (a === b) continue
    const aNumeric = /^\d+$/.test(a)
    const bNumeric = /^\d+$/.test(b)
    if (aNumeric && bNumeric) return Number(a) < Number(b) ? -1 : 1
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1
    return a < b ? -1 : 1
  }
  return 0
}

/** Compare SemVer values; build metadata is ignored as required by SemVer. */
export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  for (const key of ['major', 'minor', 'patch']) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  return comparePrerelease(a.prerelease, b.prerelease)
}

function assertHttpUrl(value, label) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${label} must be a valid URL: ${value}`)
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(`${label} must be an HTTP(S) URL without embedded credentials`)
  }
  return url
}

/** Validate and normalize the manifest shape produced by package-desktop.mjs. */
export function normalizeUpdateManifest(input, { baseUrl } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('update manifest must be a JSON object')
  }
  parseVersion(input.version)
  if (!Array.isArray(input.artifacts) || input.artifacts.length === 0) {
    throw new Error('update manifest artifacts must be a non-empty array')
  }
  let resolvedBase
  if (baseUrl) {
    resolvedBase = assertHttpUrl(baseUrl, 'base URL')
    resolvedBase.pathname = `${resolvedBase.pathname.replace(/\/$/, '')}/`
    resolvedBase.search = ''
    resolvedBase.hash = ''
  }
  const artifacts = input.artifacts.map((artifact, index) => {
    const label = `artifacts[${index}]`
    if (!artifact || typeof artifact !== 'object' || Array.isArray(artifact)) {
      throw new Error(`${label} must be an object`)
    }
    for (const key of ['platform', 'arch', 'url']) {
      if (typeof artifact[key] !== 'string' || !artifact[key].trim()) {
        throw new Error(`${label}.${key} must be a non-empty string`)
      }
    }
    if (!/^[a-f0-9]{64}$/i.test(artifact.sha256 ?? '')) {
      throw new Error(`${label}.sha256 must be a 64-character hexadecimal digest`)
    }
    if (!Number.isSafeInteger(artifact.size) || artifact.size <= 0) {
      throw new Error(`${label}.size must be a positive safe integer`)
    }
    let url
    if (/^[a-z][a-z0-9+.-]*:/i.test(artifact.url)) {
      url = assertHttpUrl(artifact.url, `${label}.url`).href
    } else {
      if (artifact.url.startsWith('//')) throw new Error(`${label}.url cannot be protocol-relative`)
      url = resolvedBase ? new URL(artifact.url, resolvedBase).href : artifact.url
    }
    return {
      ...artifact,
      target: typeof artifact.target === 'string' ? artifact.target : undefined,
      format: typeof artifact.format === 'string' ? artifact.format : 'zip',
      url,
      sha256: artifact.sha256.toLowerCase(),
      size: artifact.size,
    }
  })
  return { ...input, version: input.version, artifacts }
}

/** Load a local or HTTP(S) manifest with a small size limit and timeout. */
export async function loadUpdateManifest(
  manifest,
  { baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 10_000, maxBytes = MAX_MANIFEST_BYTES } = {},
) {
  let text
  let manifestBaseUrl = baseUrl
  if (/^https?:\/\//i.test(manifest)) {
    if (typeof fetchImpl !== 'function')
      throw new Error('fetch is unavailable in this Node.js runtime')
    const response = await fetchImpl(manifest, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) throw new Error(`failed to fetch update manifest: HTTP ${response.status}`)
    const declared = Number(response.headers?.get?.('content-length') ?? 0)
    if (Number.isSafeInteger(declared) && declared > maxBytes) {
      throw new Error(`update manifest exceeds ${maxBytes} bytes`)
    }
    text = await response.text()
    manifestBaseUrl ??= new URL('.', manifest).href
  } else {
    if (/^[a-z][a-z0-9+.-]*:/i.test(manifest)) {
      throw new Error('update manifest must be a local path or an HTTP(S) URL')
    }
    text = await readFile(resolve(manifest), 'utf8')
  }
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error(`update manifest exceeds ${maxBytes} bytes`)
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`update manifest is not valid JSON: ${error.message}`)
  }
  return normalizeUpdateManifest(parsed, { baseUrl: manifestBaseUrl })
}

/** Compare a normalized manifest with the installed version. */
export function checkForUpdate({
  manifest,
  currentVersion,
  platform = process.platform,
  arch = process.arch,
}) {
  parseVersion(currentVersion)
  const normalized = normalizeUpdateManifest(manifest)
  const matches = normalized.artifacts
    .filter((artifact) => artifact.platform === platform && artifact.arch === arch)
    .sort((left, right) => {
      const formatOrder = Number(right.format === 'zip') - Number(left.format === 'zip')
      return formatOrder || left.url.localeCompare(right.url)
    })
  const artifact =
    matches.find((item) => compareVersions(normalized.version, currentVersion) > 0) ?? null
  return {
    ok: true,
    updateAvailable: artifact !== null,
    currentVersion,
    latestVersion: normalized.version,
    platform,
    arch,
    artifact,
  }
}

export function parseCliArgs(argv) {
  const args = {
    manifest: undefined,
    currentVersion: undefined,
    platform: process.platform,
    arch: process.arch,
    baseUrl: undefined,
    json: false,
    help: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = () => {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new Error(`missing value for ${arg}`)
      return value
    }
    if (arg === '--') continue
    if (arg === '--help' || arg === '-h') args.help = true
    else if (arg === '--manifest') args.manifest = next()
    else if (arg === '--current-version') args.currentVersion = next()
    else if (arg === '--platform') args.platform = next()
    else if (arg === '--arch') args.arch = next()
    else if (arg === '--base-url') args.baseUrl = next()
    else if (arg === '--json') args.json = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  return args
}

async function defaultCurrentVersion() {
  const manifest = JSON.parse(await readFile(resolve(repoRoot, 'package.json'), 'utf8'))
  return manifest.version
}

export async function main(argv = process.argv.slice(2)) {
  let args
  try {
    args = parseCliArgs(argv)
  } catch (error) {
    console.error(`[elecanvs-update] ${error.message}`)
    return 1
  }
  if (args.help) {
    console.log(
      'Usage: node scripts/check-update.mjs --manifest PATH_OR_URL [--current-version X.Y.Z] [--platform darwin|win32] [--arch arm64|x64] [--base-url URL] [--json]',
    )
    return 0
  }
  if (!args.manifest) {
    if (args.json)
      console.log(JSON.stringify({ ok: false, error: '--manifest is required' }, null, 2))
    else console.error('[elecanvs-update] --manifest is required')
    return 1
  }
  try {
    const currentVersion = args.currentVersion ?? (await defaultCurrentVersion())
    const manifest = await loadUpdateManifest(args.manifest, { baseUrl: args.baseUrl })
    const result = checkForUpdate({
      manifest,
      currentVersion,
      platform: args.platform,
      arch: args.arch,
    })
    if (args.json) {
      console.log(JSON.stringify(result, null, 2))
    } else if (result.updateAvailable) {
      console.log(`Current version: ${result.currentVersion}`)
      console.log(`Update available: ${result.latestVersion} (${result.platform}/${result.arch})`)
      console.log(`URL: ${result.artifact.url}`)
      console.log(`SHA-256: ${result.artifact.sha256}`)
      console.log(`Size: ${result.artifact.size} bytes`)
      console.log(
        'No files were downloaded or installed. Verify the checksum before manual upgrade.',
      )
    } else {
      console.log(`Up to date: ${result.currentVersion} (${result.platform}/${result.arch})`)
    }
    return 0
  } catch (error) {
    if (args.json) console.log(JSON.stringify({ ok: false, error: error.message }, null, 2))
    else console.error(`[elecanvs-update] ${error.message}`)
    return 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
