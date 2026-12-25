import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'
import { createTerminalStrip } from '@elecanvs/terminal-plugin'

test('terminal panel preserves tool-written bridges while editing managed internal shortings', async ({
  page,
}) => {
  const created = createTerminalStrip(SAMPLE_10KV_SECONDARY, {
    tag: 'X7',
    unitCount: 6,
    numbering: { start: 1, prefix: 'X7', step: 1 },
    kind: 'feed_through',
  })
  const doc = structuredClone(created.document)
  const strip = doc.devices.find((d) => d.tag === 'X7')!
  strip.bridges = [
    // legacy ungrouped internal bar
    { fromPortId: 'X71L', toPortId: 'X72L', kind: 'shorting_bar', label: 'legacy' },
    // external group
    {
      fromPortId: 'X71R',
      toPortId: 'X72R',
      kind: 'shorting_bar',
      groupId: 'sg:external:1',
      label: 'external',
    },
    // jumper on external side
    {
      fromPortId: 'X72R',
      toPortId: 'X73R',
      kind: 'jumper',
      groupId: 'jumper:custom:1',
      label: 'jumper',
    },
    // internal bar with a custom (non-plugin-managed) group id
    {
      fromPortId: 'X73L',
      toPortId: 'X74L',
      kind: 'shorting_bar',
      groupId: 'custom:internal:1',
      label: 'custom',
    },
  ]

  const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-mixed-e2e-'))
  const file = join(dir, 'mixed-bridges.elecanvs.json')
  await writeFile(file, JSON.stringify(doc, null, 2), 'utf8')
  try {
    await page.goto('/')
    await expect(page.locator('.symbol-card').first()).toBeVisible()
    await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()

    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await page.locator('.io-file-button input[type="file"]').setInputFiles(file)
    await page.locator('.tab-btn', { hasText: '端子排' }).click()
    const stripSelect = page.locator('.field select').first()
    await stripSelect.selectOption('X7')

    const chips = page.locator('.term-shorting-chip')
    const removeButtons = page.locator('.term-shorting-chip-remove')
    await expect(chips).toHaveCount(4)
    await expect(chips.filter({ hasText: '柜外侧' })).toHaveCount(2)
    await expect(chips.filter({ hasText: '跳线' })).toHaveCount(1)
    await expect(chips.filter({ hasText: '柜内侧' })).toHaveCount(2)
    // Only plugin-managed internal bars are editable; external/legacy/custom bridges are read-only.
    await expect(removeButtons).toHaveCount(0)

    await page.locator('.term-shorting-add').click()
    await page.locator('.term-shorting-input').fill('X75 X76')
    await page.locator('.term-shorting-apply').click()
    await expect(page.locator('.term-shorting-error')).toBeHidden()
    await expect(page.locator('.term-shorting-ok')).toBeVisible()
    await expect(chips).toHaveCount(5)
    await expect(removeButtons).toHaveCount(1)
    await expect(chips.filter({ hasText: 'X75-X76' })).toContainText('内部插片短接')
    await expect(chips.filter({ hasText: '内部插片短接' })).toHaveCount(1)
    await expect(chips.filter({ hasText: '柜外侧' })).toHaveCount(2)
    await expect(chips.filter({ hasText: '柜内侧' })).toHaveCount(2)

    await removeButtons.first().click()
    await expect(chips).toHaveCount(4)
    await expect(removeButtons).toHaveCount(0)
    await expect(chips.filter({ hasText: '柜外侧' })).toHaveCount(2)
    await expect(chips.filter({ hasText: '跳线' })).toHaveCount(1)
    await expect(chips.filter({ hasText: '柜内侧' })).toHaveCount(2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
