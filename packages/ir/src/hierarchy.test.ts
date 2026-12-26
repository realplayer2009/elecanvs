import { describe, expect, it } from 'vitest'
import {
  addChildSheet,
  buildNetlist,
  detectSheetCycles,
  ensureSubdiagramInterfaceDevices,
  exportBomCsv,
  flattenSheetTree,
  getChildSheets,
  getInterfaceDevicesForChildSheet,
  getParentBlockDevices,
  getSheetAncestors,
  getSheetDescendants,
  getSheetTree,
  removeSheetPromoteChildren,
  removeSheetSubtree,
  resolveSubdiagramPortBindings,
  runErc,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  setSheetParent,
  traceConnectedComponent,
  tracePath,
  validateDocument,
  validateDocumentSchema,
  wrapDevicesAsSubdiagram,
  type Device,
  type ElecanvsDocument,
} from './index.js'

function makeDevice(overrides: Partial<Device> & { id: string; tag: string }): Device {
  return {
    symbolId: 'generic_component',
    name: overrides.tag,
    category: 'control',
    width: 80,
    height: 40,
    x: 0,
    y: 0,
    ports: [
      { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
    ],
    ...overrides,
  }
}

function makeBaseDoc(sheets?: ElecanvsDocument['sheets']): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-hier-test',
    title: 'Hierarchy Test',
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: {},
    ...(sheets ? { sheets } : {}),
    devices: [],
    nets: [],
    wires: [],
    harnesses: [],
  }
}

function makeThreeLevelDoc(): ElecanvsDocument {
  const doc = makeBaseDoc([
    { id: 'S_ROOT_B', name: 'Root B', order: 2, sheetKind: 'overview' },
    { id: 'S_ROOT_A', name: 'Root A', order: 1, sheetKind: 'overview' },
    { id: 'S_A2', name: 'Sub A2', parentSheetId: 'S_ROOT_A', order: 20, sheetKind: 'subdiagram' },
    { id: 'S_A1', name: 'Sub A1', parentSheetId: 'S_ROOT_A', order: 10, sheetKind: 'subdiagram' },
    { id: 'S_A3', name: 'Sub A3', parentSheetId: 'S_ROOT_A', sheetKind: 'subdiagram' },
    { id: 'S_A4', name: 'Sub A4', parentSheetId: 'S_ROOT_A', sheetKind: 'subdiagram' },
    { id: 'S_A1_D1', name: 'Detail A1-1', parentSheetId: 'S_A1', order: 2, sheetKind: 'detail' },
    { id: 'S_A1_D2', name: 'Detail A1-2', parentSheetId: 'S_A1', order: 1, sheetKind: 'detail' },
  ])
  doc.devices = [
    makeDevice({ id: 'D_BLK_A1', tag: 'U1', sheetId: 'S_ROOT_A', childSheetId: 'S_A1' }),
    makeDevice({ id: 'D_A1', tag: 'K1', sheetId: 'S_A1', childSheetId: 'S_A1_D1' }),
    makeDevice({ id: 'D_A1_D1', tag: 'R1', sheetId: 'S_A1_D1' }),
    makeDevice({ id: 'D_A2', tag: 'K2', sheetId: 'S_A2' }),
    makeDevice({ id: 'D_ROOT_B', tag: 'M1', sheetId: 'S_ROOT_B' }),
  ]
  doc.groups = [
    { id: 'G_A1', label: 'Group A1', sheetId: 'S_A1', x: 0, y: 0, width: 100, height: 100 },
  ]
  doc.powerBuses = [
    {
      id: 'PB_A1',
      tag: 'BUS1',
      name: '24V Bus',
      sheetId: 'S_A1',
      conductors: ['+24V'],
      signalType: 'power_24v',
      x: 0,
      y: 0,
      width: 200,
      height: 20,
    },
  ]
  doc.references = [
    {
      id: 'REF_IN',
      sheetId: 'S_ROOT_B',
      targetSheetId: 'S_A1',
      signal: 'SIG1',
      interfacePortId: 'P1',
      linkId: 'LNK-1',
      x: 0,
      y: 0,
      width: 60,
      height: 24,
    },
    {
      id: 'REF_OUT',
      sheetId: 'S_A1',
      targetSheetId: 'S_ROOT_B',
      signal: 'SIG1',
      linkId: 'LNK-1',
      x: 0,
      y: 0,
      width: 60,
      height: 24,
    },
  ]
  doc.wires = [
    {
      id: 'W_CROSS_A1',
      label: '101',
      source: { deviceId: 'D_A1', portId: 'P1' },
      target: { deviceId: 'D_A1_D1', portId: 'P1' },
      signalType: 'dc_control',
    },
    {
      id: 'W_ROOT_B',
      label: '201',
      source: { deviceId: 'D_ROOT_B', portId: 'P1' },
      target: { deviceId: 'D_ROOT_B', portId: 'P2' },
      signalType: 'dc_control',
    },
  ]
  return doc
}

describe('hierarchy schema fields', () => {
  it('accepts optional hierarchy fields on sheets, devices, and references', () => {
    const doc = makeThreeLevelDoc()
    expect(validateDocumentSchema(doc).valid).toBe(true)
    expect(validateDocument(doc).valid).toBe(true)
  })

  it('rejects invalid sheetKind, empty parentSheetId/childSheetId/linkId/interfacePortId, and non-finite order', () => {
    const badKind = makeBaseDoc([
      { id: 'S1', name: 'One', sheetKind: 'invalid' as unknown as 'overview' },
    ])
    expect(validateDocumentSchema(badKind).valid).toBe(false)

    const badParent = makeBaseDoc([{ id: 'S1', name: 'One', parentSheetId: '   ' }])
    expect(validateDocumentSchema(badParent).valid).toBe(false)

    const badOrder = makeBaseDoc([{ id: 'S1', name: 'One', order: Number.NaN }])
    expect(validateDocumentSchema(badOrder).valid).toBe(false)

    const badDevice = makeBaseDoc([{ id: 'S1', name: 'One' }])
    badDevice.devices = [makeDevice({ id: 'D1', tag: 'K1', childSheetId: '' })]
    expect(validateDocumentSchema(badDevice).valid).toBe(false)

    const badRef = makeBaseDoc([{ id: 'S1', name: 'One' }])
    badRef.references = [
      {
        id: 'R1',
        targetSheetId: 'S1',
        signal: 'A1',
        interfacePortId: ' ',
        linkId: '',
        x: 0,
        y: 0,
        width: 40,
        height: 20,
      },
    ]
    expect(validateDocumentSchema(badRef).valid).toBe(false)
  })
})

describe('flat backward-compatibility', () => {
  it('treats legacy flat sample documents as single-level roots', () => {
    const tree10kV = getSheetTree(SAMPLE_10KV_SECONDARY)
    expect(tree10kV.length).toBeGreaterThanOrEqual(1)
    expect(tree10kV.every((node) => node.depth === 0 && node.parentId === null)).toBe(true)
    expect(detectSheetCycles(SAMPLE_10KV_SECONDARY)).toEqual([])

    const treeCabinet = getSheetTree(SAMPLE_CABINET_WIRING)
    expect(treeCabinet.length).toBeGreaterThanOrEqual(1)
    expect(detectSheetCycles(SAMPLE_CABINET_WIRING)).toEqual([])
  })

  it('handles documents with omitted sheets property', () => {
    const doc = makeBaseDoc()
    doc.devices = [makeDevice({ id: 'D1', tag: 'K1' })]
    const tree = getSheetTree(doc)
    expect(tree).toHaveLength(1)
    expect(tree[0].sheet.id).toBe('S1')
    expect(tree[0].depth).toBe(0)
    expect(tree[0].parentId).toBeNull()
    expect(tree[0].itemCount).toBe(1)
    expect(getSheetAncestors(doc, 'S1').map((s) => s.id)).toEqual(['S1'])
    expect(getSheetDescendants(doc, 'S1')).toEqual([])
  })
})

describe('tree building, ordering, flattening, ancestors & descendants', () => {
  it('orders siblings by order then original index across 3 levels', () => {
    const doc = makeThreeLevelDoc()
    const tree = getSheetTree(doc)
    expect(tree.map((n) => n.sheet.id)).toEqual(['S_ROOT_A', 'S_ROOT_B'])

    const rootA = tree[0]
    expect(rootA.depth).toBe(0)
    expect(rootA.pathIds).toEqual(['S_ROOT_A'])
    expect(rootA.pathNames).toEqual(['Root A'])
    expect(rootA.itemCount).toBe(1)
    expect(rootA.children.map((n) => n.sheet.id)).toEqual(['S_A1', 'S_A2', 'S_A3', 'S_A4'])

    const subA1 = rootA.children[0]
    expect(subA1.depth).toBe(1)
    expect(subA1.parentId).toBe('S_ROOT_A')
    expect(subA1.pathIds).toEqual(['S_ROOT_A', 'S_A1'])
    expect(subA1.pathNames).toEqual(['Root A', 'Sub A1'])
    // D_A1 + G_A1 + PB_A1 + REF_OUT
    expect(subA1.itemCount).toBe(4)
    expect(subA1.children.map((n) => n.sheet.id)).toEqual(['S_A1_D2', 'S_A1_D1'])
    expect(subA1.children[1].depth).toBe(2)
    expect(subA1.children[1].pathIds).toEqual(['S_ROOT_A', 'S_A1', 'S_A1_D1'])
  })

  it('flattens tree in depth-first pre-order', () => {
    const doc = makeThreeLevelDoc()
    expect(flattenSheetTree(doc).map((n) => n.sheet.id)).toEqual([
      'S_ROOT_A',
      'S_A1',
      'S_A1_D2',
      'S_A1_D1',
      'S_A2',
      'S_A3',
      'S_A4',
      'S_ROOT_B',
    ])
  })

  it('computes breadcrumb ancestors and returns [] for missing sheet', () => {
    const doc = makeThreeLevelDoc()
    expect(getSheetAncestors(doc, 'S_A1_D1').map((s) => s.id)).toEqual([
      'S_ROOT_A',
      'S_A1',
      'S_A1_D1',
    ])
    expect(getSheetAncestors(doc, 'S_ROOT_B').map((s) => s.id)).toEqual(['S_ROOT_B'])
    expect(getSheetAncestors(doc, 'MISSING')).toEqual([])
  })

  it('computes descendants excluding self and returns [] for missing or leaf sheets', () => {
    const doc = makeThreeLevelDoc()
    expect(getSheetDescendants(doc, 'S_ROOT_A')).toEqual([
      'S_A1',
      'S_A2',
      'S_A3',
      'S_A4',
      'S_A1_D2',
      'S_A1_D1',
    ])
    expect(getSheetDescendants(doc, 'S_A1')).toEqual(['S_A1_D2', 'S_A1_D1'])
    expect(getSheetDescendants(doc, 'S_A1_D1')).toEqual([])
    expect(getSheetDescendants(doc, 'MISSING')).toEqual([])
  })

  it('returns direct child sheets and parent block devices', () => {
    const doc = makeThreeLevelDoc()
    expect(getChildSheets(doc, null).map((s) => s.id)).toEqual(['S_ROOT_A', 'S_ROOT_B'])
    expect(getChildSheets(doc, 'S_A1').map((s) => s.id)).toEqual(['S_A1_D2', 'S_A1_D1'])
    expect(getChildSheets(doc, 'MISSING')).toEqual([])

    const parents = getParentBlockDevices(doc, 'S_A1')
    expect(parents.map((d) => d.id)).toEqual(['D_BLK_A1'])
    // Returns cloned copy
    parents[0].tag = 'MUTATED'
    expect(doc.devices[0].tag).toBe('U1')
    expect(getParentBlockDevices(doc, 'MISSING')).toEqual([])
  })

  it('treats dangling parentSheetId safely as root', () => {
    const doc = makeBaseDoc([
      { id: 'S1', name: 'Root', order: 1 },
      { id: 'S2', name: 'Orphan', parentSheetId: 'NON_EXISTENT', order: 2 },
    ])
    const tree = getSheetTree(doc)
    expect(tree.map((n) => n.sheet.id)).toEqual(['S1', 'S2'])
    expect(tree[1].parentId).toBeNull()
    expect(tree[1].depth).toBe(0)
    expect(getChildSheets(doc, null).map((s) => s.id)).toEqual(['S1', 'S2'])
    expect(getSheetAncestors(doc, 'S2').map((s) => s.id)).toEqual(['S2'])
    expect(detectSheetCycles(doc)).toEqual([])
  })
})

describe('cycle detection and safety', () => {
  it('breaks parentSheetId cycles safely in tree/ancestor/descendant helpers and reports them', () => {
    const doc = makeBaseDoc([
      { id: 'S1', name: 'One', parentSheetId: 'S3', order: 1 },
      { id: 'S2', name: 'Two', parentSheetId: 'S1', order: 2 },
      { id: 'S3', name: 'Three', parentSheetId: 'S2', order: 3 },
      { id: 'S_SELF', name: 'Self', parentSheetId: 'S_SELF', order: 4 },
    ])

    const flat = flattenSheetTree(doc)
    expect(flat.map((n) => n.sheet.id).sort()).toEqual(['S1', 'S2', 'S3', 'S_SELF'])
    expect(getSheetAncestors(doc, 'S1').map((s) => s.id)).toHaveLength(3)
    expect(getSheetDescendants(doc, 'S1')).not.toContain('S1')
    expect(getSheetDescendants(doc, 'S1').sort()).toEqual(['S2', 'S3'])

    const cycles = detectSheetCycles(doc)
    const parentCycles = cycles.filter((c) => c.kind === 'sheet_parent_cycle')
    expect(parentCycles).toHaveLength(2)
    expect(parentCycles.some((c) => c.cycleSheetIds.length === 3)).toBe(true)
    expect(parentCycles.some((c) => c.cycleSheetIds.join(',') === 'S_SELF')).toBe(true)
  })

  it('detects device childSheetId composite-block ownership cycles', () => {
    const doc = makeBaseDoc([
      { id: 'SA', name: 'Sheet A' },
      { id: 'SB', name: 'Sheet B' },
      { id: 'SC', name: 'Sheet C' },
    ])
    doc.devices = [
      makeDevice({ id: 'DA', tag: 'UA', sheetId: 'SA', childSheetId: 'SB' }),
      makeDevice({ id: 'DB', tag: 'UB', sheetId: 'SB', childSheetId: 'SA' }),
      makeDevice({ id: 'DC', tag: 'UC', sheetId: 'SC', childSheetId: 'SC' }),
    ]

    const cycles = detectSheetCycles(doc)
    const deviceCycles = cycles.filter((c) => c.kind === 'device_child_cycle')
    expect(deviceCycles).toHaveLength(2)

    const ab = deviceCycles.find((c) => c.cycleSheetIds.length === 2)
    expect(ab?.cycleSheetIds.slice().sort()).toEqual(['SA', 'SB'])
    expect(ab?.deviceIds?.slice().sort()).toEqual(['DA', 'DB'])

    const self = deviceCycles.find((c) => c.cycleSheetIds.length === 1)
    expect(self?.cycleSheetIds).toEqual(['SC'])
    expect(self?.deviceIds).toEqual(['DC'])
  })

  it('reports no device_child_cycle for an acyclic chain', () => {
    const doc = makeThreeLevelDoc()
    expect(detectSheetCycles(doc)).toEqual([])
  })
})

describe('hierarchy mutations', () => {
  it('setSheetParent validates inputs, prevents cycles, and promotes to root', () => {
    const doc = makeThreeLevelDoc()

    expect(setSheetParent(doc, 'MISSING', 'S_ROOT_A').ok).toBe(false)
    expect(setSheetParent(doc, 'S_A1', '   ').ok).toBe(false)
    expect(setSheetParent(doc, 'S_A1', 'S_A1').ok).toBe(false)
    expect(setSheetParent(doc, 'S_A1', 'MISSING').ok).toBe(false)
    // Would create cycle S_ROOT_A -> S_A1 -> S_A1_D1 -> S_ROOT_A
    expect(setSheetParent(doc, 'S_ROOT_A', 'S_A1_D1').ok).toBe(false)

    const moved = setSheetParent(doc, 'S_A2', 'S_ROOT_B')
    expect(moved.ok).toBe(true)
    expect(moved.document.sheets?.find((s) => s.id === 'S_A2')?.parentSheetId).toBe('S_ROOT_B')
    // Original doc unchanged
    expect(doc.sheets?.find((s) => s.id === 'S_A2')?.parentSheetId).toBe('S_ROOT_A')

    const toRoot = setSheetParent(moved.document, 'S_A2', null)
    expect(toRoot.ok).toBe(true)
    expect(toRoot.document.sheets?.find((s) => s.id === 'S_A2')?.parentSheetId).toBeUndefined()
  })

  it('addChildSheet assigns parentSheetId and sheetKind and validates parent', () => {
    const doc = makeBaseDoc([{ id: 'S1', name: 'Overview', sheetKind: 'overview' }])

    expect(addChildSheet(doc, 'MISSING', { name: 'Bad' }).ok).toBe(false)
    expect(addChildSheet(doc, '  ', { name: 'Bad' }).ok).toBe(false)

    const added = addChildSheet(doc, 'S1', { name: 'Driver Sub', sheetKind: 'subdiagram' })
    expect(added.ok).toBe(true)
    expect(added.sheet?.parentSheetId).toBe('S1')
    expect(added.sheet?.sheetKind).toBe('subdiagram')
    expect(added.document.sheets?.find((s) => s.id === added.sheet?.id)).toEqual(added.sheet)

    const top = addChildSheet(added.document, null, { name: 'Overview 2', sheetKind: 'overview' })
    expect(top.ok).toBe(true)
    expect(top.sheet?.parentSheetId).toBeUndefined()
    expect(top.sheet?.sheetKind).toBe('overview')
  })

  it('removeSheetSubtree removes subtree, owned items, incoming refs, wires, and clears parent childSheetId', () => {
    const doc = makeThreeLevelDoc()

    expect(removeSheetSubtree(doc, 'MISSING').ok).toBe(false)

    // Removing the only root subtree would leave 0 sheets
    const singleTree = makeBaseDoc([
      { id: 'R', name: 'Root' },
      { id: 'C', name: 'Child', parentSheetId: 'R' },
    ])
    expect(removeSheetSubtree(singleTree, 'R').ok).toBe(false)

    const res = removeSheetSubtree(doc, 'S_A1')
    expect(res.ok).toBe(true)
    expect(res.document.sheets?.map((s) => s.id)).not.toContain('S_A1')
    expect(res.document.sheets?.map((s) => s.id)).not.toContain('S_A1_D1')
    expect(res.document.sheets?.map((s) => s.id)).not.toContain('S_A1_D2')
    expect(res.document.sheets?.map((s) => s.id)).toContain('S_ROOT_A')
    expect(res.document.sheets?.map((s) => s.id)).toContain('S_A2')

    expect(res.document.devices.map((d) => d.id)).toEqual(['D_BLK_A1', 'D_A2', 'D_ROOT_B'])
    // Dangling childSheetId on surviving block device cleared
    expect(res.document.devices.find((d) => d.id === 'D_BLK_A1')?.childSheetId).toBeUndefined()
    expect(res.document.groups).toEqual([])
    expect(res.document.powerBuses).toEqual([])
    expect(res.document.references).toEqual([])
    expect(res.document.wires.map((w) => w.id)).toEqual(['W_ROOT_B'])
    expect(res.removed).toEqual({
      devices: 2,
      groups: 1,
      references: 1,
      powerBuses: 1,
      wires: 1,
      incomingReferences: 1,
    })
  })

  it('removeSheetPromoteChildren promotes children and clears dangling childSheetId', () => {
    const doc = makeThreeLevelDoc()

    expect(removeSheetPromoteChildren(doc, 'MISSING').ok).toBe(false)

    const oneSheet = makeBaseDoc([{ id: 'S1', name: 'Only' }])
    expect(removeSheetPromoteChildren(oneSheet, 'S1').ok).toBe(false)

    const res = removeSheetPromoteChildren(doc, 'S_A1')
    expect(res.ok).toBe(true)
    const remainingIds = res.document.sheets?.map((s) => s.id) ?? []
    expect(remainingIds).not.toContain('S_A1')
    expect(remainingIds).toContain('S_A1_D1')
    expect(remainingIds).toContain('S_A1_D2')
    expect(res.document.sheets?.find((s) => s.id === 'S_A1_D1')?.parentSheetId).toBe('S_ROOT_A')
    expect(res.document.sheets?.find((s) => s.id === 'S_A1_D2')?.parentSheetId).toBe('S_ROOT_A')
    expect(res.document.devices.find((d) => d.id === 'D_BLK_A1')?.childSheetId).toBeUndefined()
    expect(res.document.devices.find((d) => d.id === 'D_A1_D1')).toBeDefined()

    // Removing a root promotes its children to top-level (parentSheetId removed)
    const rootRemoved = removeSheetPromoteChildren(doc, 'S_ROOT_A')
    expect(rootRemoved.ok).toBe(true)
    expect(rootRemoved.document.sheets?.find((s) => s.id === 'S_A1')?.parentSheetId).toBeUndefined()
    expect(rootRemoved.document.sheets?.find((s) => s.id === 'S_A2')?.parentSheetId).toBeUndefined()
    expect(rootRemoved.document.sheets?.find((s) => s.id === 'S_A1_D1')?.parentSheetId).toBe('S_A1')
  })
})

function makeThreeLayerWiredDoc(): ElecanvsDocument {
  const doc = makeBaseDoc([
    { id: 'Overview', name: '总览', sheetKind: 'overview', order: 1 },
    { id: 'Cabinet', name: '控制柜', parentSheetId: 'Overview', sheetKind: 'subdiagram', order: 1 },
    {
      id: 'TempModule',
      name: '温控模块',
      parentSheetId: 'Cabinet',
      sheetKind: 'subdiagram',
      order: 1,
    },
  ])
  doc.nets = [
    { id: 'N_IN', name: 'VCC_IN', signalType: 'dc_control', voltage: 'DC24V' },
    { id: 'N_OUT', name: 'TEMP_OUT', signalType: 'io_signal' },
  ]
  doc.devices = [
    // Level 1: Overview
    makeDevice({
      id: 'SRC1',
      tag: 'G1',
      sheetId: 'Overview',
      x: 0,
      y: 0,
      ports: [{ id: 'OUT', label: '+', side: 'right', offset: 0.5, electricalType: 'generic' }],
    }),
    makeDevice({
      id: 'BLK_CAB',
      tag: 'U_CAB',
      sheetId: 'Overview',
      childSheetId: 'Cabinet',
      x: 200,
      y: 0,
      ports: [
        { id: 'IN1', label: 'IN1', side: 'left', offset: 0.5, electricalType: 'generic' },
        { id: 'OUT1', label: 'OUT1', side: 'right', offset: 0.5, electricalType: 'generic' },
      ],
    }),
    makeDevice({
      id: 'LED1',
      tag: 'HL1',
      sheetId: 'Overview',
      x: 420,
      y: 0,
      ports: [{ id: 'IN', label: 'IN', side: 'left', offset: 0.5, electricalType: 'generic' }],
    }),
    // Level 2: Cabinet
    makeDevice({
      id: 'IF_CAB_IN',
      tag: 'X_CAB_IN',
      symbolId: 'terminal_block',
      sheetId: 'Cabinet',
      ports: [{ id: '1', label: 'IN1', side: 'right', offset: 0.5, electricalType: 'terminal' }],
      meta: { sheetInterface: true, interfacePortId: 'IN1', parentDeviceId: 'BLK_CAB' },
    }),
    makeDevice({
      id: 'BLK_TEMP',
      tag: 'U_TEMP',
      sheetId: 'Cabinet',
      childSheetId: 'TempModule',
      ports: [
        { id: 'IN1', label: 'IN1', side: 'left', offset: 0.5, electricalType: 'generic' },
        { id: 'OUT1', label: 'OUT1', side: 'right', offset: 0.5, electricalType: 'generic' },
      ],
    }),
    makeDevice({
      id: 'IF_CAB_OUT',
      tag: 'X_CAB_OUT',
      symbolId: 'terminal_block',
      sheetId: 'Cabinet',
      ports: [{ id: '1', label: 'OUT1', side: 'left', offset: 0.5, electricalType: 'terminal' }],
      meta: { sheetInterface: true, interfacePortId: 'OUT1', parentDeviceId: 'BLK_CAB' },
    }),
    // Level 3: TempModule
    makeDevice({
      id: 'IF_TEMP_IN',
      tag: 'X_TMP_IN',
      symbolId: 'terminal_block',
      sheetId: 'TempModule',
      ports: [{ id: '1', label: 'IN1', side: 'right', offset: 0.5, electricalType: 'terminal' }],
      meta: { sheetInterface: true, interfacePortId: 'IN1' },
    }),
    makeDevice({
      id: 'R_LOAD',
      tag: 'R1',
      sheetId: 'TempModule',
      ports: [
        { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
        { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
      ],
    }),
    makeDevice({
      id: 'IF_TEMP_OUT',
      tag: 'X_TMP_OUT',
      symbolId: 'terminal_block',
      sheetId: 'TempModule',
      ports: [{ id: '1', label: 'OUT1', side: 'left', offset: 0.5, electricalType: 'terminal' }],
      meta: {
        sheetInterface: true,
        interfacePortId: 'OUT1',
        parentDeviceId: 'BLK_TEMP',
        interfaceChildPortId: '1',
      },
    }),
  ]
  doc.wires = [
    {
      id: 'W1',
      label: '101',
      netId: 'N_IN',
      source: { deviceId: 'SRC1', portId: 'OUT' },
      target: { deviceId: 'BLK_CAB', portId: 'IN1' },
      signalType: 'dc_control',
      gauge: '1.5mm²',
    },
    {
      id: 'W2',
      label: '102',
      netId: 'N_IN',
      source: { deviceId: 'IF_CAB_IN', portId: '1' },
      target: { deviceId: 'BLK_TEMP', portId: 'IN1' },
      signalType: 'dc_control',
      gauge: '1.5mm²',
    },
    {
      id: 'W3',
      label: '103',
      netId: 'N_IN',
      source: { deviceId: 'IF_TEMP_IN', portId: '1' },
      target: { deviceId: 'R_LOAD', portId: 'P1' },
      signalType: 'dc_control',
      gauge: '1.0mm²',
    },
    {
      id: 'W4',
      label: '201',
      netId: 'N_OUT',
      source: { deviceId: 'R_LOAD', portId: 'P2' },
      target: { deviceId: 'IF_TEMP_OUT', portId: '1' },
      signalType: 'io_signal',
      gauge: '1.0mm²',
    },
    {
      id: 'W5',
      label: '202',
      netId: 'N_OUT',
      source: { deviceId: 'BLK_TEMP', portId: 'OUT1' },
      target: { deviceId: 'IF_CAB_OUT', portId: '1' },
      signalType: 'io_signal',
      gauge: '1.5mm²',
    },
    {
      id: 'W6',
      label: '203',
      netId: 'N_OUT',
      source: { deviceId: 'BLK_CAB', portId: 'OUT1' },
      target: { deviceId: 'LED1', portId: 'IN' },
      signalType: 'io_signal',
      gauge: '1.5mm²',
    },
  ]
  return doc
}

describe('cross-level bindings, netlist, trace & hierarchy ERC', () => {
  it('merges 3-layer nested subdiagram ports into 1 equipotential net and traces through all layers', () => {
    const doc = makeThreeLayerWiredDoc()
    expect(validateDocument(doc).valid).toBe(true)

    const report = resolveSubdiagramPortBindings(doc)
    expect(report.bindings).toHaveLength(4)
    expect(report.brokenChildLinks).toEqual([])
    expect(report.unboundParentPorts).toEqual([])
    expect(report.orphanInterfaceDevices).toEqual([])
    expect(getInterfaceDevicesForChildSheet(doc, 'Cabinet').map((d) => d.id)).toEqual([
      'IF_CAB_IN',
      'IF_CAB_OUT',
    ])

    // Netlist: SRC1.OUT, BLK_CAB.IN1, IF_CAB_IN.1, BLK_TEMP.IN1, IF_TEMP_IN.1, R_LOAD.P1 share 1 net
    const netlist = buildNetlist(doc)
    const inNetId = netlist.portToNetId['SRC1:OUT']
    expect(inNetId).toBe('N_IN')
    expect(netlist.portToNetId['BLK_CAB:IN1']).toBe(inNetId)
    expect(netlist.portToNetId['IF_CAB_IN:1']).toBe(inNetId)
    expect(netlist.portToNetId['BLK_TEMP:IN1']).toBe(inNetId)
    expect(netlist.portToNetId['IF_TEMP_IN:1']).toBe(inNetId)
    expect(netlist.portToNetId['R_LOAD:P1']).toBe(inNetId)

    const inNet = netlist.nets.find((n) => n.id === inNetId)!
    expect(inNet.isCrossSheet).toBe(true)
    expect(inNet.sheetIds).toEqual(['Cabinet', 'Overview', 'TempModule'])
    expect(netlist.danglingPorts).toEqual([])

    // Trace from Level 1 source penetrates all 3 layers down to R_LOAD and back out to LED1
    const trace = traceConnectedComponent(doc, 'SRC1', 'OUT')
    expect(trace.deviceIds).toContain('BLK_CAB')
    expect(trace.deviceIds).toContain('IF_CAB_IN')
    expect(trace.deviceIds).toContain('BLK_TEMP')
    expect(trace.deviceIds).toContain('IF_TEMP_IN')
    expect(trace.deviceIds).toContain('R_LOAD')
    expect(trace.deviceIds).toContain('IF_TEMP_OUT')
    expect(trace.deviceIds).toContain('IF_CAB_OUT')
    expect(trace.deviceIds).toContain('LED1')
    expect(trace.wireIds).toEqual(['W1', 'W2', 'W3', 'W4', 'W5', 'W6'])
    expect(trace.hops.some((h) => !h.wireId && h.wireLabel?.startsWith('跨层级:'))).toBe(true)

    // Shortest path from SRC1 to R_LOAD penetrates Cabinet -> TempModule
    const path = tracePath(doc, 'SRC1', 'R_LOAD')
    expect(path).not.toBeNull()
    expect(path!.deviceIds).toEqual([
      'SRC1',
      'BLK_CAB',
      'IF_CAB_IN',
      'BLK_TEMP',
      'IF_TEMP_IN',
      'R_LOAD',
    ])
    expect(path!.wireIds).toEqual(['W1', 'W2', 'W3'])

    // Valid 3-layer diagram produces 0 ERC issues
    expect(runErc(doc)).toEqual([])
  })

  it('disambiguates multiple parent blocks sharing a child sheet via meta.parentDeviceId', () => {
    const doc = makeBaseDoc([
      { id: 'S_MAIN', name: 'Main' },
      { id: 'S_SHARED', name: 'Shared Sub' },
    ])
    doc.devices = [
      makeDevice({
        id: 'U1',
        tag: 'U1',
        sheetId: 'S_MAIN',
        childSheetId: 'S_SHARED',
        ports: [{ id: 'IN1', label: 'IN1', side: 'left', offset: 0.5, electricalType: 'generic' }],
      }),
      makeDevice({
        id: 'U2',
        tag: 'U2',
        sheetId: 'S_MAIN',
        childSheetId: 'S_SHARED',
        ports: [{ id: 'IN1', label: 'IN1', side: 'left', offset: 0.5, electricalType: 'generic' }],
      }),
      makeDevice({
        id: 'IF_EXPLICIT',
        tag: 'IF1',
        symbolId: 'terminal_block',
        sheetId: 'S_SHARED',
        ports: [{ id: '1', label: 'IN1', side: 'right', offset: 0.5, electricalType: 'terminal' }],
        meta: { interfacePortId: 'IN1', parentDeviceId: 'U2' },
      }),
      makeDevice({
        id: 'IF_AMBIGUOUS',
        tag: 'IF2',
        symbolId: 'terminal_block',
        sheetId: 'S_SHARED',
        ports: [{ id: '1', label: 'IN1', side: 'right', offset: 0.5, electricalType: 'terminal' }],
        meta: { interfacePortId: 'IN1' },
      }),
    ]

    const report = resolveSubdiagramPortBindings(doc)
    expect(report.bindings).toEqual([
      {
        parentDeviceId: 'U2',
        parentPortId: 'IN1',
        childSheetId: 'S_SHARED',
        interfaceDeviceId: 'IF_EXPLICIT',
        interfacePortId: '1',
      },
    ])
    expect(report.orphanInterfaceDevices.map((o) => o.deviceId)).toEqual(['IF_AMBIGUOUS'])
    expect(report.unboundParentPorts).toEqual([
      { parentDeviceId: 'U1', parentTag: 'U1', childSheetId: 'S_SHARED', portId: 'IN1' },
    ])
  })

  it('reports ERR_SHEET_CYCLE, ERR_BROKEN_CHILD_SHEET, and WARN_UNBOUND_SHEET_PORT via runErc', () => {
    // 1. parentSheetId cycle
    const parentCycleDoc = makeBaseDoc([
      { id: 'SA', name: 'A', parentSheetId: 'SB' },
      { id: 'SB', name: 'B', parentSheetId: 'SA' },
    ])
    expect(
      runErc(parentCycleDoc).some((i) => i.code === 'ERR_SHEET_CYCLE' && i.severity === 'error'),
    ).toBe(true)

    // 2. device childSheetId cycle
    const deviceCycleDoc = makeBaseDoc([
      { id: 'SA', name: 'A' },
      { id: 'SB', name: 'B' },
    ])
    deviceCycleDoc.devices = [
      makeDevice({ id: 'DA', tag: 'UA', sheetId: 'SA', childSheetId: 'SB', ports: [] }),
      makeDevice({ id: 'DB', tag: 'UB', sheetId: 'SB', childSheetId: 'SA', ports: [] }),
    ]
    const devCycleIssues = runErc(deviceCycleDoc)
    expect(
      devCycleIssues.some(
        (i) =>
          i.code === 'ERR_SHEET_CYCLE' &&
          i.severity === 'error' &&
          i.deviceIds.includes('DA') &&
          i.deviceIds.includes('DB'),
      ),
    ).toBe(true)

    // 3. Broken childSheetId
    const brokenDoc = makeBaseDoc([{ id: 'S1', name: 'Main' }])
    brokenDoc.devices = [
      makeDevice({
        id: 'D_BAD',
        tag: 'UBAD',
        sheetId: 'S1',
        childSheetId: 'NO_SUCH_SHEET',
        ports: [],
      }),
    ]
    expect(
      runErc(brokenDoc).some(
        (i) =>
          i.code === 'ERR_BROKEN_CHILD_SHEET' &&
          i.severity === 'error' &&
          i.deviceIds.includes('D_BAD'),
      ),
    ).toBe(true)

    // 4. Orphan interface port (warning) + unbound parent port when child already has an interface (info)
    const unboundDoc = makeBaseDoc([
      { id: 'S1', name: 'Main' },
      { id: 'S_SUB', name: 'Sub', parentSheetId: 'S1', sheetKind: 'subdiagram' },
      { id: 'S_EMPTY_STUB', name: 'Stub', parentSheetId: 'S1', sheetKind: 'subdiagram' },
    ])
    unboundDoc.devices = [
      makeDevice({
        id: 'U_SUB',
        tag: 'U1',
        sheetId: 'S1',
        childSheetId: 'S_SUB',
        ports: [
          {
            id: 'IN1',
            label: 'IN1',
            side: 'left',
            offset: 0.5,
            electricalType: 'generic',
            optional: true,
          },
          {
            id: 'IN2',
            label: 'IN2',
            side: 'left',
            offset: 0.8,
            electricalType: 'generic',
            optional: true,
          },
        ],
      }),
      makeDevice({
        id: 'U_STUB',
        tag: 'U2',
        sheetId: 'S1',
        childSheetId: 'S_EMPTY_STUB',
        ports: [
          {
            id: 'P1',
            label: 'P1',
            side: 'left',
            offset: 0.5,
            electricalType: 'generic',
            optional: true,
          },
        ],
      }),
      makeDevice({
        id: 'IF_OK',
        tag: 'X1',
        symbolId: 'terminal_block',
        sheetId: 'S_SUB',
        ports: [
          {
            id: '1',
            label: 'IN1',
            side: 'right',
            offset: 0.5,
            electricalType: 'terminal',
            optional: true,
          },
        ],
        meta: { interfacePortId: 'IN1' },
      }),
      makeDevice({
        id: 'IF_ORPHAN',
        tag: 'X2',
        symbolId: 'terminal_block',
        sheetId: 'S_SUB',
        ports: [
          {
            id: '1',
            label: 'BAD',
            side: 'right',
            offset: 0.5,
            electricalType: 'terminal',
            optional: true,
          },
        ],
        meta: { interfacePortId: 'MISSING_PORT' },
      }),
    ]
    const unboundIssues = runErc(unboundDoc)
    expect(
      unboundIssues.some(
        (i) =>
          i.code === 'WARN_UNBOUND_SHEET_PORT' &&
          i.severity === 'warning' &&
          i.deviceIds.includes('IF_ORPHAN'),
      ),
    ).toBe(true)
    // U_SUB.IN2 gets info because S_SUB already has interface devices
    expect(
      unboundIssues.some(
        (i) =>
          i.code === 'WARN_UNBOUND_SHEET_PORT' &&
          i.severity === 'info' &&
          i.deviceIds.includes('U_SUB'),
      ),
    ).toBe(true)
    // Empty stub S_EMPTY_STUB does NOT spam warnings/info
    expect(
      unboundIssues.some(
        (i) => i.code === 'WARN_UNBOUND_SHEET_PORT' && i.deviceIds.includes('U_STUB'),
      ),
    ).toBe(false)
  })

  it('wrapDevicesAsSubdiagram validates safely, preserves netlist connectivity, and passes validation & ERC', () => {
    const doc = makeBaseDoc([{ id: 'S1', name: 'Main', sheetKind: 'overview' }])
    doc.devices = [
      makeDevice({ id: 'EXT_L', tag: 'G1', sheetId: 'S1', x: 0, y: 100 }),
      makeDevice({ id: 'MID_1', tag: 'R1', sheetId: 'S1', x: 200, y: 100 }),
      makeDevice({ id: 'MID_2', tag: 'R2', sheetId: 'S1', x: 340, y: 100 }),
      makeDevice({ id: 'EXT_R', tag: 'HL1', sheetId: 'S1', x: 560, y: 100 }),
    ]
    doc.wires = [
      {
        id: 'W_L',
        label: '101',
        source: { deviceId: 'EXT_L', portId: 'P2' },
        target: { deviceId: 'MID_1', portId: 'P1' },
        signalType: 'dc_control',
        gauge: '1.5mm²',
      },
      {
        id: 'W_INT',
        label: '102',
        source: { deviceId: 'MID_1', portId: 'P2' },
        target: { deviceId: 'MID_2', portId: 'P1' },
        signalType: 'dc_control',
        gauge: '1.5mm²',
      },
      {
        id: 'W_R',
        label: '103',
        source: { deviceId: 'MID_2', portId: 'P2' },
        target: { deviceId: 'EXT_R', portId: 'P1' },
        signalType: 'dc_control',
        gauge: '1.5mm²',
      },
    ]
    doc.harnesses = [{ id: 'H1', tag: 'WH1', wireIds: ['W_L', 'W_INT'] }]

    // Validation rejections
    expect(wrapDevicesAsSubdiagram(doc, []).ok).toBe(false)
    expect(wrapDevicesAsSubdiagram(doc, ['NO_SUCH']).ok).toBe(false)

    const mixed = structuredClone(doc)
    mixed.sheets!.push({ id: 'S2', name: 'Other' })
    mixed.devices.find((d) => d.id === 'MID_2')!.sheetId = 'S2'
    expect(wrapDevicesAsSubdiagram(mixed, ['MID_1', 'MID_2']).ok).toBe(false)

    const snapshot = JSON.stringify(doc)
    const wrapped = wrapDevicesAsSubdiagram(doc, ['MID_1', 'MID_2'], {
      name: 'Resistor Stage',
      blockTag: 'SUB_R',
      blockName: '电阻级',
    })
    expect(wrapped.ok).toBe(true)
    expect(JSON.stringify(doc)).toBe(snapshot) // original doc untouched

    const nextDoc = wrapped.document
    expect(validateDocument(nextDoc).valid).toBe(true)

    const childSheet = nextDoc.sheets!.find((s) => s.id === wrapped.childSheetId)!
    expect(childSheet.parentSheetId).toBe('S1')
    expect(childSheet.sheetKind).toBe('subdiagram')
    expect(childSheet.name).toBe('Resistor Stage')

    const parentBlock = nextDoc.devices.find((d) => d.id === wrapped.parentDeviceId)!
    expect(parentBlock.symbolId).toBe('generic_component')
    expect(parentBlock.childSheetId).toBe(wrapped.childSheetId)
    expect(parentBlock.tag).toBe('SUB_R')
    expect(parentBlock.ports).toHaveLength(2)
    expect(parentBlock.ports.map((p) => p.side).sort()).toEqual(['left', 'right'])

    // End-to-end netlist connectivity preserved across wrapper boundary
    const beforeNet = buildNetlist(doc)
    const afterNet = buildNetlist(nextDoc)
    expect(afterNet.portToNetId['EXT_L:P2']).toBe(afterNet.portToNetId['MID_1:P1'])
    expect(afterNet.portToNetId['MID_2:P2']).toBe(afterNet.portToNetId['EXT_R:P1'])
    expect(afterNet.portToNetId['MID_1:P2']).toBe(afterNet.portToNetId['MID_2:P1'])
    expect(afterNet.summary.netCount).toBe(beforeNet.summary.netCount)

    // Trace penetrates into wrapped child sheet
    const path = tracePath(nextDoc, 'EXT_L', 'MID_2')
    expect(path).not.toBeNull()
    expect(path!.deviceIds).toContain(wrapped.parentDeviceId!)
    expect(path!.deviceIds).toContain('MID_1')
    expect(path!.deviceIds).toContain('MID_2')

    // Harness wireIds updated cleanly in place
    expect(nextDoc.harnesses[0].wireIds).toEqual(['W_L_ext', 'W_L_int', 'W_INT'])

    // No ERR_* issues and no false duplicate-wire-label warnings from splitting unlabeled-net wires
    const ercIssues = runErc(nextDoc)
    expect(ercIssues.filter((i) => i.code.startsWith('ERR_'))).toEqual([])
    expect(ercIssues.filter((i) => i.code === 'WARN_DUPLICATE_WIRE_LABEL')).toEqual([])
  })
})

describe('ensureSubdiagramInterfaceDevices', () => {
  function makeParentDoc(): ElecanvsDocument {
    const doc = makeBaseDoc([
      { id: 'S1', name: 'Main', sheetKind: 'overview' },
      { id: 'S2', name: 'Child', parentSheetId: 'S1', sheetKind: 'subdiagram' },
    ])
    doc.devices = [
      {
        ...makeDevice({ id: 'U1', tag: 'U1', sheetId: 'S1', x: 100, y: 80, childSheetId: 'S2' }),
        name: '控制器模块',
        ports: [
          { id: 'IN1', label: 'IN1', side: 'left', offset: 0.3, electricalType: 'generic' },
          { id: 'OUT1', label: 'OUT1', side: 'right', offset: 0.5, electricalType: 'generic' },
          { id: 'PE', label: 'PE', side: 'bottom', offset: 0.5, electricalType: 'ground' },
        ],
      },
      makeDevice({ id: 'R1', tag: 'R1', sheetId: 'S2', x: 120, y: 100 }),
    ]
    return doc
  }

  it('creates a bound interface device for every unbound parent port without touching the original doc', () => {
    const doc = makeParentDoc()
    const snapshot = JSON.stringify(doc)
    const res = ensureSubdiagramInterfaceDevices(doc, 'U1')
    expect(res.ok).toBe(true)
    expect(res.created).toHaveLength(3)
    expect(res.existing).toBe(0)
    expect(JSON.stringify(doc)).toBe(snapshot)

    const nextDoc = res.document
    expect(validateDocument(nextDoc).valid).toBe(true)
    const interfaces = getInterfaceDevicesForChildSheet(nextDoc, 'S2')
    expect(interfaces).toHaveLength(3)
    expect(interfaces.map((d) => d.meta?.interfacePortId).sort()).toEqual(['IN1', 'OUT1', 'PE'])
    for (const iface of interfaces) {
      expect(iface.symbolId).toBe('terminal_block')
      expect(iface.sheetId).toBe('S2')
      expect(iface.meta?.sheetInterface).toBe(true)
      expect(iface.meta?.parentDeviceId).toBe('U1')
      expect(iface.ports).toHaveLength(1)
    }
    const byPort = new Map(interfaces.map((d) => [String(d.meta?.interfacePortId), d]))
    expect(byPort.get('IN1')!.ports[0].side).toBe('right')
    expect(byPort.get('OUT1')!.ports[0].side).toBe('left')
    expect(byPort.get('PE')!.ports[0].side).toBe('top')

    const report = resolveSubdiagramPortBindings(nextDoc)
    expect(report.bindings).toHaveLength(3)
    expect(report.unboundParentPorts).toHaveLength(0)
    expect(report.orphanInterfaceDevices).toHaveLength(0)

    // Auto-placed nodes must not overlap the pre-existing child device.
    const existing = nextDoc.devices.find((d) => d.id === 'R1')!
    for (const iface of interfaces) {
      const overlaps =
        iface.x < existing.x + existing.width &&
        iface.x + iface.width > existing.x &&
        iface.y < existing.y + existing.height &&
        iface.y + iface.height > existing.y
      expect(overlaps).toBe(false)
    }
  })

  it('is idempotent and keeps already-bound ports untouched', () => {
    const first = ensureSubdiagramInterfaceDevices(makeParentDoc(), 'U1')
    expect(first.ok).toBe(true)
    const second = ensureSubdiagramInterfaceDevices(first.document, 'U1')
    expect(second.ok).toBe(true)
    expect(second.created).toHaveLength(0)
    expect(second.existing).toBe(3)
    expect(second.document).toBe(first.document)

    const partialDoc = makeParentDoc()
    partialDoc.devices.push({
      ...makeDevice({ id: 'if_existing', tag: 'IF_OLD', sheetId: 'S2', x: 40, y: 40 }),
      symbolId: 'terminal_block',
      name: 'U1.IN1',
      ports: [{ id: '1', label: 'IN1', side: 'right', offset: 0.5, electricalType: 'terminal' }],
      meta: { sheetInterface: true, interfacePortId: 'IN1', parentDeviceId: 'U1' },
    })
    const res = ensureSubdiagramInterfaceDevices(partialDoc, 'U1')
    expect(res.ok).toBe(true)
    expect(res.existing).toBe(1)
    expect(res.created.map((c) => c.parentPortId).sort()).toEqual(['OUT1', 'PE'])
    expect(res.document.devices.find((d) => d.id === 'if_existing')!.tag).toBe('IF_OLD')
  })

  it('rejects missing parents, unlinked modules and missing child sheets', () => {
    const doc = makeParentDoc()
    expect(ensureSubdiagramInterfaceDevices(doc, 'NOPE').ok).toBe(false)
    const unlinked = structuredClone(doc)
    delete unlinked.devices.find((d) => d.id === 'U1')!.childSheetId
    expect(ensureSubdiagramInterfaceDevices(unlinked, 'U1').ok).toBe(false)
    const broken = structuredClone(doc)
    broken.devices.find((d) => d.id === 'U1')!.childSheetId = 'MISSING'
    expect(ensureSubdiagramInterfaceDevices(broken, 'U1').ok).toBe(false)
  })

  it('supports empty child sheets and custom placement options', () => {
    const doc = makeParentDoc()
    doc.devices = doc.devices.filter((d) => d.id === 'U1')
    const res = ensureSubdiagramInterfaceDevices(doc, 'U1', {
      originX: 200,
      originY: 140,
      spacing: 60,
    })
    expect(res.ok).toBe(true)
    const created = res.document.devices.filter((d) => d.id !== 'U1')
    expect(created).toHaveLength(3)
    expect(Math.min(...created.map((d) => d.x))).toBeGreaterThanOrEqual(200)
    expect(Math.min(...created.map((d) => d.y))).toBe(140)
  })

  it('keeps read-only embedded subsheet views out of the BOM', () => {
    const doc = makeParentDoc()
    doc.devices.push({
      ...makeDevice({ id: 'view_1', tag: 'U1V', name: 'U1 · 内部图' }),
      symbolId: 'subsheet_view',
      meta: { subsheetView: { parentDeviceId: 'U1', targetSheetId: 'S2' } },
    })
    const csv = exportBomCsv(doc)
    expect(csv).not.toContain('subsheet_view')
    expect(csv).not.toContain('U1V')
    expect(csv).toContain('U1')
  })
})
