import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ELECANVS_SCHEMA_VERSION,
  MIGRATIONS,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  canMigrate,
  migrateDocument,
  validateDocument,
} from '../index.js'

const legacyFixture = JSON.parse(
  readFileSync(new URL('./fixtures/legacy-0.0.0.json', import.meta.url), 'utf8'),
) as Record<string, unknown>

describe('IR schema migrations', () => {
  it('registers the ordered legacy migration chain', () => {
    expect(Array.isArray(MIGRATIONS)).toBe(true)
    expect(MIGRATIONS.map(({ from, to }) => [from, to])).toEqual([
      ['0.0.0', '0.0.1'],
      ['0.0.1', '0.1.0'],
    ])
  })

  it('reports migration capability accurately', () => {
    expect(canMigrate('0.1.0')).toBe(true)
    expect(canMigrate('0.1.0', '0.1.0')).toBe(true)
    expect(canMigrate('0.0.0')).toBe(true)
    expect(canMigrate('0.0.1')).toBe(true)
    expect(canMigrate('0.0.0', '0.0.1')).toBe(false)
    expect(canMigrate('0.1.0', '0.2.0')).toBe(false)
    expect(canMigrate('9.9.9')).toBe(false)
    expect(canMigrate('9.9.9', '9.9.9')).toBe(false)
    expect(canMigrate('')).toBe(false)
    expect(canMigrate('0.1.0', '')).toBe(false)
  })

  it.each([
    ['10kv', SAMPLE_10KV_SECONDARY],
    ['robotics', SAMPLE_ROBOTICS_HARNESS],
    ['cabinet', SAMPLE_CABINET_WIRING],
  ])('returns idempotent non-migrated result for current 0.1.0 sample: %s', (_name, sample) => {
    const result = migrateDocument(sample)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.migrated).toBe(false)
    expect(result.steps).toEqual([])
    expect(result.document.schemaVersion).toBe(ELECANVS_SCHEMA_VERSION)
    expect(result.document).toEqual(sample)
    expect(result.document).not.toBe(sample)
  })

  it('rejects unknown future schemaVersion without guessing or downgrading', () => {
    const futureDoc = { ...structuredClone(SAMPLE_10KV_SECONDARY), schemaVersion: '9.9.9' }
    const result = migrateDocument(futureDoc)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('UNSUPPORTED_SCHEMA_VERSION')
    expect(result.message).toContain('9.9.9')
  })

  it('rejects unsupported targetVersion', () => {
    const result = migrateDocument(SAMPLE_10KV_SECONDARY, '0.2.0')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('UNSUPPORTED_SCHEMA_VERSION')
    expect(result.message).toContain('0.2.0')
  })

  it('rejects non-object and missing-version inputs as INVALID_DOCUMENT', () => {
    for (const input of [null, [], 'doc', 42, {}, { schemaVersion: '  ' }, { schemaVersion: 1 }]) {
      const result = migrateDocument(input)
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.code).toBe('INVALID_DOCUMENT')
    }
  })

  it('rejects structurally invalid 0.1.0 documents as INVALID_DOCUMENT', () => {
    const broken = { ...structuredClone(SAMPLE_10KV_SECONDARY), domain: 'invalid-domain' }
    const result = migrateDocument(broken)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('INVALID_DOCUMENT')
    expect(result.message).toContain('domain')
  })

  it('migrates the unversioned 0.0.0 fixture through two hops and validates it', () => {
    const before = structuredClone(legacyFixture)
    expect(validateDocument(legacyFixture).valid).toBe(false)

    const result = migrateDocument(legacyFixture)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.migrated).toBe(true)
    expect(result.steps).toEqual(['0.0.0->0.0.1', '0.0.1->0.1.0'])
    expect(result.document.schemaVersion).toBe(ELECANVS_SCHEMA_VERSION)
    expect(result.document.metadata).toEqual({})
    expect(result.document.devices).toEqual(before.devices)
    expect(result.document.nets).toEqual(before.nets)
    expect(result.document.wires).toEqual(before.wires)
    expect(result.document.harnesses).toEqual(before.harnesses)
    expect(validateDocument(result.document).valid).toBe(true)
    expect(legacyFixture).toEqual(before)
  })

  it('migrates an explicit 0.0.1 fixture through the final hop', () => {
    const legacy = { ...structuredClone(legacyFixture), schemaVersion: '0.0.1', metadata: {} }
    const result = migrateDocument(legacy)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.steps).toEqual(['0.0.1->0.1.0'])
    expect(result.document.schemaVersion).toBe('0.1.0')
    expect(validateDocument(result.document).valid).toBe(true)
  })

  it('is idempotent after migrating a legacy fixture', () => {
    const first = migrateDocument(legacyFixture)
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const second = migrateDocument(first.document)
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.migrated).toBe(false)
    expect(second.steps).toEqual([])
    expect(second.document).toEqual(first.document)
    expect(second.document).not.toBe(first.document)
  })

  it('rejects malformed legacy documents after migration instead of repairing their semantics', () => {
    const broken = { ...structuredClone(legacyFixture), domain: 'invalid-domain' }
    const result = migrateDocument(broken)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('INVALID_DOCUMENT')
    expect(result.message).toContain('迁移后文档校验失败')
    expect(result.message).toContain('domain')
  })

  it('does not replace an explicitly malformed legacy metadata value', () => {
    const broken = { ...structuredClone(legacyFixture), metadata: null }
    const result = migrateDocument(broken)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('INVALID_DOCUMENT')
    expect(result.message).toContain('metadata')
  })

  it('rejects legacy documents containing non-JSON values without throwing', () => {
    const broken = { ...structuredClone(legacyFixture), callback: () => undefined }
    expect(() => migrateDocument(broken)).not.toThrow()
    const result = migrateDocument(broken)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('INVALID_DOCUMENT')
    expect(result.message).toContain('非 JSON 值')
  })
})
