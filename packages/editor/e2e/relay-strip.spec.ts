import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

const RELAY_NODE = '.canvas-host .x6-node[data-cell-id^="dev_relay_"]:not([data-cell-id*="__label_"])'

async function openRelayTab(page: Page): Promise<void> {
  await page.locator('.symbol-card').first().waitFor()
  await page.locator('.tab-btn', { hasText: '继电器组' }).click()
  await expect(page.getByTestId('relay-strip-panel')).toBeVisible()
}

async function createRelayBank(page: Page): Promise<Locator> {
  await page.getByTestId('relay-strip-create').click()
  const node = page.locator(RELAY_NODE).first()
  await expect(node).toBeVisible()
  await expect(page.getByTestId('relay-strip-select')).toHaveValue('KA1')
  return node
}

async function dragPort(page: Page, from: Locator, to: Locator): Promise<void> {
  const a = await from.boundingBox()
  const b = await to.boundingBox()
  expect(a).not.toBeNull()
  expect(b).not.toBeNull()
  if (!a || !b) return
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 - 30, { steps: 8 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 30 })
  await page.waitForTimeout(150)
  await page.mouse.up()
}

async function applyConfig(
  page: Page,
  patch: { units?: string; prefix?: string; start?: string; orientation?: 'horizontal' | 'vertical' },
): Promise<void> {
  if (patch.units !== undefined) await page.getByTestId('relay-unit-count').fill(patch.units)
  if (patch.prefix !== undefined) await page.getByTestId('relay-prefix').fill(patch.prefix)
  if (patch.start !== undefined) await page.getByTestId('relay-start-number').fill(patch.start)
  if (patch.orientation !== undefined) {
    await page.getByTestId('relay-orientation').selectOption(patch.orientation)
  }
  await page.getByTestId('relay-config-apply').click()
}

test.describe('multi-channel relay banks', () => {
  test('creates 4 relays with NO/COM/NC ports, COM centred, and configures count, numbering and orientation', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await openRelayTab(page)
    await expect(page.locator('.relay-strip-panel .hint-box')).toContainText('暂无多路继电器组')

    const node = await createRelayBank(page)
    const rows = page.locator('.relay-unit-row')
    await expect(rows).toHaveCount(4)
    await expect(rows.locator('.relay-unit-tag')).toHaveText(['K1', 'K2', 'K3', 'K4'])
    for (let i = 0; i < 4; i++) {
      await expect(rows.nth(i).locator('.relay-port-chip')).toHaveText(['NO', 'COM', 'NC'])
    }
    await expect(page.locator('.relay-port-chip.is-com')).toHaveCount(4)
    await expect(page.locator('.relay-port-chip.is-com')).toHaveText(['COM', 'COM', 'COM', 'COM'])
    await expect(node.locator('.x6-port')).toHaveCount(12)

    // Horizontal order: NO, COM, NC per unit; COM is exactly in the middle of NO and NC.
    const ports = node.locator('[port]')
    const ids = await ports.evaluateAll((els) => els.map((el) => el.getAttribute('port')))
    expect(ids).toEqual([
      'U1_NO',
      'U1_COM',
      'U1_NC',
      'U2_NO',
      'U2_COM',
      'U2_NC',
      'U3_NO',
      'U3_COM',
      'U3_NC',
      'U4_NO',
      'U4_COM',
      'U4_NC',
    ])
    const x = await ports.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect()
        return r.x + r.width / 2
      }),
    )
    expect(x[0]).toBeLessThan(x[1])
    expect(x[1]).toBeLessThan(x[2])
    expect(Math.abs(x[1] - (x[0] + x[2]) / 2)).toBeLessThan(1)

    // 4 -> 2 channels: node and ports shrink immediately.
    const before = await node.boundingBox()
    expect(before).not.toBeNull()
    await applyConfig(page, { units: '2' })
    await expect(rows).toHaveCount(2)
    await expect(node.locator('.x6-port')).toHaveCount(6)
    const after = await node.boundingBox()
    expect(after).not.toBeNull()
    if (before && after) expect(after.width / before.width).toBeCloseTo(0.5, 1)
    await expect(page.getByTestId('relay-strip-select')).toContainText('2路')

    // Re-number and re-prefix: tags follow, port ids stay stable.
    await applyConfig(page, { prefix: 'KA', start: '5' })
    await expect(rows.locator('.relay-unit-tag')).toHaveText(['KA5', 'KA6'])
    await expect(page.getByTestId('relay-strip-select')).toContainText('KA1')
    await expect(node.locator('[port="U1_COM"]')).toHaveCount(1)
    await expect(node.locator('[port="U2_NO"]')).toHaveCount(1)

    // Vertical: ports move to the right edge, still NO / COM / NC from top to bottom.
    await applyConfig(page, { orientation: 'vertical' })
    await expect(rows).toHaveCount(2)
    const vertical = await node.boundingBox()
    expect(vertical).not.toBeNull()
    if (vertical) expect(vertical.height).toBeGreaterThan(vertical.width)
    await expect(node.locator('.x6-port-right')).toHaveCount(6)
    await expect(node.locator('.x6-port-bottom')).toHaveCount(0)
    const y = await ports.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect()
        return r.y + r.height / 2
      }),
    )
    expect(y[0]).toBeLessThan(y[1])
    expect(y[1]).toBeLessThan(y[2])
    expect(Math.abs(y[1] - (y[0] + y[2]) / 2)).toBeLessThan(1)
    await expect(page.getByTestId('relay-orientation')).toHaveValue('vertical')

    // Invalid channel count is rejected with a visible message and nothing changes.
    await applyConfig(page, { units: '0' })
    await expect(page.getByTestId('relay-config-error')).toBeVisible()
    await expect(page.getByTestId('relay-config-error')).toContainText('路数')
    await expect(rows).toHaveCount(2)
    await expect(node.locator('.x6-port')).toHaveCount(6)
    expect(errors).toEqual([])
  })

  test('wires relay ports, keeps the wire when adding channels, and blocks removing a wired channel', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)
    const graph = page.locator('.x6-graph').first()
    const edgeCountBefore = await graph.locator('.x6-edge').count()

    // Wire U2_COM of the relay bank (second channel) to the first port of the existing SB1 button.
    const target = page.locator('.x6-node[data-cell-id="sb1"] [port]').first()
    await dragPort(page, node.locator('[port="U2_COM"]'), target)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCountBefore + 1)

    // Re-select the relay bank: the wired COM chip is marked and its unit is K1.
    await node.click({ position: { x: 30, y: 30 } })
    await expect(page.locator('.tab-btn', { hasText: '继电器组' })).toHaveClass(/active/)
    await expect(page.getByTestId('relay-strip-select')).toHaveValue('KA1')
    const wiredChips = page.locator('.relay-port-chip.is-wired')
    await expect(wiredChips).toHaveCount(1)
    await expect(wiredChips).toHaveText('COM')
    await expect(page.getByTestId('relay-unit-K2').locator('.relay-port-chip.is-wired')).toHaveCount(1)

    // Removing the wired channel is blocked; the bank and wire stay intact.
    await applyConfig(page, { units: '1' })
    await expect(page.getByTestId('relay-config-error')).toBeVisible()
    await expect(page.getByTestId('relay-config-error')).toContainText('已接线')
    await expect(page.getByTestId('relay-config-error')).toContainText('第 2 路')
    await expect(page.locator('.relay-unit-row')).toHaveCount(4)
    await expect(node.locator('.x6-port')).toHaveCount(12)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCountBefore + 1)

    // Adding channels and renumbering keep the wired port and the wire.
    await applyConfig(page, { units: '5' })
    await expect(page.locator('.relay-unit-row')).toHaveCount(5)
    await expect(node.locator('.x6-port')).toHaveCount(15)
    await expect(wiredChips).toHaveCount(1)
    await expect(page.getByTestId('relay-unit-K2').locator('.relay-port-chip.is-wired')).toHaveCount(1)
    await applyConfig(page, { start: '10' })
    await expect(page.locator('.relay-unit-row .relay-unit-tag')).toHaveText([
      'K10',
      'K11',
      'K12',
      'K13',
      'K14',
    ])
    await expect(page.getByTestId('relay-unit-K11').locator('.relay-port-chip.is-wired')).toHaveCount(1)
    await expect(node.locator('[port="U2_COM"]')).toHaveCount(1)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCountBefore + 1)

    // Clicking another device leaves the relay panel; clicking the bank brings it back.
    await page.locator('.x6-node[data-cell-id="sb1"]').first().click({ position: { x: 20, y: 20 } })
    await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)
    await node.click({ position: { x: 30, y: 30 } })
    await expect(page.locator('.tab-btn', { hasText: '继电器组' })).toHaveClass(/active/)
    expect(errors).toEqual([])
  })

  test('persists a configured relay bank and its wiring across draft restore', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)
    await applyConfig(page, { units: '2', prefix: 'KA', start: '5', orientation: 'vertical' })
    const rows = page.locator('.relay-unit-row')
    await expect(rows.locator('.relay-unit-tag')).toHaveText(['KA5', 'KA6'])
    await expect(page.getByTestId('relay-orientation')).toHaveValue('vertical')

    const graph = page.locator('.x6-graph').first()
    const edgesBefore = await graph.locator('.x6-edge').count()
    const target = page.locator('.x6-node[data-cell-id="sb1"] [port]').first()
    await dragPort(page, node.locator('[port="U1_COM"]'), target)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 1)
    await expect(page.locator(RELAY_NODE)).toHaveCount(1)

    // Wait for the debounced IndexedDB draft write, reload, and restore the draft.
    await page.waitForTimeout(1700)
    await page.reload()
    await expect(page.getByRole('button', { name: /恢复草稿/ })).toBeVisible()
    await page.getByRole('button', { name: /恢复草稿/ }).click()
    const restored = page.locator(RELAY_NODE).first()
    await expect(restored).toBeVisible()
    await restored.click({ position: { x: 30, y: 30 } })
    await expect(page.locator('.tab-btn', { hasText: '继电器组' })).toHaveClass(/active/)
    await expect(page.getByTestId('relay-strip-select')).toHaveValue('KA1')
    await expect(rows).toHaveCount(2)
    await expect(rows.locator('.relay-unit-tag')).toHaveText(['KA5', 'KA6'])
    await expect(page.getByTestId('relay-orientation')).toHaveValue('vertical')
    await expect(page.getByTestId('relay-unit-KA5').locator('.relay-port-chip.is-wired')).toHaveCount(1)
    await expect(restored.locator('[port="U1_COM"]')).toHaveCount(1)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 1)
    expect(errors).toEqual([])
  })
})
