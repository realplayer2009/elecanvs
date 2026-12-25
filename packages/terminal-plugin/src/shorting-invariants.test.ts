import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY, buildNetlist } from '@elecanvs/ir'
import type { Device, ElecanvsDocument, TerminalBridge } from '@elecanvs/ir'
import {
  TERMINAL_SHORTING_DELETION_SCOPE,
  checkTerminalStrips,
  clearTerminalShortings,
  createTerminalStrip,
  setTerminalShortings,
} from './index.js'
import { createTerminalTools } from './dsh.js'

async function fileHash(path: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(path, 'utf8'))
    .digest('hex')
}

const LEGACY_BRIDGE: TerminalBridge = {
  fromPortId: '1L',
  toPortId: '2L',
  kind: 'shorting_bar',
  label: 'legacy bar',
}

const INTERNAL_JUMPER: TerminalBridge = {
  fromPortId: '2L',
  toPortId: '3L',
  kind: 'jumper',
  groupId: 'sg:internal:2-3',
  label: 'keep jumper',
}

const MANAGED_INTERNAL_BRIDGES: TerminalBridge[] = [
  {
    fromPortId: '3L',
    toPortId: '4L',
    kind: 'shorting_bar',
    groupId: 'sg:internal:3-4-5',
  },
  {
    fromPortId: '4L',
    toPortId: '5L',
    kind: 'shorting_bar',
    groupId: 'sg:internal:3-4-5',
  },
]

const EXTERNAL_BRIDGE: TerminalBridge = {
  fromPortId: '5R',
  toPortId: '6R',
  kind: 'shorting_bar',
  groupId: 'sg:external:5-6',
  label: 'external bar',
}

const UNMANAGED_GROUPED_BRIDGE: TerminalBridge = {
  fromPortId: '4L',
  toPortId: '6L',
  kind: 'shorting_bar',
  groupId: 'custom:keep',
  label: 'custom bar',
}

function mixedBridgeDocument(): { document: ElecanvsDocument; device: Device } {
  const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, { tag: 'X1', unitCount: 6 })
  const device = created.document.devices.find((d) => d.tag === 'X1')!
  device.bridges = [
    LEGACY_BRIDGE,
    INTERNAL_JUMPER,
    ...MANAGED_INTERNAL_BRIDGES,
    EXTERNAL_BRIDGE,
    UNMANAGED_GROUPED_BRIDGE,
  ]
  return { document: created.document, device }
}

function netId(document: ElecanvsDocument, deviceId: string, portId: string): string | undefined {
  return buildNetlist(document).portToNetId[`${deviceId}:${portId}`]
}

function withSingleSidedWires(
  document: ElecanvsDocument,
  device: Device,
  portIds: string[],
): ElecanvsDocument {
  const next = structuredClone(document)
  const peer: Device = {
    id: 'dev_shorting_peer',
    tag: 'PEER',
    symbolId: 'generic_component',
    name: '短接测试对端',
    category: '测试',
    width: 120,
    height: 80,
    x: 40,
    y: 40,
    ports: portIds.map((_, index) => ({
      id: `P${index + 1}`,
      label: `P${index + 1}`,
      side: 'right',
      offset: (index + 1) / (portIds.length + 1),
      electricalType: 'generic',
    })),
  }
  next.devices.push(peer)
  portIds.forEach((portId, index) => {
    next.wires.push({
      id: `w_shorting_${index + 1}`,
      label: `W${index + 1}`,
      source: { deviceId: peer.id, portId: `P${index + 1}` },
      target: { deviceId: device.id, portId },
      signalType: 'generic',
    })
  })
  return next
}

describe('terminal shorting bridge invariants', () => {
  it('clears only plugin-managed internal shorting bars and preserves every other bridge', () => {
    const { document, device } = mixedBridgeDocument()
    const before = buildNetlist(document)
    const cleared = clearTerminalShortings(document, 'X1')
    const clearedDevice = cleared.devices.find((d) => d.id === device.id)!
    const after = buildNetlist(cleared)

    expect(clearedDevice.bridges).toEqual([
      LEGACY_BRIDGE,
      INTERNAL_JUMPER,
      EXTERNAL_BRIDGE,
      UNMANAGED_GROUPED_BRIDGE,
    ])
    expect(device.bridges).toHaveLength(6)

    for (const [fromPortId, toPortId] of [
      ['1L', '2L'],
      ['2L', '3L'],
      ['5R', '6R'],
      ['4L', '6L'],
    ]) {
      expect(after.portToNetId[`${device.id}:${fromPortId}`]).toBe(
        after.portToNetId[`${device.id}:${toPortId}`],
      )
      expect(before.portToNetId[`${device.id}:${fromPortId}`]).toBe(
        before.portToNetId[`${device.id}:${toPortId}`],
      )
    }

    expect(after.portToNetId[`${device.id}:3L`]).not.toBe(after.portToNetId[`${device.id}:4L`])
    // The retained 4L-6L and 5R-6R bridges still join units 4/5/6 through
    // their internal/external terminal-unit continuity.
    expect(after.portToNetId[`${device.id}:4L`]).toBe(after.portToNetId[`${device.id}:5L`])
    expect(netId(cleared, device.id, '3L')).not.toBe(netId(cleared, device.id, '5L'))
  })

  it('preserves terminal ERC when non-target bridges still cover every wired unit', () => {
    const { document, device } = mixedBridgeDocument()
    const wired = withSingleSidedWires(document, device, ['1L', '3L', '4L', '5L', '6R'])
    expect(checkTerminalStrips(wired, 'X1')).toEqual([])

    const cleared = clearTerminalShortings(wired, 'X1')
    expect(checkTerminalStrips(cleared, 'X1')).toEqual([])
  })

  it('sets only managed internal bars without dropping legacy, external, jumper or custom bridges', () => {
    const { document, device } = mixedBridgeDocument()
    const result = setTerminalShortings(document, 'X1', [{ units: ['3', '4'] }])

    expect(result.ok).toBe(true)
    expect(result.removedBridgeCount).toBe(2)
    expect(result.addedBridgeCount).toBe(1)
    expect(result.preservedBridgeCount).toBe(4)
    expect(result.deletionScope).toBe(TERMINAL_SHORTING_DELETION_SCOPE)
    expect(result.message).toContain('保留 4 个其他桥')
    expect(result.document.devices.find((d) => d.id === device.id)!.bridges).toEqual([
      LEGACY_BRIDGE,
      INTERNAL_JUMPER,
      EXTERNAL_BRIDGE,
      UNMANAGED_GROUPED_BRIDGE,
      {
        fromPortId: '3L',
        toPortId: '4L',
        kind: 'shorting_bar',
        groupId: 'sg:internal:3-4',
      },
    ])
  })

  it('does not duplicate an existing external group outside the set deletion scope', () => {
    const { document, device } = mixedBridgeDocument()
    const result = setTerminalShortings(document, 'X1', [{ units: ['5', '6'], side: 'external' }])

    expect(result.ok).toBe(true)
    expect(result.removedBridgeCount).toBe(2)
    expect(result.addedBridgeCount).toBe(0)
    expect(result.preservedBridgeCount).toBe(4)
    expect(result.document.devices.find((d) => d.id === device.id)!.bridges).toEqual([
      LEGACY_BRIDGE,
      INTERNAL_JUMPER,
      EXTERNAL_BRIDGE,
      UNMANAGED_GROUPED_BRIDGE,
    ])
  })

  it('merges added groups without removing or rewriting any existing bridge', () => {
    const { document, device } = mixedBridgeDocument()
    const result = setTerminalShortings(document, 'X1', [{ units: ['1', '2'] }], {
      mode: 'merge',
    })

    expect(result.ok).toBe(true)
    expect(result.removedBridgeCount).toBe(0)
    expect(result.addedBridgeCount).toBe(1)
    expect(result.preservedBridgeCount).toBe(6)
    expect(result.deletionScope).toBe('none')
    expect(result.message).toContain('未删除任何既有桥')
    expect(result.document.devices.find((d) => d.id === device.id)!.bridges).toEqual([
      ...device.bridges!,
      {
        fromPortId: '1L',
        toPortId: '2L',
        kind: 'shorting_bar',
        groupId: 'sg:internal:1-2',
      },
    ])
  })

  it('drives dsh add as an incremental merge instead of reconstructing derived groups', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-short-invariants-'))
    try {
      const file = join(dir, 'mixed.elecanvs.json')
      const { document, device } = mixedBridgeDocument()
      await writeFile(file, JSON.stringify(document), 'utf8')
      const tool = createTerminalTools({ rootDir: dir }).find(
        (t) => t.name === 'terminal_shorting',
      )!
      const result = (await tool.execute({
        path: 'mixed.elecanvs.json',
        strip: 'X1',
        action: 'add',
        groups: [{ units: ['1', '2'] }],
        write: true,
        expectedHash: await fileHash(file),
      })) as {
        ok: boolean
        written: boolean
        removedBridgeCount: number
        addedBridgeCount: number
        preservedBridgeCount: number
        deletionScope: string
      }

      expect(result).toMatchObject({
        ok: true,
        written: true,
        removedBridgeCount: 0,
        addedBridgeCount: 1,
        preservedBridgeCount: 6,
        deletionScope: 'none',
      })
      const persisted = JSON.parse(await readFile(file, 'utf8')) as typeof document
      expect(persisted.devices.find((d) => d.id === device.id)!.bridges).toEqual([
        ...device.bridges!,
        {
          fromPortId: '1L',
          toPortId: '2L',
          kind: 'shorting_bar',
          groupId: 'sg:internal:1-2',
        },
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('reports the clear deletion scope and preserved bridge count through dsh', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-short-clear-'))
    try {
      const file = join(dir, 'mixed.elecanvs.json')
      const { document, device } = mixedBridgeDocument()
      await writeFile(file, JSON.stringify(document), 'utf8')
      const tool = createTerminalTools({ rootDir: dir }).find(
        (t) => t.name === 'terminal_shorting',
      )!
      const result = (await tool.execute({
        path: 'mixed.elecanvs.json',
        strip: 'X1',
        action: 'clear',
        write: true,
        expectedHash: await fileHash(file),
      })) as {
        ok: boolean
        bridgeCount: number
        removedBridgeCount: number
        preservedBridgeCount: number
        deletionScope: string
        message: string
      }

      expect(result).toMatchObject({
        ok: true,
        bridgeCount: 4,
        removedBridgeCount: 2,
        preservedBridgeCount: 4,
        deletionScope: TERMINAL_SHORTING_DELETION_SCOPE,
      })
      expect(result.message).toContain('保留 4 个其他桥')
      const persisted = JSON.parse(await readFile(file, 'utf8')) as typeof document
      expect(persisted.devices.find((d) => d.id === device.id)!.bridges).toEqual([
        LEGACY_BRIDGE,
        INTERNAL_JUMPER,
        EXTERNAL_BRIDGE,
        UNMANAGED_GROUPED_BRIDGE,
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
