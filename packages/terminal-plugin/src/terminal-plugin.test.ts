import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY, applyPatch, buildNetlist } from '@elecanvs/ir'
import {
  addTerminalBridge,
  appendTerminals,
  autoRenumberTerminals,
  buildTerminalStripSvg,
  clearTerminalShortings,
  buildTerminalStripSvgDataUrl,
  checkTerminalStrips,
  computeTerminalStripLayout,
  configureTerminalStrip,
  createTerminalStrip,
  getTerminalShortingGroups,
  getTerminalStripSpec,
  inspectTerminalStrip,
  listTerminalStrips,
  normalizeTerminalStripSpec,
  parseTerminalShortingText,
  removeTerminalBridge,
  removeTerminalShorting,
  renderTerminalStripCsv,
  renderTerminalStripHtml,
  renderTerminalStripMarkdown,
  renderTerminalStripSvg,
  resolveTerminalStripFontSize,
  setTerminalShortings,
} from './index.js'
import { Config, createTerminalTools } from './dsh.js'
import * as terminalPlugin from './index.js'

async function fileHash(path: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(path, 'utf8'))
    .digest('hex')
}

describe('@elecanvs/terminal-plugin', () => {
  it('lists and inspects 10kV terminal strip 1D', () => {
    const list = listTerminalStrips(SAMPLE_10KV_SECONDARY)
    expect(list).toHaveLength(1)
    expect(list[0].tag).toBe('1D')
    expect(list[0].usedUnits).toBe(2)
    expect(list[0].spareUnits).toBe(1)

    const view = inspectTerminalStrip(SAMPLE_10KV_SECONDARY, '1D')!
    expect(view.units[0].kind).toBe('test')
    expect(view.units[0].internalWires[0].wireLabel).toBe('A411')
    expect(view.units[0].externalWires[0].wireLabel).toBe('A411-M')
  })

  it('creates, appends, bridges, unbridges, and renumbers terminal strips', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: '2D',
      unitCount: 3,
      kind: 'feed_through',
    })
    expect(listTerminalStrips(created.document)).toHaveLength(2)

    const appended = appendTerminals(created.document, '2D', 2, 'ground')
    expect(inspectTerminalStrip(appended, '2D')!.totalUnits).toBe(5)

    const bridged = addTerminalBridge(appended, '2D', '1L', '2L', 'shorting_bar', 'CT短接')
    expect(inspectTerminalStrip(bridged, '2D')!.bridgeCount).toBe(1)

    const renumbered = autoRenumberTerminals(bridged, '2D')
    expect(inspectTerminalStrip(renumbered, '2D')!.units[0].number).toBe('1')

    const unbridged = removeTerminalBridge(renumbered, '2D', '1L', '2L')
    expect(inspectTerminalStrip(unbridged, '2D')!.bridgeCount).toBe(0)
  })

  it('detects terminal-specific ERC rules', () => {
    // Remove external wire w14 so unit 1 becomes single-sided
    const singleSided = applyPatch(SAMPLE_10KV_SECONDARY, [
      { op: 'remove_wire', id: 'w14' },
    ]).document
    const issues = checkTerminalStrips(singleSided, '1D')
    expect(issues.some((i) => i.code === 'TERM_SINGLE_SIDED')).toBe(true)

    // Create a plain feed-through strip with CT wire -> should warn TERM_CT_NOT_TEST_TYPE
    const bad = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X9',
      unitCount: 1,
      kind: 'feed_through',
    })
    const badWithCt = applyPatch(bad.document, [
      {
        op: 'add_wire',
        wire: {
          id: 'w_bad_ct',
          label: 'B411',
          source: { deviceId: 'dev_ta1', portId: 'S1' },
          target: { deviceId: bad.stripDevice.id, portId: '1L' },
          signalType: 'ct_current',
          gauge: '2.5mm²',
        },
      },
    ]).document
    const ctIssues = checkTerminalStrips(badWithCt, 'X9')
    expect(ctIssues.some((i) => i.code === 'TERM_CT_NOT_TEST_TYPE')).toBe(true)
  })

  it('resolves power-bus peers in terminal views and rendered schedules', () => {
    const patched = applyPatch(SAMPLE_10KV_SECONDARY, [
      {
        op: 'add_power_bus',
        powerBus: {
          id: 'bus_term_test',
          tag: 'WB_TEST',
          name: '测试母线',
          conductors: ['L1'],
          signalType: 'ac_power',
          voltage: 'AC220V',
          x: 40,
          y: 620,
          width: 220,
          height: 60,
          ports: [
            { id: 'L1', label: 'L1', side: 'bottom', offset: 0.5, electricalType: 'ac_phase' },
          ],
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'w_bus_term_test',
          label: 'WB201',
          source: { deviceId: 'bus_term_test', portId: 'L1' },
          target: { deviceId: 'dev_x1', portId: '1L' },
          signalType: 'ac_power',
          voltage: 'AC220V',
          gauge: '1.5mm²',
        },
      },
    ])

    const view = inspectTerminalStrip(patched.document, '1D')!
    const busWire = view.units[0].internalWires.find((wire) => wire.wireId === 'w_bus_term_test')
    expect(busWire).toMatchObject({
      wireLabel: 'WB201',
      peerDeviceId: 'bus_term_test',
      peerTag: 'WB_TEST',
      peerPortId: 'L1',
    })
    expect(renderTerminalStripMarkdown(view)).toContain('WB_TEST.L1')
    expect(renderTerminalStripCsv(view)).toContain('WB_TEST.L1')
    expect(renderTerminalStripSvg(view)).toContain('WB_TEST.L1')
  })

  it('renders SVG, HTML, Markdown, and CSV outputs', () => {
    const bridged = addTerminalBridge(SAMPLE_10KV_SECONDARY, '1D', '1L', '2L', 'shorting_bar')
    const view = inspectTerminalStrip(bridged, '1D')!
    const svg = renderTerminalStripSvg(view)
    expect(svg).toContain('<svg')
    expect(svg).toContain('A411')
    expect(svg).toContain('class="term-short-group"')
    expect(svg).toContain('stroke="#0f172a"')
    expect(svg).not.toContain('#dc2626')
    expect(svg).toContain('class="term-unit-row"')
    expect(svg).toContain(`data-strip-device-id="${view.deviceId}"`)
    expect(svg).toContain('data-unit-number="1"')
    expect(svg).toContain('data-port-ids="1L,1R"')
    expect(svg).not.toContain('data-highlighted="true"')

    const highlightedSvg = renderTerminalStripSvg(view, { highlightedUnitNumber: '1' })
    const unit1Match = highlightedSvg.match(
      /<g class="term-unit-row"[^>]*data-unit-number="1"[^>]*>[\s\S]*?<\/g>/,
    )
    const unit2Match = highlightedSvg.match(
      /<g class="term-unit-row"[^>]*data-unit-number="2"[^>]*>[\s\S]*?<\/g>/,
    )
    expect(unit1Match).not.toBeNull()
    expect(unit2Match).not.toBeNull()
    expect(unit1Match![0]).toContain('data-highlighted="true"')
    expect(unit1Match![0]).toContain('#e0f2fe')
    expect(unit1Match![0]).toContain('stroke="#0284c7" stroke-width="2.2"')
    expect(unit2Match![0]).not.toContain('data-highlighted="true"')
    expect(unit2Match![0]).not.toContain('#e0f2fe')
    // Bridges remain drawn after all unit rows so highlight fill never covers them
    expect(highlightedSvg.indexOf('<g class="term-short-group"')).toBeGreaterThan(
      highlightedSvg.lastIndexOf('</g>', highlightedSvg.indexOf('<g class="term-short-group"')),
    )

    expect(renderTerminalStripHtml(view)).toContain('<!doctype html>')
    expect(renderTerminalStripMarkdown(view)).toContain('| 端子号 |')
    expect(renderTerminalStripCsv(view)).toContain('端子排,端子号')
  })

  it('executes dsh terminal tools with path guard', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-term-'))
    try {
      const file = join(dir, '10kv.elecanvs.json')
      await writeFile(
        join(dir, '10kv.elecanvs.json'),
        JSON.stringify(SAMPLE_10KV_SECONDARY),
        'utf8',
      )
      const tools = new Map(createTerminalTools({ rootDir: dir }).map((t) => [t.name, t]))
      expect(tools.size).toBe(10)

      for (const tool of tools.values()) {
        expect(tool.parameters.type).toBe('object')
        const properties = tool.parameters.properties as Record<string, Record<string, unknown>>
        for (const property of Object.values(properties)) {
          expect(property).not.toHaveProperty('required')
        }
      }
      expect(tools.get('terminal_export')!.parameters.required).toEqual(['path', 'strip', 'format'])
      expect(tools.get('terminal_configure')!.parameters.required).toEqual(['path', 'strip'])

      const list = (await tools.get('terminal_list')!.execute({ path: '10kv.elecanvs.json' })) as {
        strips: unknown[]
      }
      expect(list.strips).toHaveLength(1)

      // Blocked shrink via dsh tool must NOT overwrite the file
      const blocked = (await tools.get('terminal_configure')!.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        unitCount: 1,
        write: true,
        expectedHash: await fileHash(file),
      })) as {
        ok: boolean
        blocked: boolean
        blockedPorts: Array<{ portId: string }>
        written: boolean
      }
      expect(blocked.ok).toBe(false)
      expect(blocked.blocked).toBe(true)
      expect(blocked.written).toBe(false)
      expect(blocked.blockedPorts.map((p) => p.portId)).toContain('2L')
      const afterBlocked = JSON.parse(await readFile(join(dir, '10kv.elecanvs.json'), 'utf8'))
      expect(inspectTerminalStrip(afterBlocked, '1D')!.totalUnits).toBe(3)

      // Successful parameterized configure via dsh tool with write: true
      const okRes = (await tools.get('terminal_configure')!.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        unitCount: 4,
        inCount: 2,
        outCount: 3,
        orientation: 'horizontal',
        numberStart: 10,
        numberPrefix: 'XT',
        numberStep: 2,
        kind: 'test',
        write: true,
        expectedHash: await fileHash(file),
      })) as {
        ok: boolean
        written: boolean
        spec: {
          unitCount: number
          inCount: number
          outCount: number
          orientation: string
          numbering: { start: number; prefix: string; step: number }
          kind: string
        }
        strip: { totalUnits: number; units: Array<{ number: string }> }
      }
      expect(okRes.ok).toBe(true)
      expect(okRes.written).toBe(true)
      expect(okRes.spec).toEqual({
        unitCount: 4,
        unitPitch: 70,
        inCount: 2,
        outCount: 3,
        orientation: 'horizontal',
        numbering: { start: 10, prefix: 'XT', step: 2 },
        kind: 'test',
      })
      expect(okRes.strip.totalUnits).toBe(4)
      expect(okRes.strip.units.map((u) => u.number)).toEqual(['XT10', 'XT12', 'XT14', 'XT16'])

      const afterOk = JSON.parse(await readFile(join(dir, '10kv.elecanvs.json'), 'utf8'))
      expect(inspectTerminalStrip(afterOk, '1D')!.totalUnits).toBe(4)

      const exp = (await tools.get('terminal_export')!.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        format: 'svg',
        outPath: '1D.svg',
      })) as { written: boolean; content: string }
      expect(exp.written).toBe(true)
      expect(exp.content).toContain('<svg')
      expect((await readdir(dir)).filter((f) => f.startsWith('.tmp-'))).toEqual([])

      // Standard Schema v1 Config validation
      expect(Config['~standard'].validate({ rootDir: dir })).toEqual({ value: { rootDir: dir } })
      expect(Config['~standard'].validate({})).toHaveProperty('issues')

      // Optimistic concurrency conflict guard on terminal_configure write
      const beforeConflict = await readFile(join(dir, '10kv.elecanvs.json'), 'utf8')
      const conflictRes = (await tools.get('terminal_configure')!.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        unitCount: 6,
        write: true,
        expectedHash: await fileHash(file),
        expectedHash: 'mismatch-hash',
      })) as { ok: boolean; conflict: boolean; code: string; written: boolean; blocked: boolean }
      expect(conflictRes).toMatchObject({
        ok: false,
        conflict: true,
        code: 'HASH_CONFLICT',
        written: false,
        blocked: false,
      })
      expect(await readFile(join(dir, '10kv.elecanvs.json'), 'utf8')).toBe(beforeConflict)

      // Symlink escape guard
      const outside = await mkdtemp(join(tmpdir(), 'elecanvs-term-out-'))
      try {
        const secret = join(outside, 'secret.elecanvs.json')
        await writeFile(secret, JSON.stringify(SAMPLE_10KV_SECONDARY), 'utf8')
        await symlink(secret, join(dir, 'escape.elecanvs.json'))
        await expect(
          tools.get('terminal_list')!.execute({ path: 'escape.elecanvs.json' }),
        ).rejects.toThrow(/路径越界/)
      } finally {
        await rm(outside, { recursive: true, force: true })
      }

      await expect(
        tools.get('terminal_list')!.execute({ path: '../../etc/passwd' }),
      ).rejects.toThrow(/路径越界/)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('normalizes specs and respects boundaries', () => {
    expect(normalizeTerminalStripSpec()).toEqual({
      unitCount: 4,
      unitPitch: 70,
      inCount: 1,
      outCount: 1,
      orientation: 'vertical',
      numbering: { start: 1, prefix: '', step: 1 },
      kind: 'feed_through',
    })

    const minClamped = normalizeTerminalStripSpec({
      unitCount: 0,
      unitPitch: 0,
      inCount: 0 as 1,
      outCount: -2 as 1,
      numbering: { start: -5, prefix: '  X ', step: 0 },
      orientation: 'diagonal' as 'vertical',
      kind: 'invalid' as 'feed_through',
    })
    expect(minClamped).toEqual({
      unitCount: 1,
      unitPitch: 20,
      inCount: 1,
      outCount: 1,
      orientation: 'vertical',
      numbering: { start: 0, prefix: 'X', step: 1 },
      kind: 'feed_through',
    })

    const maxClamped = normalizeTerminalStripSpec({
      unitCount: 500,
      unitPitch: 999,
      inCount: 9 as 4,
      outCount: 12 as 4,
      orientation: 'horizontal',
      numbering: { start: 100, prefix: 'K', step: 5 },
      kind: 'ground',
    })
    expect(maxClamped.unitCount).toBe(128)
    expect(minClamped.unitPitch).toBe(20)
    expect(maxClamped.unitPitch).toBe(500)
    expect(maxClamped.inCount).toBe(4)
    expect(maxClamped.outCount).toBe(4)
    expect(maxClamped.orientation).toBe('horizontal')
    expect(maxClamped.kind).toBe('ground')

    // 1 and 128 exact layout boundaries
    const l1 = computeTerminalStripLayout(normalizeTerminalStripSpec({ unitCount: 1 }))
    expect(l1.ports).toHaveLength(2)
    const l128 = computeTerminalStripLayout(
      normalizeTerminalStripSpec({ unitCount: 128, inCount: 2, outCount: 3 }),
    )
    expect(l128.ports).toHaveLength(128 * 5)
  })

  it('uses the standard 70 unit pitch for vertical and horizontal strips', () => {
    const vertical = computeTerminalStripLayout(
      normalizeTerminalStripSpec({ orientation: 'vertical', unitCount: 3 }),
    )
    const horizontal = computeTerminalStripLayout(
      normalizeTerminalStripSpec({ orientation: 'horizontal', unitCount: 3 }),
    )

    expect(vertical.width).toBe(128)
    expect(horizontal.height).toBe(112)
    const verticalPitch =
      (vertical.ports.find((port) => port.id === '2L')!.offset -
        vertical.ports.find((port) => port.id === '1L')!.offset) *
      vertical.height
    const horizontalPitch =
      (horizontal.ports.find((port) => port.id === '2L')!.offset -
        horizontal.ports.find((port) => port.id === '1L')!.offset) *
      horizontal.width
    expect(verticalPitch).toBeCloseTo(70, 1)
    expect(horizontalPitch).toBeCloseTo(70, 1)
  })

  it('uses a custom unit pitch for vertical and horizontal strips', () => {
    const vertical = computeTerminalStripLayout(
      normalizeTerminalStripSpec({ orientation: 'vertical', unitCount: 3, unitPitch: 95 }),
    )
    const horizontal = computeTerminalStripLayout(
      normalizeTerminalStripSpec({ orientation: 'horizontal', unitCount: 3, unitPitch: 95 }),
    )

    const verticalPitch =
      (vertical.ports.find((port) => port.id === '2L')!.offset -
        vertical.ports.find((port) => port.id === '1L')!.offset) *
      vertical.height
    const horizontalPitch =
      (horizontal.ports.find((port) => port.id === '2L')!.offset -
        horizontal.ports.find((port) => port.id === '1L')!.offset) *
      horizontal.width
    expect(verticalPitch).toBeCloseTo(95, 1)
    expect(horizontalPitch).toBeCloseTo(95, 1)
  })

  it('persists a custom unit pitch in metadata and when appending terminals', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X95',
      unitCount: 2,
      orientation: 'vertical',
      unitPitch: 95,
    })

    expect(created.stripDevice.meta?.term_unitPitch).toBe(95)
    expect(getTerminalStripSpec(created.stripDevice).unitPitch).toBe(95)

    const appended = appendTerminals(created.document, 'X95', 1)
    const device = appended.devices.find((candidate) => candidate.id === created.stripDevice.id)!
    expect(getTerminalStripSpec(device).unitPitch).toBe(95)
  })

  it('resolves terminal strip font size from unit pitch and explicit overrides', () => {
    expect(resolveTerminalStripFontSize({ unitPitch: 70 })).toBe(10.5)
    expect(resolveTerminalStripFontSize({ unitPitch: 140 })).toBe(21)
    expect(resolveTerminalStripFontSize({ unitPitch: 220 })).toBe(24)
    expect(resolveTerminalStripFontSize({ unitPitch: 70, fontSize: 4 })).toBe(8)
    expect(resolveTerminalStripFontSize({ unitPitch: 70, fontSize: 99 })).toBe(48)
    expect(resolveTerminalStripFontSize({ unitPitch: 70, fontSize: 18 })).toBe(18)
    expect(resolveTerminalStripFontSize({ unitPitch: 140, fontSize: 16.26 })).toBe(16.3)
  })

  it('normalizes optional fontSize without changing the legacy spec shape', () => {
    const legacy = normalizeTerminalStripSpec()
    expect(legacy.fontSize).toBeUndefined()
    expect('fontSize' in legacy).toBe(false)

    expect(normalizeTerminalStripSpec({ fontSize: 4 }).fontSize).toBe(8)
    expect(normalizeTerminalStripSpec({ fontSize: 99 }).fontSize).toBe(48)
    expect(normalizeTerminalStripSpec({ fontSize: 18 }).fontSize).toBe(18)
    expect(normalizeTerminalStripSpec({ fontSize: '18.24' as unknown as number }).fontSize).toBe(
      18.2,
    )
    expect(
      normalizeTerminalStripSpec({ fontSize: Number.NaN as unknown as number }).fontSize,
    ).toBeUndefined()
  })

  it('persists, preserves and clears terminal strip font size', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'XF', unitCount: 2 })
    const configured = configureTerminalStrip(created.document, 'XF', { fontSize: 18 })
    expect(configured.ok).toBe(true)
    expect(configured.spec.fontSize).toBe(18)
    expect(configured.stripDevice!.meta?.term_fontSize).toBe(18)
    expect(getTerminalStripSpec(configured.stripDevice!).fontSize).toBe(18)

    const appended = appendTerminals(configured.document, 'XF', 1)
    const appendedDev = appended.devices.find((d) => d.id === created.stripDevice.id)!
    expect(appendedDev.meta?.term_fontSize).toBe(18)
    expect(getTerminalStripSpec(appendedDev).fontSize).toBe(18)

    const cleared = configureTerminalStrip(appended, 'XF', { fontSize: undefined })
    expect(cleared.ok).toBe(true)
    expect(cleared.spec.fontSize).toBeUndefined()
    expect('fontSize' in cleared.spec).toBe(false)
    expect(cleared.stripDevice!.meta?.term_fontSize).toBeUndefined()
    expect(getTerminalStripSpec(cleared.stripDevice!).fontSize).toBeUndefined()

    const reset = configureTerminalStrip(cleared.document, 'XF', { fontSize: 24 })
    expect(reset.stripDevice!.meta?.term_fontSize).toBe(24)
    const clearedByNull = configureTerminalStrip(reset.document, 'XF', {
      fontSize: null as unknown as number,
    })
    expect(clearedByNull.ok).toBe(true)
    expect(clearedByNull.spec.fontSize).toBeUndefined()
    expect(clearedByNull.stripDevice!.meta?.term_fontSize).toBeUndefined()
  })

  it('restores parameterized strips to the standard unit pitch without losing bridges', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X70',
      unitCount: 2,
      orientation: 'vertical',
    })
    const bridged = addTerminalBridge(
      created.document,
      'X70',
      '1L',
      '2L',
      'shorting_bar',
      '测试短接',
    )
    const legacy = structuredClone(bridged)
    const legacyDevice = legacy.devices.find((d) => d.id === created.stripDevice.id)!
    legacyDevice.width = 128
    legacyDevice.height = 94
    for (const port of legacyDevice.ports) {
      const unitIndex = port.id.startsWith('1') ? 0 : 1
      port.offset = Number(((24 + unitIndex * 30 + 15) / 94).toFixed(4))
    }
    legacyDevice.meta = {
      ...(legacyDevice.meta ?? {}),
      originalWidth: 128,
      originalHeight: 94,
    }

    const reset = Reflect.get(terminalPlugin, 'resetTerminalStripUnitPitch')
    expect(reset).toBeTypeOf('function')
    const result = reset(legacy, 'X70')

    expect(result.ok).toBe(true)
    expect(result.stripDevice.width).toBe(128)
    expect(result.stripDevice.height).toBe(174)
    expect(result.stripDevice.meta?.originalWidth).toBeUndefined()
    expect(result.stripDevice.meta?.originalHeight).toBeUndefined()
    expect(result.stripDevice.ports.map((p: { id: string }) => p.id)).toEqual([
      '1L',
      '1R',
      '2L',
      '2R',
    ])
    expect(result.stripDevice.bridges).toEqual([
      { fromPortId: '1L', toPortId: '2L', kind: 'shorting_bar', label: '测试短接' },
    ])
    const resetPitch =
      (result.stripDevice.ports.find((port: { id: string }) => port.id === '2L')!.offset -
        result.stripDevice.ports.find((port: { id: string }) => port.id === '1L')!.offset) *
      result.stripDevice.height
    expect(resetPitch).toBeCloseTo(70)
  })

  it('refuses to reset sheet interfaces and legacy non-parameterized terminals', () => {
    const legacy = structuredClone(SAMPLE_10KV_SECONDARY)
    const legacyDevice = legacy.devices.find((d) => d.tag === '1D')!
    legacyDevice.meta = { ...(legacyDevice.meta ?? {}), sheetInterface: true }

    const reset = Reflect.get(terminalPlugin, 'resetTerminalStripUnitPitch')
    expect(reset).toBeTypeOf('function')
    const result = reset(legacy, '1D')

    expect(result.ok).toBe(false)
    expect(result.document).toBe(legacy)
  })

  it('clears stale scale metadata when configuring a standard strip', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X70',
      unitCount: 2,
    })
    const scaled = structuredClone(created.document)
    const scaledDevice = scaled.devices.find((d) => d.id === created.stripDevice.id)!
    scaledDevice.meta = {
      ...(scaledDevice.meta ?? {}),
      originalWidth: 128,
      originalHeight: scaledDevice.height,
    }

    const result = configureTerminalStrip(scaled, 'X70', { unitCount: 3 })

    expect(result.ok).toBe(true)
    expect(result.stripDevice!.meta?.originalWidth).toBeUndefined()
    expect(result.stripDevice!.meta?.originalHeight).toBeUndefined()
  })

  it('infers legacy 1D spec as test vertical strip', () => {
    const dev1d = SAMPLE_10KV_SECONDARY.devices.find((d) => d.tag === '1D')!
    const spec = getTerminalStripSpec(dev1d)
    expect(spec.kind).toBe('test')
    expect(spec.orientation).toBe('vertical')
    expect(spec.unitCount).toBe(3)
    expect(spec.inCount).toBe(1)
    expect(spec.outCount).toBe(1)
    expect(spec.numbering).toEqual({ start: 1, prefix: '', step: 1 })
  })

  it('remaps wires and bridges losslessly on expand, multi-in/out, renumber, and orientation change', () => {
    const withBridge = addTerminalBridge(
      SAMPLE_10KV_SECONDARY,
      '1D',
      '1L',
      '2L',
      'shorting_bar',
      'CT短接',
    )
    const res = configureTerminalStrip(withBridge, '1D', {
      unitCount: 4,
      inCount: 2,
      outCount: 3,
      orientation: 'horizontal',
      numbering: { start: 11, prefix: 'XT', step: 2 },
      kind: 'test',
    })

    expect(res.ok).toBe(true)
    expect(res.stripDevice).toBeDefined()
    expect(res.stripDevice!.ports).toHaveLength(4 * (2 + 3))
    expect(res.stripDevice!.spec).toBe('UK-6N-TEST 2进3出')
    expect(res.stripDevice!.meta).toMatchObject({
      term_unitCount: 4,
      term_inCount: 2,
      term_outCount: 3,
      term_orientation: 'horizontal',
      term_numStart: 11,
      term_numPrefix: 'XT',
      term_numStep: 2,
      term_kind: 'test',
    })

    // First unit's 1L -> XT11L1, 1R -> XT11R1; second unit's 2L -> XT13L1, 2R -> XT13R1
    const view = inspectTerminalStrip(res.document, '1D')!
    expect(view.units.map((u) => u.number)).toEqual(['XT11', 'XT13', 'XT15', 'XT17'])
    expect(view.units[0].internalWires[0].wireLabel).toBe('A411')
    expect(view.units[0].externalWires[0].wireLabel).toBe('A411-M')
    expect(res.stripDevice!.bridges).toEqual([
      { fromPortId: 'XT11L1', toPortId: 'XT13L1', kind: 'shorting_bar', label: 'CT短接' },
    ])

    // Verify all ports are top/bottom in horizontal orientation
    expect(
      res
        .stripDevice!.ports.filter((p) => p.terminalSide === 'internal')
        .every((p) => p.side === 'top'),
    ).toBe(true)
    expect(
      res
        .stripDevice!.ports.filter((p) => p.terminalSide === 'external')
        .every((p) => p.side === 'bottom'),
    ).toBe(true)

    // Shrinking back to 2 units (unwired 3 & 4) succeeds
    const shrunk = configureTerminalStrip(res.document, '1D', {
      unitCount: 2,
      inCount: 1,
      outCount: 1,
    })
    expect(shrunk.ok).toBe(true)
    expect(shrunk.stripDevice!.ports).toHaveLength(4)
    expect(shrunk.stripDevice!.bridges).toEqual([
      { fromPortId: 'XT11L', toPortId: 'XT13L', kind: 'shorting_bar', label: 'CT短接' },
    ])

    // Unknown strip returns ok: false
    const missing = configureTerminalStrip(res.document, 'NO_SUCH_STRIP', { unitCount: 2 })
    expect(missing.ok).toBe(false)
    expect(missing.blockedPorts).toBeUndefined()
  })

  it('blocks shrink when reducing unitCount or inCount/outCount would drop wired ports', () => {
    // 1. Reduce unitCount on 1D (unit 2 is wired)
    const blockUnit = configureTerminalStrip(SAMPLE_10KV_SECONDARY, '1D', { unitCount: 1 })
    expect(blockUnit.ok).toBe(false)
    expect(blockUnit.document).toBe(SAMPLE_10KV_SECONDARY)
    expect(blockUnit.blockedPorts).toBeDefined()
    expect(blockUnit.blockedPorts!.length).toBeGreaterThanOrEqual(2)
    expect(blockUnit.blockedPorts!.map((p) => p.portId).sort()).toEqual(['2L', '2R'])
    expect(blockUnit.message).toContain('阻断缩容')

    // 2. Multi-in/out: wire the 2nd internal hole and 3rd external hole, then shrink inCount/outCount
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X2',
      unitCount: 2,
      inCount: 2,
      outCount: 3,
      kind: 'ground',
    })
    const wired = applyPatch(created.document, [
      {
        op: 'add_wire',
        wire: {
          id: 'w_in2',
          label: 'PE-IN2',
          source: { deviceId: 'dev_ta1', portId: 'S2' },
          target: { deviceId: created.stripDevice.id, portId: '1L2' },
          signalType: 'ground',
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'w_out3',
          label: 'PE-OUT3',
          source: { deviceId: created.stripDevice.id, portId: '1R3' },
          target: { deviceId: 'dev_ta1', portId: 'S1' },
          signalType: 'ground',
        },
      },
    ]).document

    const blockIn = configureTerminalStrip(wired, 'X2', { inCount: 1 })
    expect(blockIn.ok).toBe(false)
    expect(blockIn.blockedPorts).toHaveLength(1)
    expect(blockIn.blockedPorts![0]).toMatchObject({
      portId: '1L2',
      unitNumber: '1',
      side: 'internal',
      wireIds: ['w_in2'],
      wireLabels: ['PE-IN2'],
    })

    const blockOut = configureTerminalStrip(wired, 'X2', { outCount: 2 })
    expect(blockOut.ok).toBe(false)
    expect(blockOut.blockedPorts).toHaveLength(1)
    expect(blockOut.blockedPorts![0]).toMatchObject({
      portId: '1R3',
      unitNumber: '1',
      side: 'external',
      wireIds: ['w_out3'],
      wireLabels: ['PE-OUT3'],
    })

    // Original document untouched
    expect(inspectTerminalStrip(wired, 'X2')!.units[0].internalPortIds).toEqual(['1L1', '1L2'])
    expect(inspectTerminalStrip(wired, 'X2')!.units[0].externalPortIds).toEqual([
      '1R1',
      '1R2',
      '1R3',
    ])
  })

  it('drops bridges referencing removed empty ports when shrinking', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'X3', unitCount: 3 })
    const bridged = addTerminalBridge(created.document, 'X3', '1L', '3L', 'jumper')
    const shrunk = configureTerminalStrip(bridged, 'X3', { unitCount: 2 })
    expect(shrunk.ok).toBe(true)
    expect(shrunk.stripDevice!.bridges).toEqual([])
  })

  it('generates canvas SVG and data URL aligned with ports, orientation, and kind palette', () => {
    const cases: Array<{
      kind: 'feed_through' | 'test' | 'ground'
      color: string
      orientation: 'vertical' | 'horizontal'
    }> = [
      { kind: 'feed_through', color: '#475569', orientation: 'vertical' },
      { kind: 'test', color: '#d97706', orientation: 'horizontal' },
      { kind: 'ground', color: '#15803d', orientation: 'vertical' },
    ]

    for (const c of cases) {
      const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
        tag: `T_${c.kind}`,
        unitCount: 3,
        inCount: 2,
        outCount: 3,
        orientation: c.orientation,
        kind: c.kind,
        numbering: { start: 5, prefix: 'XT', step: 2 },
      })
      const dev = created.stripDevice
      const svg = buildTerminalStripSvg(dev)
      expect(svg).toContain('<svg')
      expect(svg).toContain(c.color)
      expect(svg).toContain('3位 · 2进3出')
      expect(svg).toContain(dev.tag)

      const circles = svg.match(/<circle /g) ?? []
      expect(circles).toHaveLength(dev.ports.length)

      for (const p of dev.ports) {
        expect(svg).toContain(`data-port-id="${p.id}"`)
        if (c.orientation === 'vertical') {
          const expectedY = Number((p.offset * dev.height).toFixed(2))
          expect(svg).toContain(`cy="${expectedY}"`)
        } else {
          const expectedX = Number((p.offset * dev.width).toFixed(2))
          expect(svg).toContain(`cx="${expectedX}"`)
        }
      }

      if (c.orientation === 'horizontal') {
        expect(svg).toContain('rotate(-90)')
      }

      const dataUrl = buildTerminalStripSvgDataUrl(dev)
      expect(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
      expect(decodeURIComponent(dataUrl.replace('data:image/svg+xml;charset=utf-8,', ''))).toBe(svg)
    }
  })

  it('renders explicit terminal number font size and auto-scales with unit pitch', () => {
    for (const orientation of ['vertical', 'horizontal'] as const) {
      const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
        tag: `X_FONT_${orientation}`,
        unitCount: 3,
        orientation,
      })
      const configured = configureTerminalStrip(created.document, created.stripDevice.tag, {
        fontSize: 18,
      })
      expect(configured.ok).toBe(true)
      const svg = buildTerminalStripSvg(configured.stripDevice!)
      expect(svg).toContain('font-size="18"')
      // 18px label → 26px pill height and a 28px-wide single-digit pill.
      expect(svg).toMatch(/width="28" height="26" rx="3"/)
      expect(svg).toMatch(/font-size="18"[^>]*>[0-9]+<\/text>/)
      // Header text stays bounded and readable (clamped to 13px).
      expect(svg).toContain('font-size="13"')
      expect(svg).not.toContain('font-size="9.5"')
    }

    for (const orientation of ['vertical', 'horizontal'] as const) {
      const auto = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
        tag: `X_AUTO_${orientation}`,
        unitCount: 3,
        orientation,
        unitPitch: 140,
      })
      expect(auto.stripDevice.meta?.term_fontSize).toBeUndefined()
      const svg = buildTerminalStripSvg(auto.stripDevice)
      // 10.5 × (140 / 70) = 21px, pill height 30px.
      expect(svg).toContain('font-size="21"')
      expect(svg).toContain('height="30"')
    }
  })
  it('parameterizes shorting groups per strip and round-trips through renderers', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'X22', unitCount: 22 })
    const res = setTerminalShortings(created.document, 'X22', [
      { units: [3, 4, 5] },
      { units: ['20', '21', '22'] },
    ])
    expect(res.ok).toBe(true)
    expect(res.errors).toEqual([])
    expect(res.addedBridgeCount).toBe(4)
    expect(res.removedBridgeCount).toBe(0)
    expect(res.message).toContain('3-4-5')
    const view = inspectTerminalStrip(res.document, 'X22')!
    expect(view.bridgeCount).toBe(4)
    expect(view.shortingGroupCount).toBe(2)
    expect(view.shortingGroups.map((g) => g.groupId)).toEqual([
      'sg:internal:3-4-5',
      'sg:internal:20-21-22',
    ])
    expect(view.shortingGroups[0].portIds).toEqual(['3L', '4L', '5L'])
    expect(view.shortingGroups[0].bridges.map((b) => [b.fromPortId, b.toPortId])).toEqual([
      ['3L', '4L'],
      ['4L', '5L'],
    ])
    expect(
      view.units
        .filter((u) => u.bridged)
        .map((u) => u.number)
        .join(','),
    ).toBe('3,4,5,20,21,22')
    expect(listTerminalStrips(res.document).find((s) => s.tag === 'X22')!.shortingGroupCount).toBe(
      2,
    )

    const svg = renderTerminalStripSvg(view)
    expect(svg).toContain('data-group-id="sg:internal:3-4-5"')
    expect(svg).toContain('data-units="20,21,22"')
    expect(svg.match(/class="term-short-group"/g)).toHaveLength(2)
    expect(svg).toContain('短接 2 组')
    // Both groups (rows 3-5 and 20-22) are independent, so both stay centred on x=380.
    const panelGroups = [...svg.matchAll(/<g class="term-short-group"[^>]*>(.*?)<\/g>/g)].map(
      (m) => m[1],
    )
    expect(panelGroups).toHaveLength(2)
    expect(panelGroups[0]).toContain('x1="380" y1="192" x2="380" y2="280"')
    expect(panelGroups[1]).toContain('x1="380" y1="940" x2="380" y2="1028"')
    const md = renderTerminalStripMarkdown(view)
    expect(md).toContain('短接 2 组')
    expect(md).toContain('**短接设定**')
    expect(md).toContain('- 3-4-5（柜内侧')
    const csv = renderTerminalStripCsv(view)
    expect(csv).toContain('短接组')
    expect(csv).toContain('20-21-22')
  })

  it('internal shorting bar 1-2 joins terminal units 1 and 2 into one net (like a wire)', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'X25', unitCount: 6 })
    const res = setTerminalShortings(created.document, 'X25', [{ units: ['1', '2'] }])
    expect(res.ok).toBe(true)
    const dev = res.document.devices.find((d) => d.tag === 'X25')!
    // One internal shorting_bar bridge between the internal ports (L = 柜内侧 / 内部).
    expect(dev.bridges).toEqual([
      { fromPortId: '1L', toPortId: '2L', kind: 'shorting_bar', groupId: 'sg:internal:1-2' },
    ])
    const before = buildNetlist(created.document)
    const after = buildNetlist(res.document)
    // Each terminal unit is one conductive piece: its internal and external
    // sides are equipotential, while separate units start disconnected.
    expect(before.portToNetId[`${dev.id}:1L`]).toBe(before.portToNetId[`${dev.id}:1R`])
    expect(before.portToNetId[`${dev.id}:2L`]).toBe(before.portToNetId[`${dev.id}:2R`])
    expect(before.portToNetId[`${dev.id}:1L`]).not.toBe(before.portToNetId[`${dev.id}:2L`])
    const net1 = after.portToNetId[`${dev.id}:1L`]
    expect(net1).toBe(after.portToNetId[`${dev.id}:2L`])
    // Joining the internal sides also joins both units' external sides.
    expect(net1).toBe(after.portToNetId[`${dev.id}:1R`])
    expect(net1).toBe(after.portToNetId[`${dev.id}:2R`])
    const merged = after.nets.find((n) => n.id === net1)!
    expect(merged.ports.map((p) => p.portId)).toEqual(expect.arrayContaining(['1L', '2L']))
    expect(after.summary.netCount).toBe(before.summary.netCount - 1)
  })

  it('hides the shorting overlay on the canvas unless that strip is focused', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'X27', unitCount: 4 })
    const res = setTerminalShortings(created.document, 'X27', [{ units: ['1', '2'] }])
    expect(res.ok).toBe(true)
    const dev = res.document.devices.find((d) => d.tag === 'X27')!
    const withOverlay = buildTerminalStripSvg(dev)
    const hidden = buildTerminalStripSvg(dev, { showShorting: false })
    expect(withOverlay).toContain('class="term-short-group"')
    expect(hidden).not.toContain('term-short-group')
    // Exports / PDF keep the default: shorting links are still drawn.
    expect(buildTerminalStripSvgDataUrl(dev)).toContain('term-short-group')
    const hiddenUrl = buildTerminalStripSvgDataUrl(dev, { showShorting: false })
    expect(decodeURIComponent(hiddenUrl)).not.toContain('term-short-group')
  })

  it('draws shorting groups as thick black links through the terminal number labels', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'X26', unitCount: 6 })
    const res = setTerminalShortings(created.document, 'X26', [
      { units: ['1', '2', '3'] },
      { units: [5, 6] },
    ])
    expect(res.ok).toBe(true)
    const dev = res.document.devices.find((d) => d.tag === 'X26')!
    const svg = buildTerminalStripSvg(dev)
    expect(svg).toContain(
      '<g class="term-short-group" data-group-id="sg:internal:1-2-3" data-units="1,2,3" data-side="internal" data-kind="shorting_bar">',
    )
    expect(svg).toContain('data-group-id="sg:internal:5-6"')
    const pill = (num: string) =>
      svg.match(
        new RegExp(
          `<rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="16" rx="3"[^>]*/>\\n<text[^>]*>${num}</text>`,
        ),
      )!
    const pillCenter = (num: string) => {
      const m = pill(num)
      return {
        x: Number(m[1]) + Number(m[3]) / 2,
        y: Number(m[2]) + 8,
      }
    }
    const centerX = dev.width / 2
    // Lane 0 is a thick black wire straight through the middle of the strip, joining the
    // number labels of terminals 1, 2 and 3 (not the screw holes on either side).
    expect(pillCenter('1').x).toBe(centerX)
    expect(svg).toContain(
      `<line x1="${centerX}" y1="${pillCenter('1').y}" x2="${centerX}" y2="${pillCenter('3').y}" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round"/>`,
    )
    // A second independent group (rows 5-6 do not overlap 1-3) also stays perfectly centred
    // on the strip; pairs are slightly thinner.
    expect(svg).toContain(
      `<line x1="${centerX}" y1="${pillCenter('5').y}" x2="${centerX}" y2="${pillCenter('6').y}" stroke="#0f172a" stroke-width="2.8" stroke-linecap="round"/>`,
    )
    // Only groups whose label ranges overlap get shifted into a parallel lane (4.5px right):
    // group 1-4 spans rows 1..4, so group 2-3 overlaps it and moves to lane 1.
    const overlap = setTerminalShortings(created.document, 'X26', [
      { units: ['1', '4'] },
      { units: ['2', '3'] },
    ])
    expect(overlap.ok).toBe(true)
    const svgOverlap = buildTerminalStripSvg(overlap.document.devices.find((d) => d.tag === 'X26')!)
    expect(svgOverlap).toContain(
      `<line x1="${centerX}" y1="${pillCenter('1').y}" x2="${centerX}" y2="${pillCenter('4').y}" stroke="#0f172a" stroke-width="2.8" stroke-linecap="round"/>`,
    )
    expect(svgOverlap).toContain(
      `<line x1="${centerX + 4.5}" y1="${pillCenter('2').y}" x2="${centerX + 4.5}" y2="${pillCenter('3').y}" stroke="#0f172a" stroke-width="2.8" stroke-linecap="round"/>`,
    )
    // Only one line per group, no dots and no links through the left/right screw columns.
    const groups = svg.match(/<g class="term-short-group"[^>]*>.*?<\/g>/g) ?? []
    expect(groups).toHaveLength(2)
    for (const g of groups) {
      expect(g.match(/<line /g)).toHaveLength(1)
      expect(g).not.toContain('<circle')
      expect(g).not.toContain('x1="11"')
      expect(g).not.toContain(`x1="${dev.width - 11}"`)
    }
    // The wire is drawn over the unit wiring, then the covered number labels are re-drawn on
    // top of it (white halo) so digits stay readable and the line seems to pass behind them.
    const shortIdx = svg.indexOf('<g class="term-short-group"')
    expect(svg.lastIndexOf('>3</text>')).toBeGreaterThan(shortIdx)
    expect(svg.lastIndexOf('>4</text>')).toBeLessThan(shortIdx)
    expect((svg.match(/>2<\/text>/g) ?? []).length).toBe(2)
    // Shorting links are black (like a wire), with no red accents anywhere.
    expect(svg).not.toContain('#dc2626')

    const createdH = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X27',
      unitCount: 6,
      orientation: 'horizontal',
    })
    const resH = setTerminalShortings(createdH.document, 'X27', [{ units: ['1', '2'] }])
    expect(resH.ok).toBe(true)
    const devH = resH.document.devices.find((d) => d.tag === 'X27')!
    const svgH = buildTerminalStripSvg(devH)
    const pillH = (num: string) =>
      svgH.match(
        new RegExp(
          `<rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="16" rx="3"[^>]*/>\\n<text[^>]*>${num}</text>`,
        ),
      )!
    const centerH = (num: string) => {
      const m = pillH(num)
      return { x: Number(m[1]) + Number(m[3]) / 2, y: Number(m[2]) + 8 }
    }
    expect(centerH('1').y).toBe(devH.height / 2)
    expect(svgH).toContain(
      `<line x1="${centerH('1').x}" y1="${devH.height / 2}" x2="${centerH('2').x}" y2="${devH.height / 2}" stroke="#0f172a" stroke-width="2.8" stroke-linecap="round"/>`,
    )
    const groupsH = svgH.match(/<g class="term-short-group"[^>]*>.*?<\/g>/g) ?? []
    expect(groupsH).toHaveLength(1)
    expect(groupsH[0]).not.toContain('y1="11"')
    expect(groupsH[0]).not.toContain(`y1="${devH.height - 11}"`)
  })

  it('rejects conflicting, unknown, tiny and duplicated shorting groups atomically', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'X23', unitCount: 10 })
    const conflict = setTerminalShortings(created.document, 'X23', [
      { units: [3, 4] },
      { units: [4, 5] },
    ])
    expect(conflict.ok).toBe(false)
    expect(conflict.errors.map((e) => e.code)).toContain('UNIT_CONFLICT')
    expect(conflict.document).toBe(created.document)
    expect(conflict.addedBridgeCount).toBe(0)
    expect(conflict.message).toBeTruthy()

    const unknown = setTerminalShortings(created.document, 'X23', [{ units: [9, 99] }])
    expect(unknown.ok).toBe(false)
    expect(unknown.errors[0].code).toBe('UNKNOWN_UNIT')
    expect(unknown.errors[0].availableUnits).toContain('10')

    const tiny = setTerminalShortings(created.document, 'X23', [{ units: [3] }])
    expect(tiny.ok).toBe(false)
    expect(tiny.errors[0].code).toBe('GROUP_TOO_SMALL')

    const dup = setTerminalShortings(created.document, 'X23', [{ units: [3, 3] }])
    expect(dup.ok).toBe(false)
    expect(dup.errors[0].code).toBe('DUPLICATE_UNIT')

    const badKind = setTerminalShortings(created.document, 'X23', [
      { units: [3, 4], kind: 'wire' as never },
    ])
    expect(badKind.ok).toBe(false)
    expect(badKind.errors[0].code).toBe('BAD_KIND')
    expect(inspectTerminalStrip(created.document, 'X23')!.bridgeCount).toBe(0)
  })

  it('removes, clears and parses shorting groups on either side', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'X24', unitCount: 12 })
    const parsed = parseTerminalShortingText('3 4 5; 20-22; XT6-XT8')
    expect(parsed.errors).toEqual([])
    expect(parsed.groups.map((g) => g.units)).toEqual([
      ['3', '4', '5'],
      ['20', '21', '22'],
      ['XT6', 'XT7', 'XT8'],
    ])
    expect(parseTerminalShortingText('abc-def').errors.length).toBeGreaterThan(0)

    // Hyphen-chained multi-unit lists (3+ segments) are parsed as literal unit lists.
    for (const [input, expected] of [
      ['5-6-7', ['5', '6', '7']],
      ['1-2-3', ['1', '2', '3']],
      ['XT3-XT4-XT5', ['XT3', 'XT4', 'XT5']],
      ['1-3-5', ['1', '3', '5']],
    ] as const) {
      const chained = parseTerminalShortingText(input)
      expect(chained.errors).toEqual([])
      expect(chained.groups.map((g) => g.units)).toEqual([expected])
    }

    // Existing 2-token range expansion and validation remain intact.
    expect(parseTerminalShortingText('3-5')).toEqual({
      groups: [{ units: ['3', '4', '5'] }],
      errors: [],
    })
    expect(parseTerminalShortingText('XT3-5')).toEqual({
      groups: [{ units: ['XT3', 'XT4', 'XT5'] }],
      errors: [],
    })
    expect(parseTerminalShortingText('5-3').errors.length).toBeGreaterThan(0)
    expect(parseTerminalShortingText('A3-B5').errors.length).toBeGreaterThan(0)

    const set1 = setTerminalShortings(
      created.document,
      'X24',
      parseTerminalShortingText('3 4 5').groups,
    )
    expect(set1.ok).toBe(true)
    const merged = setTerminalShortings(set1.document, 'X24', [
      ...getTerminalShortingGroups(set1.document, 'X24').map((g) => ({
        units: g.units,
        kind: g.kind,
        side: g.side,
        label: g.label,
      })),
      { units: [7, 8], side: 'external', kind: 'jumper', label: 'N短接' },
    ])
    expect(merged.ok).toBe(true)
    const view = inspectTerminalStrip(merged.document, 'X24')!
    expect(view.shortingGroups.map((g) => [g.groupId, g.side, g.kind])).toEqual([
      ['sg:internal:3-4-5', 'internal', 'shorting_bar'],
      ['sg:external:7-8', 'external', 'jumper'],
    ])
    expect(view.shortingGroups[1].portIds).toEqual(['7R', '8R'])
    expect(view.shortingGroups[1].label).toBe('N短接')
    expect(view.bridgeCount).toBe(3)
    expect(renderTerminalStripSvg(view)).toContain('data-side="external"')

    const removed = removeTerminalShorting(merged.document, 'X24', { units: ['5', '3', '4'] })
    expect(removed.ok).toBe(true)
    expect(removed.removedBridgeCount).toBe(2)
    expect(getTerminalShortingGroups(removed.document, 'X24').map((g) => g.groupId)).toEqual([
      'sg:external:7-8',
    ])
    const missing = removeTerminalShorting(removed.document, 'X24', {
      groupId: 'sg:internal:3-4-5',
    })
    expect(missing.ok).toBe(false)
    expect(missing.code).toBe('SHORTING_NOT_FOUND')
    const cleared = clearTerminalShortings(removed.document, 'X24')
    expect(cleared.devices.find((d) => d.tag === 'X24')!.bridges).toEqual([
      {
        fromPortId: '7R',
        toPortId: '8R',
        kind: 'jumper',
        groupId: 'sg:external:7-8',
        label: 'N短接',
      },
    ])
  })

  it('drives parameterized shorting through dsh tools with write guard', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-short-'))
    try {
      const file = join(dir, '10kv.elecanvs.json')
      await writeFile(file, JSON.stringify(SAMPLE_10KV_SECONDARY), 'utf8')
      const tools = new Map(createTerminalTools({ rootDir: dir }).map((t) => [t.name, t]))
      const shorting = tools.get('terminal_shorting')!
      expect(shorting.parameters.required).toEqual(['path', 'strip'])

      const created = (await tools.get('terminal_create')!.execute({
        path: '10kv.elecanvs.json',
        tag: 'X22',
        unitCount: 22,
        write: true,
        expectedHash: await fileHash(file),
      })) as { tag: string; written: boolean }
      expect(created.written).toBe(true)

      const setRes = (await shorting.execute({
        path: '10kv.elecanvs.json',
        strip: 'X22',
        action: 'set',
        text: '3 4 5; 20-22',
        write: true,
        expectedHash: await fileHash(file),
      })) as {
        ok: boolean
        written: boolean
        bridgeCount: number
        shortingGroupCount: number
        shortingGroups: Array<{ groupId: string; units: string[] }>
      }
      expect(setRes.ok).toBe(true)
      expect(setRes.written).toBe(true)
      expect(setRes.bridgeCount).toBe(4)
      expect(setRes.shortingGroupCount).toBe(2)
      expect(setRes.shortingGroups.map((g) => g.units.join('-'))).toEqual(['3-4-5', '20-21-22'])
      const persisted = JSON.parse(await readFile(file, 'utf8'))
      expect(inspectTerminalStrip(persisted, 'X22')!.shortingGroupCount).toBe(2)

      // Invalid update must not touch the file
      const before = await readFile(file, 'utf8')
      const invalid = (await shorting.execute({
        path: '10kv.elecanvs.json',
        strip: 'X22',
        action: 'set',
        groups: [{ units: ['3', '4'] }, { units: ['4', '5'] }],
        write: true,
        expectedHash: await fileHash(file),
      })) as { ok: boolean; written: boolean; code: string; errors: Array<{ code: string }> }
      expect(invalid).toMatchObject({ ok: false, written: false, code: 'SHORTING_INVALID' })
      expect(invalid.errors.map((e) => e.code)).toContain('UNIT_CONFLICT')
      expect(await readFile(file, 'utf8')).toBe(before)

      const added = (await shorting.execute({
        path: '10kv.elecanvs.json',
        strip: 'X22',
        action: 'add',
        groups: [{ units: ['10', '11'], side: 'external', kind: 'jumper' }],
      })) as { ok: boolean; written: boolean; shortingGroupCount: number }
      expect(added.ok).toBe(true)
      expect(added.written).toBe(false)
      expect(added.shortingGroupCount).toBe(3)

      const removed = (await shorting.execute({
        path: '10kv.elecanvs.json',
        strip: 'X22',
        action: 'remove',
        units: ['5', '4', '3'],
        write: true,
        expectedHash: await fileHash(file),
      })) as { ok: boolean; shortingGroupCount: number; removedBridgeCount: number }
      expect(removed.ok).toBe(true)
      expect(removed.removedBridgeCount).toBe(2)
      expect(removed.shortingGroupCount).toBe(1)

      const cleared = (await shorting.execute({
        path: '10kv.elecanvs.json',
        strip: 'X22',
        action: 'clear',
        write: true,
        expectedHash: await fileHash(file),
      })) as { ok: boolean; bridgeCount: number; shortingGroupCount: number }
      expect(cleared).toMatchObject({ ok: true, bridgeCount: 0, shortingGroupCount: 0 })

      // terminal_configure can set shorting together with the spec, atomically
      const configured = (await tools.get('terminal_configure')!.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        unitCount: 6,
        shorting: [{ units: ['1', '2', '3'] }],
        write: true,
        expectedHash: await fileHash(file),
      })) as { ok: boolean; written: boolean; shortingGroupCount?: number }
      expect(configured.ok).toBe(true)
      expect(configured.written).toBe(true)
      const afterCfg = JSON.parse(await readFile(file, 'utf8'))
      expect(
        inspectTerminalStrip(afterCfg, '1D')!.shortingGroups.map((g) => g.units.join('-')),
      ).toEqual(['1-2-3'])

      const badCfg = (await tools.get('terminal_configure')!.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        unitCount: 8,
        shorting: [{ units: ['1', '2'] }, { units: ['2', '3'] }],
        write: true,
        expectedHash: await fileHash(file),
      })) as { ok: boolean; written: boolean; code: string }
      expect(badCfg).toMatchObject({ ok: false, written: false, code: 'SHORTING_INVALID' })
      const afterBad = JSON.parse(await readFile(file, 'utf8'))
      expect(inspectTerminalStrip(afterBad, '1D')!.totalUnits).toBe(6)

      const missing = (await shorting.execute({
        path: '10kv.elecanvs.json',
        strip: 'NOPE',
        action: 'set',
        groups: [{ units: ['1', '2'] }],
      })) as { ok: boolean; code: string }
      expect(missing).toMatchObject({ ok: false, code: 'STRIP_NOT_FOUND' })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('validates and persists terminal_configure fontSize strictly in the dsh tool', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-font-'))
    try {
      const file = join(dir, '10kv.elecanvs.json')
      await writeFile(file, JSON.stringify(SAMPLE_10KV_SECONDARY), 'utf8')
      const tools = new Map(createTerminalTools({ rootDir: dir }).map((t) => [t.name, t]))
      const configure = tools.get('terminal_configure')!
      const props = configure.parameters.properties as Record<string, Record<string, unknown>>
      expect(props.fontSize).toMatchObject({ type: 'number', minimum: 8, maximum: 48 })

      for (const bad of [7, 49, Number.NaN, Number.POSITIVE_INFINITY]) {
        await expect(
          configure.execute({ path: '10kv.elecanvs.json', strip: '1D', fontSize: bad }),
        ).rejects.toThrow(/fontSize/)
      }
      // Invalid fontSize must never write the file.
      expect(
        JSON.parse(await readFile(file, 'utf8')).devices.find(
          (d: { tag: string }) => d.tag === '1D',
        )?.meta?.term_fontSize,
      ).toBeUndefined()

      const okRes = (await configure.execute({
        path: '10kv.elecanvs.json',
        strip: '1D',
        fontSize: 18,
        write: true,
        expectedHash: await fileHash(file),
      })) as { ok: boolean; written: boolean; spec: { fontSize?: number } }
      expect(okRes.ok).toBe(true)
      expect(okRes.written).toBe(true)
      expect(okRes.spec.fontSize).toBe(18)
      const persisted = JSON.parse(await readFile(file, 'utf8'))
      const strip = persisted.devices.find((d: { tag: string }) => d.tag === '1D')
      expect(strip?.meta?.term_fontSize).toBe(18)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
