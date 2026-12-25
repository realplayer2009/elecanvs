import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { createTerminalTools } from './dsh.js'
import {
  addTerminalBridge,
  appendTerminals,
  autoRenumberTerminals,
  createTerminalStrip,
  getTerminalStripSpec,
  inspectTerminalStrip,
} from './index.js'

describe('terminal write invariants', () => {
  it('append inherits numbering, hole counts, orientation and kind while keeping existing ports', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X1',
      unitCount: 2,
      inCount: 2,
      outCount: 2,
      orientation: 'horizontal',
      numbering: { start: 5, prefix: 'XT', step: 5 },
      kind: 'test',
    })
    const originalDev = created.document.devices.find((d) => d.tag === 'X1')!
    originalDev.ports[0].id = 'custom-in'
    originalDev.ports[0].label = '备用'
    // Deliberately occupy the id that the next generated unit would otherwise take.
    originalDev.ports[1].id = 'XT15L1'

    const appended = appendTerminals(created.document, 'X1', 2, 'ground')
    const dev = appended.devices.find((d) => d.tag === 'X1')!
    const view = inspectTerminalStrip(appended, 'X1')!

    expect(view.units.map((u) => u.number)).toEqual(['XT5', 'XT10', 'XT15', 'XT20'])
    expect(view.units.map((u) => u.kind)).toEqual(['test', 'test', 'ground', 'ground'])
    expect(dev.ports).toHaveLength(16)
    expect(new Set(dev.ports.map((p) => p.id)).size).toBe(16)
    expect(dev.ports.find((p) => p.id === 'custom-in')?.label).toBe('备用')
    expect(dev.ports.find((p) => p.id === 'XT15L1')).toBeTruthy()
    expect(dev.ports.some((p) => p.id === 'XT15L1_2')).toBe(true)
    expect(dev.ports.every((p) => p.side === 'top' || p.side === 'bottom')).toBe(true)
    expect(view.units.every((u) => u.internalPortIds.length === 2)).toBe(true)
    expect(view.units.every((u) => u.externalPortIds.length === 2)).toBe(true)
    expect(getTerminalStripSpec(dev)).toMatchObject({
      unitCount: 4,
      inCount: 2,
      outCount: 2,
      orientation: 'horizontal',
      kind: 'test',
      numbering: { start: 5, prefix: 'XT', step: 5 },
    })
    // The source document is never mutated.
    expect(created.document.devices.find((d) => d.tag === 'X1')!.ports).toHaveLength(8)
  })

  it('append rejects invalid counts/kinds instead of silently clamping', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X2',
      unitCount: 1,
      kind: 'feed_through',
    })
    expect(() => appendTerminals(created.document, 'X2', 0)).toThrow(/1-32/)
    expect(() => appendTerminals(created.document, 'X2', 129)).toThrow(/1-32/)
    expect(() => appendTerminals(created.document, 'X2', 2.5)).toThrow(/1-32/)
    expect(() =>
      appendTerminals(created.document, 'X2', 1, 'bogus' as Parameters<typeof appendTerminals>[3]),
    ).toThrow(/未知端子类型/)
  })

  it('autoRenumber uses spec prefix/start/step and preserves ids, custom labels and bridges', () => {
    const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
      tag: 'X3',
      unitCount: 2,
      numbering: { start: 10, prefix: 'X', step: 5 },
      kind: 'test',
    })
    const bridged = addTerminalBridge(
      created.document,
      'X3',
      'X10L',
      'X15L',
      'shorting_bar',
      '短接',
    )
    const edited = structuredClone(bridged)
    const dev = edited.devices.find((d) => d.tag === 'X3')!
    dev.meta = {
      ...(dev.meta ?? {}),
      term_numStart: 20,
      term_numPrefix: 'Y',
      term_numStep: 2,
    }
    dev.ports.find((p) => p.id === 'X10L')!.label = '备用'
    const beforeIds = dev.ports.map((p) => p.id)
    const beforeBridges = structuredClone(dev.bridges)

    const renumbered = autoRenumberTerminals(edited, 'X3')
    const nextDev = renumbered.devices.find((d) => d.tag === 'X3')!
    const view = inspectTerminalStrip(renumbered, 'X3')!

    expect(view.units.map((u) => u.number)).toEqual(['Y20', 'Y22'])
    expect(view.units[0].kind).toBe('test')
    expect(nextDev.ports.map((p) => p.id)).toEqual(beforeIds)
    expect(nextDev.ports.find((p) => p.id === 'X10L')?.label).toBe('备用')
    expect(nextDev.ports.find((p) => p.id === 'X10R')?.label).toBe('Y20R')
    expect(nextDev.ports.find((p) => p.id === 'X15L')?.label).toBe('Y22L')
    expect(nextDev.ports.find((p) => p.id === 'X15R')?.label).toBe('Y22R')
    expect(nextDev.bridges).toEqual(beforeBridges)
    expect(view.bridgeCount).toBe(1)
    expect(nextDev.meta).toMatchObject({
      term_numStart: 20,
      term_numPrefix: 'Y',
      term_numStep: 2,
    })
  })
})

describe('terminal dsh argument validation', () => {
  it('publishes enum and integer bounds in the tool schema', () => {
    const tools = new Map(createTerminalTools({ rootDir: tmpdir() }).map((t) => [t.name, t]))
    const props = (name: string) =>
      tools.get(name)!.parameters.properties as Record<string, Record<string, unknown>>

    expect(props('terminal_append').count).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 32,
    })
    expect(props('terminal_append').kind.enum).toEqual([
      'feed_through',
      'test',
      'ground',
      'fuse',
      'disconnect',
      'double_level',
    ])
    expect(props('terminal_configure').unitCount).toMatchObject({ minimum: 1, maximum: 128 })
    expect(props('terminal_configure').unitPitch).toMatchObject({
      type: 'integer',
      minimum: 20,
      maximum: 500,
    })
    expect(props('terminal_configure').orientation.enum).toEqual(['vertical', 'horizontal'])
    expect(props('terminal_bridge').action.enum).toEqual(['add', 'remove'])
    expect(props('terminal_export').format.enum).toEqual(['svg', 'html', 'markdown', 'csv'])
  })

  it('rejects 0, 129, invalid enums and unknown formats before reading or writing the document', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-args-'))
    try {
      const file = join(dir, '10kv.elecanvs.json')
      const original = JSON.stringify(SAMPLE_10KV_SECONDARY, null, 2)
      await writeFile(file, original, 'utf8')
      const tools = new Map(createTerminalTools({ rootDir: dir }).map((t) => [t.name, t]))
      const invalid = { code: 'INVALID_ARGUMENT' }

      await expect(
        tools.get('terminal_append')!.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          count: 0,
          write: true,
        }),
      ).rejects.toMatchObject(invalid)
      await expect(
        tools.get('terminal_append')!.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          count: 129,
          write: true,
        }),
      ).rejects.toMatchObject(invalid)
      await expect(
        tools.get('terminal_append')!.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          count: 1,
          kind: 'not-a-kind',
          write: true,
        }),
      ).rejects.toMatchObject(invalid)
      await expect(
        tools.get('terminal_configure')!.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          unitCount: 129,
          write: true,
        }),
      ).rejects.toMatchObject(invalid)
      await expect(
        tools.get('terminal_configure')!.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          kind: 'fuse',
          write: true,
        }),
      ).rejects.toMatchObject(invalid)
      await expect(
        tools.get('terminal_create')!.execute({
          path: '10kv.elecanvs.json',
          tag: 'X99',
          unitCount: 0,
          write: true,
        }),
      ).rejects.toMatchObject(invalid)
      await expect(
        tools.get('terminal_bridge')!.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          action: 'merge',
          fromPortId: '1L',
          toPortId: '2L',
          write: true,
        }),
      ).rejects.toMatchObject(invalid)
      await expect(
        tools.get('terminal_bridge')!.execute({
          path: '10kv.elecanvs.json',
          strip: '1D',
          action: 'add',
          fromPortId: '1L',
          toPortId: '2L',
          kind: 'wire',
          write: true,
        }),
      ).rejects.toMatchObject(invalid)

      // Even with a missing file, the format is rejected before loadDoc (validation first).
      await expect(
        tools.get('terminal_export')!.execute({
          path: 'missing.elecanvs.json',
          strip: '1D',
          format: 'pdf',
        }),
      ).rejects.toMatchObject(invalid)

      expect(await readFile(file, 'utf8')).toBe(original)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
