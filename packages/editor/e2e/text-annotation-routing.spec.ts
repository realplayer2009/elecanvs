import { expect, test, type Page } from '@playwright/test'

async function importJsonDoc(
  page: Page,
  doc: Record<string, unknown>,
  readyCellId: string,
): Promise<void> {
  await page.locator('.tab-btn', { hasText: '导入导出' }).click()
  const input = page.locator('.io-file-button input[type="file"]')
  await input.setInputFiles({
    name: 'text-annotation-routing.elecanvs.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc), 'utf8'),
  })
  // If the default drawing is considered dirty, confirm replacement.
  const discard = page.getByRole('button', { name: /放弃并继续|Discard/ })
  if ((await discard.count()) > 0 && (await discard.isVisible())) {
    await discard.click()
  }
  await expect(page.locator(`.canvas-host .x6-node[data-cell-id="${readyCellId}"]`)).toBeVisible()
}

async function edgePassesThroughNode(page: Page, edgeId: string, nodeId: string): Promise<boolean> {
  return page.evaluate(
    ({ edgeId, nodeId }) => {
      const edgePath = document.querySelector(
        `.canvas-host .x6-edge[data-cell-id="${edgeId}"] path:not([stroke="transparent"])`,
      ) as SVGPathElement | null
      const nodeEl = document.querySelector(`.canvas-host .x6-node[data-cell-id="${nodeId}"]`)
      const body = (nodeEl?.querySelector('image') ??
        nodeEl?.querySelector('rect') ??
        nodeEl) as Element | null
      if (!edgePath || !body) return false
      const rect = body.getBoundingClientRect()
      const ctm = edgePath.getScreenCTM()
      if (!ctm) return false
      const total = edgePath.getTotalLength()
      for (let dist = 0; dist <= total; dist += 4) {
        const pt = edgePath.getPointAtLength(dist)
        const sx = pt.x * ctm.a + pt.y * ctm.c + ctm.e
        const sy = pt.x * ctm.b + pt.y * ctm.d + ctm.f
        if (
          sx > rect.x + 3 &&
          sx < rect.x + rect.width - 3 &&
          sy > rect.y + 3 &&
          sy < rect.y + rect.height - 3
        ) {
          return true
        }
      }
      return false
    },
    { edgeId, nodeId },
  )
}

async function anyEdgePassesThroughNode(page: Page, nodeId: string): Promise<boolean> {
  return page.evaluate((nodeId) => {
    const nodeEl = document.querySelector(`.canvas-host .x6-node[data-cell-id="${nodeId}"]`)
    const body = (nodeEl?.querySelector('image') ??
      nodeEl?.querySelector('rect') ??
      nodeEl) as Element | null
    if (!body) return false
    const rect = body.getBoundingClientRect()
    const paths = Array.from(
      document.querySelectorAll('.canvas-host .x6-edge path'),
    ) as SVGPathElement[]
    for (const edgePath of paths) {
      if (edgePath.getAttribute('stroke') === 'transparent') continue
      const ctm = edgePath.getScreenCTM()
      if (!ctm) continue
      const total = edgePath.getTotalLength()
      for (let dist = 0; dist <= total; dist += 4) {
        const pt = edgePath.getPointAtLength(dist)
        const sx = pt.x * ctm.a + pt.y * ctm.c + ctm.e
        const sy = pt.x * ctm.b + pt.y * ctm.d + ctm.f
        if (
          sx > rect.x + 3 &&
          sx < rect.x + rect.width - 3 &&
          sy > rect.y + 3 &&
          sy < rect.y + rect.height - 3
        ) {
          return true
        }
      }
    }
    return false
  }, nodeId)
}

function annotationDoc(annotationY: number) {
  return {
    schemaVersion: '0.1.0',
    id: 'text-annotation-routing',
    title: 'Text Annotation Routing Test',
    domain: 'hybrid',
    standard: 'GB/T 4728',
    metadata: {},
    devices: [
      {
        id: 'dev_a',
        tag: 'A1',
        symbolId: 'generic_component',
        name: 'Source',
        category: '柜内通用图元',
        x: 120,
        y: 260,
        width: 100,
        height: 60,
        ports: [{ id: 'R1', label: 'R1', side: 'right', offset: 0.5, electricalType: 'generic' }],
      },
      {
        id: 'dev_b',
        tag: 'B1',
        symbolId: 'generic_component',
        name: 'Target',
        category: '柜内通用图元',
        x: 560,
        y: 260,
        width: 100,
        height: 60,
        ports: [{ id: 'L1', label: 'L1', side: 'left', offset: 0.5, electricalType: 'generic' }],
      },
      {
        id: 'txt1',
        tag: 'TXT1',
        symbolId: 'text_annotation',
        // Auto-fitted annotation: 3 lines × 19 px + 8 px padding = 65 px tall,
        // so the y=250 box still spans the y=290 wire.
        name: '说明文字\n第二行\n第三行',
        category: '文字标注',
        x: 260,
        y: annotationY,
        width: 240,
        height: 60,
        ports: [],
        itemKind: 'annotation',
        meta: { fontSize: 14, color: '#334155', showBackground: true },
      },
    ],
    nets: [{ id: 'n1', name: 'SIG1', signalType: 'dc_control' }],
    wires: [
      {
        id: 'w1',
        label: 'L1',
        netId: 'n1',
        source: { deviceId: 'dev_a', portId: 'R1' },
        target: { deviceId: 'dev_b', portId: 'L1' },
        signalType: 'dc_control',
      },
    ],
    harnesses: [],
  }
}

test.describe('text annotation wire routing', () => {
  test('lets a wire run straight through an overlapping text annotation instead of detouring', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
    // Annotation spans y 250..310, crossing the horizontal wire at y 290.
    await importJsonDoc(page, annotationDoc(250), 'txt1')

    const wirePath = page.locator(
      '.canvas-host .x6-edge[data-cell-id="w1"] path:not([stroke="transparent"])',
    )
    await expect(wirePath).toHaveAttribute('d', /\S+/)
    // The wire must cross the text box instead of routing around it.
    await expect.poll(() => edgePassesThroughNode(page, 'w1', 'txt1')).toBe(true)
  })

  test('keeps the wire route unchanged while dragging a text annotation across it', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
    // Annotation starts above the wire (y 120..180).
    await importJsonDoc(page, annotationDoc(120), 'txt1')

    const wirePath = page.locator(
      '.canvas-host .x6-edge[data-cell-id="w1"] path:not([stroke="transparent"])',
    )
    const initialD = await wirePath.getAttribute('d')
    expect(initialD).toBeTruthy()

    const node = page.locator('.canvas-host .x6-node[data-cell-id="txt1"]')
    const box = await node.boundingBox()
    expect(box).not.toBeNull()
    if (!box) return
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2

    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx, cy + 150, { steps: 10 })
    // Live drag: the annotation now covers the wire, which must not detour.
    await expect.poll(() => wirePath.getAttribute('d')).toBe(initialD)
    await expect.poll(() => edgePassesThroughNode(page, 'w1', 'txt1')).toBe(true)
    await page.mouse.up()
    // After drop: still the exact same straight route.
    await expect.poll(() => wirePath.getAttribute('d')).toBe(initialD)
    await expect.poll(() => edgePassesThroughNode(page, 'w1', 'txt1')).toBe(true)
  })

  test('routes the interactive wire preview and the new wire straight through a text annotation', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
    await importJsonDoc(page, { ...annotationDoc(250), wires: [] }, 'txt1')

    const from = await page
      .locator('.canvas-host .x6-node[data-cell-id="dev_a"] [port="R1"]')
      .boundingBox()
    const to = await page
      .locator('.canvas-host .x6-node[data-cell-id="dev_b"] [port="L1"]')
      .boundingBox()
    expect(from).not.toBeNull()
    expect(to).not.toBeNull()
    if (!from || !to) return
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 })
    // While hovering the target port the X6 preview wire must already ignore
    // the text annotation's bounding box.
    await expect.poll(() => anyEdgePassesThroughNode(page, 'txt1')).toBe(true)
    await page.mouse.up()

    const created = page.locator('.canvas-host .x6-edge')
    await expect(created).toHaveCount(1)
    await expect
      .poll(async () => (await created.locator('path:not([stroke="transparent"])').first().getAttribute('d')) ?? '')
      .toMatch(/^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/)
    await expect.poll(() => anyEdgePassesThroughNode(page, 'txt1')).toBe(true)
    expect(errors).toEqual([])
  })
})
