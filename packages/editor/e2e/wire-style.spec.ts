import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('wires default to black without arrows, and arrows plus colour are editable and persisted', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()

  const edge = page.locator('.canvas-host .x6-edge[data-cell-id="w1"]')
  const mainPath = edge.locator('path').nth(1)
  await mainPath.dispatchEvent('mousedown', { bubbles: true, button: 0 })
  await mainPath.dispatchEvent('mouseup', { bubbles: true, button: 0 })
  await mainPath.dispatchEvent('click', { bubbles: true, button: 0 })
  await page
    .locator('.inspector-body')
    .getByRole('checkbox', { name: '在画布上显示线号 / 回路标号' })
    .check()
  const wireLabel = edge.locator('.x6-edge-label').first()
  await expect(wireLabel).toBeVisible()
  await wireLabel.dispatchEvent('mousedown', { bubbles: true, button: 0 })
  await wireLabel.dispatchEvent('mouseup', { bubbles: true, button: 0 })
  await wireLabel.dispatchEvent('click', { bubbles: true, button: 0 })

  const labelRect = wireLabel.locator('rect')

  // Default: black ink, no arrowheads at either end.
  await expect(mainPath).toHaveAttribute('stroke', '#0f172a')
  await expect(mainPath).not.toHaveAttribute('marker-start', /.*/)
  await expect(mainPath).not.toHaveAttribute('marker-end', /.*/)

  const start = page.locator('[data-testid="wire-arrow-start"]')
  const end = page.locator('[data-testid="wire-arrow-end"]')
  await expect(start).not.toBeChecked()
  await expect(end).not.toBeChecked()

  await start.check()
  await expect(mainPath).toHaveAttribute('marker-start', /^url\(#/)
  await expect(mainPath).not.toHaveAttribute('marker-end', /.*/)

  await end.check()
  await expect(mainPath).toHaveAttribute('marker-start', /^url\(#/)
  await expect(mainPath).toHaveAttribute('marker-end', /^url\(#/)

  // Toggling the start arrow off leaves only the end arrow.
  await start.uncheck()
  await expect(mainPath).not.toHaveAttribute('marker-start', /.*/)
  await expect(mainPath).toHaveAttribute('marker-end', /^url\(#/)

  // The palette starts on black; clicking a swatch recolours the wire live,
  // even while it is selected (selection keeps the wire colour and adds a glow).
  await expect(page.locator('[data-testid="wire-color-black"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.locator('[data-testid="wire-color-red"]')).toHaveAttribute(
    'aria-pressed',
    'false',
  )

  await page.locator('[data-testid="wire-color-red"]').click()
  await expect(mainPath).toHaveAttribute('stroke', '#dc2626')
  await expect(labelRect).toHaveAttribute('stroke', '#dc2626')
  await expect(page.locator('[data-testid="wire-color-red"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.locator('[data-testid="wire-color-black"]')).toHaveAttribute(
    'aria-pressed',
    'false',
  )

  // A custom IEC code still works and lights up the matching swatch.
  const customInput = page.locator('.inspector-body input[placeholder^="自定义"]')
  await customInput.fill('BU')
  await expect(mainPath).toHaveAttribute('stroke', '#2563eb')
  await expect(page.locator('[data-testid="wire-color-blue"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // Persistence through the IR download.
  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    wires: Array<{ id: string; color?: string; arrowStart?: boolean; arrowEnd?: boolean }>
  }
  expect(exported.wires.find((wire) => wire.id === 'w1')).toMatchObject({
    color: 'BU',
    arrowStart: false,
    arrowEnd: true,
  })
})
