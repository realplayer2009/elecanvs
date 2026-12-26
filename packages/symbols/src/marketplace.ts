/**
 * Pure, offline symbol/template marketplace validation and installation.
 * No network, filesystem or process access: callers supply already-fetched bytes.
 */
import { sha256Hex, validateDocument, type ElecanvsDocument } from '@elecanvs/ir'
import type { SymbolDefinition } from './builtinSymbols.js'
import { normalizeCustomSymbol } from './customSymbols.js'
import { buildSymbolPack, type ElecanvsSymbolPack, type SymbolImportResult } from './bulkImport.js'

export const MARKETPLACE_INDEX_FORMAT = 'elecanvs-marketplace-index'
export const MARKETPLACE_PACKAGE_FORMAT = 'elecanvs-marketplace-package'
export const MARKETPLACE_FORMAT_VERSION = 1

export type MarketplaceItemKind = 'symbol' | 'template'

export interface MarketplaceEntry {
  kind: MarketplaceItemKind
  id: string
  name?: string
}

export interface MarketplacePackageRef {
  id: string
  version: string
  name: string
  description?: string
  author?: string
  license: string
  source: { kind: 'inline' | 'local' | 'git'; uri?: string }
  /** SHA-256 of the canonical package JSON (see canonicalMarketplaceJson). */
  sha256: string
  entries: MarketplaceEntry[]
}

export interface MarketplaceIndex {
  format: typeof MARKETPLACE_INDEX_FORMAT
  formatVersion: typeof MARKETPLACE_FORMAT_VERSION
  name?: string
  packages: MarketplacePackageRef[]
}

export interface MarketplacePackage {
  format: typeof MARKETPLACE_PACKAGE_FORMAT
  formatVersion: typeof MARKETPLACE_FORMAT_VERSION
  id: string
  version: string
  symbols?: unknown[]
  templates?: { key: string; title: string; document: unknown }[]
}

export interface MarketplaceIssue {
  path: string
  code: string
  message: string
}

export interface MarketplaceValidation<T> {
  valid: boolean
  issues: MarketplaceIssue[]
  value?: T
}

export interface InstalledMarketplaceTemplate {
  key: string
  title: string
  document: ElecanvsDocument
}

export interface MarketplaceInstallSuccess {
  valid: true
  packageId: string
  version: string
  sha256: string
  /** Persist this array as local custom symbols. */
  customSymbols: SymbolDefinition[]
  symbolPack?: ElecanvsSymbolPack
  templates: InstalledMarketplaceTemplate[]
}

export interface MarketplaceInstallFailure {
  valid: false
  issues: MarketplaceIssue[]
}

export type MarketplaceInstallResult = MarketplaceInstallSuccess | MarketplaceInstallFailure

const ID_PATTERN = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const SHA_PATTERN = /^[0-9a-f]{64}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function issue(issues: MarketplaceIssue[], path: string, code: string, message: string): void {
  issues.push({ path, code, message })
}

/** Deterministic JSON: object keys sorted recursively; arrays keep their order. */
export function canonicalMarketplaceJson(input: unknown): string {
  if (input === null || typeof input !== 'object') return JSON.stringify(input)
  if (Array.isArray(input)) return `[${input.map(canonicalMarketplaceJson).join(',')}]`
  const record = input as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalMarketplaceJson(record[key])}`)
    .join(',')}}`
}

/** Hash the exact canonical UTF-8 package JSON, not the index or transport bytes. */
export function hashMarketplacePackage(input: unknown): string {
  return sha256Hex(canonicalMarketplaceJson(input))
}

function validateSource(input: unknown, path: string, issues: MarketplaceIssue[]): void {
  if (!isRecord(input)) {
    issue(issues, path, 'INVALID_SOURCE', 'source must be an object with kind inline, local or git')
    return
  }
  if (!['inline', 'local', 'git'].includes(String(input.kind)))
    issue(issues, `${path}.kind`, 'INVALID_SOURCE', 'source.kind must be inline, local or git')
  if (input.kind !== 'inline' && (typeof input.uri !== 'string' || !input.uri.trim()))
    issue(
      issues,
      `${path}.uri`,
      'MISSING_SOURCE_URI',
      'local and git sources require a non-empty uri',
    )
}

function validateEntries(input: unknown, path: string, issues: MarketplaceIssue[]): void {
  if (!Array.isArray(input)) {
    issue(issues, path, 'INVALID_ENTRIES', 'entries must be an array')
    return
  }
  const seen = new Set<string>()
  for (let i = 0; i < input.length; i++) {
    const entry = input[i]
    if (!isRecord(entry)) {
      issue(issues, `${path}.${i}`, 'INVALID_ENTRY', 'Each entry must be an object')
      continue
    }
    if (entry.kind !== 'symbol' && entry.kind !== 'template')
      issue(issues, `${path}.${i}.kind`, 'INVALID_ENTRY_KIND', 'kind must be symbol or template')
    if (typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id))
      issue(
        issues,
        `${path}.${i}.id`,
        'INVALID_ENTRY_ID',
        'id must be a lowercase identifier (letters, digits, -, _, .)',
      )
    if (entry.kind === 'symbol' || entry.kind === 'template') {
      const key = `${entry.kind}:${String(entry.id)}`
      if (seen.has(key)) issue(issues, `${path}.${i}`, 'DUPLICATE_ENTRY', `Duplicate ${key}`)
      seen.add(key)
    }
  }
}

function validateRef(input: unknown, path: string, issues: MarketplaceIssue[]): void {
  if (!isRecord(input)) {
    issue(issues, path, 'INVALID_PACKAGE', 'Package reference must be an object')
    return
  }
  if (typeof input.id !== 'string' || !ID_PATTERN.test(input.id))
    issue(issues, `${path}.id`, 'INVALID_PACKAGE_ID', 'id must be a lowercase package identifier')
  if (typeof input.version !== 'string' || !SEMVER_PATTERN.test(input.version))
    issue(
      issues,
      `${path}.version`,
      'INVALID_PACKAGE_VERSION',
      'version must be semantic (for example 1.0.0)',
    )
  if (typeof input.name !== 'string' || !input.name.trim())
    issue(issues, `${path}.name`, 'INVALID_PACKAGE_NAME', 'name must be a non-empty string')
  if (typeof input.license !== 'string' || !input.license.trim())
    issue(
      issues,
      `${path}.license`,
      'MISSING_LICENSE',
      'license must be a non-empty SPDX identifier',
    )
  validateSource(input.source, `${path}.source`, issues)
  if (typeof input.sha256 !== 'string' || !SHA_PATTERN.test(input.sha256))
    issue(
      issues,
      `${path}.sha256`,
      'INVALID_SHA256',
      'sha256 must contain 64 lowercase hexadecimal characters',
    )
  validateEntries(input.entries, `${path}.entries`, issues)
  if (Array.isArray(input.entries) && input.entries.length === 0)
    issue(
      issues,
      `${path}.entries`,
      'EMPTY_PACKAGE',
      'A package must contain at least one symbol or template entry',
    )
}

/** Validate index structure, unique id/version pairs and required source metadata. */
export function validateMarketplaceIndex(input: unknown): MarketplaceValidation<MarketplaceIndex> {
  const issues: MarketplaceIssue[] = []
  if (!isRecord(input))
    return {
      valid: false,
      issues: [{ path: '', code: 'INVALID_INDEX', message: 'Index must be a JSON object' }],
    }
  if (input.format !== MARKETPLACE_INDEX_FORMAT)
    issue(issues, 'format', 'INVALID_FORMAT', `format must be ${MARKETPLACE_INDEX_FORMAT}`)
  if (input.formatVersion !== MARKETPLACE_FORMAT_VERSION)
    issue(
      issues,
      'formatVersion',
      'UNSUPPORTED_FORMAT_VERSION',
      `Only formatVersion ${MARKETPLACE_FORMAT_VERSION} is supported`,
    )
  if (!Array.isArray(input.packages))
    issue(issues, 'packages', 'INVALID_PACKAGES', 'packages must be an array')
  else {
    const seen = new Set<string>()
    input.packages.forEach((ref, i) => {
      validateRef(ref, `packages.${i}`, issues)
      if (isRecord(ref) && typeof ref.id === 'string' && typeof ref.version === 'string') {
        const key = `${ref.id}@${ref.version}`
        if (seen.has(key))
          issue(issues, `packages.${i}`, 'DUPLICATE_PACKAGE', `Duplicate package ${key}`)
        seen.add(key)
      }
    })
  }
  return issues.length > 0
    ? { valid: false, issues }
    : { valid: true, issues, value: input as unknown as MarketplaceIndex }
}

/**
 * Validate package identity, canonical SHA-256 and every symbol/template.
 * Reuses custom-symbol normalization and IR document validation.
 */
export function validateMarketplacePackage(
  ref: MarketplacePackageRef,
  input: unknown,
): MarketplaceValidation<MarketplacePackage> {
  const issues: MarketplaceIssue[] = []
  if (!isRecord(input))
    return {
      valid: false,
      issues: [{ path: '', code: 'INVALID_PACKAGE', message: 'Package must be a JSON object' }],
    }
  if (input.format !== MARKETPLACE_PACKAGE_FORMAT)
    issue(issues, 'format', 'INVALID_FORMAT', `format must be ${MARKETPLACE_PACKAGE_FORMAT}`)
  if (input.formatVersion !== MARKETPLACE_FORMAT_VERSION)
    issue(
      issues,
      'formatVersion',
      'UNSUPPORTED_FORMAT_VERSION',
      `Only formatVersion ${MARKETPLACE_FORMAT_VERSION} is supported`,
    )
  if (input.id !== ref.id)
    issue(issues, 'id', 'PACKAGE_ID_MISMATCH', `Package id must match index id "${ref.id}"`)
  if (input.version !== ref.version)
    issue(
      issues,
      'version',
      'PACKAGE_VERSION_MISMATCH',
      `Package version must match index version "${ref.version}"`,
    )
  const hash = hashMarketplacePackage(input)
  if (hash !== ref.sha256)
    issue(
      issues,
      'sha256',
      'SHA256_MISMATCH',
      `Expected ${ref.sha256}, got ${hash}; reject the package or update the trusted index`,
    )

  const symbolIds = new Set<string>()
  if (input.symbols !== undefined) {
    if (!Array.isArray(input.symbols))
      issue(issues, 'symbols', 'INVALID_SYMBOLS', 'symbols must be an array')
    else {
      if (input.symbols.length === 0)
        issue(issues, 'symbols', 'EMPTY_SYMBOLS', 'symbols must not be an empty array')
      input.symbols.forEach((symbol, i) => {
        const result = normalizeCustomSymbol(symbol)
        if (!result.valid || !result.symbol) {
          for (const entry of result.issues)
            issue(issues, `symbols.${i}.${entry.path}`, entry.code, entry.message)
          return
        }
        if (symbolIds.has(result.symbol.id))
          issue(
            issues,
            `symbols.${i}.id`,
            'DUPLICATE_SYMBOL',
            `Duplicate symbol id "${result.symbol.id}"`,
          )
        symbolIds.add(result.symbol.id)
      })
    }
  }
  const templateKeys = new Set<string>()
  if (input.templates !== undefined) {
    if (!Array.isArray(input.templates))
      issue(issues, 'templates', 'INVALID_TEMPLATES', 'templates must be an array')
    else {
      if (input.templates.length === 0)
        issue(issues, 'templates', 'EMPTY_TEMPLATES', 'templates must not be an empty array')
      input.templates.forEach((template, i) => {
        if (!isRecord(template)) {
          issue(issues, `templates.${i}`, 'INVALID_TEMPLATE', 'Template must be an object')
          return
        }
        if (typeof template.key !== 'string' || !ID_PATTERN.test(template.key))
          issue(
            issues,
            `templates.${i}.key`,
            'INVALID_TEMPLATE_KEY',
            'key must be a lowercase identifier',
          )
        else {
          if (templateKeys.has(template.key))
            issue(
              issues,
              `templates.${i}.key`,
              'DUPLICATE_TEMPLATE',
              `Duplicate template key "${template.key}"`,
            )
          templateKeys.add(template.key)
        }
        if (typeof template.title !== 'string' || !template.title.trim())
          issue(
            issues,
            `templates.${i}.title`,
            'INVALID_TEMPLATE_TITLE',
            'title must be a non-empty string',
          )
        const result = validateDocument(template.document)
        if (!result.valid)
          for (const entry of result.issues)
            issue(issues, `templates.${i}.document.${entry.path}`, 'IR_VALIDATION', entry.message)
      })
    }
  }
  if (input.symbols === undefined && input.templates === undefined)
    issue(issues, '', 'EMPTY_PACKAGE', 'Package must contain symbols or templates')

  const expected = new Set(ref.entries.map((entry) => `${entry.kind}:${entry.id}`))
  for (const id of symbolIds) {
    if (!expected.has(`symbol:${id}`))
      issue(issues, 'entries', 'UNLISTED_SYMBOL', `Symbol "${id}" is missing from index entries`)
  }
  for (const key of templateKeys) {
    if (!expected.has(`template:${key}`))
      issue(
        issues,
        'entries',
        'UNLISTED_TEMPLATE',
        `Template "${key}" is missing from index entries`,
      )
  }
  for (const entry of ref.entries) {
    if (!(entry.kind === 'symbol' ? symbolIds : templateKeys).has(entry.id))
      issue(
        issues,
        'entries',
        'MISSING_CONTENT',
        `Index entry ${entry.kind}:${entry.id} has no valid package content`,
      )
  }
  return issues.length > 0
    ? { valid: false, issues }
    : { valid: true, issues, value: input as unknown as MarketplacePackage }
}

/** Validate and produce a persistent snapshot; callers decide where to save it. */
export function installMarketplacePackage(
  ref: MarketplacePackageRef,
  input: unknown,
): MarketplaceInstallResult {
  const checked = validateMarketplacePackage(ref, input)
  if (!checked.valid || !checked.value) return { valid: false, issues: checked.issues }
  const value = checked.value
  const symbols: SymbolDefinition[] = []
  for (const raw of value.symbols ?? []) {
    const result = normalizeCustomSymbol(raw)
    if (result.symbol) symbols.push(result.symbol)
  }
  const imported: SymbolImportResult = {
    symbols,
    provenance: symbols.map((symbol) => ({
      symbolId: symbol.id,
      format: 'symblr-pack',
      file: `${value.id}.json`,
      packId: value.id,
      packVersion: value.version,
      publisher: ref.author,
      license: ref.license,
      ...(ref.source.uri ? { sourceUrl: ref.source.uri } : {}),
    })),
    rejected: [],
    warnings: [],
  }
  const templates: InstalledMarketplaceTemplate[] = (value.templates ?? []).map((template) => ({
    key: template.key,
    title: template.title,
    document: template.document as ElecanvsDocument,
  }))
  return {
    valid: true,
    packageId: value.id,
    version: value.version,
    sha256: ref.sha256,
    customSymbols: symbols,
    ...(symbols.length > 0
      ? {
          symbolPack: buildSymbolPack(imported, {
            generator: 'elecanvs-marketplace',
            license: ref.license,
          }),
        }
      : {}),
    templates,
  }
}
