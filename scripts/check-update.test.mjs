import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  checkForUpdate,
  compareVersions,
  loadUpdateManifest,
  main,
  normalizeUpdateManifest,
  parseCliArgs,
  parseVersion,
} from './check-update.mjs'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const script = join(repoRoot, 'scripts/check-update.mjs')

function manifest(version = '1.2.0') {
  return {
    schemaVersion: 1,
    name: 'elecanvs',
    version,
    artifacts: [
      {
        target: 'mac',
        platform: 'darwin',
        arch: 'arm64',
        format: 'zip',
        url: 'mac.zip',
        sha256: 'a'.repeat(64),
        size: 123,
      },
      {
        target: 'win',
        platform: 'win32',
        arch: 'x64',
        format: 'zip',
        url: 'windows.zip',
        sha256: 'b'.repeat(64),
        size: 456,
      },
    ],
  }
}

test('compareVersions follows SemVer precedence including prereleases', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1)
  assert.equal(compareVersions('1.0.0-alpha.2', '1.0.0-alpha.10'), -1)
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1)
  assert.equal(compareVersions('1.0.0', '1.0.0-rc.1'), 1)
  assert.equal(compareVersions('1.0.0+build.1', '1.0.0+build.2'), 0)
  assert.deepEqual(parseVersion('2.3.4-rc.1+build.9'), {
    major: 2,
    minor: 3,
    patch: 4,
    prerelease: ['rc', '1'],
  })
  assert.throws(() => parseVersion('v1.2.3'), /invalid semantic version/)
})

test('checkForUpdate only reports a newer artifact for the matching platform', () => {
  const result = checkForUpdate({
    manifest: manifest('1.2.0'),
    currentVersion: '1.1.9',
    platform: 'darwin',
    arch: 'arm64',
  })
  assert.equal(result.ok, true)
  assert.equal(result.updateAvailable, true)
  assert.equal(result.artifact.url, 'mac.zip')
  assert.equal(result.artifact.sha256, 'a'.repeat(64))
  assert.equal(result.artifact.size, 123)
  assert.equal(
    checkForUpdate({
      manifest: manifest('1.1.9'),
      currentVersion: '1.1.9',
      platform: 'darwin',
      arch: 'arm64',
    }).updateAvailable,
    false,
  )
  assert.equal(
    checkForUpdate({
      manifest: manifest('2.0.0'),
      currentVersion: '1.0.0',
      platform: 'linux',
      arch: 'x64',
    }).updateAvailable,
    false,
  )
  assert.equal(
    checkForUpdate({
      manifest: manifest('0.9.0'),
      currentVersion: '1.0.0',
      platform: 'darwin',
      arch: 'arm64',
    }).updateAvailable,
    false,
  )
})

test('manifest validation rejects unsafe URLs, malformed checksums and invalid sizes', () => {
  assert.throws(() => normalizeUpdateManifest({ ...manifest(), artifacts: [] }), /non-empty array/)
  const badUrl = manifest()
  badUrl.artifacts[0].url = 'file:///tmp/mac.zip'
  assert.throws(() => normalizeUpdateManifest(badUrl), /HTTP\(S\)/)
  const credentials = manifest()
  credentials.artifacts[0].url = 'https://user:pass@example.test/mac.zip'
  assert.throws(() => normalizeUpdateManifest(credentials), /embedded credentials/)
  const badHash = manifest()
  badHash.artifacts[0].sha256 = 'not-a-digest'
  assert.throws(() => normalizeUpdateManifest(badHash), /sha256/)
  const badSize = manifest()
  badSize.artifacts[0].size = -1
  assert.throws(() => normalizeUpdateManifest(badSize), /positive safe integer/)
})

test('loadUpdateManifest reads local JSON and resolves relative URLs against --base-url', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'elecanvs-update-'))
  try {
    const file = join(temp, 'update-manifest.json')
    writeFileSync(file, JSON.stringify(manifest()))
    const loaded = await loadUpdateManifest(file, { baseUrl: 'https://example.test/releases/' })
    assert.equal(loaded.artifacts[0].url, 'https://example.test/releases/mac.zip')
    await assert.rejects(() => loadUpdateManifest(join(temp, 'missing.json')), /ENOENT/)
    writeFileSync(file, '{bad json')
    await assert.rejects(() => loadUpdateManifest(file), /not valid JSON/)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('relative manifest URLs treat --base-url as a release directory even without a trailing slash', () => {
  const result = normalizeUpdateManifest(manifest(), {
    baseUrl: 'https://example.com/releases/v1.2.0',
  })
  assert.equal(result.artifacts[0].url, 'https://example.com/releases/v1.2.0/mac.zip')
})

test('loadUpdateManifest fetches HTTP JSON, enforces size limits and propagates HTTP errors', async () => {
  const text = JSON.stringify(manifest())
  const loaded = await loadUpdateManifest('https://example.test/update-manifest.json', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => text,
    }),
  })
  assert.equal(loaded.artifacts[0].url, 'https://example.test/mac.zip')
  await assert.rejects(
    () =>
      loadUpdateManifest('https://example.test/update-manifest.json', {
        fetchImpl: async () => ({ ok: false, status: 404 }),
      }),
    /HTTP 404/,
  )
  await assert.rejects(
    () =>
      loadUpdateManifest('https://example.test/update-manifest.json', {
        maxBytes: 10,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => text,
        }),
      }),
    /exceeds 10 bytes/,
  )
  await assert.rejects(
    () => loadUpdateManifest('ftp://example.test/update.json'),
    /local path or an HTTP/,
  )
})

test('CLI prints a read-only update plan as JSON and exits non-zero for bad input', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'elecanvs-update-cli-'))
  try {
    const file = join(temp, 'update-manifest.json')
    writeFileSync(file, JSON.stringify(manifest()))
    const result = spawnSync(
      process.execPath,
      [
        script,
        '--manifest',
        file,
        '--current-version',
        '1.1.0',
        '--platform',
        'darwin',
        '--arch',
        'arm64',
        '--json',
      ],
      { encoding: 'utf8' },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.notEqual(result.stdout, '', `empty stdout; stderr=${result.stderr}`)
    assert.doesNotThrow(
      () => JSON.parse(result.stdout),
      `stdout=${JSON.stringify(result.stdout)} stderr=${result.stderr}`,
    )
    const output = JSON.parse(result.stdout)
    assert.equal(output.updateAvailable, true)
    assert.equal(output.artifact.url, 'mac.zip')
    const bad = spawnSync(process.execPath, [script, '--json'], { encoding: 'utf8' })
    assert.equal(bad.status, 1)
    assert.equal(JSON.parse(bad.stdout).ok, false)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  assert.equal(parseCliArgs(['--manifest', 'update.json']).manifest, 'update.json')
  assert.equal(await main(['--help']), 0)
})
