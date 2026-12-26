import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildNetlist,
  exportBomCsv,
  exportWireListCsv,
  exportWireVizYaml,
  validateDocument,
  validateDocumentSchema,
} from './index.js'
import type { ElecanvsDocument } from './types.js'

const examplePath = resolve(
  import.meta.dirname,
  '../../../examples/shielded-twisted-harness.elecanvs.json',
)

function loadExample(): ElecanvsDocument {
  return JSON.parse(readFileSync(examplePath, 'utf8')) as ElecanvsDocument
}

function cloneExample(): ElecanvsDocument {
  return structuredClone(loadExample())
}

describe('M4 harness IR', () => {
  it('validates the checked-in shielded twisted-pair example', () => {
    const doc = loadExample()
    expect(validateDocumentSchema(doc)).toEqual({ valid: true, issues: [] })
    expect(validateDocument(doc)).toMatchObject({ valid: true, issues: [] })
  })

  it('exports cores, colors, gauges, lengths, pairs and branches to the wire list', () => {
    const csv = exportWireListCsv(loadExample())
    expect(csv).toContain('芯线号,芯线线色,芯线线径,芯线长度mm,双绞对,线束分支')
    expect(csv).toContain('CAN-H,w-can-h,PLC1,CAN_H,SEN1,CAN_H')
    expect(csv).toContain(',1,VT,0.5mm²,2500,tp-can,CAN 分支,')
    expect(csv).toContain(',3,BN,0.75mm²,2400,,24V 分支,')
  })

  it('adds the cable as one BOM item and exports ordered cores to WireViz', () => {
    const doc = loadExample()
    const bom = exportBomCsv(doc)
    expect(bom).toContain('电缆/线束,cable,')
    expect(bom).toContain('4 芯; 屏蔽:braid; 1 对双绞; 2500 mm,,1,W_SENSOR')

    const yaml = exportWireVizYaml(doc)
    expect(yaml).toContain('wirecount: 4')
    expect(yaml).toContain('colors: ["VT", "BU", "BN", "BU"]')
    expect(yaml).toContain('shield: true')
    expect(yaml).toContain('length: 2.5')
    expect(yaml).toContain('W_SENSOR: [1]')
    expect(yaml).toContain('W_SENSOR: [4]')

    const nets = buildNetlist(doc)
    expect(nets.nets.every((net) => net.harnessIds.includes('wh1'))).toBe(true)
  })

  it('keeps legacy harnesses valid without extended metadata', () => {
    const doc = cloneExample()
    const harness = doc.harnesses[0]
    delete harness.cores
    delete harness.shield
    delete harness.twistedPairs
    delete harness.branches
    delete harness.connectors
    for (const wire of doc.wires) delete wire.coreId
    expect(validateDocument(doc).valid).toBe(true)
    expect(exportWireListCsv(doc)).toContain('CAN-H,w-can-h')
    expect(exportWireVizYaml(doc)).toContain('wirecount: 4')
  })

  const structuralCases: Array<[string, (doc: ElecanvsDocument) => void, string]> = [
    [
      'non-numeric core length',
      (doc) => {
        ;(doc.harnesses[0].cores![0] as unknown as { lengthMm: string }).lengthMm = '2500'
      },
      'harnesses[0].cores[0].lengthMm',
    ],
    [
      'negative shield coverage',
      (doc) => {
        doc.harnesses[0].shield!.coverage = -1
      },
      'harnesses[0].shield.coverage',
    ],
    [
      'coverage over 100',
      (doc) => {
        doc.harnesses[0].shield!.coverage = 101
      },
      'harnesses[0].shield.coverage',
    ],
    [
      'twisted pair with three cores',
      (doc) => {
        ;(doc.harnesses[0].twistedPairs![0] as unknown as { coreIds: string[] }).coreIds = [
          'c1',
          'c2',
          'c3',
        ]
      },
      'harnesses[0].twistedPairs[0].coreIds',
    ],
    [
      'zero twist pitch',
      (doc) => {
        doc.harnesses[0].twistedPairs![0].twistPitchMm = 0
      },
      'harnesses[0].twistedPairs[0].twistPitchMm',
    ],
    [
      'empty branch',
      (doc) => {
        doc.harnesses[0].branches![0].coreIds = []
      },
      'harnesses[0].branches[0].coreIds',
    ],
    [
      'unknown connector field',
      (doc) => {
        ;(doc.harnesses[0].connectors![0] as unknown as { extra: boolean }).extra = true
      },
      'harnesses[0].connectors[0].extra',
    ],
  ]

  it.each(structuralCases)('rejects %s in both validators', (_name, mutate, path) => {
    const doc = cloneExample()
    mutate(doc)
    expect(validateDocumentSchema(doc).issues.some((issue) => issue.path === path)).toBe(true)
    expect(validateDocument(doc).issues.some((issue) => issue.path === path)).toBe(true)
  })

  const semanticCases: Array<[string, (doc: ElecanvsDocument) => void, string]> = [
    [
      'duplicate core number',
      (doc) => {
        doc.harnesses[0].cores![1].number = '1'
      },
      'harnesses[0].cores[1].number',
    ],
    [
      'dangling core wire',
      (doc) => {
        doc.harnesses[0].cores![0].wireId = 'missing'
      },
      'harnesses[0].cores[0].wireId',
    ],
    [
      'core wire outside harness',
      (doc) => {
        doc.harnesses[0].cores![3].wireId = 'w-0v'
        doc.harnesses[0].wireIds.pop()
      },
      'harnesses[0].cores[3].wireId',
    ],
    [
      'unknown pair core',
      (doc) => {
        doc.harnesses[0].twistedPairs![0].coreIds[1] = 'missing'
      },
      'harnesses[0].twistedPairs[0].coreIds[1]',
    ],
    [
      'same core twice in a pair',
      (doc) => {
        doc.harnesses[0].twistedPairs![0].coreIds[1] = 'c1'
      },
      'harnesses[0].twistedPairs[0]',
    ],
    [
      'dangling branch core',
      (doc) => {
        doc.harnesses[0].branches![0].coreIds = ['missing']
      },
      'harnesses[0].branches[0].coreIds[0]',
    ],
    [
      'unknown connector device',
      (doc) => {
        doc.harnesses[0].connectors![0].deviceId = 'missing'
      },
      'harnesses[0].connectors[0].deviceId',
    ],
    [
      'unknown connector port',
      (doc) => {
        doc.harnesses[0].connectors![0].corePorts[0].portId = 'missing'
      },
      'harnesses[0].connectors[0].corePorts[0].portId',
    ],
    [
      'duplicate connector core mapping',
      (doc) => {
        doc.harnesses[0].connectors![0].corePorts[1].coreId = 'c1'
      },
      'harnesses[0].connectors[0].corePorts[1].coreId',
    ],
    [
      'wire core without harness',
      (doc) => {
        delete doc.wires[0].harnessId
      },
      'wires[0].coreId',
    ],
    [
      'wire core disagrees with core wireId',
      (doc) => {
        doc.wires[0].coreId = 'c2'
      },
      'wires[0].coreId',
    ],
    [
      'dangling shield drain',
      (doc) => {
        doc.harnesses[0].shield!.groundWireId = 'missing'
      },
      'harnesses[0].shield.groundWireId',
    ],
  ]

  it.each(semanticCases)('rejects %s semantically', (_name, mutate, path) => {
    const doc = cloneExample()
    mutate(doc)
    expect(validateDocumentSchema(doc).valid).toBe(true)
    const result = validateDocument(doc)
    expect(result.valid).toBe(false)
    expect(result.issues.some((issue) => issue.path === path)).toBe(true)
  })
})
