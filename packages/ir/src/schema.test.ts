import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ELECANVS_DOCUMENT_SCHEMA,
  ELECANVS_SCHEMA_VERSION,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  SUPPORTED_SCHEMA_VERSIONS,
  validateDocument,
  validateDocumentSchema,
} from './index.js'

function clone<T>(value: T): T {
  return structuredClone(value)
}

const require = createRequire(import.meta.url)

describe('JSON Schema (v0.1.0)', () => {
  it('keeps TS schema mirror identical to schema/elecanvs-document.schema.json', () => {
    const schemaPath = resolve(import.meta.dirname, '../schema/elecanvs-document.schema.json')
    const jsonSchema = JSON.parse(readFileSync(schemaPath, 'utf8'))
    expect(jsonSchema).toEqual(ELECANVS_DOCUMENT_SCHEMA)
    expect(ELECANVS_SCHEMA_VERSION).toBe('0.1.0')
    expect(SUPPORTED_SCHEMA_VERSIONS).toEqual(['0.1.0'])
  })

  it('publishes the JSON Schema through @elecanvs/ir/schema', async () => {
    const schemaPath = resolve(import.meta.dirname, '../schema/elecanvs-document.schema.json')
    const jsonSchema = JSON.parse(readFileSync(schemaPath, 'utf8'))
    const packageJson = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'),
    )

    expect(packageJson.exports['./schema']).toBe('./schema/elecanvs-document.schema.json')
    expect(require('@elecanvs/ir/schema')).toEqual(jsonSchema)

    const { default: esmSchema } = await import('@elecanvs/ir/schema', {
      with: { type: 'json' },
    })
    expect(esmSchema).toEqual(jsonSchema)
  })

  it.each([
    ['10kv', SAMPLE_10KV_SECONDARY],
    ['robotics', SAMPLE_ROBOTICS_HARNESS],
    ['cabinet', SAMPLE_CABINET_WIRING],
  ])('accepts valid sample document: %s', (_name, doc) => {
    const schemaRes = validateDocumentSchema(doc)
    expect(schemaRes.valid).toBe(true)
    expect(schemaRes.issues).toEqual([])

    const docRes = validateDocument(doc)
    expect(docRes.valid).toBe(true)
    expect(docRes.issues).toEqual([])
    expect(docRes.document).toBeDefined()
  })

  it.each([
    [
      'minimal required-only document',
      () => ({
        schemaVersion: ELECANVS_SCHEMA_VERSION,
        id: 'minimal',
        title: '最小文档',
        domain: 'hybrid',
        standard: 'CUSTOM',
        metadata: {},
        devices: [],
        nets: [],
        wires: [],
        harnesses: [],
      }),
    ],
    [
      'wire labelPosition with numeric offset',
      () => {
        const doc = clone(SAMPLE_CABINET_WIRING)
        doc.wires[0].labelPosition = { distance: 12, offset: 4, angle: 0 }
        return doc
      },
    ],
    [
      'wire labelPosition with point offset',
      () => {
        const doc = clone(SAMPLE_CABINET_WIRING)
        doc.wires[0].labelPosition = { distance: 12, offset: { x: 4, y: 8 } }
        return doc
      },
    ],
  ])('keeps structural parity for valid variant: %s', (_name, build) => {
    const doc = build()
    expect(validateDocumentSchema(doc).valid).toBe(true)
    expect(validateDocument(doc).valid).toBe(true)
  })

  it('accepts optional extended metadata fields (Task 1.6)', () => {
    const doc = clone(SAMPLE_CABINET_WIRING)
    doc.metadata = {
      ...doc.metadata,
      projectCode: 'PRJ-2026-001',
      revisionNumber: 2,
      changeSummary: '新增风机热保护联动回路',
      standardProfile: 'GB/T 4728 + 企标 Q/EC-01',
    }
    expect(validateDocumentSchema(doc).valid).toBe(true)
    expect(validateDocument(doc).valid).toBe(true)

    const badMeta = clone(doc)
    badMeta.metadata.revisionNumber = -1
    const res = validateDocumentSchema(badMeta)
    expect(res.valid).toBe(false)
    expect(res.issues.some((i) => i.path.includes('revisionNumber'))).toBe(true)
  })

  it('accepts persisted ELK layout settings and rejects invalid ranges', () => {
    const doc = clone(SAMPLE_CABINET_WIRING)
    doc.metadata.elkLayout = {
      preset: 'custom',
      direction: 'auto',
      nodeSpacing: 72,
      layerSpacing: 100,
      edgeNodeSpacing: 56,
      edgeEdgeSpacing: 24,
      aspectRatio: 1.6,
      thoroughness: 20,
      searchPasses: 3,
      autoPick: true,
      tidyWires: false,
    }
    expect(validateDocumentSchema(doc).valid).toBe(true)
    expect(validateDocument(doc).valid).toBe(true)

    const bad = clone(doc)
    bad.metadata.elkLayout!.nodeSpacing = 16
    const schemaRes = validateDocumentSchema(bad)
    expect(schemaRes.valid).toBe(false)
    expect(schemaRes.issues.some((i) => i.path.includes('elkLayout.nodeSpacing'))).toBe(true)
  })

  it('accepts per-end wire arrowhead flags and rejects non-boolean values', () => {
    const doc = clone(SAMPLE_CABINET_WIRING)
    doc.wires[0] = { ...doc.wires[0], arrowStart: true, arrowEnd: true, color: '#2563eb' }
    expect(validateDocumentSchema(doc).valid).toBe(true)
    expect(validateDocument(doc).valid).toBe(true)

    const bad = clone(doc)
    bad.wires[0] = {
      ...bad.wires[0],
      arrowStart: 'yes' as unknown as boolean,
      arrowEnd: 1 as unknown as boolean,
    }
    const res = validateDocumentSchema(bad)
    expect(res.valid).toBe(false)
    expect(res.issues.some((i) => i.path.includes('arrowStart'))).toBe(true)
    expect(res.issues.some((i) => i.path.includes('arrowEnd'))).toBe(true)
  })

  const invalidCases: Array<{
    name: string
    build: () => unknown
    expectedPath: string
    expectedKeyword?: string
    /** True only for intentional semantic-only failures that JSON Schema cannot express. */
    expectedSchemaValid?: boolean
  }> = [
    {
      name: 'non-object root (null)',
      build: () => null,
      expectedPath: '$',
    },
    {
      name: 'non-object root (array)',
      build: () => [],
      expectedPath: '$',
    },
    {
      name: 'missing required id',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY) as unknown as Record<string, unknown>
        delete doc.id
        return doc
      },
      expectedPath: 'id',
      expectedKeyword: 'required',
    },
    {
      name: 'missing required title',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY) as unknown as Record<string, unknown>
        delete doc.title
        return doc
      },
      expectedPath: 'title',
      expectedKeyword: 'required',
    },
    {
      name: 'missing required standard',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY) as unknown as Record<string, unknown>
        delete doc.standard
        return doc
      },
      expectedPath: 'standard',
      expectedKeyword: 'required',
    },
    {
      name: 'missing required metadata',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY) as unknown as Record<string, unknown>
        delete doc.metadata
        return doc
      },
      expectedPath: 'metadata',
      expectedKeyword: 'required',
    },
    {
      name: 'missing required devices',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY) as unknown as Record<string, unknown>
        delete doc.devices
        return doc
      },
      expectedPath: 'devices',
      expectedKeyword: 'required',
    },
    {
      name: 'whitespace-only id',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.id = '   '
        return doc
      },
      expectedPath: 'id',
      expectedKeyword: 'pattern',
    },
    {
      name: 'invalid schemaVersion (future)',
      build: () => ({ ...clone(SAMPLE_10KV_SECONDARY), schemaVersion: '9.9.9' }),
      expectedPath: 'schemaVersion',
      expectedKeyword: 'const',
    },
    {
      name: 'invalid schemaVersion (number)',
      build: () => ({ ...clone(SAMPLE_10KV_SECONDARY), schemaVersion: 1 }),
      expectedPath: 'schemaVersion',
      expectedKeyword: 'const',
    },
    {
      name: 'invalid domain enum',
      build: () => ({ ...clone(SAMPLE_10KV_SECONDARY), domain: 'marine' }),
      expectedPath: 'domain',
      expectedKeyword: 'enum',
    },
    {
      name: 'invalid standard enum',
      build: () => ({ ...clone(SAMPLE_10KV_SECONDARY), standard: 'UNKNOWN' }),
      expectedPath: 'standard',
      expectedKeyword: 'enum',
    },
    {
      name: 'invalid port side enum',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.devices[0].ports[0].side = 'center' as unknown as 'top'
        return doc
      },
      expectedPath: 'devices[0].ports[0].side',
      expectedKeyword: 'enum',
    },
    {
      name: 'invalid wire signalType enum',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].signalType = 'hdmi' as unknown as 'dc_control'
        return doc
      },
      expectedPath: 'wires[0].signalType',
      expectedKeyword: 'enum',
    },
    {
      name: 'invalid wire routeMode enum',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].routeMode = 'bezier' as unknown as 'manhattan'
        return doc
      },
      expectedPath: 'wires[0].routeMode',
      expectedKeyword: 'enum',
    },
    {
      name: 'non-finite device x coordinate (NaN)',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.devices[0].x = Number.NaN
        return doc
      },
      expectedPath: 'devices[0].x',
      expectedKeyword: 'type',
    },
    {
      name: 'non-finite device y coordinate (Infinity)',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.devices[0].y = Number.POSITIVE_INFINITY
        return doc
      },
      expectedPath: 'devices[0].y',
      expectedKeyword: 'type',
    },
    {
      name: 'non-positive device width',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.devices[0].width = 0
        return doc
      },
      expectedPath: 'devices[0].width',
      expectedKeyword: 'exclusiveMinimum',
    },
    {
      name: 'invalid port offset (> 1)',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.devices[0].ports[0].offset = 1.5
        return doc
      },
      expectedPath: 'devices[0].ports[0].offset',
      expectedKeyword: 'maximum',
    },
    {
      name: 'invalid wire manualRoute type',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].manualRoute = 'yes' as unknown as boolean
        return doc
      },
      expectedPath: 'wires[0].manualRoute',
      expectedKeyword: 'type',
    },
    {
      name: 'invalid wire autoRouted type',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].autoRouted = 'yes' as unknown as boolean
        return doc
      },
      expectedPath: 'wires[0].autoRouted',
      expectedKeyword: 'type',
    },
    {
      name: 'invalid wire labelVisible type',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].labelVisible = 'yes' as unknown as boolean
        return doc
      },
      expectedPath: 'wires[0].labelVisible',
      expectedKeyword: 'type',
    },
    {
      name: 'invalid wire vertices (not array)',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].vertices = 'bad' as unknown as Array<{ x: number; y: number }>
        return doc
      },
      expectedPath: 'wires[0].vertices',
      expectedKeyword: 'type',
    },
    {
      name: 'invalid wire vertices (NaN point)',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].vertices = [{ x: Number.NaN, y: 120 }]
        return doc
      },
      expectedPath: 'wires[0].vertices[0].x',
      expectedKeyword: 'type',
    },
    {
      name: 'invalid wire labelPosition (Infinity distance)',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].labelPosition = { distance: Number.POSITIVE_INFINITY }
        return doc
      },
      expectedPath: 'wires[0].labelPosition.distance',
      expectedKeyword: 'type',
    },
    {
      name: 'invalid wire labelPosition (bad offset)',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[0].labelPosition = { distance: 0.5, offset: 'bad' as unknown as number }
        return doc
      },
      expectedPath: 'wires[0].labelPosition.offset',
    },
    {
      name: 'unknown extra root property',
      build: () => ({ ...clone(SAMPLE_10KV_SECONDARY), unexpectedField: true }),
      expectedPath: 'unexpectedField',
      expectedKeyword: 'additionalProperties',
    },
    // Intentional semantic-only failures: JSON Schema cannot express cross-item
    // uniqueness. These documents are schema-valid but validateDocument rejects them.
    {
      name: 'duplicate device id',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.devices[1].id = doc.devices[0].id
        return doc
      },
      expectedPath: 'devices[1].id',
      expectedSchemaValid: true,
    },
    {
      name: 'duplicate port id within device',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.devices[0].ports[1].id = doc.devices[0].ports[0].id
        return doc
      },
      expectedPath: 'devices[0].ports[1].id',
      expectedSchemaValid: true,
    },
    {
      name: 'duplicate wire id',
      build: () => {
        const doc = clone(SAMPLE_10KV_SECONDARY)
        doc.wires[1].id = doc.wires[0].id
        return doc
      },
      expectedPath: 'wires[1].id',
      expectedSchemaValid: true,
    },
    {
      name: 'duplicate group id',
      build: () => {
        const doc = clone(SAMPLE_CABINET_WIRING)
        doc.groups[1].id = doc.groups[0].id
        return doc
      },
      expectedPath: 'groups[1].id',
      expectedSchemaValid: true,
    },
    {
      name: 'duplicate cross-type cell id (device vs wire)',
      build: () => {
        const doc = clone(SAMPLE_CABINET_WIRING)
        doc.wires[0].id = doc.devices[0].id
        return doc
      },
      expectedPath: 'wires[0].id',
      expectedSchemaValid: true,
    },
  ]

  it.each(invalidCases)(
    'rejects invalid input: $name',
    ({ name, build, expectedPath, expectedKeyword, expectedSchemaValid = false }) => {
      const input = build()
      const snapshot =
        input && typeof input === 'object' ? Object.keys(input as Record<string, unknown>) : input
      const result = validateDocument(input)
      expect(result.valid).toBe(false)
      expect(result.document).toBeUndefined()
      expect(result.issues.some((issue) => issue.path.includes(expectedPath))).toBe(true)

      const schemaRes = validateDocumentSchema(input)
      expect(schemaRes.valid, `${name}: ${JSON.stringify(schemaRes.issues)}`).toBe(
        expectedSchemaValid,
      )
      if (expectedSchemaValid) {
        expect(schemaRes.issues).toEqual([])
      }

      if (expectedKeyword) {
        expect(schemaRes.valid).toBe(false)
        expect(
          schemaRes.issues.some(
            (issue) => issue.path.includes(expectedPath) && issue.keyword === expectedKeyword,
          ),
        ).toBe(true)
      }

      // Ensure validator never silently modifies input keys
      if (input && typeof input === 'object') {
        expect(Object.keys(input as Record<string, unknown>)).toEqual(snapshot)
      }
    },
  )

  it('validates checked-in example JSON files against the schema', () => {
    const examplesDir = resolve(import.meta.dirname, '../../../examples')
    for (const file of [
      '10kv-secondary.elecanvs.json',
      'robotics-harness.elecanvs.json',
      'cabinet-wiring.elecanvs.json',
      'dsh-drawing-test.elecanvs.json',
      'shielded-twisted-harness.elecanvs.json',
    ]) {
      const raw = JSON.parse(readFileSync(resolve(examplesDir, file), 'utf8'))
      expect(validateDocumentSchema(raw).valid, `${file}: schema validation failed`).toBe(true)
      const res = validateDocument(raw)
      expect(res.valid, `${file}: ${JSON.stringify(res.issues)}`).toBe(true)
    }
  })
})
