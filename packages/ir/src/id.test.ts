import { describe, expect, it } from 'vitest'
import { DOMAIN_TEMPLATES } from './domainTemplates.js'
import { createId } from './id.js'
import { SAMPLE_CABINET_WIRING } from './cabinetSample.js'
import { ELECANVS_SCHEMA_VERSION } from './schema.js'
import { SAMPLE_10KV_SECONDARY, SAMPLE_ROBOTICS_HARNESS } from './samples.js'

describe('createId', () => {
  it('produces 1,000 unique prefixed IDs synchronously', () => {
    const ids = Array.from({ length: 1_000 }, () => createId('dev'))
    expect(new Set(ids).size).toBe(1_000)
    for (const id of ids) expect(id.startsWith('dev_')).toBe(true)
  })

  it('produces non-empty unique IDs without a prefix', () => {
    const ids = Array.from({ length: 1_000 }, () => createId())
    expect(new Set(ids).size).toBe(1_000)
    for (const id of ids) {
      expect(id.length).toBeGreaterThan(0)
      expect(id.startsWith('dev_')).toBe(false)
    }
  })
})

describe('schema version single source of truth', () => {
  it('matches every sample and domain template', () => {
    expect(SAMPLE_10KV_SECONDARY.schemaVersion).toBe(ELECANVS_SCHEMA_VERSION)
    expect(SAMPLE_ROBOTICS_HARNESS.schemaVersion).toBe(ELECANVS_SCHEMA_VERSION)
    expect(SAMPLE_CABINET_WIRING.schemaVersion).toBe(ELECANVS_SCHEMA_VERSION)
    for (const template of DOMAIN_TEMPLATES) {
      expect(template.build().schemaVersion).toBe(ELECANVS_SCHEMA_VERSION)
    }
  })
})
