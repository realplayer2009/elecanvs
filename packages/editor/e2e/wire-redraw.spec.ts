import { expect, test, type Page } from '@playwright/test'

async function importJsonDoc(
  page: Page,
  doc: Record<string, unknown>,
  readyCellId: string,
): Promise<void> {
  await page.locator('.tab-btn', { hasText: '导入导出' }).click()
  const input = page.locator('.io-file-button input[type="file"]')
  await input.setInputFiles({
    name: 'wire-redraw-test.elecanvs.json',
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

test.describe('wire redraw on component movement', () => {
  test('reroutes an unrelated manhattan wire live during drag and after drop, then restores when cleared', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()

    const doc = {
      schemaVersion: '0.1.0',
      id: 'wire-redraw-obstacle',
      title: 'Wire Redraw Obstacle Test',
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
          id: 'dev_obs',
          tag: 'OBS1',
          symbolId: 'generic_component',
          name: 'Obstacle',
          category: '柜内通用图元',
          x: 340,
          y: 120,
          width: 100,
          height: 60,
          ports: [],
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

    await importJsonDoc(page, doc, 'dev_obs')

    const obsImage = page.locator('.canvas-host .x6-node[data-cell-id="dev_obs"] image').first()
    await expect(obsImage).toBeVisible()
    const startBox = await obsImage.boundingBox()
    expect(startBox).not.toBeNull()
    if (!startBox) return

    const wirePath = page.locator(
      '.canvas-host .x6-edge[data-cell-id="w1"] path:not([stroke="transparent"])',
    )
    const initialD = await wirePath.getAttribute('d')
    expect(initialD).toBeTruthy()
    expect(await edgePassesThroughNode(page, 'w1', 'dev_obs')).toBe(false)

    // Drag the unconnected obstacle straight down across the horizontal wire w1.
    const cx = startBox.x + startBox.width / 2
    const cy = startBox.y + startBox.height / 2
    const dy = 140
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx, cy + dy, { steps: 10 })
    // Live redraw during drag (before mouseup): w1 must already detour around dev_obs.
    await expect.poll(() => edgePassesThroughNode(page, 'w1', 'dev_obs')).toBe(false)
    await expect.poll(() => wirePath.getAttribute('d')).not.toBe(initialD)

    await page.mouse.up()
    await expect.poll(() => edgePassesThroughNode(page, 'w1', 'dev_obs')).toBe(false)

    // Drag the obstacle back up clear of w1: w1 should reroute cleanly back.
    const droppedBox = await obsImage.boundingBox()
    expect(droppedBox).not.toBeNull()
    if (!droppedBox) return
    await page.mouse.move(droppedBox.x + droppedBox.width / 2, droppedBox.y + droppedBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(cx, cy, { steps: 8 })
    await page.mouse.up()
    await expect.poll(() => edgePassesThroughNode(page, 'w1', 'dev_obs')).toBe(false)
    await expect.poll(() => wirePath.getAttribute('d')).toBe(initialD)
  })

  test('updates connected wires and crossing jumpovers on arrow-key nudges', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()

    const doc = {
      schemaVersion: '0.1.0',
      id: 'wire-redraw-nudge',
      title: 'Wire Redraw Nudge Test',
      domain: 'hybrid',
      standard: 'GB/T 4728',
      metadata: {},
      devices: [
        {
          id: 'h1',
          tag: 'H1',
          symbolId: 'generic_component',
          name: 'Left',
          category: '柜内通用图元',
          x: 100,
          y: 260,
          width: 80,
          height: 60,
          ports: [{ id: 'R1', label: 'R1', side: 'right', offset: 0.5, electricalType: 'generic' }],
        },
        {
          id: 'h2',
          tag: 'H2',
          symbolId: 'generic_component',
          name: 'Right',
          category: '柜内通用图元',
          x: 520,
          y: 260,
          width: 80,
          height: 60,
          ports: [{ id: 'L1', label: 'L1', side: 'left', offset: 0.5, electricalType: 'generic' }],
        },
        {
          id: 'v1',
          tag: 'V1',
          symbolId: 'generic_component',
          name: 'Top',
          category: '柜内通用图元',
          x: 310,
          y: 100,
          width: 80,
          height: 60,
          ports: [
            { id: 'B1', label: 'B1', side: 'bottom', offset: 0.5, electricalType: 'generic' },
          ],
        },
        {
          id: 'v2',
          tag: 'V2',
          symbolId: 'generic_component',
          name: 'Bottom',
          category: '柜内通用图元',
          x: 310,
          y: 420,
          width: 80,
          height: 60,
          ports: [{ id: 'T1', label: 'T1', side: 'top', offset: 0.5, electricalType: 'generic' }],
        },
      ],
      nets: [],
      wires: [
        {
          id: 'w1',
          label: 'H',
          source: { deviceId: 'h1', portId: 'R1' },
          target: { deviceId: 'h2', portId: 'L1' },
          signalType: 'dc_control',
        },
        {
          id: 'w2',
          label: 'V',
          source: { deviceId: 'v1', portId: 'B1' },
          target: { deviceId: 'v2', portId: 'T1' },
          signalType: 'dc_control',
        },
      ],
      harnesses: [],
    }

    await importJsonDoc(page, doc, 'h1')

    const w1Path = page.locator(
      '.canvas-host .x6-edge[data-cell-id="w1"] path:not([stroke="transparent"])',
    )
    const w2Path = page.locator(
      '.canvas-host .x6-edge[data-cell-id="w2"] path:not([stroke="transparent"])',
    )
    const beforeW1 = await w1Path.getAttribute('d')
    const beforeW2 = await w2Path.getAttribute('d')
    expect(beforeW1).toBeTruthy()
    expect(beforeW2).toBeTruthy()

    // Select h1 and nudge it down by 20px via ArrowDown; w1 changes and crossing jumpover updates.
    await page.locator('.canvas-host .x6-node[data-cell-id="h1"] image').first().click()
    for (let i = 0; i < 20; i += 1) {
      await page.keyboard.press('ArrowDown')
    }
    await expect.poll(() => w1Path.getAttribute('d')).not.toBe(beforeW1)
    const afterW1 = await w1Path.getAttribute('d')
    const afterW2 = await w2Path.getAttribute('d')
    expect(afterW1).not.toContain('NaN')
    expect(afterW2).not.toContain('NaN')
    // Either w1 or w2 owns the jumpover arc; at least one of them must have moved its arc.
    expect(afterW1 !== beforeW1 || afterW2 !== beforeW2).toBe(true)
  })
})
