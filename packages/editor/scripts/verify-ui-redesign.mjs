// Headless visual regression checks for the elecanvs UI redesign.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:4173'
const outDir = path.resolve('test-results/ui-redesign')
await mkdir(outDir, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
page.on('console', (message) => {
  if (message.type() === 'error' && !message.text().includes('favicon')) {
    errors.push(`console: ${message.text()}`)
  }
})

async function metrics() {
  return page.evaluate(() => {
    const rect = (selector) => {
      const element = document.querySelector(selector)
      if (!element) return null
      const box = element.getBoundingClientRect()
      return { x: box.x, y: box.y, width: box.width, height: box.height }
    }
    const visible = (selector) => {
      const element = document.querySelector(selector)
      return Boolean(
        element &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== 'hidden',
      )
    }
    const left = document.querySelector('.shell-left-sidebar')
    const palette = left?.querySelector('.sidebar') ?? left
    const topbar = document.querySelector('.topbar')
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      rootOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      paletteOverflow: palette ? palette.scrollWidth - palette.clientWidth : -1,
      canvas: rect('.canvas-wrap'),
      canvasHost: rect('.canvas-host'),
      canvasSvg: rect('.canvas-host svg'),
      canvasRatio: rect('.canvas-wrap') ? rect('.canvas-wrap').width / window.innerWidth : 0,
      visibleNodeCount: Array.from(document.querySelectorAll('.canvas-host .x6-node')).filter(
        (node) => {
          const box = node.getBoundingClientRect()
          return box.width > 1 && box.height > 1
        },
      ).length,
      primaryButtons: document.querySelectorAll('.topbar .tb-btn.primary').length,
      alignBarVisible: visible('.align-bar'),
      minimapVisible: visible('.minimap-box'),
      topbarBackground: topbar ? getComputedStyle(topbar).backgroundColor : '',
      canvasBackground: document.querySelector('.canvas-wrap')
        ? getComputedStyle(document.querySelector('.canvas-wrap')).backgroundColor
        : '',
      theme: document.documentElement.dataset.theme ?? 'light',
      tokenCount: Array.from(document.styleSheets).reduce((count, sheet) => {
        try {
          return (
            count +
            Array.from(sheet.cssRules).filter((rule) => rule.style?.getPropertyValue('--accent'))
              .length
          )
        } catch {
          return count
        }
      }, 0),
    }
  })
}

try {
  await page.goto(base)
  await page.locator('.canvas-host .x6-node').first().waitFor()
  await page.waitForTimeout(300)
  const desktop = await metrics()
  await page.screenshot({ path: path.join(outDir, '01-light-1440.png'), fullPage: true })

  const edgeToggle = page.locator('.sidebar-edge-toggle')
  check(
    '元件库边缘箭头默认处于展开状态',
    (await edgeToggle.getAttribute('aria-expanded')) === 'true',
  )
  await edgeToggle.click()
  check(
    '元件库边缘箭头可收起侧栏',
    (await page.locator('.workspace').getAttribute('class'))?.includes('shell-left-collapsed') ===
      true,
  )
  await edgeToggle.click()
  check(
    '元件库边缘箭头可重新展开侧栏',
    (await page.locator('.workspace').getAttribute('class'))?.includes('shell-left-collapsed') ===
      false,
  )

  const firstSymbol = page.locator('.symbol-card-wrap').first()
  await firstSymbol.hover()
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(outDir, '02-symbol-hover.png'), fullPage: true })
  check('符号卡悬停显示快捷操作', await firstSymbol.locator('.symbol-card-tools').isVisible())
  await firstSymbol.locator('.symbol-tool-btn').nth(1).click()
  await page.locator('.symbol-detail-card').waitFor()
  await page.screenshot({ path: path.join(outDir, '03-symbol-detail.png'), fullPage: true })
  check('符号详情浮层可打开', await page.locator('.symbol-detail-card').isVisible())
  for (let index = 0; index < 8; index += 1) await page.keyboard.press('Tab')
  check(
    '符号详情 Tab 焦点不会逃逸',
    await page.evaluate(() => Boolean(document.activeElement?.closest('.symbol-detail-card'))),
  )
  await page.keyboard.press('Escape')
  await page.locator('.symbol-detail-card').waitFor({ state: 'detached' })

  await page.locator('.canvas-host .x6-node').first().click({ force: true })
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(outDir, '04-inspector.png'), fullPage: true })
  check('选中图元后 Inspector 可见', await page.locator('.inspector').isVisible())

  check(
    '1440×900 画布宽度占比 ≥65%',
    desktop.canvasRatio >= 0.65,
    `${(desktop.canvasRatio * 100).toFixed(1)}%`,
  )
  check(
    '画布容器与 SVG 具有有效高度',
    Boolean(desktop.canvasHost?.height > 100 && desktop.canvasSvg?.height > 100),
    `host=${desktop.canvasHost?.height ?? 0} svg=${desktop.canvasSvg?.height ?? 0}`,
  )
  check('画布节点实际可见', desktop.visibleNodeCount > 0, `nodes=${desktop.visibleNodeCount}`)
  check('页面无横向溢出', desktop.rootOverflow <= 1, `overflow=${desktop.rootOverflow}`)
  check('符号库无横向溢出', desktop.paletteOverflow <= 1, `overflow=${desktop.paletteOverflow}`)
  check('顶栏仅 1 个主按钮', desktop.primaryButtons === 1, `count=${desktop.primaryButtons}`)
  check('默认隐藏对齐工具条', !desktop.alignBarVisible)
  check('默认隐藏小地图', !desktop.minimapVisible)
  check(
    '顶栏为浅色表面',
    desktop.topbarBackground === 'rgb(255, 255, 255)',
    desktop.topbarBackground,
  )
  check(
    '顶栏版本角标与包版本一致',
    (await page.locator('.brand-version').textContent())?.trim() === 'v0.3.0',
    (await page.locator('.brand-version').textContent())?.trim() ?? '',
  )
  const controlsSheetOverlap = await page.evaluate(() => {
    const controls = document.querySelector('.canvas-view-controls')?.getBoundingClientRect()
    const sheetBar = document.querySelector('.sheet-bar')?.getBoundingClientRect()
    if (!controls || !sheetBar) return null
    return { controlsBottom: controls.bottom, sheetBarTop: sheetBar.top }
  })
  check(
    '缩放工具胶囊不遮挡底部图纸页签栏',
    Boolean(
      controlsSheetOverlap &&
      controlsSheetOverlap.controlsBottom <= controlsSheetOverlap.sheetBarTop + 1,
    ),
    controlsSheetOverlap
      ? `controlsBottom=${controlsSheetOverlap.controlsBottom.toFixed(1)} sheetBarTop=${controlsSheetOverlap.sheetBarTop.toFixed(1)}`
      : 'missing element',
  )
  const filterWidths = await page.evaluate(() => ({
    cat: document.querySelector('.palette-category-filter')?.getBoundingClientRect().width ?? 0,
    std: document.querySelector('.palette-standard-filter')?.getBoundingClientRect().width ?? 0,
  }))
  check(
    '左侧筛选下拉框具备充足宽度',
    filterWidths.cat >= 160 && filterWidths.std >= 110,
    `cat=${filterWidths.cat.toFixed(0)}px std=${filterWidths.std.toFixed(0)}px`,
  )
  check('设计令牌已加载', desktop.tokenCount > 0, `rulesWithAccent=${desktop.tokenCount}`)

  await page.keyboard.press('Control+k')
  await page.locator('.command-palette').waitFor()
  await page.screenshot({ path: path.join(outDir, '05-command-palette.png'), fullPage: true })
  check('命令面板可通过 Ctrl/Cmd+K 打开', await page.locator('.command-palette').isVisible())
  for (let index = 0; index < 12; index += 1) await page.keyboard.press('Tab')
  check(
    '命令面板 Tab 焦点不会逃逸',
    await page.evaluate(() => Boolean(document.activeElement?.closest('.command-palette'))),
  )
  await page.locator('.command-palette-close').focus()
  await page.keyboard.press('Enter')
  await page.locator('.command-palette').waitFor({ state: 'detached' })
  check('命令面板关闭按钮支持 Enter', true)
  await page.keyboard.press('Control+k')
  await page.locator('.command-palette').waitFor()
  const chooserPromise = page.waitForEvent('filechooser', { timeout: 2000 }).catch(() => null)
  await page.locator('.command-palette input').fill('打开项目包')
  await page.keyboard.press('Enter')
  check('命令面板可直接打开项目文件选择', Boolean(await chooserPromise))
  await page.locator('.command-palette').waitFor({ state: 'detached' })

  await page.locator('.topbar button[aria-haspopup="menu"]').last().click()
  const themeItem = page.getByRole('menuitem', { name: /深色|Dark/ })
  if (await themeItem.count()) {
    await themeItem.first().click()
    await page.waitForTimeout(250)
    const dark = await metrics()
    await page.screenshot({ path: path.join(outDir, '06-dark-1440.png'), fullPage: true })
    check('暗色主题切换生效', dark.theme === 'dark', `theme=${dark.theme}`)
    check(
      '暗色顶栏使用深色语义表面',
      dark.topbarBackground !== 'rgb(255, 255, 255)',
      dark.topbarBackground,
    )
    check(
      '暗色画布使用深色语义表面',
      dark.canvasBackground === 'rgb(15, 23, 42)',
      dark.canvasBackground,
    )
    const darkWireContrast = await page.evaluate(() => {
      const darkEdge = Array.from(document.querySelectorAll('.canvas-host .x6-edge path')).find(
        (path) => path.getAttribute('stroke') === '#0f172a',
      )
      const tagText = document.querySelector(
        '.canvas-host .x6-node[data-cell-id$="__label_tag"] text',
      )
      return {
        edgeStroke: darkEdge ? getComputedStyle(darkEdge).stroke : null,
        tagFill: tagText ? getComputedStyle(tagText).fill : null,
      }
    })
    check(
      '暗色画布黑色导线与标签自动提亮',
      darkWireContrast.edgeStroke === 'rgb(203, 213, 225)' &&
        darkWireContrast.tagFill === 'rgb(241, 245, 249)',
      `edge=${darkWireContrast.edgeStroke} tag=${darkWireContrast.tagFill}`,
    )

    await page.keyboard.press('Control+k')
    await page.locator('.command-palette input').fill('版本历史')
    await page.keyboard.press('Enter')
    await page.locator('.history-drawer').waitFor()
    const historyColors = await page.locator('.history-drawer').evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      text: getComputedStyle(element).color,
    }))
    check(
      '暗色版本历史使用语义表面',
      historyColors.background !== 'rgb(255, 255, 255)',
      historyColors.background,
    )
    await page.keyboard.press('Escape')
    await page.locator('.history-drawer').waitFor({ state: 'detached' })

    const moreTrigger = page.locator('.topbar-menu-wrap button[aria-haspopup="menu"]').last()
    await moreTrigger.click()
    await page.keyboard.press('Escape')
    check(
      '顶栏菜单 Escape 后焦点返回触发按钮',
      await moreTrigger.evaluate((element) => document.activeElement === element),
    )
  } else {
    check('命令面板/更多菜单包含主题切换入口', false, 'theme menu item not found')
  }

  await page.evaluate(() => localStorage.setItem('elecanvs-theme', 'light'))
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.reload()
  await page.locator('.canvas-host .x6-node').first().waitFor()
  await page.waitForTimeout(250)
  const compact = await metrics()
  await page.screenshot({ path: path.join(outDir, '07-compact-1280.png'), fullPage: true })
  check('1280×720 窄屏快照保持浅色主题', compact.theme === 'light', `theme=${compact.theme}`)
  check(
    '1280×720 画布宽度占比 ≥60%',
    compact.canvasRatio >= 0.6,
    `${(compact.canvasRatio * 100).toFixed(1)}%`,
  )
  check(
    '窄屏画布容器与 SVG 具有有效高度',
    Boolean(compact.canvasHost?.height > 100 && compact.canvasSvg?.height > 100),
    `host=${compact.canvasHost?.height ?? 0} svg=${compact.canvasSvg?.height ?? 0}`,
  )
  check('1280×720 页面无横向溢出', compact.rootOverflow <= 1, `overflow=${compact.rootOverflow}`)
  check(
    '1280×720 符号库无横向溢出',
    compact.paletteOverflow <= 1,
    `overflow=${compact.paletteOverflow}`,
  )

  await page.keyboard.press('Control+k')
  await page.locator('.command-palette input').fill('新建图纸')
  await page.keyboard.press('Enter')
  await page.locator('.new-canvas-dialog').waitFor()
  for (let index = 0; index < 12; index += 1) await page.keyboard.press('Tab')
  check(
    '新建图纸弹窗 Tab 焦点不会逃逸',
    await page.evaluate(() => Boolean(document.activeElement?.closest('.new-canvas-dialog'))),
  )
  await page.keyboard.press('Escape')
  await page.locator('.new-canvas-dialog').waitFor({ state: 'detached' })
  check('新建图纸弹窗支持 Escape 关闭', true)

  await page.keyboard.press('Control+k')
  await page.locator('.command-palette input').fill('新建图纸')
  await page.keyboard.press('Enter')
  await page.locator('.new-canvas-dialog').waitFor()
  await page.locator('.new-canvas-field input').fill('UI 键盘创建验收')
  await page.keyboard.press('Enter')
  await page.locator('.new-canvas-dialog').waitFor({ state: 'detached' })
  check(
    '新建图纸弹窗支持 Enter 创建',
    (await page.locator('.topbar-title-input').inputValue()).includes('UI 键盘创建验收'),
  )

  await page.keyboard.press('Control+k')
  await page.locator('.command-palette input').fill('新建图纸')
  await page.keyboard.press('Enter')
  await page.locator('.new-canvas-dialog').waitFor()
  await page.keyboard.press('Control+k')
  check(
    '其他弹窗打开时 CmdK 不叠加命令面板',
    (await page.locator('.command-palette').count()) === 0,
  )
  await page.locator('[data-template-key="plc-io"]').dblclick()
  await page.locator('.new-canvas-dialog').waitFor({ state: 'detached' })
  check('双击模板可直接创建图纸', true)

  const darkPage = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await darkPage.addInitScript(() => localStorage.setItem('elecanvs-theme', 'dark'))
  await darkPage.goto(base)
  check(
    '暗色主题在首屏脚本中预应用',
    await darkPage.evaluate(() => document.documentElement.dataset.theme === 'dark'),
  )
  await darkPage.close()

  const narrowPage = await browser.newPage({ viewport: { width: 900, height: 700 } })
  await narrowPage.goto(base)
  await narrowPage.locator('.x6-graph-svg').first().waitFor()
  check(
    '窄屏默认收起两侧面板',
    await narrowPage.evaluate(
      () =>
        document.querySelector('.workspace')?.classList.contains('shell-left-collapsed') === true &&
        document.querySelector('.workspace')?.classList.contains('shell-right-collapsed') === true,
    ),
  )
  check(
    '窄屏画布仍保持可用宽度',
    await narrowPage.locator('.canvas-wrap').evaluate((element) => element.clientWidth >= 500),
  )
  await narrowPage.close()

  check('无浏览器运行时错误', errors.length === 0, errors.join(' | ').slice(0, 500))
} finally {
  await writeFile(
    path.join(outDir, 'report.json'),
    JSON.stringify({ base, results, errors }, null, 2),
  )
  await browser.close()
}

if (results.some((result) => !result.ok)) process.exitCode = 1
