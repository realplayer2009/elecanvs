import { describe, expect, it, vi } from 'vitest'
vi.mock('@antv/x6', () => ({
  Graph: class {
    static registerPortLabelLayout() {}
  },
  routerRegistry: { get: () => null, register: () => {} },
  Model: { fromJSON: () => ({}) },
}))

import { createSymbolRegistry } from '@elecanvs/symbols'
import type { Device } from '@elecanvs/ir'
import { deviceToX6Node } from './x6Adapter'

const CUSTOM_SYMBOL = {
  id: 'test_isolation_sensor',
  name: '隔离传感器',
  nameEn: 'Isolation Sensor',
  defaultTagPrefix: 'TIS',
  category: '自定义符号',
  domain: 'hybrid',
  standard: 'CUSTOM',
  width: 80,
  height: 60,
  accent: '#0f172a',
  svgBody: '<rect x="4" y="4" width="72" height="52" rx="4" data-marker="ISOLATION_A"/>',
  ports: [{ id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'signal_io' }],
}

function customDevice(): Device {
  return {
    id: 'dev_isolation_1',
    tag: 'TIS1',
    symbolId: CUSTOM_SYMBOL.id,
    name: CUSTOM_SYMBOL.name,
    category: CUSTOM_SYMBOL.category,
    width: CUSTOM_SYMBOL.width,
    height: CUSTOM_SYMBOL.height,
    x: 40,
    y: 60,
    ports: [{ id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'signal_io' }],
  }
}

describe('project-scoped symbol resolution', () => {
  it('deviceToX6Node uses the injected registry and ignores another registry', () => {
    const registryA = createSymbolRegistry()
    const registryB = createSymbolRegistry()
    expect(registryA.register(CUSTOM_SYMBOL).valid).toBe(true)
    expect(registryA.resolve(CUSTOM_SYMBOL.id)?.name).toBe(CUSTOM_SYMBOL.name)
    expect(registryB.resolve(CUSTOM_SYMBOL.id)).toBeUndefined()

    const device = customDevice()
    const nodeA = deviceToX6Node(device, {
      resolveSymbol: (id) => registryA.resolve(id),
    })
    const nodeB = deviceToX6Node(device, {
      resolveSymbol: (id) => registryB.resolve(id),
    })

    expect(typeof nodeA.imageUrl).toBe('string')
    expect(nodeA.imageUrl).toContain('data:image/svg+xml')
    expect(decodeURIComponent(String(nodeA.imageUrl))).toContain('ISOLATION_A')
    expect(nodeB.imageUrl).toBe('')
  })

  it('falls back to the shared built-in resolveSymbol when no option is passed', () => {
    const device: Device = {
      ...customDevice(),
      symbolId: 'coil',
      name: '线圈',
      ports: [],
    }
    const node = deviceToX6Node(device)
    expect(node.imageUrl).toContain('data:image/svg+xml')
  })
})
