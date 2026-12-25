import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING, createProjectPackage, serializeProjectPackage } from '@elecanvs/ir'
import {
  buildLocalProjectFiles,
  isLocalFolderAccessSupported,
  parseLocalDocumentText,
  parseLocalProjectText,
} from './localProject'

describe('local project folder files', () => {
  it('builds a self-contained project package, a plain document and custom symbols', () => {
    const pkg = createProjectPackage({
      document: SAMPLE_CABINET_WIRING,
      name: 'Local cabinet',
      appVersion: '0.3.0',
      customSymbols: [{ id: 'custom-switch' }],
    })
    const files = buildLocalProjectFiles(pkg)
    expect(files.map((file) => file.path)).toEqual([
      'project.elecanvs',
      'document.json',
      'symbols/custom-symbols.json',
    ])
    expect(JSON.parse(files[0].content)).toEqual(pkg)
    expect(JSON.parse(files[1].content)).toEqual(SAMPLE_CABINET_WIRING)
    expect(JSON.parse(files[2].content)).toEqual([{ id: 'custom-switch' }])
  })

  it('round-trips the project package and plain document', () => {
    const pkg = createProjectPackage({
      document: SAMPLE_CABINET_WIRING,
      name: 'Local cabinet',
      appVersion: '0.3.0',
    })
    expect(parseLocalProjectText(serializeProjectPackage(pkg), 'project.elecanvs')).toEqual(pkg)
    expect(parseLocalDocumentText(JSON.stringify(SAMPLE_CABINET_WIRING), 'document.json')).toEqual(
      SAMPLE_CABINET_WIRING,
    )
  })

  it('reports invalid local project files with their file name', () => {
    expect(() => parseLocalProjectText('{}', 'project.elecanvs')).toThrow(/project\.elecanvs/)
    expect(() => parseLocalDocumentText('{}', 'document.json')).toThrow(/document\.json/)
  })

  it('rejects a structurally valid local document with dangling references', () => {
    const document = structuredClone(SAMPLE_CABINET_WIRING)
    document.wires[0].target.deviceId = 'dev_missing_local_integrity'
    expect(() => parseLocalDocumentText(JSON.stringify(document), 'document.json')).toThrow(
      /document\.json.*wires\[0\]\.target\.deviceId/,
    )
  })

  it('is unavailable in a non-browser runtime', () => {
    expect(isLocalFolderAccessSupported()).toBe(false)
  })
})
