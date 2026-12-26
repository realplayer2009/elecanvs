/** Version 1 of the elecanvs plugin manifest. Manifests are untrusted JSON. */
export const PLUGIN_FORMAT = 'elecanvs-plugin' as const
export const PLUGIN_FORMAT_VERSION = 1 as const
export const PLUGIN_SDK_VERSION = '1.0.0' as const

export interface PluginManifest {
  format: typeof PLUGIN_FORMAT
  formatVersion: typeof PLUGIN_FORMAT_VERSION
  id: string
  name: string
  version: string
  description?: string
  author?: string
  license?: string
  /** Relative ESM entry, resolved by the host. Never fetched by this SDK. */
  entry: string
  /** SDK SemVer range supported by this plugin (default ^1.0.0). */
  sdk: string
  /** Optional elecanvs host SemVer range (default *). */
  elecanvs?: string
  /** Optional peer plugin ids required before activation. */
  requires?: string[]
}

export interface PluginManifestIssue {
  path: string
  code: string
  message: string
}

export interface PluginManifestValidation {
  valid: boolean
  issues: PluginManifestIssue[]
  manifest?: PluginManifest
}

const ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** SemVer precedence comparison. Build metadata does not affect precedence. */
function comparePrerelease(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  const pa = a.split('.')
  const pb = b.split('.')
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1
    if (pb[i] === undefined) return 1
    if (pa[i] === pb[i]) continue
    const na = /^\d+$/.test(pa[i]!)
    const nb = /^\d+$/.test(pb[i]!)
    if (na && nb) return Number(pa[i]) < Number(pb[i]) ? -1 : 1
    if (na !== nb) return na ? -1 : 1
    return pa[i]! < pb[i]! ? -1 : 1
  }
  return 0
}

/** SemVer precedence comparison. Build metadata does not affect precedence. */
export function compareSemver(a: string, b: string): number {
  if (!SEMVER_PATTERN.test(a) || !SEMVER_PATTERN.test(b))
    throw new Error(`Invalid semantic version: ${!SEMVER_PATTERN.test(a) ? a : b}`)
  const coreA = a.replace(/^(\d+\.\d+\.\d+).*$/, '$1')
  const coreB = b.replace(/^(\d+\.\d+\.\d+).*$/, '$1')
  let core = 0
  for (let i = 0; i < 3; i++) {
    core = Number(coreA.split('.')[i]) - Number(coreB.split('.')[i])
    if (core !== 0) break
  }
  if (core !== 0) return Math.sign(core)
  return comparePrerelease(
    /^\d+\.\d+\.\d+-(.+?)(?:\+.*)?$/.exec(a)?.[1],
    /^\d+\.\d+\.\d+-(.+?)(?:\+.*)?$/.exec(b)?.[1],
  )
}

function parseComparator(token: string): { op: string; version: string } {
  const match = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(token.trim())
  if (!match) throw new Error(`Invalid version comparator "${token}"`)
  return { op: match[1] ?? '=', version: match[2]! }
}

/**
 * Supports `*`, exact versions, comparators, hyphen ranges, `^` and `~`.
 * Whitespace-separated comparators are ANDed; `||` alternatives are ORed.
 */
export function satisfiesVersion(version: string, range: string): boolean {
  if (!SEMVER_PATTERN.test(version)) return false
  const alternatives = range.split('||')
  return alternatives.some((alternative) => {
    const expression = alternative.trim()
    if (!expression || expression === '*') return true
    const hyphen = /^([^\s]+)\s+-\s+([^\s]+)$/.exec(expression)
    if (hyphen) {
      const lower = hyphen[1]!
      const upper = hyphen[2]!
      const upperMatches = /^\d+(?:\.\d+)?$/.test(upper)
        ? version.startsWith(`${upper}.`)
        : comparatorMatches(version, '<=', upper)
      return comparatorMatches(version, '>=', lower) && upperMatches
    }
    return expression
      .split(/\s+/)
      .filter(Boolean)
      .every((token) => {
        const { op, version: target } = parseComparator(token)
        return comparatorMatches(version, op, target)
      })
  })
}

function comparatorMatches(version: string, op: string, target: string): boolean {
  const partial = /^\d+(?:\.\d+)?$/.test(target)
  if (op === '^' || op === '~') {
    const parts = target.split('.').map(Number)
    if (parts.some((part) => !Number.isInteger(part) || part < 0)) return false
    const low =
      parts.length === 1
        ? `${parts[0]}.0.0`
        : parts.length === 2
          ? `${parts[0]}.${parts[1]}.0`
          : target
    if (!SEMVER_PATTERN.test(low)) return false
    const high =
      op === '~'
        ? parts.length === 1
          ? `${parts[0]! + 1}.0.0`
          : `${parts[0]}.${parts[1]! + 1}.0`
        : parts[0]! > 0
          ? `${parts[0]! + 1}.0.0`
          : `0.${parts[1]! + 1}.0`
    return compareSemver(version, low) >= 0 && compareSemver(version, high) < 0
  }
  if (partial) {
    const prefix = `${target}.`
    if (op === '=' && !version.startsWith(prefix)) return false
    return comparatorMatches(version, op, `${target}.0`)
  }
  if (!SEMVER_PATTERN.test(target)) return false
  const cmp = compareSemver(version, target)
  switch (op) {
    case '=':
      return compareSemver(version, target) === 0
    case '>':
      return cmp > 0
    case '>=':
      return cmp >= 0
    case '<':
      return cmp < 0
    case '<=':
      return cmp <= 0
    default:
      return false
  }
}

/** Validate a manifest without executing or importing plugin code. */
export function validatePluginManifest(input: unknown): PluginManifestValidation {
  const issues: PluginManifestIssue[] = []
  const push = (path: string, code: string, message: string) => issues.push({ path, code, message })
  if (!isRecord(input)) {
    return {
      valid: false,
      issues: [{ path: '', code: 'INVALID_MANIFEST', message: 'Manifest must be a JSON object' }],
    }
  }
  if (input.format !== PLUGIN_FORMAT)
    push('format', 'INVALID_FORMAT', `format must be "${PLUGIN_FORMAT}"`)
  if (input.formatVersion !== PLUGIN_FORMAT_VERSION)
    push(
      'formatVersion',
      'UNSUPPORTED_FORMAT_VERSION',
      `Only formatVersion ${PLUGIN_FORMAT_VERSION} is supported`,
    )
  if (typeof input.id !== 'string' || !ID_PATTERN.test(input.id))
    push('id', 'INVALID_ID', 'id must be a lowercase kebab-case identifier (for example demo-pack)')
  if (typeof input.name !== 'string' || !input.name.trim())
    push('name', 'INVALID_NAME', 'name must be a non-empty string')
  if (typeof input.version !== 'string' || !SEMVER_PATTERN.test(input.version))
    push('version', 'INVALID_VERSION', 'version must be a semantic version such as 1.0.0')
  if (input.entry !== undefined) {
    if (
      typeof input.entry !== 'string' ||
      !/^\.{1,2}\//.test(input.entry) ||
      input.entry.startsWith('../') ||
      /\\|:\/\//.test(input.entry) ||
      input.entry.split('/').includes('..')
    )
      push(
        'entry',
        'INVALID_ENTRY',
        'entry must be a relative path beginning ./ and must not escape the plugin directory',
      )
  }
  const sdk = input.sdk ?? '^1.0.0'
  if (typeof sdk !== 'string' || !sdk.trim())
    push('sdk', 'INVALID_SDK_RANGE', 'sdk must be a non-empty SemVer range')
  else if (!satisfiesVersion(PLUGIN_SDK_VERSION, sdk))
    push(
      'sdk',
      'UNSUPPORTED_SDK',
      `Plugin requires SDK ${sdk}; current SDK is ${PLUGIN_SDK_VERSION}`,
    )
  if (
    input.elecanvs !== undefined &&
    (typeof input.elecanvs !== 'string' || !input.elecanvs.trim())
  )
    push('elecanvs', 'INVALID_HOST_RANGE', 'elecanvs must be a non-empty SemVer range')
  if (
    input.requires !== undefined &&
    (!Array.isArray(input.requires) ||
      input.requires.some((id) => typeof id !== 'string' || !ID_PATTERN.test(id)))
  )
    push(
      'requires',
      'INVALID_REQUIRES',
      'requires must be an array of lowercase kebab-case plugin ids',
    )
  if (issues.length > 0) return { valid: false, issues }
  return {
    valid: true,
    issues: [],
    manifest: {
      format: PLUGIN_FORMAT,
      formatVersion: PLUGIN_FORMAT_VERSION,
      id: input.id as string,
      name: (input.name as string).trim(),
      version: input.version as string,
      ...(typeof input.description === 'string' ? { description: input.description } : {}),
      ...(typeof input.author === 'string' ? { author: input.author } : {}),
      ...(typeof input.license === 'string' ? { license: input.license } : {}),
      entry: (input.entry as string | undefined) ?? './index.js',
      sdk: sdk as string,
      ...(typeof input.elecanvs === 'string' ? { elecanvs: input.elecanvs } : {}),
      ...(Array.isArray(input.requires) ? { requires: [...input.requires] as string[] } : {}),
    },
  }
}

/** Return a stable, human-readable one-line error with code, path and fix hint. */
export function formatPluginError(issue: PluginManifestIssue): string {
  return `[${issue.code}] ${issue.message} | path=${issue.path || '<root>'} | fix=correct the manifest field`
}
