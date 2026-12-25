import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { createTerminalStrip, TERMINAL_STRIP_UNIT_PITCH } from '@elecanvs/terminal-plugin'

async function loadStrip(page: Page, orientation: 'vertical' | 'horizontal') {
  const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
    tag: 'X7',
    unitCount: 2,
    orientation,
    numbering: { prefix: 'X7' },
  })
  const doc = structuredClone(created.document)
  const strip = doc.devices.find((device) => device.tag === 'X7')!
  if (orientation === 'vertical') {
    strip.width = 128
    strip.height = 94
    for (const port of strip.ports) {
      const unitIndex = port.id.startsWith('1') ? 0 : 1
      port.offset = Number(((24 + unitIndex * 30 + 15) / 94).toFixed(4))
    }
    strip.meta = { ...strip.meta, originalWidth: 128, originalHeight: 94 }
  } else {
    strip.height = 112
    strip.width = 110
    for (const port of strip.ports) {
      const unitIndex = port.id.startsWith('1') ? 0 : 1
      port.offset = Number(((28 + unitIndex * 36 + 18) / 110).toFixed(4))
    }
    strip.meta = { ...strip.meta, originalWidth: 110, originalHeight: 112 }
  }
  strip.bridges = [
    {
      fromPortId: 'X71L',
      toPortId: 'X72L',
      kind: 'shorting_bar',
      groupId: 'sg:unit-pitch-e2e',
      label: 'unit-pitch-e2e',
    },
  ]

  const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-unit-pitch-'))
  const file = join(dir, 'terminal-unit-pitch.elecanvs.json')
  await writeFile(file, JSON.stringify(doc, null, 2), 'utf8')
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
  await page.locator('.tab-btn', { hasText: '导入导出' }).click()
  await page.locator('.io-file-button input[type="file"]').setInputFiles(file)
  await page.locator('.tab-btn', { hasText: '端子排' }).click()
  await page.locator('.field select').first().selectOption('X7')

  return {
    dir,
    device: page.locator(`[data-cell-id="${strip.id}"]`).first(),
  }
}

test('restores a vertical terminal strip unit pitch without losing shorting', async ({ page }) => {
  const { dir, device } = await loadStrip(page, 'vertical')
  try {
    const image = device.locator('image')
    await expect(image).toHaveAttribute('height', '94')
    await expect(page.locator('.term-shorting-chip')).toHaveCount(1)

    await page
      .locator('.term-config-box')
      .getByRole('button', { name: '恢复标准节距 (70)' })
      .click()

    await expect(image).toHaveAttribute('height', String(24 + 2 * TERMINAL_STRIP_UNIT_PITCH + 10))
    await expect(page.locator('.term-config-ok')).toContainText('标准节距：70')
    await expect(page.locator('.term-shorting-chip')).toHaveCount(1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('restores a horizontal terminal strip unit pitch', async ({ page }) => {
  const { dir, device } = await loadStrip(page, 'horizontal')
  try {
    const image = device.locator('image')
    await expect(image).toHaveAttribute('width', '110')

    await page
      .locator('.term-config-box')
      .getByRole('button', { name: '恢复标准节距 (70)' })
      .click()

    await expect(image).toHaveAttribute('width', String(28 + 2 * TERMINAL_STRIP_UNIT_PITCH + 10))
    await expect(page.locator('.term-config-ok')).toContainText('标准节距：70')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('accepts a numeric unit pitch from the terminal parameters panel', async ({ page }) => {
  const { dir, device } = await loadStrip(page, 'vertical')
  try {
    const image = device.locator('image')
    const pitchInput = page.locator('.term-config-box').getByLabel('节距')
    await expect(pitchInput).toHaveValue('70')

    await pitchInput.fill('95')
    await page.locator('.term-config-box').getByRole('button', { name: '应用参数' }).click()

    await expect(image).toHaveAttribute('height', String(24 + 2 * 95 + 10))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
