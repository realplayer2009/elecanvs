import { sha256Hex } from './sha256.js'
import { validateDocumentSchema } from './schema.js'
import { validateDocumentIntegrity } from './validate.js'
import type { ElecanvsDocument } from './types.js'

export const PROJECT_FORMAT = 'elecanvs-project'
export const PROJECT_FORMAT_VERSION = 1
export const PROJECT_EXTENSION = '.elecanvs'
export const PROJECT_LIMITS = {
  maxBytes: 20 * 1024 * 1024,
  maxResources: 64,
  maxResourceBytes: 5 * 1024 * 1024,
} as const

export interface ProjectResourceInput {
  path: string
  mediaType: string
  content: string
}

export interface ProjectResource extends ProjectResourceInput {
  size: number
  sha256: string
}

export interface ProjectManifest {
  id: string
  name: string
  appVersion: string
  schemaVersion: string
  createdAt: string
  updatedAt: string
  documentHash: string
  resources: Array<{ path: string; mediaType: string; size: number; sha256: string }>
}

export interface ElecanvsProjectPackage {
  format: 'elecanvs-project'
  formatVersion: 1
  manifest: ProjectManifest
  document: ElecanvsDocument
  resources: ProjectResource[]
}

export type ProjectIssueCode =
  | 'PROJECT_TOO_LARGE'
  | 'PROJECT_JSON_INVALID'
  | 'PROJECT_FORMAT_INVALID'
  | 'PROJECT_VERSION_UNSUPPORTED'
  | 'PROJECT_MANIFEST_INVALID'
  | 'PROJECT_DOCUMENT_INVALID'
  | 'PROJECT_RESOURCE_UNSAFE_PATH'
  | 'PROJECT_RESOURCE_TOO_LARGE'
  | 'PROJECT_RESOURCE_TOO_MANY'
  | 'PROJECT_RESOURCE_DUPLICATE'
  | 'PROJECT_RESOURCE_INVALID'
  | 'PROJECT_HASH_MISMATCH'

export interface ProjectIssue {
  code: ProjectIssueCode
  message: string
  path?: string
  expected?: string
  actual?: string
  suggestion?: string
}

export type ProjectParseResult =
  | { ok: true; project: ElecanvsProjectPackage; warnings: string[] }
  | { ok: false; issues: ProjectIssue[] }

const CUSTOM_SYMBOLS_PATH = 'symbols/custom-symbols.json'
const SHA256_PATTERN = /^[0-9a-f]{64}$/
const encoder = new TextEncoder()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function byteLength(text: string): number {
  return encoder.encode(text).byteLength
}

function createId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`
}

/** Resource paths are portable, relative POSIX paths; they are never resolved on a filesystem. */
export function isSafeProjectResourcePath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    /^[A-Za-z0-9._/-]+$/.test(path) &&
    !path.startsWith('/') &&
    !path.includes('\\') &&
    !path.includes('//') &&
    !path.endsWith('/') &&
    path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
  )
}

/**
 * JSON with recursively sorted object keys and no insignificant whitespace.
 * Non-finite numbers follow JSON semantics and become null; undefined object
 * properties are omitted and undefined array entries become null.
 */
export function canonicalJson(value: unknown): string {
  const ancestors = new Set<object>()

  function normalize(current: unknown): unknown {
    if (current === null || typeof current === 'string' || typeof current === 'boolean') {
      return current
    }
    if (typeof current === 'number') return Number.isFinite(current) ? current : null
    if (typeof current === 'bigint') throw new TypeError('BigInt cannot be serialized as JSON')
    if (typeof current !== 'object') return undefined
    if (ancestors.has(current)) throw new TypeError('Cannot canonicalize circular JSON')
    ancestors.add(current)
    try {
      if (Array.isArray(current)) return current.map((entry) => normalize(entry) ?? null)
      const result: Record<string, unknown> = {}
      for (const key of Object.keys(current).sort()) {
        const normalized = normalize((current as Record<string, unknown>)[key])
        if (normalized !== undefined) result[key] = normalized
      }
      return result
    } finally {
      ancestors.delete(current)
    }
  }

  const normalized = normalize(value)
  if (normalized === undefined) throw new TypeError('Value cannot be serialized as JSON')
  return JSON.stringify(normalized)
}

export function createProjectPackage(input: {
  document: ElecanvsDocument
  name?: string
  appVersion: string
  id?: string
  createdAt?: string
  updatedAt?: string
  customSymbols?: unknown[]
}): ElecanvsProjectPackage {
  const validation = validateDocumentSchema(input.document)
  if (!validation.valid) {
    const first = validation.issues[0]
    throw new Error(`非法 ElecanvsDocument: ${first?.path ?? '$'} ${first?.message ?? '校验失败'}`)
  }
  const integrity = validateDocumentIntegrity(input.document)
  if (!integrity.valid) {
    const first = integrity.issues[0]
    throw new Error(
      `非法 ElecanvsDocument（完整性）: ${first?.path ?? '$'} ${first?.message ?? '校验失败'}`,
    )
  }

  const resourceInputs: ProjectResourceInput[] = []
  if (input.customSymbols !== undefined) {
    resourceInputs.push({
      path: CUSTOM_SYMBOLS_PATH,
      mediaType: 'application/json',
      content: JSON.stringify(input.customSymbols, null, 2),
    })
  }
  const resources = resourceInputs.map((resource) => ({
    ...resource,
    size: byteLength(resource.content),
    sha256: sha256Hex(resource.content),
  }))
  const now = new Date().toISOString()

  return {
    format: PROJECT_FORMAT,
    formatVersion: PROJECT_FORMAT_VERSION,
    manifest: {
      id: input.id ?? createId(),
      name: input.name ?? input.document.title,
      appVersion: input.appVersion,
      schemaVersion: input.document.schemaVersion,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
      documentHash: sha256Hex(canonicalJson(input.document)),
      resources: resources.map(({ path, mediaType, size, sha256 }) => ({
        path,
        mediaType,
        size,
        sha256,
      })),
    },
    document: input.document,
    resources,
  }
}

export function serializeProjectPackage(pkg: ElecanvsProjectPackage): string {
  return JSON.stringify(pkg, null, 2)
}

function limitValue(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : fallback
}

function validateManifest(value: unknown, issues: ProjectIssue[]): value is ProjectManifest {
  if (!isRecord(value)) {
    issues.push({
      code: 'PROJECT_MANIFEST_INVALID',
      message: 'manifest 必须是对象',
      path: 'manifest',
    })
    return false
  }

  const stringFields = [
    'id',
    'name',
    'appVersion',
    'schemaVersion',
    'createdAt',
    'updatedAt',
    'documentHash',
  ] as const
  let valid = true
  for (const field of stringFields) {
    if (!isNonEmptyString(value[field])) {
      valid = false
      issues.push({
        code: 'PROJECT_MANIFEST_INVALID',
        message: `manifest.${field} 必须是非空字符串`,
        path: `manifest.${field}`,
      })
    }
  }
  if (isNonEmptyString(value.documentHash) && !SHA256_PATTERN.test(value.documentHash)) {
    valid = false
    issues.push({
      code: 'PROJECT_MANIFEST_INVALID',
      message: 'manifest.documentHash 必须是 64 位小写 SHA-256 hex',
      path: 'manifest.documentHash',
    })
  }
  if (!Array.isArray(value.resources)) {
    valid = false
    issues.push({
      code: 'PROJECT_MANIFEST_INVALID',
      message: 'manifest.resources 必须是数组',
      path: 'manifest.resources',
    })
    return valid
  }

  const paths = new Set<string>()
  for (let index = 0; index < value.resources.length; index += 1) {
    const entry: unknown = value.resources[index]
    const entryPath = `manifest.resources[${index}]`
    if (!isRecord(entry)) {
      valid = false
      issues.push({
        code: 'PROJECT_MANIFEST_INVALID',
        message: '资源清单项必须是对象',
        path: entryPath,
      })
      continue
    }
    if (
      !isNonEmptyString(entry.path) ||
      !isNonEmptyString(entry.mediaType) ||
      !isNonNegativeInteger(entry.size) ||
      !isNonEmptyString(entry.sha256) ||
      !SHA256_PATTERN.test(entry.sha256)
    ) {
      valid = false
      issues.push({
        code: 'PROJECT_MANIFEST_INVALID',
        message: '资源清单项必须包含有效的 path、mediaType、size 和 sha256',
        path: entryPath,
      })
    }
    if (typeof entry.path === 'string') {
      if (paths.has(entry.path)) {
        valid = false
        issues.push({
          code: 'PROJECT_MANIFEST_INVALID',
          message: `资源清单路径重复: ${entry.path}`,
          path: `${entryPath}.path`,
        })
      }
      paths.add(entry.path)
    }
  }
  return valid
}

/** Parse and validate a UTF-8 project package. This function never throws. */
export function parseProjectPackage(
  text: string,
  options?: { maxBytes?: number; maxResources?: number; maxResourceBytes?: number },
): ProjectParseResult {
  try {
    const maxBytes = limitValue(options?.maxBytes, PROJECT_LIMITS.maxBytes)
    const maxResources = limitValue(options?.maxResources, PROJECT_LIMITS.maxResources)
    const maxResourceBytes = limitValue(options?.maxResourceBytes, PROJECT_LIMITS.maxResourceBytes)
    const issues: ProjectIssue[] = []
    const actualBytes = typeof text === 'string' ? byteLength(text) : Number.POSITIVE_INFINITY

    if (actualBytes > maxBytes) {
      issues.push({
        code: 'PROJECT_TOO_LARGE',
        message: `项目包超过 ${maxBytes} 字节上限`,
        expected: String(maxBytes),
        actual: String(actualBytes),
        suggestion: '减小图纸或移除资源后重试',
      })
      return { ok: false, issues }
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      return {
        ok: false,
        issues: [
          {
            code: 'PROJECT_JSON_INVALID',
            message: `项目包不是合法 JSON: ${error instanceof Error ? error.message : String(error)}`,
            suggestion: '检查 JSON 语法与 UTF-8 编码',
          },
        ],
      }
    }

    if (!isRecord(parsed)) {
      return {
        ok: false,
        issues: [{ code: 'PROJECT_FORMAT_INVALID', message: '项目包根节点必须是对象', path: '$' }],
      }
    }
    if (parsed.format !== PROJECT_FORMAT) {
      issues.push({
        code: 'PROJECT_FORMAT_INVALID',
        message: `format 必须为 ${PROJECT_FORMAT}`,
        path: 'format',
        expected: PROJECT_FORMAT,
        actual: String(parsed.format),
      })
    }
    if (parsed.formatVersion !== PROJECT_FORMAT_VERSION) {
      issues.push({
        code: 'PROJECT_VERSION_UNSUPPORTED',
        message: `不支持 formatVersion: ${String(parsed.formatVersion)}`,
        path: 'formatVersion',
        expected: String(PROJECT_FORMAT_VERSION),
        actual: String(parsed.formatVersion),
        suggestion: '使用支持该版本的项目包读取工具',
      })
    }

    const manifestValue = parsed.manifest
    const manifestValid = validateManifest(manifestValue, issues)
    const documentValidation = validateDocumentSchema(parsed.document)
    if (!documentValidation.valid) {
      const first = documentValidation.issues[0]
      issues.push({
        code: 'PROJECT_DOCUMENT_INVALID',
        message: `ElecanvsDocument 校验失败: ${first?.message ?? '未知错误'}`,
        path: first?.path ? `document.${first.path}` : 'document',
        suggestion: '修复文档或先进行 IR 版本迁移',
      })
    } else {
      const integrityValidation = validateDocumentIntegrity(parsed.document)
      if (!integrityValidation.valid) {
        const first = integrityValidation.issues[0]
        issues.push({
          code: 'PROJECT_DOCUMENT_INVALID',
          message: `ElecanvsDocument 完整性校验失败: ${first?.message ?? '未知错误'}`,
          path: first?.path ? `document.${first.path}` : 'document',
          suggestion: '修复文档引用后重新生成项目包',
        })
      } else if (manifestValid) {
        const expectedHash = sha256Hex(canonicalJson(parsed.document))
        if (manifestValue.documentHash !== expectedHash) {
          issues.push({
            code: 'PROJECT_HASH_MISMATCH',
            message: 'documentHash 与文档内容不匹配',
            path: 'manifest.documentHash',
            expected: expectedHash,
            actual: manifestValue.documentHash,
            suggestion: '重新生成项目包，不要手工修改哈希字段',
          })
        }
      }
    }

    const manifestEntries = new Map<
      string,
      { path: string; mediaType: string; size: number; sha256: string }
    >()
    if (manifestValid) {
      for (const entry of manifestValue.resources) manifestEntries.set(entry.path, entry)
    }

    if (Array.isArray(parsed.resources)) {
      if (parsed.resources.length > maxResources) {
        issues.push({
          code: 'PROJECT_RESOURCE_TOO_MANY',
          message: `资源数量超过 ${maxResources} 个上限`,
          path: 'resources',
          expected: String(maxResources),
          actual: String(parsed.resources.length),
        })
      }
      const paths = new Set<string>()
      const matchedManifestPaths = new Set<string>()
      for (let index = 0; index < parsed.resources.length; index += 1) {
        const resource: unknown = parsed.resources[index]
        const resourcePath = `resources[${index}]`
        if (!isRecord(resource)) {
          issues.push({
            code: 'PROJECT_RESOURCE_INVALID',
            message: '资源必须是对象',
            path: resourcePath,
          })
          continue
        }
        if (
          typeof resource.path !== 'string' ||
          typeof resource.mediaType !== 'string' ||
          !isNonEmptyString(resource.mediaType) ||
          typeof resource.content !== 'string'
        ) {
          issues.push({
            code: 'PROJECT_RESOURCE_INVALID',
            message: '资源必须包含有效的 path、mediaType 和字符串 content',
            path: resourcePath,
          })
        }
        if (typeof resource.path === 'string') {
          if (!isSafeProjectResourcePath(resource.path)) {
            issues.push({
              code: 'PROJECT_RESOURCE_UNSAFE_PATH',
              message: `不安全的资源路径: ${resource.path}`,
              path: `${resourcePath}.path`,
              suggestion: '使用不含空路径段、点路径段或反斜杠的相对路径',
            })
          }
          if (paths.has(resource.path)) {
            issues.push({
              code: 'PROJECT_RESOURCE_DUPLICATE',
              message: `资源路径重复: ${resource.path}`,
              path: `${resourcePath}.path`,
            })
          }
          paths.add(resource.path)
        }
        if (typeof resource.content !== 'string') continue

        const actualSize = byteLength(resource.content)
        if (actualSize > maxResourceBytes) {
          issues.push({
            code: 'PROJECT_RESOURCE_TOO_LARGE',
            message: `资源超过 ${maxResourceBytes} 字节上限`,
            path: resourcePath,
            expected: String(maxResourceBytes),
            actual: String(actualSize),
          })
        }
        if (!isNonNegativeInteger(resource.size)) {
          issues.push({
            code: 'PROJECT_RESOURCE_INVALID',
            message: '资源 size 必须是非负安全整数',
            path: `${resourcePath}.size`,
          })
        } else if (resource.size !== actualSize) {
          issues.push({
            code: 'PROJECT_HASH_MISMATCH',
            message: '资源 size 与 UTF-8 内容大小不匹配',
            path: `${resourcePath}.size`,
            expected: String(actualSize),
            actual: String(resource.size),
          })
        }
        if (typeof resource.sha256 !== 'string' || !SHA256_PATTERN.test(resource.sha256)) {
          issues.push({
            code: 'PROJECT_RESOURCE_INVALID',
            message: '资源 sha256 必须是 64 位小写 hex',
            path: `${resourcePath}.sha256`,
          })
        } else {
          const actualHash = sha256Hex(resource.content)
          if (resource.sha256 !== actualHash) {
            issues.push({
              code: 'PROJECT_HASH_MISMATCH',
              message: '资源 sha256 与内容不匹配',
              path: `${resourcePath}.sha256`,
              expected: actualHash,
              actual: resource.sha256,
            })
          }
        }

        if (typeof resource.path === 'string' && manifestValid) {
          const manifestEntry = manifestEntries.get(resource.path)
          if (!manifestEntry) {
            issues.push({
              code: 'PROJECT_RESOURCE_INVALID',
              message: '资源在 manifest.resources 中不存在',
              path: resourcePath,
            })
          } else {
            matchedManifestPaths.add(resource.path)
            if (
              manifestEntry.mediaType !== resource.mediaType ||
              manifestEntry.size !== resource.size ||
              manifestEntry.sha256 !== resource.sha256
            ) {
              issues.push({
                code: 'PROJECT_RESOURCE_INVALID',
                message: '资源与 manifest.resources 清单不一致',
                path: resourcePath,
                suggestion: '确保 path、mediaType、size 和 sha256 完全一致',
              })
            }
          }
        }
      }
      if (manifestValid) {
        for (const path of manifestEntries.keys()) {
          if (!matchedManifestPaths.has(path)) {
            issues.push({
              code: 'PROJECT_RESOURCE_INVALID',
              message: `清单资源在 resources 中不存在: ${path}`,
              path: 'manifest.resources',
            })
          }
        }
      }
    } else {
      issues.push({
        code: 'PROJECT_RESOURCE_INVALID',
        message: 'resources 必须是数组',
        path: 'resources',
      })
    }

    if (issues.length > 0) return { ok: false, issues }
    return {
      ok: true,
      project: parsed as unknown as ElecanvsProjectPackage,
      warnings: [],
    }
  } catch (error) {
    return {
      ok: false,
      issues: [
        {
          code: 'PROJECT_FORMAT_INVALID',
          message: `项目包解析失败: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    }
  }
}

export function getProjectResourceText(
  project: ElecanvsProjectPackage,
  path: string,
): string | null {
  return project.resources.find((resource) => resource.path === path)?.content ?? null
}

export function getProjectCustomSymbols(project: ElecanvsProjectPackage): unknown[] | null {
  const content = getProjectResourceText(project, CUSTOM_SYMBOLS_PATH)
  if (content === null) return null
  try {
    const parsed: unknown = JSON.parse(content)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}
