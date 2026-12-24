import { describe, expect, it } from 'vitest'
import {
  ELECANVS_SCHEMA_VERSION,
  MIGRATIONS,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  canMigrate,
  migrateDocument,
} from '../index.js'

describe('IR schema migrations', () => {
  it('exposes an ordered migration registry ready for future versions', () => {
    expect(Array.isArray(MIGRATIONS)).toBe(true)
  })

  it('reports migration capability accurately', () => {
    expect(canMigrate('0.1.0')).toBe(true)
    expect(canMigrate('0.1.0', '0.1.0')).toBe(true)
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
})
