import { describe, expect, it } from 'vitest'
import {
  hoistRotatedSvgImages,
  multiplySvgMatrices,
  parseSvgTransform,
} from './svgImageTransform.js'

class FakeNode {
  readonly nodeType = 1
  readonly attrs = new Map<string, string>()
  children: FakeNode[] = []
  parentNode: FakeNode | null = null

  constructor(
    readonly tagName: string,
    attrs: Record<string, string> = {},
  ) {
    for (const [name, value] of Object.entries(attrs)) this.attrs.set(name, value)
  }

  append(...children: FakeNode[]): this {
    for (const child of children) {
      child.parentNode = this
      this.children.push(child)
    }
    return this
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null
  }

  getAttributeNS(_namespace: string, name: string): string | null {
    return this.attrs.get(`xlink:${name}`) ?? null
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value)
  }

  insertBefore(node: FakeNode, reference: FakeNode | null): FakeNode {
    if (node.parentNode) {
      const index = node.parentNode.children.indexOf(node)
      if (index >= 0) node.parentNode.children.splice(index, 1)
    }
    node.parentNode = this
    const target = reference ? this.children.indexOf(reference) : -1
    if (target < 0) this.children.push(node)
    else this.children.splice(target, 0, node)
    return node
  }

  querySelectorAll(selector: string): FakeNode[] {
    const result: FakeNode[] = []
    const visit = (node: FakeNode) => {
      for (const child of node.children) {
        if (selector === '*' || child.tagName === selector) result.push(child)
        visit(child)
      }
    }
    visit(this)
    return result
  }
}

const SVG_IMAGE_HREF = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22x%22%2F%3E'

function svgTree() {
  const image = new FakeNode('image', {
    'xlink:href': SVG_IMAGE_HREF,
    width: '135',
    height: '400',
  })
  const text = new FakeNode('text')
  const nodeGroup = new FakeNode('g', { transform: 'translate(100,100) rotate(90,67.5,200)' })
  nodeGroup.append(image, text)
  const stage = new FakeNode('g').append(nodeGroup)
  const svg = new FakeNode('svg').append(stage)
  return { svg, stage, nodeGroup, image, text }
}

describe('parseSvgTransform', () => {
  it('combines translate and rotate-around-center into one matrix', () => {
    const matrix = parseSvgTransform('translate(100,100) rotate(90,67.5,200)')
    const expected = [0, 1, -1, 0, 367.5, 232.5]
    matrix.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 6))
  })

  it('parses plain rotate, matrix and scale tokens', () => {
    parseSvgTransform('rotate(180)').forEach((value, index) =>
      expect(value).toBeCloseTo([-1, 0, 0, -1, 0, 0][index], 6),
    )
    expect(parseSvgTransform('matrix(1 2 3 4 5 6)')).toEqual([1, 2, 3, 4, 5, 6])
    const scaled = parseSvgTransform('scale(2)')
    expect(scaled).toEqual([2, 0, 0, 2, 0, 0])
  })

  it('multiplies matrices in SVG transform order', () => {
    const translated = parseSvgTransform('translate(10,20)')
    const rotated = parseSvgTransform('rotate(90)')
    const combined = multiplySvgMatrices(translated, rotated)
    combined.forEach((value, index) => expect(value).toBeCloseTo([0, 1, -1, 0, 10, 20][index], 6))
  })
})

describe('hoistRotatedSvgImages', () => {
  it('moves a 90° rotated image out of the rotated group and keeps its transform', () => {
    const { svg, stage, nodeGroup, image, text } = svgTree()

    hoistRotatedSvgImages(svg as unknown as Element)

    expect(stage.children[0]).toBe(image)
    expect(stage.children[1]).toBe(nodeGroup)
    expect(nodeGroup.children).toEqual([text])
    expect(image.parentNode).toBe(stage)
    const matrix = parseSvgTransform(image.getAttribute('transform') ?? '')
    ;[0, 1, -1, 0, 367.5, 232.5].forEach((value, index) =>
      expect(matrix[index]).toBeCloseTo(value, 5),
    )
  })

  it('leaves pure translations and 180° turns untouched', () => {
    const translated = new FakeNode('g', { transform: 'translate(10,20)' }).append(
      new FakeNode('image', { 'xlink:href': SVG_IMAGE_HREF }),
    )
    const halfTurn = new FakeNode('g', { transform: 'translate(10,20) rotate(180,5,5)' }).append(
      new FakeNode('image', { 'xlink:href': SVG_IMAGE_HREF }),
    )
    const svg = new FakeNode('svg').append(translated, halfTurn)

    hoistRotatedSvgImages(svg as unknown as Element)

    expect(translated.children).toHaveLength(1)
    expect(translated.children[0].parentNode).toBe(translated)
    expect(translated.children[0].getAttribute('transform')).toBeNull()
    expect(halfTurn.children).toHaveLength(1)
    expect(halfTurn.children[0].parentNode).toBe(halfTurn)
    expect(halfTurn.children[0].getAttribute('transform')).toBeNull()
  })

  it('leaves raster images and self-rotated images untouched', () => {
    const png = new FakeNode('image', { 'xlink:href': 'data:image/png;base64,AAAA' })
    const rotatedGroup = new FakeNode('g', { transform: 'rotate(90,10,10)' }).append(png)
    const selfRotated = new FakeNode('image', {
      'xlink:href': SVG_IMAGE_HREF,
      transform: 'rotate(90,10,10)',
    })
    const plainGroup = new FakeNode('g', { transform: 'translate(5,5)' }).append(selfRotated)
    const svg = new FakeNode('svg').append(rotatedGroup, plainGroup)

    hoistRotatedSvgImages(svg as unknown as Element)

    expect(rotatedGroup.children).toEqual([png])
    expect(png.getAttribute('transform')).toBeNull()
    expect(plainGroup.children).toEqual([selfRotated])
    expect(selfRotated.getAttribute('transform')).toBe('rotate(90,10,10)')
  })

  it('composes nested ancestor transforms and an existing image transform', () => {
    const image = new FakeNode('image', {
      'xlink:href': SVG_IMAGE_HREF,
      transform: 'translate(5,5)',
    })
    const inner = new FakeNode('g', { transform: 'rotate(270,10,10)' }).append(image)
    const outer = new FakeNode('g', { transform: 'translate(100,50)' }).append(inner)
    const stage = new FakeNode('g').append(outer)
    const svg = new FakeNode('svg').append(stage)

    hoistRotatedSvgImages(svg as unknown as Element)

    expect(stage.children[0]).toBe(image)
    expect(stage.children[1]).toBe(outer)
    expect(inner.children).toEqual([])
    const matrix = parseSvgTransform(image.getAttribute('transform') ?? '')
    const expected = multiplySvgMatrices(
      parseSvgTransform('translate(100,50) rotate(270,10,10)'),
      parseSvgTransform('translate(5,5)'),
    )
    matrix.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 5))
  })
})
