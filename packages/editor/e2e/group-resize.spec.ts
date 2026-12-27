import { expect, test } from '@playwright/test'

test('resizes a function group frame from the canvas and keeps it in the document', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const group = graph.locator('[data-cell-id="g1"]').first()
  await expect(group).toBeVisible()

  const original = await group.boundingBox()
  expect(original).not.toBeNull()
  if (!original) return

  // Click the frame body itself near its top-left corner: the interior now carries routed
  // wires, so a point deeper inside would select a wire instead of the group.
  await page.mouse.click(original.x + 8, original.y + 8)
  await expect(page.locator('.field', { hasText: '功能分组名称' })).toBeVisible()
  const handle = graph.locator('.x6-widget-transform-cursor-se').first()
  await expect(handle).toBeVisible()
  const handleBox = await handle.boundingBox()
  expect(handleBox).not.toBeNull()
  if (!handleBox) return

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    handleBox.x + handleBox.width / 2 + 100,
    handleBox.y + handleBox.height / 2 + 80,
    { steps: 8 },
  )
  await page.mouse.up()

  await expect
    .poll(async () => (await group.boundingBox())?.width ?? 0)
    .toBeGreaterThan(original.width + 60)
  await expect
    .poll(async () => (await group.boundingBox())?.height ?? 0)
    .toBeGreaterThan(original.height + 50)
  const widthInput = page.locator('.field', { hasText: '宽度' }).locator('input')
  const heightInput = page.locator('.field', { hasText: '高度' }).locator('input')
  expect(Number(await widthInput.inputValue())).toBeGreaterThan(original.width + 60)
  expect(Number(await heightInput.inputValue())).toBeGreaterThan(original.height + 50)

  const firstResize = await group.boundingBox()
  expect(firstResize).not.toBeNull()
  if (!firstResize) return
  const secondHandle = graph.locator('.x6-widget-transform-cursor-se').first()
  await expect(secondHandle).toBeVisible()
  const secondHandleBox = await secondHandle.boundingBox()
  expect(secondHandleBox).not.toBeNull()
  if (!secondHandleBox) return
  await page.mouse.move(
    secondHandleBox.x + secondHandleBox.width / 2,
    secondHandleBox.y + secondHandleBox.height / 2,
  )
  await page.mouse.down()
  await page.mouse.move(
    secondHandleBox.x + secondHandleBox.width / 2 + 60,
    secondHandleBox.y + secondHandleBox.height / 2 + 50,
    { steps: 8 },
  )
  await page.mouse.up()
  await expect
    .poll(async () => (await group.boundingBox())?.width ?? 0)
    .toBeGreaterThan(firstResize.width + 30)
  await expect
    .poll(async () => (await group.boundingBox())?.height ?? 0)
    .toBeGreaterThan(firstResize.height + 25)
  expect(errors).toEqual([])
})
