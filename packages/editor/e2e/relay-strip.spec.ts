import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

const RELAY_NODE =
  '.canvas-host .x6-node[data-cell-id^="dev_relay_"]:not([data-cell-id*="__label_"])'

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
  patch: {
    units?: string
    prefix?: string
    start?: string
    orientation?: 'horizontal' | 'vertical'
    controlType?: 'coil' | 'rs485'
  },
): Promise<void> {
  if (patch.units !== undefined) await page.getByTestId('relay-unit-count').fill(patch.units)
  if (patch.prefix !== undefined) await page.getByTestId('relay-prefix').fill(patch.prefix)
  if (patch.start !== undefined) await page.getByTestId('relay-start-number').fill(patch.start)
  if (patch.orientation !== undefined) {
    await page.getByTestId('relay-orientation').selectOption(patch.orientation)
  }
  if (patch.controlType !== undefined) {
    await page.getByTestId('relay-control-type').selectOption(patch.controlType)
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
    await expect(node.locator('.x6-port')).toHaveCount(17)
    await expect(page.getByTestId('relay-control-ports')).toContainText(
      '左侧线圈驱动端（4 路 + GND）',
    )
    for (let i = 1; i <= 4; i++) {
      await expect(page.getByTestId(`relay-coil-chip-K${i}`)).toHaveText(`IN${i}`)
    }
    await expect(page.getByTestId('relay-ground-chip')).toHaveText('GND')

    // Horizontal order: NO, COM, NC per unit, then one coil drive input per channel, then GND.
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
      'U1_IN',
      'U2_IN',
      'U3_IN',
      'U4_IN',
      'GND',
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
    const imageBox = await node.locator('image').first().boundingBox()
    const groundBox = await node.locator('[port="GND"]').boundingBox()
    expect(imageBox).not.toBeNull()
    expect(groundBox).not.toBeNull()
    if (imageBox && groundBox) {
      expect(groundBox.x + groundBox.width / 2).toBeLessThan(imageBox.x + 1)
      // GND is the topmost left-side control terminal; IN1..IN4 follow below it.
      expect(groundBox.y + groundBox.height / 2).toBeLessThan(imageBox.y + imageBox.height * 0.25)
      let previousY = groundBox.y + groundBox.height / 2
      for (let i = 1; i <= 4; i++) {
        const coilBox = await node.locator(`[port="U${i}_IN"]`).boundingBox()
        expect(coilBox).not.toBeNull()
        if (!coilBox) continue
        expect(coilBox.x + coilBox.width / 2).toBeLessThan(imageBox.x + 1)
        const cy = coilBox.y + coilBox.height / 2
        expect(cy).toBeGreaterThan(previousY + 8)
        expect(cy).toBeLessThan(imageBox.y + imageBox.height)
        previousY = cy
      }
    }

    // 4 -> 2 channels: node and ports shrink immediately.
    const before = await node.locator('image').first().boundingBox()
    expect(before).not.toBeNull()
    await applyConfig(page, { units: '2' })
    await expect(rows).toHaveCount(2)
    await expect(node.locator('.x6-port')).toHaveCount(9)
    await expect(page.locator('[data-testid^="relay-coil-chip-"]')).toHaveText(['IN1', 'IN2'])
    const after = await node.locator('image').first().boundingBox()
    expect(after).not.toBeNull()
    // Width includes the 14px left control gutter: (2×72+14)/(4×72+14).
    if (before && after) expect(after.width / before.width).toBeCloseTo(158 / 302, 2)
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
    const vertical = await node.locator('image').first().boundingBox()
    expect(vertical).not.toBeNull()
    if (vertical) expect(vertical.height).toBeGreaterThan(vertical.width)
    await expect(node.locator('.x6-port-right')).toHaveCount(6)
    await expect(node.locator('.x6-port-left')).toHaveCount(3)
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
    await expect(node.locator('.x6-port')).toHaveCount(9)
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
    await node
      .locator('image')
      .first()
      .click({ position: { x: 30, y: 30 } })
    await expect(page.locator('.tab-btn', { hasText: '继电器组' })).toHaveClass(/active/)
    await expect(page.getByTestId('relay-strip-select')).toHaveValue('KA1')
    const wiredChips = page.locator('.relay-port-chip.is-wired')
    await expect(wiredChips).toHaveCount(1)
    await expect(wiredChips).toHaveText('COM')
    await expect(
      page.getByTestId('relay-unit-K2').locator('.relay-port-chip.is-wired'),
    ).toHaveCount(1)

    // Removing the wired channel is blocked; the bank and wire stay intact.
    await applyConfig(page, { units: '1' })
    await expect(page.getByTestId('relay-config-error')).toBeVisible()
    await expect(page.getByTestId('relay-config-error')).toContainText('已接线')
    await expect(page.getByTestId('relay-config-error')).toContainText('第 2 路')
    await expect(page.locator('.relay-unit-row')).toHaveCount(4)
    await expect(node.locator('.x6-port')).toHaveCount(17)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCountBefore + 1)

    // Adding channels and renumbering keep the wired port and the wire.
    await applyConfig(page, { units: '5' })
    await expect(page.locator('.relay-unit-row')).toHaveCount(5)
    await expect(node.locator('.x6-port')).toHaveCount(21)
    await expect(wiredChips).toHaveCount(1)
    await expect(
      page.getByTestId('relay-unit-K2').locator('.relay-port-chip.is-wired'),
    ).toHaveCount(1)
    await applyConfig(page, { start: '10' })
    await expect(page.locator('.relay-unit-row .relay-unit-tag')).toHaveText([
      'K10',
      'K11',
      'K12',
      'K13',
      'K14',
    ])
    await expect(
      page.getByTestId('relay-unit-K11').locator('.relay-port-chip.is-wired'),
    ).toHaveCount(1)
    await expect(node.locator('[port="U2_COM"]')).toHaveCount(1)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCountBefore + 1)

    // Clicking another device leaves the relay panel; clicking the bank brings it back.
    await page.locator('.x6-node[data-cell-id="sb1"] image').first().click()
    await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)
    await node.locator('image').first().click()
    await expect(page.locator('.tab-btn', { hasText: '继电器组' })).toHaveClass(/active/)
    expect(errors).toEqual([])
  })

  test('exposes per-channel coil inputs plus one shared GND and preserves their wiring', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)
    const graph = page.locator('.x6-graph').first()
    const edgesBefore = await graph.locator('.x6-edge').count()

    await expect(node.locator('[port="GND"]')).toHaveCount(1)
    await expect(node.locator('.x6-port-left')).toHaveCount(5)
    const targets = page.locator('.x6-node[data-cell-id="sb1"] [port]')
    await dragPort(page, node.locator('[port="GND"]'), targets.first())
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 1)
    // The second channel's coil drive node is a real, wireable port.
    await dragPort(page, node.locator('[port="U2_IN"]'), targets.nth(1))
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 2)

    await node.locator('image').first().click()
    await expect(page.getByTestId('relay-ground-chip')).toHaveClass(/is-wired/)
    await expect(page.getByTestId('relay-coil-chip-K2')).toHaveClass(/is-wired/)
    await expect(page.getByTestId('relay-coil-chip-K1')).not.toHaveClass(/is-wired/)

    // Removing the wired K2 channel is blocked, and both wires stay intact.
    await applyConfig(page, { units: '1' })
    await expect(page.getByTestId('relay-config-error')).toContainText('第 2 路（K2）已接线')
    await expect(node.locator('[port="U2_IN"]')).toHaveCount(1)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 2)

    // Changing count / orientation keeps GND and each IN node wired to its own wire.
    await applyConfig(page, { units: '2', orientation: 'vertical' })
    await expect(node.locator('[port="GND"]')).toHaveCount(1)
    await expect(node.locator('.x6-port-left')).toHaveCount(3)
    await expect(page.getByTestId('relay-ground-chip')).toHaveClass(/is-wired/)
    await expect(page.getByTestId('relay-coil-chip-K2')).toHaveClass(/is-wired/)
    await applyConfig(page, { units: '5' })
    await expect(page.locator('[data-testid^="relay-coil-chip-"]')).toHaveCount(5)
    await expect(page.locator('[data-testid^="relay-coil-chip-"]')).toHaveText([
      'IN1',
      'IN2',
      'IN3',
      'IN4',
      'IN5',
    ])
    await expect(node.locator('.x6-port-left')).toHaveCount(6)
    await expect(page.getByTestId('relay-coil-chip-K2')).toHaveClass(/is-wired/)
    await expect(page.getByTestId('relay-coil-chip-K5')).not.toHaveClass(/is-wired/)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 2)
    expect(errors).toEqual([])
  })

  test('persists a configured relay bank and its wiring across draft restore', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)
    await applyConfig(page, { units: '2', prefix: 'KA', start: '5', orientation: 'vertical' })
    const rows = page.locator('.relay-unit-row')
    await expect(rows.locator('.relay-unit-tag')).toHaveText(['KA5', 'KA6'])
    await expect(page.getByTestId('relay-orientation')).toHaveValue('vertical')

    // Contact form and disabled ports are part of the persisted relay spec.
    await page.getByTestId('relay-unit-mode-KA5').selectOption('spst_no')
    await page.getByTestId('relay-port-KA6-COM').click()
    await page.getByTestId('relay-config-apply').click()
    await expect(page.getByTestId('relay-config-ok')).toContainText('触点形式与停用端口已保存')
    await expect(page.getByTestId('relay-port-KA5-NC')).toHaveAttribute('data-disabled', 'true')
    await expect(page.getByTestId('relay-port-KA6-COM')).toHaveAttribute('data-disabled', 'true')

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
    await restored
      .locator('image')
      .first()
      .click({ position: { x: 30, y: 30 } })
    await expect(page.locator('.tab-btn', { hasText: '继电器组' })).toHaveClass(/active/)
    await expect(page.getByTestId('relay-strip-select')).toHaveValue('KA1')
    await expect(rows).toHaveCount(2)
    await expect(rows.locator('.relay-unit-tag')).toHaveText(['KA5', 'KA6'])
    await expect(page.getByTestId('relay-orientation')).toHaveValue('vertical')
    await expect(page.getByTestId('relay-unit-mode-KA5')).toHaveValue('spst_no')
    await expect(page.getByTestId('relay-port-KA5-NC')).toHaveAttribute('data-disabled', 'true')
    await expect(page.getByTestId('relay-port-KA6-COM')).toHaveAttribute('data-disabled', 'true')
    await expect(restored.locator('path[port="U1_NC"]')).toHaveCount(1)
    await expect(restored.locator('path[port="U2_COM"]')).toHaveCount(1)
    await expect(
      page.getByTestId('relay-unit-KA5').locator('.relay-port-chip.is-wired'),
    ).toHaveCount(1)
    await expect(restored.locator('[port="U1_COM"]')).toHaveCount(1)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 1)
    expect(errors).toEqual([])
  })

  test('supports SPDT / SPST per channel and draws disabled ports as X', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)
    const graph = page.locator('.x6-graph').first()
    const edgesBefore = await graph.locator('.x6-edge').count()

    // K2 becomes SPST-NO (no NC), K3 becomes SPST-NC (no NO), and K4's COM is disabled by hand.
    await page.getByTestId('relay-unit-mode-K2').selectOption('spst_no')
    await page.getByTestId('relay-unit-mode-K3').selectOption('spst_nc')
    await expect(page.getByTestId('relay-port-K2-NC')).toHaveAttribute('data-disabled', 'true')
    await expect(page.getByTestId('relay-port-K2-NO')).toHaveAttribute('data-disabled', 'false')
    await expect(page.getByTestId('relay-port-K3-NO')).toHaveAttribute('data-disabled', 'true')
    await expect(page.getByTestId('relay-port-K3-NC')).toHaveAttribute('data-disabled', 'false')
    await page.getByTestId('relay-port-K4-COM').click()
    await expect(page.getByTestId('relay-port-K4-COM')).toHaveAttribute('data-disabled', 'true')
    await expect(page.getByTestId('relay-port-K4-COM')).toHaveAttribute('aria-pressed', 'false')
    await page.getByTestId('relay-config-apply').click()
    await expect(page.getByTestId('relay-config-ok')).toContainText('触点形式与停用端口已保存')

    // The SVG reflects each channel's contact form.
    const imageHref = await node
      .locator('image')
      .first()
      .evaluate((el) => {
        return el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
      })
    const decoded = decodeURIComponent(imageHref ?? '')
    expect(decoded).toContain('data-unit-tag="K1" data-mode="spdt"')
    expect(decoded).toContain('data-unit-tag="K2" data-mode="spst_no"')
    expect(decoded).toContain('data-unit-tag="K3" data-mode="spst_nc"')
    expect(decoded).toContain('data-unit-tag="K4" data-mode="spdt"')

    // Disabled terminals render as a cross (path) instead of a circle.
    const xShape = 'M -4 -4 L 4 4 M 4 -4 L -4 4'
    for (const portId of ['U2_NC', 'U3_NO', 'U4_COM']) {
      await expect(node.locator(`path[port="${portId}"]`)).toHaveCount(1)
      await expect(node.locator(`path[port="${portId}"]`)).toHaveAttribute('d', xShape)
      await expect(node.locator(`circle[port="${portId}"]`)).toHaveCount(0)
    }
    await expect(node.locator('circle[port="U2_NO"]')).toHaveCount(1)
    await expect(node.locator('circle[port="U2_COM"]')).toHaveCount(1)
    await expect(node.locator('circle[port="U3_NC"]')).toHaveCount(1)
    await expect(node.locator('circle[port="U1_NC"]')).toHaveCount(1)

    // An X terminal cannot start a wire.
    const target = page.locator('.x6-node[data-cell-id="sb1"] [port]').first()
    await dragPort(page, node.locator('[port="U2_NC"]'), target)
    await page.waitForTimeout(150)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore)

    // An X terminal cannot receive a wire either.
    await dragPort(page, node.locator('[port="U1_NO"]'), node.locator('[port="U2_NC"]'))
    await page.waitForTimeout(150)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore)

    // Re-enabling via the mode selector restores the circle and allows wiring again.
    // The drag ended on sb1, so the inspector switched to properties; click the relay
    // bank again to bring back its settings panel.
    await node.locator('image').first().click()
    await expect(page.getByTestId('relay-unit-mode-K2')).toBeVisible()
    await page.getByTestId('relay-unit-mode-K2').selectOption('spdt')
    await expect(page.getByTestId('relay-port-K2-NC')).toHaveAttribute('data-disabled', 'false')
    await page.getByTestId('relay-config-apply').click()
    await expect(node.locator('circle[port="U2_NC"]')).toHaveCount(1)
    await expect(node.locator('path[port="U2_NC"]')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('blocks disabling a wired terminal and keeps the wiring intact', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)
    const graph = page.locator('.x6-graph').first()
    const edgesBefore = await graph.locator('.x6-edge').count()
    const target = page.locator('.x6-node[data-cell-id="sb1"] [port]').first()
    await dragPort(page, node.locator('[port="U1_NO"]'), target)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 1)

    await node
      .locator('image')
      .first()
      .click({ position: { x: 30, y: 30 } })
    await expect(page.getByTestId('relay-strip-select')).toHaveValue('KA1')
    await expect(page.getByTestId('relay-port-K1-NO')).toHaveClass(/is-wired/)
    await page.getByTestId('relay-port-K1-NO').click()
    await expect(page.getByTestId('relay-port-K1-NO')).toHaveAttribute('data-disabled', 'true')
    await page.getByTestId('relay-config-apply').click()
    await expect(page.getByTestId('relay-config-error')).toContainText(
      '第 1 路（K1）的 NO 端口已接线',
    )
    await expect(page.getByTestId('relay-config-error')).toContainText('不能停用')
    // Switching the wired channel to SPST-NC would also drop its wired NO terminal.
    await page.getByTestId('relay-port-K1-NO').click() // re-enable locally
    await page.getByTestId('relay-unit-mode-K1').selectOption('spst_nc')
    await page.getByTestId('relay-config-apply').click()
    await expect(page.getByTestId('relay-config-error')).toContainText(
      '第 1 路（K1）的 NO 端口已接线',
    )
    await expect(node.locator('circle[port="U1_NO"]')).toHaveCount(1)
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgesBefore + 1)
    expect(errors).toEqual([])
  })

  test('keeps the name label below the bottom port labels', async ({ page }) => {
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)
    await expect(node).toBeVisible()
    const metrics = await page.evaluate(() => {
      const relayNode = document.querySelector(
        '.x6-node[data-cell-id^="dev_relay_"]:not([data-cell-id*="__label_"])',
      )
      const nameLabel = [
        ...document.querySelectorAll(
          '.x6-node[data-cell-id^="dev_relay_"][data-cell-id$="__label_name"]',
        ),
      ].find((el) => el.getBoundingClientRect().height > 0)
      if (!relayNode || !nameLabel) return null
      const portLabels = [...relayNode.querySelectorAll('.x6-port-label')].map((el) =>
        el.getBoundingClientRect(),
      )
      return {
        nameTop: nameLabel.getBoundingClientRect().top,
        portBottom: Math.max(...portLabels.map((box) => box.bottom)),
      }
    })
    expect(metrics).not.toBeNull()
    expect(metrics!.nameTop).toBeGreaterThanOrEqual(metrics!.portBottom + 1)
  })

  test('freezes relay bank geometry and port settings while the device is locked', async ({
    page,
  }) => {
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)
    const before = await node.boundingBox()
    expect(before).not.toBeNull()

    await page.locator('.tab-btn', { hasText: '属性' }).click()
    await page.getByRole('button', { name: '未锁定 · 点击锁定' }).click()
    await expect(page.getByRole('button', { name: '已锁定 · 点击解锁' })).toBeVisible()

    await page.locator('.tab-btn', { hasText: '继电器组' }).click()
    await expect(page.getByTestId('relay-strip-locked-hint')).toContainText('元件已锁定')
    for (const id of [
      'relay-unit-count',
      'relay-prefix',
      'relay-start-number',
      'relay-orientation',
      'relay-control-type',
      'relay-bulk-mode',
      'relay-unit-mode-K1',
      'relay-port-K1-NO',
      'relay-config-apply',
    ]) {
      await expect(page.getByTestId(id)).toBeDisabled()
    }
    const locked = await node.boundingBox()
    expect(locked).not.toBeNull()
    if (before && locked) {
      expect(locked.x).toBeCloseTo(before.x, 0)
      expect(locked.width).toBeCloseTo(before.width, 0)
    }

    await page.locator('.tab-btn', { hasText: '属性' }).click()
    await page.getByRole('button', { name: '已锁定 · 点击解锁' }).click()
    await page.locator('.tab-btn', { hasText: '继电器组' }).click()
    await expect(page.getByTestId('relay-strip-locked-hint')).toHaveCount(0)
    await expect(page.getByTestId('relay-unit-count')).toBeEnabled()
    await applyConfig(page, { units: '2' })
    await expect(page.locator('.relay-unit-row')).toHaveCount(2)
    const after = await node.boundingBox()
    expect(after).not.toBeNull()
    if (before && after) expect(after.width).toBeLessThan(before.width)
  })

  test('keeps the same four RS485 control ports for 4 and 16 channels', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await openRelayTab(page)
    const node = await createRelayBank(page)

    await applyConfig(page, { controlType: 'rs485' })
    await expect(page.getByTestId('relay-control-type')).toHaveValue('rs485')
    await expect(page.getByTestId('relay-control-ports')).toContainText('485 控制端口（固定 4 个）')
    for (const id of ['VDC', 'GND', 'RS485A', 'RS485B']) {
      await expect(page.getByTestId(`relay-rs485-chip-${id}`)).toHaveText(id)
    }
    await expect(page.locator('.relay-port-chip.is-coil')).toHaveCount(0)
    await expect(node.locator('[port]')).toHaveCount(16)

    const readControlIds = () =>
      node
        .locator('[port]')
        .evaluateAll((els) =>
          els
            .map((el) => el.getAttribute('port'))
            .filter((id) => id && ['VDC', 'GND', 'RS485A', 'RS485B'].includes(id)),
        )
    expect(await readControlIds()).toEqual(['VDC', 'GND', 'RS485A', 'RS485B'])

    await applyConfig(page, { units: '16' })
    await expect(page.locator('.relay-unit-row')).toHaveCount(16)
    await expect(node.locator('[port]')).toHaveCount(52)
    expect(await readControlIds()).toEqual(['VDC', 'GND', 'RS485A', 'RS485B'])
    await expect(page.getByTestId('relay-control-ports')).toContainText('4 路与 16 路使用完全相同')
    expect(errors).toEqual([])
  })
})
