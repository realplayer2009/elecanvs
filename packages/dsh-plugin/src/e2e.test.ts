import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY, SAMPLE_ROBOTICS_HARNESS } from '@elecanvs/ir'
import { createElecanvsTools } from './index.js'

describe('elecanvs E2E AI agent workflow', () => {
  it('fixes 10kV CT ungrounded ERC warning via apply_patch and exports terminal strip + DXF', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-e2e-'))
    try {
      await writeFile(
        join(dir, '10kv.elecanvs.json'),
        JSON.stringify(SAMPLE_10KV_SECONDARY, null, 2),
        'utf8',
      )
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))

      // 1. Agent inspects ERC and discovers CT S2 ungrounded warning
      const ercBefore = (await tools
        .get('elecanvs_erc')!
        .execute({ path: '10kv.elecanvs.json' })) as {
        issues: Array<{ code: string }>
      }
      expect(ercBefore.issues.some((i) => i.code === 'WARN_CT_UNGROUNDED')).toBe(true)

      // 2. Agent previews, binds the returned hash, then applies structured patch with write=true
      const ops = [
        {
          op: 'add_device',
          device: {
            id: 'dev_pe_ct',
            tag: 'PE1',
            symbolId: 'ground_symbol',
            name: 'CT 二次保护接地',
            category: '端子与接地',
            width: 64,
            height: 54,
            x: 1050,
            y: 250,
            spec: 'PE',
            ports: [{ id: 'G', label: 'PE', side: 'top', offset: 0.5, electricalType: 'ground' }],
          },
        },
        {
          op: 'add_wire',
          wire: {
            id: 'w_ct_pe',
            label: 'N411-PE',
            netId: 'net_n411',
            source: { deviceId: 'dev_x1', portId: '2R' },
            target: { deviceId: 'dev_pe_ct', portId: 'G' },
            signalType: 'ground',
            gauge: '2.5mm²',
            color: 'GNYE',
          },
        },
      ]
      const preview = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        write: false,
        ops,
      })) as { hash: string }
      const patchRes = (await tools.get('elecanvs_apply_patch')!.execute({
        path: '10kv.elecanvs.json',
        write: true,
        expectedHash: preview.hash,
        ops,
      })) as { written: boolean; applied: number }
      expect(patchRes.written).toBe(true)
      expect(patchRes.applied).toBe(2)

      // 3. Re-run ERC — WARN_CT_UNGROUNDED must be resolved
      const ercAfter = (await tools
        .get('elecanvs_erc')!
        .execute({ path: '10kv.elecanvs.json' })) as {
        issues: Array<{ code: string }>
      }
      expect(ercAfter.issues.some((i) => i.code === 'WARN_CT_UNGROUNDED')).toBe(false)

      // 4. Generate terminal strip schedule containing the new PE1 ground jumper
      const stripRes = (await tools
        .get('elecanvs_terminal_strip')!
        .execute({ path: '10kv.elecanvs.json' })) as {
        csv: string
      }
      expect(stripRes.csv).toContain('N411-PE')
      expect(stripRes.csv).toContain('PE1')

      // 5. Export DXF contains PE1
      const dxfRes = (await tools
        .get('elecanvs_export_dxf')!
        .execute({ path: '10kv.elecanvs.json' })) as {
        dxf: string
      }
      expect(dxfRes.dxf).toContain('PE1')

      // 6. Verify persisted file on disk
      const persisted = JSON.parse(await readFile(join(dir, '10kv.elecanvs.json'), 'utf8'))
      expect(persisted.devices.some((d: { tag: string }) => d.tag === 'PE1')).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('fixes robotics CAN termination warning via apply_patch', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-e2e-rb-'))
    try {
      await writeFile(
        join(dir, 'robot.elecanvs.json'),
        JSON.stringify(SAMPLE_ROBOTICS_HARNESS, null, 2),
        'utf8',
      )
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((t) => [t.name, t]))

      const before = (await tools
        .get('elecanvs_erc')!
        .execute({ path: 'robot.elecanvs.json' })) as {
        issues: Array<{ code: string }>
      }
      expect(before.issues.some((i) => i.code === 'WARN_CAN_NO_TERMINATION')).toBe(true)

      const ops = [
        {
          op: 'add_device',
          device: {
            id: 'rb_rt1',
            tag: 'RT1',
            symbolId: 'can_terminator',
            name: 'CAN 120Ω 终端电阻',
            category: '机器人控制与驱动',
            width: 92,
            height: 64,
            x: 920,
            y: 225,
            spec: '120Ω',
            ports: [
              { id: 'H', label: 'H', side: 'left', offset: 0.35, electricalType: 'can_h' },
              { id: 'L', label: 'L', side: 'left', offset: 0.65, electricalType: 'can_l' },
            ],
          },
        },
        {
          op: 'add_wire',
          wire: {
            id: 'rw_term_h',
            label: 'CANH-T',
            netId: 'net_canh',
            source: { deviceId: 'rb_drv2', portId: 'CAN_H' },
            target: { deviceId: 'rb_rt1', portId: 'H' },
            signalType: 'can_bus',
            gauge: '0.5mm²',
          },
        },
        {
          op: 'add_wire',
          wire: {
            id: 'rw_term_l',
            label: 'CANL-T',
            netId: 'net_canl',
            source: { deviceId: 'rb_drv2', portId: 'CAN_L' },
            target: { deviceId: 'rb_rt1', portId: 'L' },
            signalType: 'can_bus',
            gauge: '0.5mm²',
          },
        },
      ]
      const preview = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'robot.elecanvs.json',
        write: false,
        ops,
      })) as { hash: string }
      const writeRes = (await tools.get('elecanvs_apply_patch')!.execute({
        path: 'robot.elecanvs.json',
        write: true,
        expectedHash: preview.hash,
        ops,
      })) as { written: boolean }
      expect(writeRes.written).toBe(true)

      const after = (await tools.get('elecanvs_erc')!.execute({ path: 'robot.elecanvs.json' })) as {
        issues: Array<{ code: string }>
      }
      expect(after.issues.some((i) => i.code === 'WARN_CAN_NO_TERMINATION')).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
