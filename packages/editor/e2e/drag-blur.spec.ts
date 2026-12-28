import { expect, test } from '@playwright/test'

test('node dragging stops when the window loses focus before mouseup', async ({ page }) => {
  const pageErrors: Error[] = []
  page.on('pageerror', (error) => pageErrors.push(error))
  await page.goto('/')
  const node = page.locator('.canvas-host .x6-node[data-cell-id="wb1"]')
  await expect(node).toBeVisible()
  const box = await node.boundingBox()
  expect(box).not.toBeNull()

  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 50, box!.y + box!.height / 2 + 25, {
    steps: 3,
  })
  const movedTransform = await node.getAttribute('transform')
  expect(movedTransform).not.toBe('translate(80,40)')

  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.move(box!.x + box!.width / 2 + 120, box!.y + box!.height / 2 + 80, {
    steps: 3,
  })
  await expect(node).toHaveAttribute('transform', movedTransform!)
  await page.mouse.up()

  const stoppedTransform = await node.getAttribute('transform')
  const stoppedBox = await node.boundingBox()
  expect(stoppedBox).not.toBeNull()
  await page.mouse.move(
    stoppedBox!.x + stoppedBox!.width / 2,
    stoppedBox!.y + stoppedBox!.height / 2,
  )
  await page.mouse.down()
  await page.mouse.move(
    stoppedBox!.x + stoppedBox!.width / 2 + 35,
    stoppedBox!.y + stoppedBox!.height / 2 + 20,
    { steps: 4 },
  )
  await page.mouse.up()
  await expect.poll(() => node.getAttribute('transform')).not.toBe(stoppedTransform)
  expect(pageErrors).toEqual([])
})

test('canvas panning stops when the window loses focus before mouseup', async ({ page }) => {
  await page.goto('/')
  const canvas = page.locator('.canvas-host')
  await expect(canvas.locator('.x6-node').first()).toBeVisible()
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  const viewport = canvas.locator('.x6-graph-svg-viewport')
  const before = await viewport.getAttribute('transform')

  await page.keyboard.down('Space')
  await page.mouse.move(box!.x + 20, box!.y + 20)
  await page.mouse.down()
  await page.mouse.move(box!.x + 80, box!.y + 60, { steps: 3 })
  const panned = await viewport.getAttribute('transform')
  expect(panned).not.toBe(before)

  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.move(box!.x + 140, box!.y + 100, { steps: 3 })
  await expect(viewport).toHaveAttribute('transform', panned!)
  await page.mouse.up()

  await expect(canvas).not.toHaveClass(/x6-graph-pannable/)
  await page.mouse.move(box!.x + 20, box!.y + 20)
  await page.mouse.down()
  await page.mouse.move(box!.x + 80, box!.y + 60, { steps: 3 })
  await page.mouse.up()
  await expect(viewport).toHaveAttribute('transform', panned!)
  await page.keyboard.up('Space')
})

test('generic component port dragging stops when the window loses focus before mouseup', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()
  const device = page
    .locator(
      '.canvas-host .x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])',
    )
    .first()
  const source = device.locator('[port="L1"]')
  const position = page.locator('.generic-port-card').first().locator('input[type="range"]')
  const initialPosition = await position.inputValue()
  const sourceBox = await source.boundingBox()
  const deviceBox = await device.boundingBox()
  expect(sourceBox).not.toBeNull()
  expect(deviceBox).not.toBeNull()
  const targetX = deviceBox!.x + deviceBox!.width * 0.2
  const targetY = deviceBox!.y + deviceBox!.height - 2

  await page.keyboard.down('Alt')
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2)
  await page.mouse.down()
  await page.mouse.move(targetX, targetY, { steps: 3 })

  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(position).not.toHaveValue(initialPosition)
  const movedPosition = await position.inputValue()
  await page.keyboard.up('Alt')
  await page.mouse.move(targetX + 100, targetY + 100, { steps: 3 })
  await expect(position).toHaveValue(movedPosition)
  await page.mouse.up()
})

test('a new wire is cancelled when the window loses focus before mouseup', async ({ page }) => {
  await page.goto('/')
  const graph = page.locator('.canvas-host')
  const source = page.locator('.canvas-host .x6-node[data-cell-id="wb1"] [port="N"]')
  const target = page.locator('.canvas-host .x6-node[data-cell-id="x1"] [port="4R"]')
  await expect(source).toBeVisible()
  await expect(target).toBeVisible()
  const sourceBox = await source.boundingBox()
  const targetBox = await target.boundingBox()
  expect(sourceBox).not.toBeNull()
  expect(targetBox).not.toBeNull()
  const edgeCount = await graph.locator('.x6-edge').count()

  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2)
  await page.mouse.down()
  await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height / 2, {
    steps: 12,
  })
  await expect.poll(() => graph.locator('.x6-edge').count()).toBeGreaterThan(edgeCount)

  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCount)
  await page.mouse.move(targetBox!.x + targetBox!.width / 2 + 80, targetBox!.y + 80, {
    steps: 3,
  })
  await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCount)
  await page.mouse.up()
})

test('wire segment dragging stops when the window loses focus before mouseup', async ({ page }) => {
  await page.goto('/')
  const edge = page.locator('.canvas-host .x6-edge[data-cell-id="w1"]')
  const path = edge.locator('path').nth(1)
  await path.waitFor({ state: 'visible' })
  await path.dispatchEvent('mousedown', { bubbles: true, button: 0 })
  await path.dispatchEvent('mouseup', { bubbles: true, button: 0 })
  await path.dispatchEvent('click', { bubbles: true, button: 0 })
  const handle = page.locator('.x6-edge-tool-segment:visible').first()
  await expect(handle).toBeVisible()
  await expect.poll(async () => (await handle.boundingBox()) !== null).toBe(true)
  const box = await handle.boundingBox()
  expect(box).not.toBeNull()
  const originalPath = await path.getAttribute('d')

  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 35, box!.y + box!.height / 2 + 25, {
    steps: 6,
  })
  await expect.poll(() => path.getAttribute('d')).not.toBe(originalPath)

  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForTimeout(100)
  const stoppedPath = await path.getAttribute('d')
  await page.mouse.move(box!.x + box!.width / 2 + 110, box!.y + box!.height / 2 + 90, {
    steps: 3,
  })
  await page.waitForTimeout(100)
  expect(await path.getAttribute('d')).toBe(stoppedPath)
  await page.mouse.up()
})

test('multi-node dragging stops when the window loses focus before mouseup', async ({ page }) => {
  await page.goto('/')
  const first = page.locator('.canvas-host .x6-node[data-cell-id="wb1"]')
  const second = page.locator('.canvas-host .x6-node[data-cell-id="x1"]')
  await first.click({ modifiers: ['Shift'] })
  await second.click({ modifiers: ['Shift'] })
  await expect(page.locator('.canvas-host .x6-node.x6-node-selected')).toHaveCount(2)
  const box = await first.boundingBox()
  expect(box).not.toBeNull()
  const originalTransforms = [
    await first.getAttribute('transform'),
    await second.getAttribute('transform'),
  ]

  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 50, box!.y + box!.height / 2 + 35, {
    steps: 6,
  })
  await expect.poll(() => first.getAttribute('transform')).not.toBe(originalTransforms[0])

  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForTimeout(100)
  const stoppedTransforms = [
    await first.getAttribute('transform'),
    await second.getAttribute('transform'),
  ]
  await page.mouse.move(box!.x + box!.width / 2 + 100, box!.y + box!.height / 2 + 75, {
    steps: 3,
  })
  await page.waitForTimeout(100)
  expect(await first.getAttribute('transform')).toBe(stoppedTransforms[0])
  expect(await second.getAttribute('transform')).toBe(stoppedTransforms[1])
  await page.mouse.up()
})
