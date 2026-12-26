#!/usr/bin/env node
/**
 * Package the built elecanvs editor as double-clickable desktop bundles.
 *
 * The bundles are deliberately dependency-free: they ship the Vite build and the
 * standalone HTTP server. By default they reuse the Node.js runtime already
 * installed on the machine (>= 22.13); --bundle-node embeds a matching runtime so
 * the recipient does not need Node.js. No Electron / installer toolchain is
 * needed, so the same archives can be produced on any OS (macOS arm64 `.app` in a
 * zip, Windows x64 `.cmd` launcher in a zip) and verified by checksum.
 *
 * Usage:
 *   node scripts/package-desktop.mjs [--platform all|mac|win] [--out release-artifacts]
 *                                    [--dist packages/editor/dist] [--version X.Y.Z] [--commit SHA]
 *                                    [--no-dmg] [--bundle-node] [--node-mac PATH] [--node-win PATH]
 *                                    [--base-url URL]
 *
 * On a macOS host with hdiutil the mac target additionally produces a UDZO
 * disk image (`elecanvs-<version>-macos-arm64.dmg`). Other hosts skip the dmg
 * with a note; pass --no-dmg to skip it everywhere.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const NODE_REQUIREMENT = '>=22.13'

export const DESKTOP_TARGETS = {
  mac: { platform: 'darwin', os: 'macos', arch: 'arm64' },
  win: { platform: 'win32', os: 'windows', arch: 'x64' },
}

// ---------------------------------------------------------------------------
// Deterministic zip writer (store / deflate, UTF-8 names, fixed 1980-01-01 mtime)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(buffer) {
  let crc = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

const DOS_TIME = 0
const DOS_DATE = (1 << 5) | 1 // 1980-01-01

/**
 * @param {{ path: string, data: Buffer | string, mode?: number }[]} entries
 * @returns {Buffer}
 */
export function createZip(entries) {
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const localChunks = []
  const centralChunks = []
  let offset = 0

  for (const entry of sorted) {
    const path = entry.path.replace(/\\/g, '/')
    if (!path || path.startsWith('/') || path.split('/').includes('..')) {
      throw new Error(`unsafe zip entry path: ${entry.path}`)
    }
    const name = Buffer.from(path, 'utf8')
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8')
    const checksum = crc32(data)
    const deflated = deflateRawSync(data, { level: 9 })
    const useDeflate = deflated.length < data.length
    const payload = useDeflate ? deflated : data
    const method = useDeflate ? 8 : 0
    const mode = entry.mode ?? 0o644

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // UTF-8 names
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(DOS_TIME, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(payload.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    localChunks.push(local, name, payload)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE((3 << 8) | 20, 4) // made by: UNIX, v2.0
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(DOS_TIME, 12)
    central.writeUInt16LE(DOS_DATE, 14)
    central.writeUInt32LE(checksum, 16)
    central.writeUInt32LE(payload.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE((((0o100000 | mode) << 16) >>> 0) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    centralChunks.push(central, name)

    offset += local.length + name.length + payload.length
  }

  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(sorted.length, 8)
  end.writeUInt16LE(sorted.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)

  return Buffer.concat([...localChunks, ...centralChunks, end])
}

// ---------------------------------------------------------------------------
// Bundle layout
// ---------------------------------------------------------------------------

function walkFiles(dir, prefix = '') {
  const out = []
  const items = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )
  for (const item of items) {
    const abs = join(dir, item.name)
    const rel = prefix ? `${prefix}/${item.name}` : item.name
    if (item.isDirectory()) out.push(...walkFiles(abs, rel))
    else if (item.isFile()) out.push({ rel, data: readFileSync(abs), mode: 0o644 })
  }
  return out
}

export function archiveBaseName(target, version) {
  const spec = DESKTOP_TARGETS[target]
  if (!spec) throw new Error(`unknown desktop target: ${target}`)
  return `elecanvs-${version}-${spec.os}-${spec.arch}`
}

export function macLauncher({ bundledNode = false } = {}) {
  const nodeSelection = bundledNode
    ? [
        'NODE_BIN="$APP/runtime/node"',
        'if [ ! -x "$NODE_BIN" ]; then',
        '  NODE_BIN="$(command -v node || true)"',
        'fi',
      ]
    : ['NODE_BIN="$(command -v node || true)"']
  return [
    '#!/bin/bash',
    '# Elecanvs launcher: starts the local editor server and opens the default browser.',
    'set -euo pipefail',
    'HERE="$(cd "$(dirname "$0")" && pwd -P)"',
    'APP="$HERE/../Resources/app"',
    ...nodeSelection,
    'if [ -z "$NODE_BIN" ]; then',
    '  for candidate in /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node" "$HOME/.local/bin/node" "$HOME"/.nvm/versions/node/*/bin/node; do',
    '    if [ -x "$candidate" ]; then NODE_BIN="$candidate"; break; fi',
    '  done',
    'fi',
    'if [ -z "$NODE_BIN" ]; then',
    '  /usr/bin/osascript -e \'display dialog "Elecanvs 需要 Node.js 22.13 或更高版本。请从 https://nodejs.org 安装后重新打开。" buttons {"好"} default button 1 with icon caution\' >/dev/null 2>&1 || true',
    '  echo "Elecanvs requires Node.js 22.13 or newer: https://nodejs.org" >&2',
    '  exit 1',
    'fi',
    'exec "$NODE_BIN" "$APP/server.mjs" "$@"',
    '',
  ].join('\n')
}

export function windowsLauncher({ bundledNode = false } = {}) {
  const nodeSelection = bundledNode
    ? [
        'set "NODE_BIN=%~dp0app\\runtime\\node.exe"',
        'if not exist "%NODE_BIN%" (',
        '  where node >nul 2>nul',
        '  if errorlevel 1 (',
        '    echo Elecanvs requires Node.js 22.13 or newer: https://nodejs.org',
        '    pause',
        '    exit /b 1',
        '  )',
        '  set "NODE_BIN=node"',
        ')',
      ]
    : [
        'where node >nul 2>nul',
        'if errorlevel 1 (',
        '  echo Elecanvs requires Node.js 22.13 or newer: https://nodejs.org',
        '  pause',
        '  exit /b 1',
        ')',
        'set "NODE_BIN=node"',
      ]
  return [
    '@echo off',
    'setlocal',
    ...nodeSelection,
    '"%NODE_BIN%" "%~dp0app\\server.mjs" %*',
    '',
  ].join('\r\n')
}

export function infoPlist(version) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Elecanvs</string>
  <key>CFBundleDisplayName</key><string>Elecanvs</string>
  <key>CFBundleIdentifier</key><string>dev.elecanvs.desktop</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleExecutable</key><string>Elecanvs</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
</dict>
</plist>
`
}

export function bundleReadme(target, version, { bundledNode = false } = {}) {
  const spec = DESKTOP_TARGETS[target]
  const title = target === 'mac' ? 'macOS（Apple Silicon / arm64）' : 'Windows（x64）'
  const launch =
    target === 'mac'
      ? '双击 `Elecanvs.app`（首次运行请右键 → 打开，或在「系统设置 → 隐私与安全性」中允许）。'
      : '双击 `Elecanvs.cmd`。'
  const runtimeRequirement = bundledNode
    ? '本包已内置匹配平台的 Node.js 运行时，无需预装 Node.js；若内置运行时损坏，启动器会回退到系统 Node.js。'
    : `运行要求：本机已安装 **Node.js ${NODE_REQUIREMENT}**（https://nodejs.org）。桌面包复用系统 Node.js，不内置运行时。`
  const englishRuntime = bundledNode
    ? 'A platform-matched Node.js runtime is bundled; no separate Node.js installation is required. The launcher falls back to system Node.js if the bundled runtime is unusable.'
    : `Requires **Node.js ${NODE_REQUIREMENT}** installed (https://nodejs.org); the bundle ships the editor build and server only.`
  return `# elecanvs ${version} 桌面包 — ${title}

${launch}

- ${runtimeRequirement}
- 启动后会在默认浏览器打开编辑器：http://127.0.0.1:5190 （端口被占用时可加参数 \`--port 5200\`）。
- 命令行：\`node app/server.mjs --port 5200 --no-open\`（macOS 在 \`Elecanvs.app/Contents/Resources/app\`）。
- 数据保存在本机浏览器（IndexedDB 草稿）、用户 Documents 下的 \`Elecanvs\` 图纸库（macOS \`~/Documents/Elecanvs\`，Windows \`%USERPROFILE%\\Documents\\Elecanvs\`；可用 \`ELECANVS_PROJECTS_DIR\` 覆盖）与导出的 \`.elecanvs\` 项目文件，不会上传。
- 退出：关闭启动它的终端 / 在活动监视器中结束 Elecanvs 进程（Windows 关闭命令行窗口即可）。
- 校验：在解压目录运行 \`shasum -a 256 -c SHA256SUMS.txt\`（Windows 可用 PowerShell \`Get-FileHash\`）。

## English

Double-click ${target === 'mac' ? '`Elecanvs.app`' : '`Elecanvs.cmd`'} to start. ${englishRuntime} The editor opens at http://127.0.0.1:5190. Pass \`--port 5200 --no-open\` to run without opening a browser. Verify with \`shasum -a 256 -c SHA256SUMS.txt\`.

Built from commit \`${'{{COMMIT}}'}\` — version ${version} — target ${spec.platform}/${spec.arch}.
`
}

/**
 * Resolve and read a Node executable for a target. An explicit --node-mac/--node-win
 * path may be cross-packaged; the implicit --bundle-node path must match the host.
 */
export function resolveBundledNode({
  target,
  bundleNode = false,
  nodeBinary,
  hostPlatform = process.platform,
  hostArch = process.arch,
  execPath = process.execPath,
} = {}) {
  if (!bundleNode && !nodeBinary) return null
  const spec = DESKTOP_TARGETS[target]
  if (!spec) throw new Error(`unknown desktop target: ${target}`)
  const implicit = !nodeBinary
  const path = nodeBinary ?? execPath
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new Error(`bundled Node executable not found: ${path}`)
  }
  if (implicit && (hostPlatform !== spec.platform || hostArch !== spec.arch)) {
    throw new Error(
      `--bundle-node cannot package ${hostPlatform}/${hostArch} Node for ${spec.platform}/${spec.arch}; build on a matching host or pass --node-${target} PATH`,
    )
  }
  if (implicit) {
    const [major, minor] = process.versions.node.split('.').map(Number)
    if (major < 22 || (major === 22 && minor < 13)) {
      throw new Error(
        `--bundle-node requires Node.js ${NODE_REQUIREMENT}; current runtime is ${process.versions.node}`,
      )
    }
  }
  return { path, data: readFileSync(path), version: implicit ? process.versions.node : undefined }
}

/**
 * Build the archive entries for one target (paths include the top-level folder).
 *
 * @param {object} options
 * @param {'mac' | 'win'} options.target
 * @param {string} options.version
 * @param {string} options.commit
 * @param {string} options.distDir  built editor directory (must contain index.html)
 * @param {string} options.serverSource contents of scripts/standalone-server.mjs
 * @param {string} [options.licenseText]
 * @param {boolean} [options.bundleNode]
 * @param {string} [options.nodeBinary] explicit platform-matched Node executable
 * @returns {{ path: string, data: Buffer, mode: number }[]}
 */
export function buildDesktopEntries({
  target,
  version,
  commit,
  distDir,
  serverSource,
  licenseText = '',
  bundleNode = false,
  nodeBinary,
}) {
  const spec = DESKTOP_TARGETS[target]
  if (!spec) throw new Error(`unknown desktop target: ${target}`)
  if (!existsSync(join(distDir, 'index.html'))) {
    throw new Error(`editor build not found at ${distDir}/index.html — run pnpm run build first`)
  }

  const root = archiveBaseName(target, version)
  const appPrefix = target === 'mac' ? `${root}/Elecanvs.app/Contents/Resources/app` : `${root}/app`
  const entries = []
  const bundledNode = resolveBundledNode({ target, bundleNode, nodeBinary })
  const add = (path, data, mode = 0o644) =>
    entries.push({ path, data: Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8'), mode })

  for (const file of walkFiles(distDir)) {
    add(`${appPrefix}/dist/${file.rel}`, file.data)
  }
  add(`${appPrefix}/server.mjs`, serverSource)
  if (bundledNode) {
    add(`${appPrefix}/runtime/${target === 'mac' ? 'node' : 'node.exe'}`, bundledNode.data, 0o755)
  }
  add(
    `${appPrefix}/package.json`,
    `${JSON.stringify(
      {
        name: 'elecanvs-desktop',
        private: true,
        type: 'module',
        version,
        description: bundledNode
          ? 'elecanvs desktop bundle (includes a Node.js runtime)'
          : 'elecanvs desktop bundle (reuses the system Node.js runtime)',
        engines: { node: NODE_REQUIREMENT },
      },
      null,
      2,
    )}\n`,
  )

  if (target === 'mac') {
    add(`${root}/Elecanvs.app/Contents/Info.plist`, infoPlist(version))
    add(
      `${root}/Elecanvs.app/Contents/MacOS/Elecanvs`,
      macLauncher({ bundledNode: Boolean(bundledNode) }),
      0o755,
    )
  } else {
    add(`${root}/Elecanvs.cmd`, windowsLauncher({ bundledNode: Boolean(bundledNode) }), 0o755)
  }

  add(
    `${root}/manifest.json`,
    `${JSON.stringify(
      {
        name: 'elecanvs',
        version,
        commit,
        target,
        platform: spec.platform,
        arch: spec.arch,
        node: NODE_REQUIREMENT,
        runtime: bundledNode
          ? {
              type: 'bundled',
              version: bundledNode.version ?? 'external',
              path: `runtime/${target === 'mac' ? 'node' : 'node.exe'}`,
            }
          : { type: 'system' },
        entry: target === 'mac' ? 'Elecanvs.app' : 'Elecanvs.cmd',
      },
      null,
      2,
    )}\n`,
  )
  add(
    `${root}/README.md`,
    bundleReadme(target, version, { bundledNode: Boolean(bundledNode) }).replace(
      '{{COMMIT}}',
      commit,
    ),
  )
  if (licenseText) add(`${root}/LICENSE`, licenseText)

  // SHA256SUMS.txt lists every other file relative to the archive root folder.
  const sums = entries
    .map((entry) => {
      const rel = entry.path.slice(root.length + 1)
      return `${createHash('sha256').update(entry.data).digest('hex')}  ${rel}`
    })
    .sort()
    .join('\n')
  add(`${root}/SHA256SUMS.txt`, `${sums}\n`)

  return entries
}

export function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

/** Resolve an artifact URL against an optional HTTP(S) release base URL. */
export function resolveArtifactUrl(baseUrl, file) {
  if (!baseUrl) return file
  let base
  try {
    base = new URL(baseUrl)
  } catch {
    throw new Error(`invalid --base-url: ${baseUrl}`)
  }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('--base-url must be an HTTP(S) URL without embedded credentials')
  }
  base.pathname = `${base.pathname.replace(/\/$/, '')}/${file}`
  base.search = ''
  base.hash = ''
  return base.href
}

// ---------------------------------------------------------------------------
// Optional macOS disk image (hdiutil on macOS hosts only)
// ---------------------------------------------------------------------------

export function dmgFileName(target, version) {
  if (target !== 'mac') throw new Error(`dmg is only produced for the mac target: ${target}`)
  return `${archiveBaseName(target, version)}.dmg`
}

/** Write archive entries (paths include the top-level folder) into a plain directory. */
export function stageDesktopEntries(entries, dir) {
  for (const entry of entries) {
    const target = join(dir, ...entry.path.split('/'))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, entry.data)
    chmodSync(target, entry.mode ?? 0o644)
  }
  return dir
}

export function hasHdiutil() {
  if (process.platform !== 'darwin') return false
  const probe = spawnSync('hdiutil', ['help'], { encoding: 'utf8' })
  return probe.status === 0
}

export function createDmg({ stagingDir, outPath, volumeName = 'Elecanvs' }) {
  const result = spawnSync(
    'hdiutil',
    ['create', '-volname', volumeName, '-srcfolder', stagingDir, '-ov', '-format', 'UDZO', outPath],
    { encoding: 'utf8' },
  )
  return {
    ok: result.status === 0,
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim(),
  }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseTargets(value) {
  if (!value || value === 'all') return ['mac', 'win']
  const aliases = {
    macos: 'mac',
    darwin: 'mac',
    mac: 'mac',
    windows: 'win',
    win32: 'win',
    win: 'win',
  }
  const targets = value.split(',').map((part) => aliases[part.trim().toLowerCase()])
  if (targets.some((target) => !target)) {
    throw new Error(`unknown --platform value: ${value} (expected all, mac, win or a comma list)`)
  }
  return [...new Set(targets)]
}

export function parseCliArgs(argv) {
  const args = {
    platform: 'all',
    out: resolve(repoRoot, 'release-artifacts'),
    dist: resolve(repoRoot, 'packages/editor/dist'),
    version: undefined,
    commit: undefined,
    dmg: true,
    bundleNode: false,
    nodeMac: undefined,
    nodeWin: undefined,
    baseUrl: undefined,
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error(`missing value for ${arg}`)
      i += 1
      return value
    }
    // pnpm forwards a bare `--` separator into the script argv.
    if (arg === '--') continue
    if (arg === '--help' || arg === '-h') args.help = true
    else if (arg === '--platform') args.platform = next()
    else if (arg === '--out') args.out = resolve(next())
    else if (arg === '--dist') args.dist = resolve(next())
    else if (arg === '--version') args.version = next()
    else if (arg === '--commit') args.commit = next()
    else if (arg === '--no-dmg') args.dmg = false
    else if (arg === '--bundle-node') args.bundleNode = true
    else if (arg === '--node-mac') args.nodeMac = resolve(next())
    else if (arg === '--node-win') args.nodeWin = resolve(next())
    else if (arg === '--base-url') args.baseUrl = next()
    else throw new Error(`unknown argument: ${arg}`)
  }
  return args
}

function defaultCommit() {
  const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
  return result.status === 0 ? result.stdout.trim() || 'unknown' : 'unknown'
}

export function main(argv = process.argv.slice(2)) {
  let args
  try {
    args = parseCliArgs(argv)
  } catch (error) {
    console.error(`[elecanvs-desktop] ${error.message}`)
    return 1
  }
  if (args.help) {
    console.log(
      'Usage: node scripts/package-desktop.mjs [--platform all|mac|win] [--out DIR] [--dist DIR] [--version X.Y.Z] [--commit SHA] [--no-dmg] [--bundle-node] [--node-mac PATH] [--node-win PATH] [--base-url URL]',
    )
    return 0
  }

  const rootVersion = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')).version
  const version = args.version ?? rootVersion
  const commit = args.commit ?? defaultCommit()
  const serverSource = readFileSync(resolve(repoRoot, 'scripts/standalone-server.mjs'), 'utf8')
  const licenseText = readFileSync(resolve(repoRoot, 'LICENSE'), 'utf8')
  if (!/^\d+\.\d+\.\d+/.test(version)) {
    console.error(`[elecanvs-desktop] invalid version: ${version}`)
    return 1
  }

  let targets
  try {
    targets = parseTargets(args.platform)
  } catch (error) {
    console.error(`[elecanvs-desktop] ${error.message}`)
    return 1
  }

  mkdirSync(args.out, { recursive: true })
  const artifacts = []
  const entriesByTarget = new Map()
  let baseUrl
  try {
    baseUrl = args.baseUrl
    // Validate before doing expensive packaging work.
    resolveArtifactUrl(baseUrl, 'probe.zip')
  } catch (error) {
    console.error(`[elecanvs-desktop] ${error.message}`)
    return 1
  }
  for (const target of targets) {
    let entries
    try {
      entries = buildDesktopEntries({
        target,
        version,
        commit,
        distDir: args.dist,
        serverSource,
        licenseText,
        bundleNode: args.bundleNode || Boolean(target === 'mac' ? args.nodeMac : args.nodeWin),
        nodeBinary: target === 'mac' ? args.nodeMac : args.nodeWin,
      })
    } catch (error) {
      console.error(`[elecanvs-desktop] ${error.message}`)
      return 1
    }
    entriesByTarget.set(target, entries)
    const zip = createZip(entries)
    const base = archiveBaseName(target, version)
    const file = `${base}.zip`
    const zipPath = join(args.out, file)
    writeFileSync(zipPath, zip)
    const digest = sha256Hex(zip)
    writeFileSync(join(args.out, `${file}.sha256`), `${digest}  ${file}\n`)
    const spec = DESKTOP_TARGETS[target]
    artifacts.push({
      target,
      platform: spec.platform,
      arch: spec.arch,
      file,
      sha256: digest,
      bytes: zip.length,
    })
    console.log(
      `[elecanvs-desktop] ${file}: ${(zip.length / 1024).toFixed(1)} kB, sha256 ${digest.slice(0, 16)}… (${entries.length} files)`,
    )
  }

  // macOS disk image: only on a macOS host with hdiutil. Other hosts (e.g. the
  // ubuntu release runner) keep the zip only and print a note instead of failing.
  if (args.dmg && entriesByTarget.has('mac')) {
    if (!hasHdiutil()) {
      console.log(
        '[elecanvs-desktop] skipping dmg: hdiutil is only available on macOS (zip bundles are unaffected)',
      )
    } else {
      const staging = mkdtempSync(join(tmpdir(), 'elecanvs-dmg-'))
      try {
        // Present the bundle at the volume root (no outer folder) plus the usual
        // drag-to-Applications shortcut.
        const macRoot = `${archiveBaseName('mac', version)}/`
        const dmgEntries = entriesByTarget.get('mac').map((entry) => ({
          ...entry,
          path: entry.path.startsWith(macRoot) ? entry.path.slice(macRoot.length) : entry.path,
        }))
        stageDesktopEntries(dmgEntries, staging)
        try {
          symlinkSync('/Applications', join(staging, 'Applications'))
        } catch {
          // The image still works without the shortcut.
        }
        const file = dmgFileName('mac', version)
        const dmgPath = join(args.out, file)
        const result = createDmg({ stagingDir: staging, outPath: dmgPath })
        if (!result.ok) {
          console.warn(
            `[elecanvs-desktop] warning: hdiutil failed, keeping the zip bundle only: ${result.output}`,
          )
        } else {
          const data = readFileSync(dmgPath)
          const digest = sha256Hex(data)
          writeFileSync(join(args.out, `${file}.sha256`), `${digest}  ${file}\n`)
          artifacts.push({
            target: 'mac',
            platform: 'darwin',
            arch: 'arm64',
            format: 'dmg',
            file,
            sha256: digest,
            bytes: data.length,
          })
          console.log(
            `[elecanvs-desktop] ${file}: ${(data.length / 1024).toFixed(1)} kB, sha256 ${digest.slice(0, 16)}…`,
          )
        }
      } finally {
        rmSync(staging, { recursive: true, force: true })
      }
    }
  }

  const manifest = {
    name: 'elecanvs',
    version,
    commit,
    node: NODE_REQUIREMENT,
    artifacts,
  }
  writeFileSync(join(args.out, 'desktop-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`[elecanvs-desktop] wrote ${join(args.out, 'desktop-manifest.json')}`)

  const updateManifest = {
    schemaVersion: 1,
    name: 'elecanvs',
    version,
    commit,
    artifacts: artifacts.map((artifact) => ({
      target: artifact.target,
      platform: artifact.platform,
      arch: artifact.arch,
      format: artifact.format ?? 'zip',
      url: resolveArtifactUrl(baseUrl, artifact.file),
      sha256: artifact.sha256,
      size: artifact.bytes,
    })),
  }
  const updatePath = join(args.out, 'update-manifest.json')
  const updateText = `${JSON.stringify(updateManifest, null, 2)}\n`
  writeFileSync(updatePath, updateText)
  writeFileSync(
    join(args.out, 'update-manifest.json.sha256'),
    `${sha256Hex(updateText)}  update-manifest.json\n`,
  )
  console.log(`[elecanvs-desktop] wrote ${updatePath}`)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main()
}
