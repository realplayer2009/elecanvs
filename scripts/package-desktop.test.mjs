import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  DESKTOP_TARGETS,
  NODE_REQUIREMENT,
  archiveBaseName,
  buildDesktopEntries,
  crc32,
  createZip,
  dmgFileName,
  main,
  macLauncher,
  parseCliArgs,
  resolveArtifactUrl,
  resolveBundledNode,
  stageDesktopEntries,
  windowsLauncher,
} from './package-desktop.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const script = join(repoRoot, 'scripts/package-desktop.mjs')

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'elecanvs-desktop-'))
}

function fakeDist(root) {
  const dist = join(root, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>elecanvs</title>')
  writeFileSync(join(dist, 'assets', 'index-abc.js'), 'console.log("elecanvs")')
  return dist
}

const serverSource = '// standalone server placeholder\n'
const licenseText = 'MIT License\n'

test('crc32 matches the standard check vector', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926)
  assert.equal(crc32(Buffer.alloc(0)), 0)
})

test('createZip writes a valid archive and rejects unsafe paths', () => {
  const temp = tempDir()
  try {
    const zip = createZip([
      { path: 'pkg/hello.txt', data: 'hello elecanvs\n' },
      { path: 'pkg/run.sh', data: '#!/bin/sh\necho ok\n', mode: 0o755 },
      { path: 'pkg/empty.txt', data: '' },
    ])
    const file = join(temp, 'sample.zip')
    writeFileSync(file, zip)
    execFileSync('unzip', ['-tqq', file])
    const listing = execFileSync('unzip', ['-Z', '-l', file], { encoding: 'utf8' })
    assert.match(listing, /pkg\/run\.sh/)
    assert.match(listing, /-rwxr-xr-x.*pkg\/run\.sh/)
    assert.match(listing, /-rw-r--r--.*pkg\/hello\.txt/)
    assert.equal(
      execFileSync('unzip', ['-p', file, 'pkg/hello.txt'], { encoding: 'utf8' }),
      'hello elecanvs\n',
    )
    assert.throws(() => createZip([{ path: '../evil.txt', data: 'x' }]), /unsafe zip entry path/)
    assert.throws(() => createZip([{ path: '/abs.txt', data: 'x' }]), /unsafe zip entry path/)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('buildDesktopEntries produces a self-contained macOS .app bundle', () => {
  const temp = tempDir()
  try {
    const entries = buildDesktopEntries({
      target: 'mac',
      version: '1.2.3',
      commit: 'abc1234',
      distDir: fakeDist(temp),
      serverSource,
      licenseText,
    })
    const byPath = new Map(entries.map((entry) => [entry.path, entry]))
    const root = 'elecanvs-1.2.3-macos-arm64'
    assert.ok(byPath.has(`${root}/Elecanvs.app/Contents/Info.plist`))
    assert.equal(byPath.get(`${root}/Elecanvs.app/Contents/MacOS/Elecanvs`).mode, 0o755)
    assert.ok(byPath.has(`${root}/Elecanvs.app/Contents/Resources/app/server.mjs`))
    assert.ok(byPath.has(`${root}/Elecanvs.app/Contents/Resources/app/dist/index.html`))
    assert.ok(byPath.has(`${root}/Elecanvs.app/Contents/Resources/app/dist/assets/index-abc.js`))
    assert.ok(byPath.has(`${root}/manifest.json`))
    assert.ok(byPath.has(`${root}/README.md`))
    assert.ok(byPath.has(`${root}/LICENSE`))
    assert.ok(byPath.has(`${root}/SHA256SUMS.txt`))

    const plist = byPath.get(`${root}/Elecanvs.app/Contents/Info.plist`).data.toString()
    assert.match(plist, /<key>CFBundleExecutable<\/key><string>Elecanvs<\/string>/)
    assert.match(plist, /<string>1\.2\.3<\/string>/)
    const launcher = byPath.get(`${root}/Elecanvs.app/Contents/MacOS/Elecanvs`).data.toString()
    assert.match(launcher, /^#!\/bin\/bash/)
    assert.match(launcher, /exec "\$NODE_BIN" "\$APP\/server\.mjs" "\$@"/)

    const manifest = JSON.parse(byPath.get(`${root}/manifest.json`).data.toString())
    assert.equal(manifest.version, '1.2.3')
    assert.equal(manifest.commit, 'abc1234')
    assert.equal(manifest.node, NODE_REQUIREMENT)
    assert.deepEqual(manifest.runtime, { type: 'system' })
    assert.equal(manifest.entry, 'Elecanvs.app')

    // SHA256SUMS.txt lists every other file (relative to the archive root) with a valid digest.
    const sums = byPath.get(`${root}/SHA256SUMS.txt`).data.toString().trim().split('\n')
    const listed = new Map(sums.map((line) => [line.slice(66), line.slice(0, 64)]))
    assert.equal(listed.size, entries.length - 1)
    for (const entry of entries) {
      if (entry.path.endsWith('/SHA256SUMS.txt')) continue
      const rel = entry.path.slice(root.length + 1)
      assert.equal(
        listed.get(rel),
        createHash('sha256').update(entry.data).digest('hex'),
        `digest mismatch for ${rel}`,
      )
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('buildDesktopEntries produces a Windows launcher bundle', () => {
  const temp = tempDir()
  try {
    const entries = buildDesktopEntries({
      target: 'win',
      version: '1.2.3',
      commit: 'abc1234',
      distDir: fakeDist(temp),
      serverSource,
      licenseText,
    })
    const byPath = new Map(entries.map((entry) => [entry.path, entry]))
    const root = 'elecanvs-1.2.3-windows-x64'
    assert.ok(byPath.has(`${root}/Elecanvs.cmd`))
    assert.ok(byPath.has(`${root}/app/server.mjs`))
    assert.ok(byPath.has(`${root}/app/dist/index.html`))
    assert.equal(byPath.get(`${root}/Elecanvs.cmd`).data.toString().includes('\r\n'), true)
    const manifest = JSON.parse(byPath.get(`${root}/manifest.json`).data.toString())
    assert.equal(manifest.entry, 'Elecanvs.cmd')
    assert.equal(manifest.platform, 'win32')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('--bundle-node embeds a platform-matched Node and launchers prefer it', () => {
  const temp = tempDir()
  try {
    const nodeBinary = join(temp, 'fake-node')
    writeFileSync(nodeBinary, '#!/bin/sh\necho fake-node\n', { mode: 0o755 })
    for (const target of ['mac', 'win']) {
      const entries = buildDesktopEntries({
        target,
        version: '1.2.3',
        commit: 'abc1234',
        distDir: fakeDist(temp),
        serverSource,
        bundleNode: true,
        nodeBinary,
      })
      const byPath = new Map(entries.map((entry) => [entry.path, entry]))
      const root = archiveBaseName(target, '1.2.3')
      const runtimePath =
        target === 'mac'
          ? `${root}/Elecanvs.app/Contents/Resources/app/runtime/node`
          : `${root}/app/runtime/node.exe`
      const runtime = byPath.get(runtimePath)
      assert.equal(runtime.mode, 0o755)
      assert.equal(runtime.data.toString(), '#!/bin/sh\necho fake-node\n')
      const manifest = JSON.parse(byPath.get(`${root}/manifest.json`).data.toString())
      assert.equal(manifest.runtime.type, 'bundled')
      assert.equal(manifest.runtime.path, `runtime/${target === 'mac' ? 'node' : 'node.exe'}`)
      assert.match(byPath.get(`${root}/README.md`).data.toString(), /无需预装 Node\.js/)
    }
    const mac = macLauncher({ bundledNode: true })
    assert.match(mac, /NODE_BIN="\$APP\/runtime\/node"/)
    assert.ok(mac.indexOf('NODE_BIN="$APP/runtime/node"') < mac.indexOf('command -v node'))
    const win = windowsLauncher({ bundledNode: true })
    assert.match(win, /set "NODE_BIN=%~dp0app\\runtime\\node\.exe"/)
    assert.match(win, /if not exist "%NODE_BIN%" \(\r?\n\s+where node/)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('resolveBundledNode rejects an implicit cross-platform runtime and missing files', () => {
  const temp = tempDir()
  try {
    assert.throws(
      () =>
        resolveBundledNode({
          target: 'mac',
          bundleNode: true,
          hostPlatform: 'linux',
          hostArch: 'x64',
        }),
      /build on a matching host or pass --node-mac/,
    )
    assert.throws(
      () => resolveBundledNode({ target: 'win', nodeBinary: join(temp, 'missing.exe') }),
      /bundled Node executable not found/,
    )
    const explicit = join(temp, 'node.exe')
    writeFileSync(explicit, 'windows node')
    assert.equal(
      resolveBundledNode({ target: 'win', nodeBinary: explicit }).data.toString(),
      'windows node',
    )
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('CLI --node-mac/--node-win enables bundling without --bundle-node', () => {
  const temp = tempDir()
  try {
    const nodeBinary = join(temp, 'fake-node')
    writeFileSync(nodeBinary, 'fake node binary')
    const result = spawnSync(
      process.execPath,
      [
        script,
        '--platform',
        'all',
        '--out',
        join(temp, 'out'),
        '--dist',
        fakeDist(temp),
        '--version',
        '1.2.3',
        '--no-dmg',
        '--node-mac',
        nodeBinary,
        '--node-win',
        nodeBinary,
      ],
      { encoding: 'utf8' },
    )
    assert.equal(result.status, 0, result.stderr)
    const out = join(temp, 'out')
    for (const target of ['macos-arm64', 'windows-x64']) {
      const file = `elecanvs-1.2.3-${target}.zip`
      const listing = execFileSync('unzip', ['-Z', '-1', join(out, file)], { encoding: 'utf8' })
      assert.match(listing, target === 'macos-arm64' ? /runtime\/node$/m : /runtime\/node\.exe$/m)
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('buildDesktopEntries fails clearly when the editor build is missing', () => {
  const temp = tempDir()
  try {
    assert.throws(
      () =>
        buildDesktopEntries({
          target: 'mac',
          version: '1.2.3',
          commit: 'abc1234',
          distDir: join(temp, 'nope'),
          serverSource,
        }),
      /editor build not found/,
    )
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('CLI packages both targets, writes checksums and a desktop manifest', () => {
  const temp = tempDir()
  try {
    const dist = fakeDist(temp)
    const out = join(temp, 'out')
    const result = spawnSync(
      process.execPath,
      [
        script,
        '--platform',
        'all',
        '--out',
        out,
        '--dist',
        dist,
        '--version',
        '9.9.9',
        '--commit',
        'deadbeef',
        '--no-dmg',
        '--base-url',
        'https://example.test/releases/v1',
      ],
      { encoding: 'utf8' },
    )
    assert.equal(result.status, 0, result.stderr)

    const manifest = JSON.parse(readFileSync(join(out, 'desktop-manifest.json'), 'utf8'))
    assert.equal(manifest.version, '9.9.9')
    assert.equal(manifest.commit, 'deadbeef')
    assert.deepEqual(
      manifest.artifacts.map((artifact) => artifact.file),
      ['elecanvs-9.9.9-macos-arm64.zip', 'elecanvs-9.9.9-windows-x64.zip'],
    )
    for (const artifact of manifest.artifacts) {
      const zipPath = join(out, artifact.file)
      const zip = readFileSync(zipPath)
      assert.equal(zip.length, artifact.bytes)
      const digest = createHash('sha256').update(zip).digest('hex')
      assert.equal(digest, artifact.sha256)
      assert.equal(
        readFileSync(join(out, `${artifact.file}.sha256`), 'utf8').trim(),
        `${digest}  ${artifact.file}`,
      )
      execFileSync('unzip', ['-tqq', zipPath])
      const listing = execFileSync('unzip', ['-Z', '-1', zipPath], { encoding: 'utf8' })
      assert.match(
        listing,
        new RegExp(`^${archiveBaseName(artifact.target, '9.9.9').replace(/\./g, '\\.')}/`),
      )
    }
    assert.equal(
      archiveBaseName('mac', '1.0.0'),
      `elecanvs-1.0.0-${DESKTOP_TARGETS.mac.os}-${DESKTOP_TARGETS.mac.arch}`,
    )
    assert.equal(existsSync(join(out, 'elecanvs-9.9.9-macos-arm64.dmg')), false)
    const update = JSON.parse(readFileSync(join(out, 'update-manifest.json'), 'utf8'))
    assert.equal(update.schemaVersion, 1)
    assert.equal(update.version, '9.9.9')
    assert.equal(update.artifacts.length, 2)
    assert.equal(
      update.artifacts[0].url,
      'https://example.test/releases/v1/elecanvs-9.9.9-macos-arm64.zip',
    )
    assert.equal(update.artifacts[0].sha256, manifest.artifacts[0].sha256)
    assert.equal(update.artifacts[0].size, manifest.artifacts[0].bytes)
    const updateDigest = createHash('sha256')
      .update(readFileSync(join(out, 'update-manifest.json')))
      .digest('hex')
    assert.equal(
      readFileSync(join(out, 'update-manifest.json.sha256'), 'utf8').trim(),
      `${updateDigest}  update-manifest.json`,
    )
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('CLI argument parsing is strict and --help exits 0', () => {
  assert.equal(parseCliArgs(['--platform', 'mac,win', '--version', '1.2.3']).platform, 'mac,win')
  assert.equal(parseCliArgs(['--platform', 'macos']).platform, 'macos')
  assert.equal(parseCliArgs(['--platform', 'mac']).dmg, true)
  assert.equal(parseCliArgs(['--platform', 'mac', '--no-dmg']).dmg, false)
  assert.equal(parseCliArgs(['--bundle-node']).bundleNode, true)
  assert.equal(parseCliArgs(['--node-mac', '/tmp/node-mac']).nodeMac, '/tmp/node-mac')
  assert.equal(parseCliArgs(['--node-win', '/tmp/node.exe']).nodeWin, '/tmp/node.exe')
  assert.equal(
    parseCliArgs(['--base-url', 'https://example.test/a']).baseUrl,
    'https://example.test/a',
  )
  assert.equal(parseCliArgs(['--', '--platform', 'mac', '--no-dmg']).dmg, false)
  assert.equal(parseCliArgs(['--', '--out', '/tmp/x']).out, '/tmp/x')
  const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' })
  assert.equal(help.status, 0)
  assert.match(help.stdout, /Usage: node scripts\/package-desktop\.mjs/)
  const bad = spawnSync(process.execPath, [script, '--platform', 'linux'], { encoding: 'utf8' })
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /unknown --platform value/)
  const unknown = spawnSync(process.execPath, [script, '--bogus'], { encoding: 'utf8' })
  assert.equal(unknown.status, 1)
  assert.match(unknown.stderr, /unknown argument/)
  assert.equal(main(['--help']), 0)
  assert.equal(resolveArtifactUrl(undefined, 'bundle.zip'), 'bundle.zip')
  assert.equal(
    resolveArtifactUrl('https://example.test/releases/', 'bundle.zip'),
    'https://example.test/releases/bundle.zip',
  )
  assert.throws(() => resolveArtifactUrl('file:///tmp/releases', 'bundle.zip'), /HTTP\(S\)/)
})

test('dmg naming and staging helpers keep archive modes and bytes', () => {
  assert.equal(dmgFileName('mac', '1.2.3'), 'elecanvs-1.2.3-macos-arm64.dmg')
  assert.throws(() => dmgFileName('win', '1.2.3'), /dmg is only produced for the mac target/)
  const temp = tempDir()
  try {
    const entries = [
      { path: 'root/run.sh', data: Buffer.from('#!/bin/sh\necho ok\n'), mode: 0o755 },
      { path: 'root/nested/file.txt', data: Buffer.from('hello'), mode: 0o644 },
    ]
    const staged = stageDesktopEntries(entries, join(temp, 'stage'))
    assert.equal(readFileSync(join(staged, 'root/nested/file.txt'), 'utf8'), 'hello')
    assert.equal(statSync(join(staged, 'root/run.sh')).mode & 0o777, 0o755)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test(
  'CLI produces a macOS dmg on darwin hosts and --no-dmg skips it',
  { skip: process.platform !== 'darwin' ? 'dmg is macOS-only' : false },
  () => {
    const temp = tempDir()
    try {
      const dist = fakeDist(temp)
      const out = join(temp, 'out')
      const result = spawnSync(
        process.execPath,
        [
          script,
          '--platform',
          'mac',
          '--out',
          out,
          '--dist',
          dist,
          '--version',
          '9.9.9',
          '--commit',
          'deadbeef',
        ],
        { encoding: 'utf8' },
      )
      assert.equal(result.status, 0, result.stderr)
      const file = 'elecanvs-9.9.9-macos-arm64.dmg'
      const dmg = join(out, file)
      assert.ok(existsSync(dmg))
      const manifest = JSON.parse(readFileSync(join(out, 'desktop-manifest.json'), 'utf8'))
      const artifact = manifest.artifacts.find((item) => item.file === file)
      assert.ok(artifact)
      assert.equal(artifact.format, 'dmg')
      const data = readFileSync(dmg)
      assert.equal(data.length, artifact.bytes)
      assert.equal(createHash('sha256').update(data).digest('hex'), artifact.sha256)
      assert.equal(readFileSync(`${dmg}.sha256`, 'utf8').trim(), `${artifact.sha256}  ${file}`)
      const info = spawnSync('hdiutil', ['imageinfo', dmg], { encoding: 'utf8' })
      assert.equal(info.status, 0, info.stderr)
      assert.match(info.stdout, /Format:\s*UDZO/)

      const out2 = join(temp, 'out2')
      const skipped = spawnSync(
        process.execPath,
        [
          script,
          '--platform',
          'mac',
          '--out',
          out2,
          '--dist',
          dist,
          '--version',
          '9.9.9',
          '--commit',
          'deadbeef',
          '--no-dmg',
        ],
        { encoding: 'utf8' },
      )
      assert.equal(skipped.status, 0, skipped.stderr)
      assert.equal(existsSync(join(out2, file)), false)
      const manifest2 = JSON.parse(readFileSync(join(out2, 'desktop-manifest.json'), 'utf8'))
      assert.equal(
        manifest2.artifacts.some((item) => item.file.endsWith('.dmg')),
        false,
      )
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  },
)
