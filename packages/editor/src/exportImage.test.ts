import { describe, expect, it, vi } from 'vitest'
import { clearPdfFontCache, loadPdfFontBase64, normalizeSvgForPdf } from './exportImage.js'

interface FakeElement {
  tagName: string
  getAttribute: (name: string) => string | null
  setAttribute: (name: string, value: string) => void
  removeAttribute: (name: string) => void
  hasAttribute: (name: string) => boolean
  querySelectorAll: (selector: string) => FakeElement[]
}

function makeEl(
  tagName: string,
  initialAttrs: Record<string, string> = {},
  children: FakeElement[] = [],
): FakeElement {
  const attrs = new Map(Object.entries(initialAttrs))
  return {
    tagName,
    getAttribute: (name) => attrs.get(name) ?? null,
    setAttribute: (name, value) => {
      attrs.set(name, value)
    },
    removeAttribute: (name) => {
      attrs.delete(name)
    },
    hasAttribute: (name) => attrs.has(name),
    querySelectorAll: (selector) => {
      if (selector !== '*') return []
      const result: FakeElement[] = []
      const visit = (nodes: FakeElement[]) => {
        for (const node of nodes) {
          result.push(node)
          visit(node.querySelectorAll('*'))
        }
      }
      visit(children)
      return result
    },
  }
}

describe('normalizeSvgForPdf', () => {
  it('converts 8-digit and 4-digit hex colors into SVG 1.1 hex plus opacity', () => {
    const g = makeEl('rect', { fill: '#2563eb0d', stroke: '#0284c714' })
    const mul = makeEl('rect', { fill: '#11182780', 'fill-opacity': '0.5' })
    const short = makeEl('rect', { fill: '#f008' })
    const styled = makeEl('rect', { style: 'fill: #64748b0d; stroke: #0f172a' })
    const svg = makeEl('svg', {}, [g, mul, short, styled])

    normalizeSvgForPdf(svg as unknown as SVGElement)

    expect(g.getAttribute('fill')).toBe('#2563eb')
    expect(Number(g.getAttribute('fill-opacity'))).toBeCloseTo(0x0d / 255, 3)
    expect(g.getAttribute('stroke')).toBe('#0284c7')
    expect(Number(g.getAttribute('stroke-opacity'))).toBeCloseTo(0x14 / 255, 3)

    expect(mul.getAttribute('fill')).toBe('#111827')
    expect(Number(mul.getAttribute('fill-opacity'))).toBeCloseTo((0x80 / 255) * 0.5, 3)

    expect(short.getAttribute('fill')).toBe('#ff0000')
    expect(Number(short.getAttribute('fill-opacity'))).toBeCloseTo(0x88 / 255, 3)

    expect(styled.getAttribute('style')).toContain('fill: #64748b')
    expect(styled.getAttribute('style')).toContain('fill-opacity: 0.051')
    expect(styled.getAttribute('style')).toContain('stroke: #0f172a')
  })

  it('strips paint-order stroke halos from text elements without touching normal strokes', () => {
    const halo = makeEl('text', {
      fill: '#475569',
      stroke: '#ffffff',
      'stroke-width': '2.5',
      'stroke-linejoin': 'round',
      'paint-order': 'stroke',
      'dominant-baseline': 'middle',
    })
    const haloStyle = makeEl('text', {
      style: 'paint-order: stroke fill; stroke: #fff; stroke-width: 2; fill: #0f172a',
      'dominant-baseline': 'middle',
    })
    const normal = makeEl('text', {
      fill: '#0f172a',
      stroke: '#dc2626',
      'stroke-width': '1',
      'paint-order': 'fill stroke',
      'alignment-baseline': 'hanging',
    })
    const box = makeEl('rect', {
      fill: 'none',
      stroke: '#0f172a',
      'stroke-width': '2',
      'paint-order': 'stroke',
    })
    const svg = makeEl('svg', {}, [halo, haloStyle, normal, box])

    normalizeSvgForPdf(svg as unknown as SVGElement)

    expect(halo.getAttribute('fill')).toBe('#475569')
    expect(halo.hasAttribute('stroke')).toBe(false)
    expect(halo.hasAttribute('stroke-width')).toBe(false)
    expect(halo.hasAttribute('stroke-linejoin')).toBe(false)
    expect(halo.hasAttribute('paint-order')).toBe(false)
    expect(halo.getAttribute('alignment-baseline')).toBe('middle')

    expect(haloStyle.getAttribute('style')).toBe('fill: #0f172a')
    expect(haloStyle.getAttribute('alignment-baseline')).toBe('middle')

    expect(normal.getAttribute('stroke')).toBe('#dc2626')
    expect(normal.getAttribute('alignment-baseline')).toBe('hanging')

    expect(box.getAttribute('stroke')).toBe('#0f172a')
  })

  it('normalizes 8-digit hex on the root SVG element itself', () => {
    const svg = makeEl('svg', { fill: '#2563eb0d' })
    normalizeSvgForPdf(svg as unknown as SVGElement)
    expect(svg.getAttribute('fill')).toBe('#2563eb')
    expect(Number(svg.getAttribute('fill-opacity'))).toBeCloseTo(0x0d / 255, 3)
  })
})

describe('loadPdfFontBase64', () => {
  it('caches font fetches and evicts failed requests', async () => {
    clearPdfFontCache()
    const originalFetch = globalThis.fetch
    const originalFileReader = globalThis.FileReader
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValue({ ok: true, blob: async () => new Blob(['abc']) })
    class FakeFileReader {
      result = 'data:font/ttf;base64,QUJD'
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      readAsDataURL() {
        this.onload?.()
      }
    }
    globalThis.fetch = fetchMock as unknown as typeof fetch
    globalThis.FileReader = FakeFileReader as unknown as typeof FileReader
    try {
      await expect(loadPdfFontBase64('/test-font.ttf')).rejects.toThrow()
      const first = await loadPdfFontBase64('/test-font.ttf')
      const second = await loadPdfFontBase64('/test-font.ttf')
      expect(first).toBe('QUJD')
      expect(second).toBe('QUJD')
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      clearPdfFontCache()
      globalThis.fetch = originalFetch
      globalThis.FileReader = originalFileReader
    }
  })
})
