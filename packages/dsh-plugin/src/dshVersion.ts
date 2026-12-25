/**
 * DSH 版本探测与兼容性提示（P4-3）。
 *
 * 插件在 apply() 时读取宿主 DSH 的版本，不在已验证范围时输出明确 warning，
 * 但不阻断加载（插件工具契约仍以 DSH 0.3.0-rc.5 实测为准）。
 *
 * 探测顺序：环境变量 DSH_VERSION → process.argv[1] 所在包目录 → cwd 向上查找
 * node_modules/@deepseek-ai/dsh → Electron app.asar 资源目录。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/** docs/DSH_INTEGRATION.md 兼容矩阵里逐版本验收过的 DSH 版本。 */
export const VERIFIED_DSH_VERSIONS = ['0.1.2-rc.1', '0.1.5-rc.2', '0.3.0-rc.5'] as const

const DSH_PACKAGE_NAMES = new Set(['@deepseek-ai/dsh', '@deepseek-ai/dsh-desktop-runtime'])

export interface DshVersionProbe {
  version: string
  source: string
}

export interface DshVersionProbeOptions {
  argv1?: string
  cwd?: string
  env?: Record<string, string | undefined>
  resourcesPath?: string
  readFile?: (path: string) => string | null
  exists?: (path: string) => boolean
}

export type DshVersionStatus = 'verified' | 'untested' | 'unsupported' | 'unknown'

export interface DshVersionCompatibility {
  status: DshVersionStatus
  version: string | null
  warning: string | null
}

function defaultReadFile(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

function defaultExists(path: string): boolean {
  try {
    return existsSync(path)
  } catch {
    return false
  }
}

function packageVersionOf(readFile: (path: string) => string | null, file: string): string | null {
  const raw = readFile(file)
  if (raw === null) return null
  try {
    const parsed = JSON.parse(raw) as { name?: unknown; version?: unknown }
    if (typeof parsed.version !== 'string' || parsed.version.trim() === '') return null
    if (typeof parsed.name === 'string' && DSH_PACKAGE_NAMES.has(parsed.name)) {
      return parsed.version.trim()
    }
    return null
  } catch {
    return null
  }
}

/**
 * 探测当前宿主 DSH 的版本。探测不到时返回 null（不产生 warning）。
 */
export function detectDshVersion(options: DshVersionProbeOptions = {}): DshVersionProbe | null {
  const readFile = options.readFile ?? defaultReadFile
  const exists = options.exists ?? defaultExists
  const env = options.env ?? process.env

  const envVersion = env.DSH_VERSION?.trim()
  if (envVersion) return { version: envVersion, source: 'env DSH_VERSION' }

  const checked = new Set<string>()
  const tryPackage = (file: string, source: string): DshVersionProbe | null => {
    if (checked.has(file)) return null
    checked.add(file)
    if (!exists(file)) return null
    const version = packageVersionOf(readFile, file)
    return version ? { version, source } : null
  }

  const walk = (start: string, label: string): DshVersionProbe | null => {
    let dir = resolve(start)
    for (let depth = 0; depth < 12; depth += 1) {
      const hit =
        tryPackage(join(dir, 'package.json'), `${label}: ${join(dir, 'package.json')}`) ??
        tryPackage(
          join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
          `${label}: ${join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')}`,
        )
      if (hit) return hit
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
    return null
  }

  if (options.argv1) {
    const hit = walk(dirname(resolve(options.argv1)), 'argv[1]')
    if (hit) return hit
  }
  if (options.cwd) {
    const hit = walk(options.cwd, 'cwd')
    if (hit) return hit
  }
  if (options.resourcesPath) {
    const base = resolve(options.resourcesPath)
    const hit =
      tryPackage(
        join(base, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
        'app.asar',
      ) ??
      tryPackage(join(base, 'app.asar', 'dsh', 'package.json'), 'app.asar') ??
      tryPackage(
        join(base, 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
        'resourcesPath',
      ) ??
      tryPackage(join(base, 'dsh', 'package.json'), 'resourcesPath')
    if (hit) return hit
  }
  return null
}

interface ParsedDshVersion {
  core: [number, number, number]
  pre: string[]
}

function parseDshVersion(version: string): ParsedDshVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
    version.trim(),
  )
  if (!match) return null
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] ? match[4].split('.') : [],
  }
}

/**
 * 比较两个 semver 版本（含 rc 预发布号）。无法解析时返回 null。
 * 返回 <0 / 0 / >0 表示 left 小于 / 等于 / 大于 right。
 */
export function compareDshVersions(left: string, right: string): number | null {
  const a = parseDshVersion(left)
  const b = parseDshVersion(right)
  if (!a || !b) return null
  for (let i = 0; i < 3; i += 1) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1
  }
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return 1
  if (b.pre.length === 0) return -1
  const length = Math.max(a.pre.length, b.pre.length)
  for (let i = 0; i < length; i += 1) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const xNumeric = /^\d+$/.test(x)
    const yNumeric = /^\d+$/.test(y)
    if (xNumeric && yNumeric) return Number(x) < Number(y) ? -1 : 1
    if (xNumeric) return -1
    if (yNumeric) return 1
    return x < y ? -1 : 1
  }
  return 0
}

/**
 * 评估 DSH 版本是否在已验证范围：完全命中矩阵 → verified；
 * 位于 [最小, 最大] 区间但未逐版本验证 → untested；区间外 → unsupported；
 * 版本为 null → unknown（不输出 warning）。
 */
export function evaluateDshVersion(version: string | null): DshVersionCompatibility {
  if (!version) return { status: 'unknown', version: null, warning: null }
  const trimmed = version.trim()
  if (trimmed === '') return { status: 'unknown', version: null, warning: null }
  if ((VERIFIED_DSH_VERSIONS as readonly string[]).includes(trimmed)) {
    return { status: 'verified', version: trimmed, warning: null }
  }
  const low = VERIFIED_DSH_VERSIONS[0]
  const high = VERIFIED_DSH_VERSIONS[VERIFIED_DSH_VERSIONS.length - 1]
  const toLow = compareDshVersions(trimmed, low)
  const toHigh = compareDshVersions(trimmed, high)
  if (toLow !== null && toHigh !== null && toLow >= 0 && toHigh <= 0) {
    return {
      status: 'untested',
      version: trimmed,
      warning: `[elecanvs] DSH 版本 ${trimmed} 位于已验证范围 ${low} ~ ${high} 内，但未逐版本验证；如遇工具契约问题请运行 pnpm run dsh:patch 与 --dump-config 复核。`,
    }
  }
  return {
    status: 'unsupported',
    version: trimmed,
    warning: `[elecanvs] 检测到未验证的 DSH 版本 ${trimmed}（已验证 ${VERIFIED_DSH_VERSIONS.join(' / ')}）。插件仍会加载，但工具契约可能变化：请先运行 --dump-config 与 pnpm --filter @elecanvs/dsh-plugin verify:client 复核，并参考 docs/DSH_INTEGRATION.md 兼容矩阵。`,
  }
}

/** 把探测结果格式化成一条 warning；已验证/探测不到时返回 null。 */
export function formatDshVersionWarning(probe: DshVersionProbe | null): string | null {
  if (!probe) return null
  const result = evaluateDshVersion(probe.version)
  if (!result.warning) return null
  return `${result.warning}（探测来源：${probe.source}）`
}
