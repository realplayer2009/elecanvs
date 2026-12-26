import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DOMAIN_TEMPLATES, validateDocument } from '@elecanvs/ir'
import { createOperations } from '../src/operations.js'
import { Workspace, sha256 } from '../src/workspace.js'
import { errorPayload } from '../src/errors.js'

async function rejection(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return errorPayload(error)
  }
  throw new Error('Expected operation to reject')
}

let root: string
let operations: ReturnType<typeof createOperations>

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-test-'))
  operations = createOperations({ root })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('workspace safety', () => {
  it('rejects traversal, absolute escapes, and symlink escapes', async () => {
    await expect(operations.summary({ path: '../outside.json' })).rejects.toMatchObject({
      code: 'PATH_OUTSIDE_ROOT',
    })
    await expect(operations.summary({ path: '/tmp/outside.json' })).rejects.toMatchObject({
      code: 'PATH_OUTSIDE_ROOT',
    })
    await writeFile(path.join(root, 'inside.elecanvs.json'), '{}')
    await symlink('/tmp', path.join(root, 'escape'))
    await expect(operations.summary({ path: 'escape/outside.json' })).rejects.toMatchObject({
      code: 'PATH_OUTSIDE_ROOT',
    })
  })

  it('returns FILE_NOT_FOUND for missing files', async () => {
    expect(await rejection(operations.summary({ path: 'missing.json' }))).toMatchObject({
      code: 'FILE_NOT_FOUND',
      path: 'missing.json',
    })
  })

  it('rejects every writing entry point in readOnly mode but permits reads', async () => {
    const readOnly = createOperations({ root, readOnly: true })
    await expect(readOnly.create({ outPath: 'x.json' })).rejects.toMatchObject({
      code: 'READ_ONLY',
    })
    await expect(
      readOnly.applyPatch({ path: 'x.json', ops: [], write: true }),
    ).rejects.toMatchObject({ code: 'READ_ONLY' })
    await expect(
      readOnly.export({ path: 'x.json', format: 'bom', outPath: 'x.csv' }),
    ).rejects.toMatchObject({ code: 'READ_ONLY' })
    await expect(
      readOnly.import({ format: 'wireviz', inputPath: 'x.yaml', outPath: 'x.json' }),
    ).rejects.toMatchObject({ code: 'READ_ONLY' })
    expect((await readOnly.listTemplates()).templates).toHaveLength(DOMAIN_TEMPLATES.length + 4)
  })

  it('writeDocument writes atomic JSON with newline and enforces optimistic concurrency', async () => {
    const workspace = new Workspace({ root })
    await operations.create({ outPath: 'nested/a.json' })
    const doc = JSON.parse(await readFile(path.join(root, 'nested/a.json'), 'utf8'))
    const first = await workspace.writeDocument(
      'nested/a.json',
      { ...doc, title: '甲' },
      { overwrite: true },
    )
    expect(await readFile(path.join(root, 'nested/a.json'), 'utf8')).toMatch(/\n$/)
    expect(
      await rejection(
        workspace.writeDocument('nested/a.json', doc, {
          overwrite: true,
          expectedHash: sha256('stale'),
        }),
      ),
    ).toMatchObject({ code: 'HASH_CONFLICT', currentHash: first.hash, written: false })
    expect(
      await rejection(
        workspace.writeDocument('nested/a.json', doc, {
          overwrite: true,
          expectedRevision: 'stale',
        }),
      ),
    ).toMatchObject({ code: 'REVISION_CONFLICT', currentRevision: doc.metadata.revision })
    await expect(workspace.writeDocument('nested/a.json', doc)).rejects.toMatchObject({
      code: 'FILE_EXISTS',
    })
    expect(await readdir(path.join(root, 'nested'))).toEqual(['a.json'])
  })
})

describe('read operations', () => {
  it('summary, validate, ERC, trace, explain and listDocuments operate on the same IR', async () => {
    await operations.create({
      outPath: 'samples/cabinet.elecanvs.json',
      template: 'sample-cabinet',
    })
    await writeFile(path.join(root, 'samples/broken.elecanvs.json'), '{broken')
    const summary = await operations.summary({ path: 'samples/cabinet.elecanvs.json' })
    expect(summary).toMatchObject({
      title: '示例：柜内端子接线图（GB/T 4728）',
      deviceCount: 8,
      wireCount: 18,
      netCount: 14,
    })
    expect(summary.hash).toMatch(/^[a-f0-9]{64}$/)
    expect(await operations.validate({ path: 'samples/cabinet.elecanvs.json' })).toEqual({
      valid: true,
      issues: [],
    })
    expect(await operations.validate({ path: 'samples/broken.elecanvs.json' })).toMatchObject({
      valid: false,
    })
    const erc = await operations.erc({ path: 'samples/cabinet.elecanvs.json' })
    expect(erc.errors).toEqual([])
    expect(erc.total).toBe(0)
    expect(
      await operations.explainDevice({ path: 'samples/cabinet.elecanvs.json', device: 'X1' }),
    ).toHaveProperty('text')
    expect(
      await operations.trace({ path: 'samples/cabinet.elecanvs.json', from: 'X1', to: 'WB1' }),
    ).toHaveProperty('found')
    const list = await operations.listDocuments({})
    expect(list.documents).toHaveLength(2)
    expect(list.documents.find((doc) => doc.path.endsWith('broken.elecanvs.json'))).toHaveProperty(
      'error',
    )
  })

  it('searches built-in and extension symbols with bounded summaries', async () => {
    const result = await operations.searchSymbols({ query: '断路器', limit: 5 })
    expect(result.total).toBeLessThanOrEqual(5)
    expect(result.hits.length).toBeGreaterThan(0)
    expect(result.hits[0]).toHaveProperty('portCount')
    expect(result.hits[0]).not.toHaveProperty('symbol')
    const all = await operations.searchSymbols({ limit: 50 })
    expect(all.total).toBe(50)
  })
})

describe('create and patch', () => {
  it.each(['blank', '10kv-feeder', 'vfd-cabinet', 'robot-cell'] as const)(
    'creates a valid %s template without overwriting',
    async (template) => {
      const created = await operations.create({ outPath: `${template}.elecanvs.json`, template })
      expect(created.valid).toBe(true)
      const doc = JSON.parse(await readFile(path.join(root, `${template}.elecanvs.json`), 'utf8'))
      expect(validateDocument(doc).valid).toBe(true)
      await expect(
        operations.create({ outPath: `${template}.elecanvs.json` }),
      ).rejects.toMatchObject({ code: 'FILE_EXISTS' })
    },
  )

  it('dry-runs patches, writes only with write=true, and detects hash/revision conflicts', async () => {
    await operations.create({ outPath: 'a.elecanvs.json' })
    const before = await readFile(path.join(root, 'a.elecanvs.json'), 'utf8')
    const ops = [{ op: 'update_document' as const, changes: { title: '更新后的标题' } }]
    const dry = await operations.applyPatch({ path: 'a.elecanvs.json', ops })
    expect(dry).toMatchObject({ applied: 1, written: false })
    expect(await readFile(path.join(root, 'a.elecanvs.json'), 'utf8')).toBe(before)
    const hash = sha256(before)
    expect(
      await rejection(
        operations.applyPatch({ path: 'a.elecanvs.json', ops, write: true, expectedHash: 'bad' }),
      ),
    ).toMatchObject({ code: 'HASH_CONFLICT', currentHash: hash })
    expect(
      await rejection(
        operations.applyPatch({
          path: 'a.elecanvs.json',
          ops,
          write: true,
          expectedRevision: 'bad',
        }),
      ),
    ).toMatchObject({ code: 'REVISION_CONFLICT' })
    const written = await operations.applyPatch({
      path: 'a.elecanvs.json',
      ops,
      write: true,
      expectedHash: hash,
    })
    expect(written).toMatchObject({ applied: 1, written: true })
    expect(written.hash).not.toBe(hash)
    expect(JSON.parse(await readFile(path.join(root, 'a.elecanvs.json'), 'utf8')).title).toBe(
      '更新后的标题',
    )
    expect(await operations.applyPatch({ path: 'a.elecanvs.json', ops: [] })).toMatchObject({
      applied: 0,
      written: false,
    })
  })

  it('returns PATCH_FAILED and rejects ERC errors without writing', async () => {
    await operations.create({ outPath: 'a.elecanvs.json' })
    const bad = await operations.applyPatch({
      path: 'a.elecanvs.json',
      ops: [{ op: 'future' } as any],
      write: true,
    })
    expect(bad).toMatchObject({ code: 'PATCH_FAILED', applied: 0, written: false })
    await operations.create({ outPath: 'cabinet.elecanvs.json', template: 'vfd-cabinet' })
    const doc = JSON.parse(await readFile(path.join(root, 'cabinet.elecanvs.json'), 'utf8'))
    const positive = doc.devices.flatMap((device: any) =>
      device.ports
        .filter((port: any) => port.electricalType === 'power_pos')
        .map((port: any) => ({ deviceId: device.id, portId: port.id })),
    )[0]
    const negative = doc.devices.flatMap((device: any) =>
      device.ports
        .filter((port: any) => port.electricalType === 'power_neg')
        .map((port: any) => ({ deviceId: device.id, portId: port.id })),
    )[0]
    doc.wires.push({
      ...doc.wires[0],
      id: 'direct-short',
      label: 'DC-SHORT',
      source: positive,
      target: negative,
    })
    expect(validateDocument(doc).valid).toBe(true)
    await writeFile(path.join(root, 'cabinet.elecanvs.json'), `${JSON.stringify(doc, null, 2)}\n`)
    const before = await readFile(path.join(root, 'cabinet.elecanvs.json'), 'utf8')
    const ops = []
    const blocked = await operations.applyPatch({ path: 'cabinet.elecanvs.json', ops, write: true })
    expect(blocked).toMatchObject({ code: 'ERC_ERRORS', written: false })
    expect(await readFile(path.join(root, 'cabinet.elecanvs.json'), 'utf8')).toBe(before)
    expect(
      await operations.applyPatch({
        path: 'cabinet.elecanvs.json',
        ops,
        write: true,
        allowErcErrors: true,
      }),
    ).toMatchObject({ written: true })
  })
})

describe('export and import', () => {
  it.each(['bom', 'wirelist', 'wireviz', 'dxf', 'kicad-netlist'] as const)(
    'exports non-empty %s content and files',
    async (format) => {
      await operations.create({ outPath: 'cabinet.elecanvs.json', template: 'sample-cabinet' })
      const inline = await operations.export({
        path: 'cabinet.elecanvs.json',
        format,
        date: '2026-01-01',
        source: 'test',
      })
      expect(inline.content.length).toBeGreaterThan(10)
      const written = await operations.export({
        path: 'cabinet.elecanvs.json',
        format,
        outPath: `out/${format}.txt`,
        date: '2026-01-01',
        source: 'test',
      })
      expect(written.bytes).toBe(Buffer.byteLength(inline.content as string))
      await expect(
        operations.export({ path: 'cabinet.elecanvs.json', format, outPath: `out/${format}.txt` }),
      ).rejects.toMatchObject({ code: 'FILE_EXISTS' })
      expect(
        await operations.export({
          path: 'cabinet.elecanvs.json',
          format,
          outPath: `out/${format}.txt`,
          overwrite: true,
        }),
      ).toHaveProperty('outPath')
    },
  )

  it('imports exported WireViz without writing, then writes a valid document', async () => {
    await operations.create({ outPath: 'cabinet.elecanvs.json', template: 'sample-cabinet' })
    const exported = await operations.export({ path: 'cabinet.elecanvs.json', format: 'wireviz' })
    await writeFile(path.join(root, 'input.yaml'), exported.content as string)
    const preview = await operations.import({ format: 'wireviz', inputPath: 'input.yaml' })
    expect(preview).toMatchObject({ format: 'wireviz', valid: true })
    expect(validateDocument(preview.document).valid).toBe(true)
    const written = await operations.import({
      format: 'wireviz',
      inputPath: 'input.yaml',
      outPath: 'imported.elecanvs.json',
    })
    expect(written).toMatchObject({ written: true, valid: true, outPath: 'imported.elecanvs.json' })
  })

  it('imports a real QET fixture and a KiCad hierarchy with sheetFiles', async () => {
    const fixture = (name: string) =>
      fileURLToPath(new URL(`../../importers/test-fixtures/fidelity/${name}`, import.meta.url))
    await writeFile(path.join(root, 'input.qet'), await readFile(fixture('qet-multifolio.qet')))
    const qet = await operations.import({ format: 'qet', inputPath: 'input.qet' })
    expect(qet.valid).toBe(true)
    expect(validateDocument(qet.document).valid).toBe(true)
    await writeFile(
      path.join(root, 'root.kicad_sch'),
      await readFile(fixture('kicad-hierarchy-root.kicad_sch')),
    )
    await writeFile(
      path.join(root, 'power.kicad_sch'),
      await readFile(fixture('kicad-hierarchy-power.kicad_sch')),
    )
    const kicad = await operations.import({
      format: 'kicad',
      inputPath: 'root.kicad_sch',
      files: ['power.kicad_sch'],
      outPath: 'kicad.elecanvs.json',
    })
    expect(kicad).toMatchObject({ valid: true, written: true })
  })
})

describe('terminal operations', () => {
  async function fixture() {
    await operations.create({ outPath: 'cabinet.elecanvs.json', template: 'sample-cabinet' })
  }

  async function text() {
    return readFile(path.join(root, 'cabinet.elecanvs.json'), 'utf8')
  }

  it('lists, inspects, checks, previews and writes managed shortings', async () => {
    await operations.create({ outPath: 'cabinet.elecanvs.json', template: 'sample-cabinet' })
    expect(await operations.terminalList({ path: 'cabinet.elecanvs.json' })).toMatchObject({
      strips: [{ tag: 'X1', shortingGroupCount: 0 }],
    })
    expect(
      await operations.terminalInspect({ path: 'cabinet.elecanvs.json', strip: 'X1' }),
    ).toMatchObject({ shortingGroupCount: 0 })
    await expect(
      operations.terminalInspect({ path: 'cabinet.elecanvs.json', strip: 'NOPE' }),
    ).rejects.toMatchObject({ code: 'STRIP_NOT_FOUND' })
    expect(
      await operations.terminalCheck({ path: 'cabinet.elecanvs.json', strip: 'X1' }),
    ).toHaveProperty('issues')
    const before = await readFile(path.join(root, 'cabinet.elecanvs.json'), 'utf8')
    const preview = await operations.terminalShorting({
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      text: '1 2',
    })
    expect(preview).toMatchObject({
      ok: true,
      changed: true,
      written: false,
      shortingGroupCount: 1,
    })
    expect(await readFile(path.join(root, 'cabinet.elecanvs.json'), 'utf8')).toBe(before)
    const written = await operations.terminalShorting({
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      text: '1 2',
      write: true,
    })
    expect(written).toMatchObject({ ok: true, written: true, shortingGroupCount: 1 })
    expect(
      await operations.terminalInspect({ path: 'cabinet.elecanvs.json', strip: 'X1' }),
    ).toMatchObject({ shortingGroupCount: 1 })
    const cleared = await operations.terminalShorting({
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      action: 'clear',
      write: true,
    })
    expect(cleared).toMatchObject({ ok: true, written: true, shortingGroupCount: 0 })
    const invalid = await operations.terminalShorting({
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      text: '99 100',
      write: true,
    })
    expect(invalid).toMatchObject({ ok: false, written: false, code: 'SHORTING_INVALID' })
  })

  it('creates a terminal strip with preview, write and invalid-tag failure paths', async () => {
    await fixture()
    const before = await text()
    const preview = await operations.terminalCreate({
      path: 'cabinet.elecanvs.json',
      tag: 'X9',
      unitCount: 6,
    })
    expect(preview).toMatchObject({ ok: true, written: false, tag: 'X9', strip: { totalUnits: 6 } })
    expect(await text()).toBe(before)
    const written = await operations.terminalCreate({
      path: 'cabinet.elecanvs.json',
      tag: 'X9',
      unitCount: 6,
      write: true,
    })
    expect(written).toMatchObject({ ok: true, written: true, deviceCount: 9 })
    expect(await operations.terminalList({ path: 'cabinet.elecanvs.json' })).toMatchObject({
      strips: expect.arrayContaining([expect.objectContaining({ tag: 'X9', totalUnits: 6 })]),
    })
    expect(
      await rejection(
        operations.terminalCreate({ path: 'cabinet.elecanvs.json', tag: '', write: true }),
      ),
    ).toMatchObject({ code: 'TERMINAL_INVALID' })
  })

  it('configures terminal geometry, numbering and shorting with preview and write', async () => {
    await fixture()
    const before = await text()
    const input = {
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      unitPitch: 80,
      numberStart: 10,
      shorting: [{ units: ['10', '11'] }],
    }
    const preview = await operations.terminalConfigure(input)
    expect(preview).toMatchObject({
      ok: true,
      written: false,
      spec: { unitPitch: 80, numbering: { start: 10 } },
      strip: { shortingGroupCount: 1 },
    })
    expect(await text()).toBe(before)
    expect(await operations.terminalConfigure({ ...input, write: true })).toMatchObject({
      ok: true,
      written: true,
    })
    expect(await operations.terminalInspect({ path: input.path, strip: 'X1' })).toMatchObject({
      spec: 'UK-6N',
      shortingGroupCount: 1,
    })
    expect(
      await rejection(operations.terminalConfigure({ ...input, strip: 'NOPE', write: true })),
    ).toMatchObject({ code: 'STRIP_NOT_FOUND' })
  })

  it('appends terminals without writing until requested and rejects invalid counts', async () => {
    await fixture()
    const before = await text()
    const preview = await operations.terminalAppend({
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      count: 2,
    })
    expect(preview).toMatchObject({ ok: true, written: false, totalUnits: 6 })
    expect(await text()).toBe(before)
    expect(
      await operations.terminalAppend({
        path: 'cabinet.elecanvs.json',
        strip: 'X1',
        count: 2,
        write: true,
      }),
    ).toMatchObject({ ok: true, written: true, totalUnits: 6 })
    expect(
      await rejection(
        operations.terminalAppend({ path: 'cabinet.elecanvs.json', strip: 'X1', count: 0 }),
      ),
    ).toMatchObject({ code: 'TERMINAL_INVALID' })
  })

  it('adds and removes an external terminal bridge with preview and write', async () => {
    await fixture()
    const view = await operations.terminalInspect({ path: 'cabinet.elecanvs.json', strip: 'X1' })
    const units = view.units as unknown as Array<{ externalPortIds: string[] }>
    const input = {
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      fromPortId: units[0].externalPortIds[0],
      toPortId: units[1].externalPortIds[0],
    }
    const before = await text()
    expect(await operations.terminalBridge(input)).toMatchObject({
      ok: true,
      written: false,
      bridgeCount: 1,
    })
    expect(await text()).toBe(before)
    expect(await operations.terminalBridge({ ...input, write: true })).toMatchObject({
      ok: true,
      written: true,
      bridgeCount: 1,
    })
    expect(
      await operations.terminalBridge({ ...input, action: 'remove', write: true }),
    ).toMatchObject({ ok: true, written: true, bridgeCount: 0 })
    expect(
      await rejection(operations.terminalBridge({ ...input, fromPortId: 'NOPE', write: true })),
    ).toMatchObject({ code: 'BRIDGE_INVALID' })
  })

  it('auto-renumbers a terminal strip only on write and rejects missing strips', async () => {
    await fixture()
    await operations.terminalConfigure({
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      numberStart: 20,
      numberPrefix: 'T',
      write: true,
    })
    await operations.terminalConfigure({
      path: 'cabinet.elecanvs.json',
      strip: 'X1',
      numberPrefix: '',
      write: true,
    })
    const input = { path: 'cabinet.elecanvs.json', strip: 'X1' }
    const before = await text()
    const preview = await operations.terminalAutoRenumber(input)
    expect(preview).toMatchObject({
      ok: true,
      written: false,
      spec: { numbering: { start: 20 } },
    })
    expect(await text()).toBe(before)
    expect(await operations.terminalAutoRenumber({ ...input, write: true })).toMatchObject({
      ok: true,
      written: true,
    })
    expect(
      await rejection(operations.terminalAutoRenumber({ ...input, strip: 'NOPE' })),
    ).toMatchObject({ code: 'STRIP_NOT_FOUND' })
  })

  it('exports every terminal format and writes output only with write=true', async () => {
    await fixture()
    const input = { path: 'cabinet.elecanvs.json', strip: 'X1' }
    for (const format of ['svg', 'html', 'csv', 'markdown'] as const) {
      const preview = await operations.terminalExport({ ...input, format })
      expect(preview).toMatchObject({ ok: true, written: false, format })
      expect(String(preview.content).length).toBeGreaterThan(50)
    }
    const before = await text()
    const preview = await operations.terminalExport({
      ...input,
      format: 'svg',
      outPath: 'X1.svg',
    })
    expect(preview).toMatchObject({ ok: true, written: false, path: 'X1.svg' })
    expect(await readdir(root)).not.toContain('X1.svg')
    expect(
      await operations.terminalExport({ ...input, outPath: 'X1.svg', write: true }),
    ).toMatchObject({
      ok: true,
      written: true,
      path: 'X1.svg',
    })
    expect(await readFile(path.join(root, 'X1.svg'), 'utf8')).toContain('<svg')
    expect(
      await rejection(operations.terminalExport({ ...input, outPath: input.path, write: true })),
    ).toMatchObject({ code: 'SAME_TARGET' })
    expect(await text()).toBe(before)
  })

  it('enforces read-only and optimistic concurrency for all new terminal writes', async () => {
    await fixture()
    const readOnly = createOperations({ root, readOnly: true })
    const base = { path: 'cabinet.elecanvs.json', strip: 'X1', write: true }
    const view = await operations.terminalInspect(base)
    const units = view.units as unknown as Array<{ externalPortIds: string[] }>
    const writes = [
      () => readOnly.terminalCreate({ ...base, tag: 'X9' }),
      () => readOnly.terminalConfigure({ ...base, unitPitch: 80 }),
      () => readOnly.terminalAppend(base),
      () =>
        readOnly.terminalBridge({
          ...base,
          fromPortId: units[0].externalPortIds[0],
          toPortId: units[1].externalPortIds[0],
        }),
      () => readOnly.terminalAutoRenumber(base),
      () => readOnly.terminalExport({ ...base, outPath: 'X1.svg' }),
    ]
    for (const write of writes) {
      expect(await rejection(write())).toMatchObject({ code: 'READ_ONLY' })
    }
    const stale = { ...base, expectedHash: '0'.repeat(64) }
    expect(await rejection(operations.terminalAppend(stale))).toMatchObject({
      code: 'HASH_CONFLICT',
    })
    expect(
      await rejection(operations.terminalAppend({ ...base, expectedRevision: '0' })),
    ).toMatchObject({
      code: 'REVISION_CONFLICT',
    })
  })
})
