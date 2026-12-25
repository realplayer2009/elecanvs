import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

/**
 * DOM integration for the canvas engine (P2-6): mounts the real
 * `useElecanvsGraph` hook with a real AntV X6 graph through `harness.html`
 * (built as a second Vite entry, see `src/testHarness.tsx`) and asserts the
 * DOM contract the unit tests can only mock:
 *   - devices, port labels, tag/name labels and wires land in the DOM;
 *   - a document re-render updates cells in place (same graph, same node element);
 *   - removing a device drops its node, labels and wire from the DOM;
 *   - the overview LOD hides port labels and `full` restores them;
 *   - unmount disposes the graph and a remount gets a fresh instance.
 */

type Lod = 'full' | 'overview'

interface HarnessApi {
  render: (doc: unknown, options?: { lod?: Lod }) => void
  unmount: () => void
  mount: () => void
  graphId: () => number | null
  counts: () => { nodes: number; edges: number }
  syncCount: () => number
}

interface SampleDoc {
  id: string
  devices: Array<Record<string, unknown> & { id: string }>
  wires: Array<Record<string, unknown> & { id: string }>
  [key: string]: unknown
}

const CANVAS = '[data-testid="harness-canvas"]'

async function loadSample(): Promise<SampleDoc> {
  return JSON.parse(
    await readFile(new URL('../../../examples/cabinet-wiring.elecanvs.json', import.meta.url), 'utf8'),
  ) as SampleDoc
}

/** sb1 (2 ports) + u1 (9 ports) linked by w8 — small enough to assert exact DOM counts. */
function trimmedDoc(sample: SampleDoc, mutate?: (doc: SampleDoc) => void): SampleDoc {
  const doc: SampleDoc = {
    ...sample,
    id: 'graph-harness-test',
    title: 'Graph harness test',
    devices: sample.devices.filter((device) => device.id === 'sb1' || device.id === 'u1'),
    wires: sample.wires.filter((wire) => wire.id === 'w8'),
    nets: [],
    harnesses: [],
    groups: [],
    references: [],
    powerBuses: [],
  }
  mutate?.(doc)
  return doc
}

async function openHarness(page: Page): Promise<void> {
  await page.goto('/harness.html')
  await page.waitForFunction(
    () => Boolean((window as unknown as { __elecanvsHarness?: HarnessApi }).__elecanvsHarness),
  )
}

async function renderDoc(page: Page, doc: SampleDoc, lod?: Lod): Promise<void> {
  await page.evaluate(
    ([nextDoc, nextLod]) => {
      const api = (window as unknown as { __elecanvsHarness: HarnessApi }).__elecanvsHarness
      api.render(nextDoc, nextLod ? { lod: nextLod } : undefined)
    },
    [doc, lod] as const,
  )
}

function domSnapshot(page: Page) {
  return page.evaluate((canvas) => {
    const root = document.querySelector(canvas)
    return {
      graphId: (window as unknown as { __elecanvsHarness: HarnessApi }).__elecanvsHarness.graphId(),
      syncCount: (window as unknown as { __elecanvsHarness: HarnessApi }).__elecanvsHarness
        .syncCount(),
      counts: (window as unknown as { __elecanvsHarness: HarnessApi }).__elecanvsHarness.counts(),
      nodeIds: Array.from(root?.querySelectorAll('.x6-node') ?? []).map((node) =>
        node.getAttribute('data-cell-id'),
      ),
      edgeIds: Array.from(root?.querySelectorAll('.x6-edge') ?? []).map((edge) =>
        edge.getAttribute('data-cell-id'),
      ),
      portCount: root?.querySelectorAll('.x6-port').length ?? 0,
      portLabelCount: root?.querySelectorAll('.x6-port-label').length ?? 0,
      portLabelTexts: Array.from(root?.querySelectorAll('.x6-port-label') ?? []).map(
        (label) => label.textContent ?? '',
      ),
      tagText:
        root?.querySelector('.x6-node[data-cell-id="sb1__label_tag"]')?.textContent ?? null,
      nameText:
        root?.querySelector('.x6-node[data-cell-id="sb1__label_name"]')?.textContent ?? null,
      graphContainers: document.querySelectorAll('.x6-graph').length,
    }
  }, CANVAS)
}

test('renders devices, ports, labels and wires through the real X6 adapter', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const sample = await loadSample()
  const doc = trimmedDoc(sample)

  await openHarness(page)
  await renderDoc(page, doc)
  await expect(page.locator(`${CANVAS} .x6-node[data-cell-id="sb1"]`)).toBeVisible()
  await expect(page.locator(`${CANVAS} .x6-edge[data-cell-id="w8"]`)).toBeVisible()

  const snapshot = await domSnapshot(page)
  expect(snapshot.counts).toEqual({ nodes: 6, edges: 1 })
  expect(snapshot.nodeIds.sort()).toEqual(
    ['u1', 'sb1', 'u1__label_tag', 'u1__label_name', 'sb1__label_tag', 'sb1__label_name'].sort(),
  )
  expect(snapshot.edgeIds).toEqual(['w8'])
  // sb1 has 2 ports, u1 has 9 → 11 ports, each with a port label in full LOD.
  expect(snapshot.portCount).toBe(11)
  expect(snapshot.portLabelCount).toBe(11)
  expect(snapshot.portLabelTexts).toEqual(
    expect.arrayContaining(['1', '2', '3', '4', '5', '9', '10', '11', '12', '13', '14']),
  )
  expect(snapshot.tagText).toContain('SB1')
  expect(snapshot.nameText).toContain('风机启动按钮')
  expect(errors).toEqual([])
})

test('re-renders in place and drops removed devices from the DOM', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const sample = await loadSample()
  const doc = trimmedDoc(sample)

  await openHarness(page)
  await renderDoc(page, doc)
  await expect(page.locator(`${CANVAS} .x6-node[data-cell-id="sb1"]`)).toBeVisible()
  const before = await domSnapshot(page)
  await page.evaluate((canvas) => {
    ;(window as unknown as { __sb1?: Element | null }).__sb1 = document.querySelector(
      `${canvas} .x6-node[data-cell-id="sb1"]`,
    )
  }, CANVAS)

  // Same document shape, one tag changed: the adapter must patch the existing cell.
  const renamed = trimmedDoc(sample, (next) => {
    next.devices = next.devices.map((device) =>
      device.id === 'sb1' ? { ...device, tag: 'SB9' } : device,
    )
  })
  await renderDoc(page, renamed)
  await expect(page.locator(`${CANVAS} .x6-node[data-cell-id="sb1__label_tag"]`)).toContainText(
    'SB9',
  )
  const afterRename = await domSnapshot(page)
  expect(afterRename.graphId).toBe(before.graphId)
  expect(afterRename.syncCount).toBe(before.syncCount + 1)
  expect(afterRename.counts).toEqual({ nodes: 6, edges: 1 })
  const sameNode = await page.evaluate((canvas) => {
    const current = document.querySelector(`${canvas} .x6-node[data-cell-id="sb1"]`)
    return (window as unknown as { __sb1?: Element | null }).__sb1 === current
  }, CANVAS)
  expect(sameNode).toBe(true)

  // Removing sb1 drops the device node, both of its labels and the w8 edge.
  const withoutSb1 = trimmedDoc(sample, (next) => {
    next.devices = next.devices.filter((device) => device.id !== 'sb1')
    next.wires = []
  })
  await renderDoc(page, withoutSb1)
  await expect(page.locator(`${CANVAS} .x6-node[data-cell-id="sb1"]`)).toHaveCount(0)
  await expect(page.locator(`${CANVAS} .x6-edge[data-cell-id="w8"]`)).toHaveCount(0)
  const afterRemove = await domSnapshot(page)
  expect(afterRemove.counts).toEqual({ nodes: 3, edges: 0 })
  expect(afterRemove.nodeIds.sort()).toEqual(['u1', 'u1__label_name', 'u1__label_tag'].sort())
  expect(afterRemove.portCount).toBe(9)
  expect(afterRemove.portLabelCount).toBe(9)
  expect(errors).toEqual([])
})

test('overview LOD hides port labels while keeping nodes and wires; full restores them', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const sample = await loadSample()
  const doc = trimmedDoc(sample)

  await openHarness(page)
  await renderDoc(page, doc)
  await expect(page.locator(`${CANVAS} .x6-node[data-cell-id="sb1"]`)).toBeVisible()
  expect((await domSnapshot(page)).portLabelCount).toBe(11)

  await renderDoc(page, doc, 'overview')
  await expect
    .poll(async () => (await domSnapshot(page)).portLabelCount)
    .toBe(0)
  const overview = await domSnapshot(page)
  expect(overview.counts).toEqual({ nodes: 6, edges: 1 })
  expect(overview.portCount).toBe(11)
  expect(overview.edgeIds).toEqual(['w8'])

  await renderDoc(page, doc, 'full')
  await expect
    .poll(async () => (await domSnapshot(page)).portLabelCount)
    .toBe(11)
  expect((await domSnapshot(page)).graphId).toBe(overview.graphId)
  expect(errors).toEqual([])
})

test('unmount disposes the graph and remount creates a fresh instance', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const sample = await loadSample()
  const doc = trimmedDoc(sample)

  await openHarness(page)
  await renderDoc(page, doc)
  await expect(page.locator(`${CANVAS} .x6-node[data-cell-id="sb1"]`)).toBeVisible()
  const first = await domSnapshot(page)
  expect(first.graphId).not.toBeNull()

  await page.evaluate(() => {
    ;(window as unknown as { __elecanvsHarness: HarnessApi }).__elecanvsHarness.unmount()
  })
  await expect
    .poll(async () => (await domSnapshot(page)).graphContainers)
    .toBe(0)
  const afterUnmount = await domSnapshot(page)
  expect(afterUnmount.graphId).toBeNull()
  expect(afterUnmount.nodeIds).toEqual([])
  expect(afterUnmount.counts).toEqual({ nodes: 0, edges: 0 })

  // A late theme event after dispose must not throw (listener removed with the graph).
  await page.evaluate(() => {
    window.dispatchEvent(new Event('elecanvs-theme-change'))
  })
  await page.waitForTimeout(50)

  await page.evaluate(() => {
    ;(window as unknown as { __elecanvsHarness: HarnessApi }).__elecanvsHarness.mount()
  })
  await expect
    .poll(async () => (await domSnapshot(page)).graphContainers)
    .toBeGreaterThan(0)
  await renderDoc(page, doc)
  await expect(page.locator(`${CANVAS} .x6-node[data-cell-id="sb1"]`)).toBeVisible()
  const remounted = await domSnapshot(page)
  expect(remounted.graphId).not.toBeNull()
  expect(remounted.graphId).not.toBe(first.graphId)
  expect(remounted.counts).toEqual({ nodes: 6, edges: 1 })
  expect(errors).toEqual([])
})
