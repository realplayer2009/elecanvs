import { ELECANVS_SCHEMA_VERSION, SUPPORTED_SCHEMA_VERSIONS } from '../schema.js'
import type { ElecanvsDocument } from '../types.js'
import { validateDocument } from '../validate.js'

export interface MigrationStep {
  from: string
  to: string
  description: string
  migrate: (doc: Record<string, unknown>) => Record<string, unknown>
}

const LEGACY_UNVERSIONED_SCHEMA_VERSION = '0.0.0'
const LEGACY_METADATA_SCHEMA_VERSION = '0.0.1'

export type MigrateDocumentResult =
  | { ok: true; document: ElecanvsDocument; migrated: boolean; steps: string[] }
  | { ok: false; code: 'UNSUPPORTED_SCHEMA_VERSION' | 'INVALID_DOCUMENT'; message: string }

/**
 * Ordered registry of forward schema migrations.
 * Add future steps here (e.g. `0.1.0 -> 0.2.0`) when bumping `ELECANVS_SCHEMA_VERSION`.
 */
export const MIGRATIONS: readonly MigrationStep[] = [
  {
    from: LEGACY_UNVERSIONED_SCHEMA_VERSION,
    to: LEGACY_METADATA_SCHEMA_VERSION,
    description: '为未标版本的旧文档补齐 schemaVersion，并为缺失的 metadata 提供空对象',
    migrate: (doc) => ({
      ...doc,
      schemaVersion: LEGACY_METADATA_SCHEMA_VERSION,
      metadata: doc.metadata === undefined ? {} : doc.metadata,
    }),
  },
  {
    from: LEGACY_METADATA_SCHEMA_VERSION,
    to: ELECANVS_SCHEMA_VERSION,
    description: '升级至 0.1.0，并补齐旧文档缺失的 metadata',
    migrate: (doc) => ({
      ...doc,
      schemaVersion: ELECANVS_SCHEMA_VERSION,
      metadata: doc.metadata === undefined ? {} : doc.metadata,
    }),
  },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSupportedVersion(version: string): boolean {
  return (SUPPORTED_SCHEMA_VERSIONS as readonly string[]).includes(version)
}

function findMigrationPlan(fromVersion: string, toVersion: string): MigrationStep[] | null {
  if (!isSupportedVersion(toVersion)) {
    return null
  }

  if (fromVersion === toVersion) {
    return []
  }

  // BFS over registered migration edges so multi-hop migrations work cleanly without cycles.
  const queue: Array<{ version: string; path: MigrationStep[] }> = [
    { version: fromVersion, path: [] },
  ]
  const visited = new Set<string>([fromVersion])

  while (queue.length > 0) {
    const current = queue.shift()!
    for (const step of MIGRATIONS) {
      if (step.from !== current.version || visited.has(step.to)) {
        continue
      }
      const nextPath = [...current.path, step]
      if (step.to === toVersion) {
        return nextPath
      }
      visited.add(step.to)
      queue.push({ version: step.to, path: nextPath })
    }
  }

  return null
}

export function canMigrate(
  fromVersion: string,
  toVersion: string = ELECANVS_SCHEMA_VERSION,
): boolean {
  if (typeof fromVersion !== 'string' || !fromVersion.trim()) {
    return false
  }
  if (typeof toVersion !== 'string' || !toVersion.trim()) {
    return false
  }
  return findMigrationPlan(fromVersion, toVersion) !== null
}

export function migrateDocument(
  input: unknown,
  targetVersion: string = ELECANVS_SCHEMA_VERSION,
): MigrateDocumentResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return {
      ok: false,
      code: 'INVALID_DOCUMENT',
      message: '文档必须是 JSON 对象',
    }
  }

  const raw = input as Record<string, unknown>
  const fromVersion =
    raw.schemaVersion === undefined ? LEGACY_UNVERSIONED_SCHEMA_VERSION : raw.schemaVersion

  if (typeof fromVersion !== 'string' || !fromVersion.trim()) {
    return {
      ok: false,
      code: 'INVALID_DOCUMENT',
      message: '文档缺少有效的 schemaVersion 字段',
    }
  }

  const plan = findMigrationPlan(fromVersion, targetVersion)
  if (plan === null) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `不支持从 schemaVersion "${fromVersion}" 迁移至 "${targetVersion}"`,
    }
  }

  if (plan.length === 0) {
    const checked = validateDocument(input)
    if (!checked.valid || !checked.document) {
      return {
        ok: false,
        code: 'INVALID_DOCUMENT',
        message: `文档校验失败: ${checked.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`,
      }
    }
    return {
      ok: true,
      document: structuredClone(checked.document),
      migrated: false,
      steps: [],
    }
  }

  let working: Record<string, unknown>
  try {
    working = structuredClone(raw)
  } catch {
    return {
      ok: false,
      code: 'INVALID_DOCUMENT',
      message: '文档包含无法克隆的非 JSON 值',
    }
  }

  const executedSteps: string[] = []
  for (const step of plan) {
    try {
      const next = step.migrate(working)
      if (!isRecord(next)) {
        return {
          ok: false,
          code: 'INVALID_DOCUMENT',
          message: `迁移步骤 ${step.from}->${step.to} 未返回 JSON 对象`,
        }
      }
      working = next
      executedSteps.push(`${step.from}->${step.to}`)
    } catch (error) {
      return {
        ok: false,
        code: 'INVALID_DOCUMENT',
        message: `迁移步骤 ${step.from}->${step.to} 执行失败: ${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  const checked = validateDocument(working)
  if (!checked.valid || !checked.document) {
    return {
      ok: false,
      code: 'INVALID_DOCUMENT',
      message: `迁移后文档校验失败: ${checked.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`,
    }
  }

  return {
    ok: true,
    document: checked.document,
    migrated: true,
    steps: executedSteps,
  }
}
