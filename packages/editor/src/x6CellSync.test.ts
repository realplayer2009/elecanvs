import type { Graph } from '@antv/x6'
import { describe, expect, it, vi } from 'vitest'
import { applyGraphCellUpdatePlan } from './x6CellSync.js'

vi.mock('@antv/x6', () => ({
  Model: {
    fromJSON: ({ cells }: { cells: Array<{ id: string; shape: string }> }) => [...cells],
  },
}))

interface RecordedEvent {
  step: string
}

function createSyncMock() {
  const events: RecordedEvent[] = []
  const nodeViews = new Map<
    string,
    {
      translate: () => void
      resize: () => void
      rotate: () => void
    }
  >()
  const edgeViews = new Map<
    string,
    {
      updateTerminalProperties: (type: 'source' | 'target') => boolean
      update: () => void
    }
  >()

  const makeNode = (id: string, x: number, y: number, width: number, height: number) => {
    const pos = { x, y }
    const size = { width, height }
    let angle = 0
    const node = {
      id,
      shape: 'rect',
      isNode: () => true,
      isEdge: () => false,
      getPosition: () => ({ ...pos }),
      getSize: () => ({ ...size }),
      getAngle: () => angle,
      getBBox: () => ({ x: pos.x, y: pos.y, width: size.width, height: size.height }),
      setPosition: (nx: number, ny: number, opts?: { silent?: boolean }) => {
        events.push({ step: `${id}:pos:${opts?.silent ? 'silent' : 'loud'}:${nx},${ny}` })
        pos.x = nx
        pos.y = ny
      },
      setSize: (nw: number, nh: number, opts?: { silent?: boolean }) => {
        events.push({ step: `${id}:size:${opts?.silent ? 'silent' : 'loud'}:${nw}x${nh}` })
        size.width = nw
        size.height = nh
      },
      setProp: (key: string, value?: unknown, opts?: { silent?: boolean }) => {
        if (key === 'angle') {
          angle = Number(value)
          events.push({ step: `${id}:angle:${opts?.silent ? 'silent' : 'loud'}:${value}` })
          return
        }
        events.push({ step: `${id}:prop:${key}` })
      },
    }
    nodeViews.set(id, {
      translate: () => events.push({ step: `${id}:view.translate` }),
      resize: () => events.push({ step: `${id}:view.resize` }),
      rotate: () => events.push({ step: `${id}:view.rotate` }),
    })
    return node
  }

  const n1 = makeNode('n1', 0, 0, 60, 40)
  const n2 = makeNode('n2', 100, 0, 60, 40)
  const edge = {
    id: 'e1',
    shape: 'edge',
    isNode: () => false,
    isEdge: () => true,
    getSourceCellId: () => 'n1',
    getTargetCellId: () => 'n2',
    getRouter: () => ({ name: 'manhattan' }),
    getConnector: () => ({ name: 'normal' }),
    getLabels: () => [],
    setLabels: () => {},
    setPropByPath: () => {},
    setProp: (key: string) => events.push({ step: `e1:prop:${key}` }),
  }
  edgeViews.set('e1', {
    updateTerminalProperties: (type) => {
      events.push({ step: `e1:terminal:${type}` })
      return true
    },
    update: () => events.push({ step: 'e1:view.update' }),
  })

  const cells = new Map<string, unknown>([
    ['n1', n1],
    ['n2', n2],
    ['e1', edge],
  ])

  const graph = {
    options: { async: false },
    renderer: {
      schedule: {
        queue: {
          clearJobs: () => {},
          flushJobsSync: () => events.push({ step: 'flush' }),
          cancelScheduleJob: () => {},
        },
      },
    },
    model: {
      trigger: (event: string, args: { added?: unknown[]; removed?: unknown[] }) => {
        events.push({
          step: `model:${event}:added=${args.added?.length ?? 0},removed=${args.removed?.length ?? 0}`,
        })
      },
    },
    getCells: () => [...cells.values()],
    getNodes: () => [n1, n2],
    getEdges: () => [edge],
    getCellById: (id: string) => cells.get(id) ?? null,
    findViewByCell: (cell: { id: string }) =>
      nodeViews.get(cell.id) ?? edgeViews.get(cell.id) ?? null,
    startBatch: () => {},
    stopBatch: () => {},
    removeCells: () => {},
    removeCell: () => {},
  } as unknown as Graph

  return { graph, events }
}

describe('applyGraphCellUpdatePlan', () => {
  it('applies all node geometry silently, syncs transforms, invalidates ObstacleMap, then flushes props and routes edges once', () => {
    const { graph, events } = createSyncMock()

    applyGraphCellUpdatePlan(
      graph,
      {
        changedIds: ['n1', 'n2'],
        removedIds: [],
        changedCells: [
          { id: 'n1', shape: 'rect', x: 20, y: 30, width: 60, height: 40, attrs: { body: {} } },
          { id: 'n2', shape: 'rect', x: 160, y: 80, width: 80, height: 50 },
        ],
      },
      ['n1', 'n2'],
    )

    const steps = events.map((e) => e.step)
    expect(steps).toEqual([
      'n1:pos:silent:20,30',
      'n2:pos:silent:160,80',
      'n2:size:silent:80x50',
      'n1:view.translate',
      'n2:view.translate',
      'model:updated:added=0,removed=0',
      'n1:prop:attrs',
      'flush',
      // n2 changed size without attrs/ports update, so view.resize runs after flush.
      'n2:view.resize',
      'e1:terminal:source',
      'e1:terminal:target',
      'e1:view.update',
    ])
  })

  it('skips model updated event and view resize when geometry is unchanged', () => {
    const { graph, events } = createSyncMock()

    applyGraphCellUpdatePlan(
      graph,
      {
        changedIds: ['n1'],
        removedIds: [],
        changedCells: [
          { id: 'n1', shape: 'rect', x: 0, y: 0, width: 60, height: 40, attrs: { body: {} } },
        ],
      },
      [],
    )

    const steps = events.map((e) => e.step)
    expect(steps).toEqual(['n1:prop:attrs', 'flush'])
  })

  it('applies angle changes silently, rotates the view, and invalidates geometry once', () => {
    const { graph, events } = createSyncMock()

    applyGraphCellUpdatePlan(
      graph,
      {
        changedIds: ['n1'],
        removedIds: [],
        changedCells: [{ id: 'n1', shape: 'rect', x: 0, y: 0, width: 60, height: 40, angle: 90 }],
      },
      ['n1'],
    )

    const steps = events.map((e) => e.step)
    expect(steps).toEqual([
      'n1:angle:silent:90',
      'n1:view.rotate',
      'model:updated:added=0,removed=0',
      'flush',
      'e1:terminal:source',
      'e1:view.update',
    ])
  })

  it('skips view.resize when attrs were updated in the same batch', () => {
    const { graph, events } = createSyncMock()

    applyGraphCellUpdatePlan(
      graph,
      {
        changedIds: ['n2'],
        removedIds: [],
        changedCells: [
          { id: 'n2', shape: 'rect', x: 100, y: 0, width: 90, height: 50, attrs: { body: {} } },
        ],
      },
      ['n2'],
    )

    const steps = events.map((e) => e.step)
    expect(steps).toContain('n2:size:silent:90x50')
    expect(steps).toContain('model:updated:added=0,removed=0')
    expect(steps).not.toContain('n2:view.resize')
    expect(steps.at(-1)).toBe('e1:view.update')
  })

  it('skips props whose current value already matches the desired value', () => {
    const events: string[] = []
    const node = {
      id: 'n1',
      shape: 'rect',
      isNode: () => true,
      isEdge: () => false,
      getPosition: () => ({ x: 0, y: 0 }),
      getSize: () => ({ width: 60, height: 40 }),
      getBBox: () => ({ x: 0, y: 0, width: 60, height: 40 }),
      setPosition: () => {},
      setSize: () => {},
      prop: (key: string) => {
        if (key === 'attrs') return { body: { fill: '#fff' } }
        if (key === 'data') return { tag: 'KM1' }
        if (key === 'ports') return { items: [] }
        return undefined
      },
      setProp: (key: string) => events.push(`prop:${key}`),
    }
    const graph = {
      options: { async: false },
      renderer: {
        schedule: {
          queue: {
            clearJobs: () => {},
            flushJobsSync: () => events.push('flush'),
            cancelScheduleJob: () => {},
          },
        },
      },
      getCells: () => [node],
      getNodes: () => [node],
      getEdges: () => [],
      getCellById: (id: string) => (id === 'n1' ? node : null),
      findViewByCell: () => null,
      startBatch: () => {},
      stopBatch: () => {},
    } as unknown as Graph

    applyGraphCellUpdatePlan(
      graph,
      {
        changedIds: ['n1'],
        removedIds: [],
        changedCells: [
          {
            id: 'n1',
            shape: 'rect',
            x: 0,
            y: 0,
            width: 60,
            height: 40,
            attrs: { body: { fill: '#fff' } },
            data: { tag: 'KM1' },
            ports: { items: [] },
            markup: [{ tagName: 'rect' }],
          },
        ],
      },
      [],
    )

    expect(events).toEqual(['prop:markup', 'flush'])
  })

  it('skips unchanged props when X6 has normalized the store (defaults, port-group attrs, key order)', () => {
    const events: string[] = []
    const desiredAttrs = {
      body: { fill: 'transparent', stroke: 'none' },
      label: { text: 'KM1', refX: 50, refY: 50, fontSize: 14 },
    }
    const desiredPorts = {
      groups: { top: { position: 'top', attrs: { circle: { r: 4, magnet: true } } } },
      items: [{ id: 'p1', group: 'top', args: { x: 30, y: 0 } }],
    }
    const desiredCell = {
      id: 'n1',
      shape: 'rect',
      x: 0,
      y: 0,
      width: 60,
      height: 40,
      attrs: desiredAttrs,
      ports: desiredPorts,
      label: { position: { name: 'center' } },
      imageUrl: 'data:image/svg+xml;base64,AAA',
    }
    // X6 merges shape defaults into attrs, copies port-group attrs into each
    // port item and stores object keys in a different order.
    const storedAttrs = {
      label: { fontSize: 14, refY: 50, refX: 50, text: 'KM1', fill: '#000000' },
      body: { strokeWidth: 2, stroke: 'none', fill: 'transparent', refWidth: '100%' },
      text: { text: { position: { name: 'center' } } },
    }
    const storedPorts = {
      items: [
        {
          id: 'p1',
          group: 'top',
          args: { y: 0, x: 30 },
          attrs: { circle: { r: 4, magnet: true, stroke: '#333', strokeWidth: 1 } },
        },
      ],
      groups: { top: { attrs: { circle: { r: 4, magnet: true } }, position: 'top' } },
    }
    const node = {
      id: 'n1',
      shape: 'rect',
      isNode: () => true,
      isEdge: () => false,
      getPosition: () => ({ x: 0, y: 0 }),
      getSize: () => ({ width: 60, height: 40 }),
      getBBox: () => ({ x: 0, y: 0, width: 60, height: 40 }),
      setPosition: () => {},
      setSize: () => {},
      prop: (key: string) => {
        if (key === 'attrs') return storedAttrs
        if (key === 'ports') return storedPorts
        return undefined
      },
      setProp: (key: string) => events.push(`prop:${key}`),
    }
    const graph = {
      options: { async: false },
      renderer: {
        schedule: {
          queue: {
            clearJobs: () => {},
            flushJobsSync: () => events.push('flush'),
            cancelScheduleJob: () => {},
          },
        },
      },
      getCells: () => [node],
      getNodes: () => [node],
      getEdges: () => [],
      getCellById: (id: string) => (id === 'n1' ? node : null),
      findViewByCell: () => null,
      startBatch: () => {},
      stopBatch: () => {},
    } as unknown as Graph
    const previousCells = new Map([[desiredCell.id, desiredCell]])
    const plan = {
      changedIds: ['n1'],
      removedIds: [],
      changedCells: [{ ...desiredCell, x: 1 }],
    }

    applyGraphCellUpdatePlan(graph, plan, ['n1'], previousCells)
    expect(events).toEqual(['flush'])

    // Once the desired value changes (e.g. a style key is removed), the
    // normalized store must still be rewritten so stale values are cleared.
    events.length = 0
    const changedCell = {
      ...desiredCell,
      attrs: { body: { fill: 'transparent' }, label: desiredAttrs.label },
    }
    applyGraphCellUpdatePlan(
      graph,
      { changedIds: ['n1'], removedIds: [], changedCells: [changedCell] },
      ['n1'],
      previousCells,
    )
    expect(events).toContain('prop:attrs')
  })
})
