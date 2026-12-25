import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildConnectivityGraph,
  exportWireVizYaml,
  validateDocument,
  type ElecanvsDocument,
  type WireEndpoint,
} from '@elecanvs/ir'
import { importKicadSchematic, importQetXmlDetailed, importWireVizYaml } from './index.js'

function fixture(name: string): string {
  return readFileSync(new URL(`../test-fixtures/fidelity/${name}`, import.meta.url), 'utf8')
}

function expected(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL(`../test-fixtures/fidelity/${name}.expected.json`, import.meta.url),
      'utf8',
    ),
  )
}

function endpointLabel(doc: ElecanvsDocument, endpoint: WireEndpoint): string {
  const device = doc.devices.find((item) => item.id === endpoint.deviceId)
  const port = device?.ports.find((item) => item.id === endpoint.portId)
  return `${device?.tag ?? endpoint.deviceId}:${port?.id ?? endpoint.portId}`
}

function kicadSummary(result: ReturnType<typeof importKicadSchematic>) {
  const doc = result.document
  return {
    title: doc.title,
    sheets: doc.sheets.map((sheet) => ({ id: sheet.id, folioNumber: sheet.folioNumber })),
    devices: doc.devices.map((device) => ({
      tag: device.tag,
      symbolId: device.symbolId,
      ports: device.ports.map((port) => port.id),
      units: device.meta?.kicadUnits,
      mergedUnits: device.meta?.kicadMergedUnits,
    })),
    wires: doc.wires.map((wire) => ({
      label: wire.label,
      source: endpointLabel(doc, wire.source),
      target: endpointLabel(doc, wire.target),
      signalType: wire.signalType,
    })),
    nets: doc.nets.map((net) => ({ name: net.name, signalType: net.signalType })),
    components: buildConnectivityGraph(doc)
      .components.map((component) => component.portKeys)
      .sort((a, b) => a.join('|').localeCompare(b.join('|'))),
    warnings: result.warnings,
  }
}

function wirevizSummary(doc: ElecanvsDocument) {
  return {
    title: doc.title,
    devices: doc.devices.map((device) => ({
      tag: device.tag,
      name: device.name,
      spec: device.spec,
      ports: device.ports.map((port) => port.label),
    })),
    harnesses: doc.harnesses.map((harness) => ({
      tag: harness.tag,
      cableType: harness.cableType,
      shielded: Boolean(harness.shielded),
      lengthMm: harness.lengthMm,
      wireCount: harness.wireIds.length,
    })),
    wires: doc.wires.map((wire) => ({
      label: wire.label,
      source: endpointLabel(doc, wire.source),
      target: endpointLabel(doc, wire.target),
      signalType: wire.signalType,
      gauge: wire.gauge,
      color: wire.color,
      harness: doc.harnesses.find((harness) => harness.id === wire.harnessId)?.tag,
    })),
  }
}

function qetSummary(result: ReturnType<typeof importQetXmlDetailed>) {
  const doc = result.document
  return {
    title: doc.title,
    sheets: doc.sheets.map((sheet) => ({
      id: sheet.id,
      name: sheet.name,
      folioNumber: sheet.folioNumber,
    })),
    devices: doc.devices.map((device) => ({
      id: device.id,
      tag: device.tag,
      sheet: doc.sheets.find((sheet) => sheet.id === device.sheetId)?.name,
      ports: device.ports.map((port) => ({ id: port.id, pinNumber: port.pinNumber })),
    })),
    wires: doc.wires.map((wire) => ({
      label: wire.label,
      source: `${wire.source.deviceId}:${wire.source.portId}`,
      target: `${wire.target.deviceId}:${wire.target.portId}`,
    })),
    warnings: result.warnings,
  }
}

describe('importer golden fixtures', () => {
  it('KiCad fixture keeps direct wires, multi-unit ports and explicit unsupported warnings', () => {
    const result = importKicadSchematic(fixture('kicad-direct-multiunit.kicad_sch'), {
      id: 'golden_kicad',
    })
    expect(validateDocument(result.document).valid).toBe(true)
    expect(kicadSummary(result)).toEqual(expected('kicad-direct-multiunit'))
    expect(result.warnings.some((warning) => warning.includes('bus'))).toBe(false)
  })

  it('KiCad hierarchy fixture keeps sheet block, interface devices and cross-sheet connectivity', () => {
    const result = importKicadSchematic(fixture('kicad-hierarchy-root.kicad_sch'), {
      id: 'golden_kicad_hierarchy',
      sheetFiles: {
        'kicad-hierarchy-power.kicad_sch': fixture('kicad-hierarchy-power.kicad_sch'),
      },
    })
    expect(validateDocument(result.document).valid).toBe(true)
    expect(kicadSummary(result)).toEqual(expected('kicad-hierarchy'))
  })

  it('KiCad bus member fixture expands vector bus labels and attributes bus entries', () => {
    const result = importKicadSchematic(fixture('kicad-bus-members.kicad_sch'), {
      id: 'golden_kicad_bus',
    })
    expect(validateDocument(result.document).valid).toBe(true)
    expect(result.stats).toMatchObject({ busMembers: 4, busEntryLinks: 1 })
    expect(kicadSummary(result)).toEqual(expected('kicad-bus-members'))
  })

  it('WireViz fixture survives import-export-import with the same semantics', () => {
    const first = importWireVizYaml(fixture('wireviz-harness.yml'), 'golden_wireviz')
    expect(validateDocument(first).valid).toBe(true)
    const second = importWireVizYaml(exportWireVizYaml(first), 'golden_wireviz_roundtrip')
    expect(wirevizSummary(second)).toEqual(wirevizSummary(first))
    expect(wirevizSummary(first)).toEqual(expected('wireviz-harness'))
  })

  it('QET fixture keeps element-scoped terminals and all folios with explicit warnings', () => {
    const result = importQetXmlDetailed(fixture('qet-multifolio.qet'), 'golden_qet')
    expect(validateDocument(result.document).valid).toBe(true)
    expect(qetSummary(result)).toEqual(expected('qet-multifolio'))
    expect(result.warnings.join('\n')).toContain('不支持的图纸节点 notes×1')
    expect(result.warnings.join('\n')).toContain('不存在端子 missing')
  })
})
