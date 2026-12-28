import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'

const execFileAsync = promisify(execFile)

test.describe('per-sheet SVG / PDF export', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)
  })

  test('exports single-page SVG files for every sheet as one zip archive', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.locator('.sample-select').selectOption('nested-cabinet')
    await expect(page.locator('.tab-btn', { hasText: 'ERC' })).toBeVisible()
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    const scope = page.locator('#io-export-scope')
    await expect(scope).toBeVisible()
    const sheetCount = (await scope.locator('option').count()) - 1
    expect(sheetCount).toBeGreaterThan(1)

    const svgZipPromise = page.waitForEvent('download')
    await page.getByTestId('io-export-svg-btn').click()
    const svgZip = await svgZipPromise
    expect(svgZip.suggestedFilename()).toMatch(/-svg\.zip$/)
    const svgZipPath = await svgZip.path()
    expect(svgZipPath).toBeTruthy()
    const svgZipText = new TextDecoder().decode(await readFile(svgZipPath!))
    expect(svgZipText.match(/\.svg/g)?.length ?? 0).toBeGreaterThanOrEqual(sheetCount * 2)
    await expect(page.locator('.statusbar')).toContainText(`已导出 ${sheetCount} 张图纸`)

    expect(errors).toEqual([])
  })

  test('exports the selected sheet as one single-page vector PDF', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.locator('.sample-select').selectOption('nested-cabinet')
    await expect(page.locator('.tab-btn', { hasText: 'ERC' })).toBeVisible()
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    const scope = page.locator('#io-export-scope')
    await expect(scope).toBeVisible()
    await scope.selectOption({ index: 1 })
    const selectedSheet = await scope.inputValue()

    const pdfPromise = page.waitForEvent('download')
    await page.getByTestId('io-export-pdf-btn').click()
    const pdf = await pdfPromise
    expect(pdf.suggestedFilename()).toMatch(new RegExp(`-${selectedSheet}\\.pdf$`))
    const pdfPath = await pdf.path()
    expect(pdfPath).toBeTruthy()
    const pdfBuffer = await readFile(pdfPath!)
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(pdfBuffer.byteLength).toBeGreaterThan(10 * 1024)
    expect(pdfBuffer.includes(Buffer.from('/FontFile2'))).toBe(true)
    // jsPDF keeps object dictionaries uncompressed, so the page tree can be counted without tools.
    expect(pdfBuffer.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).toHaveLength(1)
    let pdfText: string | null = null
    try {
      const { stdout } = await execFileAsync('pdftotext', [pdfPath!, '-'], { encoding: 'utf8' })
      pdfText = stdout
    } catch (error) {
      // pdftotext (poppler-utils) is optional locally; CI installs it.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (pdfText !== null) {
      const pages = pdfText.split('\f').filter((pageText) => pageText.trim().length > 0)
      expect(pages).toHaveLength(1)
      expect(pdfText).toContain('分层控制柜接线图')
    }
    await expect(page.locator('.statusbar')).toContainText('已导出')

    // All sheets as PDF: one single-page file per sheet, packed into a zip.
    await scope.selectOption('all')
    const pdfZipPromise = page.waitForEvent('download')
    await page.getByTestId('io-export-pdf-btn').click()
    const pdfZip = await pdfZipPromise
    expect(pdfZip.suggestedFilename()).toMatch(/-pdf\.zip$/)
    const pdfZipPath = await pdfZip.path()
    expect(pdfZipPath).toBeTruthy()
    const zipBuffer = await readFile(pdfZipPath!)
    expect(zipBuffer.subarray(0, 2).toString('ascii')).toBe('PK')
    expect(zipBuffer.includes(Buffer.from('%PDF-'))).toBe(true)

    expect(errors).toEqual([])
  })

  test('top-bar 导出当页 PDF exports only the active sheet as a single-page vector PDF', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.locator('.sample-select').selectOption('nested-cabinet')
    await expect(page.locator('.tab-btn', { hasText: 'ERC' })).toBeVisible()
    const s2Tab = page.locator('.sheet-bar .sheet-tab').filter({
      has: page.locator('.sheet-id', { hasText: /^S2$/ }),
    })
    await s2Tab.click()
    await expect(s2Tab).toHaveClass(/active/)
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)

    await page.getByTestId('export-menu-btn').click()
    const pdfPromise = page.waitForEvent('download')
    await page.locator('.export-menu [role="menuitem"][title="导出当页 PDF"]').click()
    const pdf = await pdfPromise
    expect(pdf.suggestedFilename()).toMatch(/-S2\.pdf$/)
    const pdfPath = await pdf.path()
    expect(pdfPath).toBeTruthy()
    const pdfBuffer = await readFile(pdfPath!)
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(pdfBuffer.byteLength).toBeGreaterThan(10 * 1024)
    expect(pdfBuffer.includes(Buffer.from('/FontFile2'))).toBe(true)
    expect(pdfBuffer.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).toHaveLength(1)
    await expect(page.locator('.statusbar')).toContainText('已导出')

    let pdfText: string | null = null
    try {
      const { stdout } = await execFileAsync('pdftotext', [pdfPath!, '-'], { encoding: 'utf8' })
      pdfText = stdout
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (pdfText !== null) {
      expect(pdfText).toContain('KA1')
      expect(pdfText).not.toContain('EH1')
    }

    // The export follows the active sheet: switching to S3 exports S3 instead.
    await page
      .locator('.sheet-bar .sheet-tab')
      .filter({
        has: page.locator('.sheet-id', { hasText: /^S3$/ }),
      })
      .click()
    await page.getByTestId('export-menu-btn').click()
    const s3Promise = page.waitForEvent('download')
    await page.locator('.export-menu [role="menuitem"][title="导出当页 PDF"]').click()
    const s3Pdf = await s3Promise
    expect(s3Pdf.suggestedFilename()).toMatch(/-S3\.pdf$/)

    expect(errors).toEqual([])
  })

  test('a single-sheet drawing downloads as one plain file without zipping', async ({ page }) => {
    await page.locator('.sample-select').selectOption('robotics')
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await expect(page.locator('#io-export-scope')).toHaveCount(0)

    const svgPromise = page.waitForEvent('download')
    await page.getByTestId('io-export-svg-btn').click()
    const svg = await svgPromise
    expect(svg.suggestedFilename()).toMatch(/\.svg$/)
    const svgPath = await svg.path()
    expect(svgPath).toBeTruthy()
    const svgText = (await readFile(svgPath!)).toString('utf8')
    expect(svgText.startsWith('<svg')).toBe(true)
    expect(svgText).toContain('<text')
  })
})
