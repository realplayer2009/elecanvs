import { describe, expect, it } from 'vitest'
import {
  SAMPLE_10KV_SECONDARY,
  SAMPLE_ROBOTICS_HARNESS,
  exportWireVizYaml,
  runErc,
  validateDocument,
} from '@elecanvs/ir'
import { exportDxf, importQetXml, importWireVizYaml } from './index.js'

describe('@elecanvs/importers', () => {
  it('round-trips robotics harness via WireViz YAML', () => {
    const yaml = exportWireVizYaml(SAMPLE_ROBOTICS_HARNESS)
    const doc = importWireVizYaml(yaml, 'roundtrip_robot')
    expect(validateDocument(doc).valid).toBe(true)
    expect(doc.devices.length).toBeGreaterThanOrEqual(6)
    expect(doc.wires.length).toBeGreaterThanOrEqual(10)
    expect(doc.harnesses.length).toBeGreaterThanOrEqual(1)
  })

  it('imports a minimal QElectroTech .qet XML file', () => {
    const qetXml = `
      <project title="10kV Test">
        <diagram title="10kV 控制回路">
          <elements>
            <element uuid="{el-1}" type="embed://import/coil.elmt" x="200" y="180">
              <elementInformation name="label">YC1</elementInformation>
              <elementInformation name="comment">合闸线圈</elementInformation>
              <terminals>
                <terminal id="t1" name="A1" orientation="0"/>
                <terminal id="t2" name="A2" orientation="2"/>
              </terminals>
            </element>
            <element uuid="{el-2}" type="embed://import/contact_no.elmt" x="200" y="80">
              <elementInformation name="label">K1</elementInformation>
              <terminals>
                <terminal id="t3" name="13" orientation="0"/>
                <terminal id="t4" name="14" orientation="2"/>
              </terminals>
            </element>
          </elements>
          <conductors>
            <conductor num="101" element1="{el-2}" terminal1="t4" element2="{el-1}" terminal2="t1" section="1.5mm2" color="RD"/>
          </conductors>
        </diagram>
      </project>
    `
    const doc = importQetXml(qetXml)
    expect(validateDocument(doc).valid).toBe(true)
    expect(doc.title).toBe('10kV 控制回路')
    expect(doc.devices).toHaveLength(2)
    expect(doc.wires).toHaveLength(1)
    expect(doc.wires[0].label).toBe('101')
    expect(runErc(doc).every((i) => i.code !== 'ERR_INVALID_ENDPOINT')).toBe(true)
  })

  it('exports valid ASCII DXF R12 for 10kV sample', () => {
    const dxf = exportDxf(SAMPLE_10KV_SECONDARY)
    expect(dxf).toContain('AC1009')
    expect(dxf).toContain('DEVICES')
    expect(dxf).toContain('WIRES')
    expect(dxf).toContain('A411')
    expect(dxf).toContain('EOF')
  })

  it('exports manual wire vertices and labelPosition to DXF R12', () => {
    const doc = structuredClone(SAMPLE_10KV_SECONDARY)
    const wire = doc.wires.find((w) => w.label === 'A411')!
    wire.manualRoute = true
    wire.vertices = [
      { x: 310, y: 220 },
      { x: 310, y: 420 },
      { x: 520, y: 420 },
    ]
    wire.labelPosition = { distance: 0.75, offset: 0 }

    const dxf = exportDxf(doc)
    // Verify custom vertex X coordinates appear in exported LINE segments
    expect(dxf).toContain('310.00')
    expect(dxf).toContain('520.00')

    // Verify A411 text label shifted toward the manual vertex segment (x >= 310)
    const lines = dxf.split('\n')
    const labelIdx = lines.findIndex((line, i) => line === 'A411' && lines[i - 1] === '1')
    expect(labelIdx).toBeGreaterThan(-1)
    const textX = Number(lines[lines.lastIndexOf('10', labelIdx) + 1])
    expect(textX).toBeGreaterThanOrEqual(300)
  })
})
