/**
 * librsvg (observed with 2.63.3) mis-renders an `<image>` whose href is an SVG data URL
 * when a rotation lives on an ancestor `<g>`: the image is drawn shrunk and its text is
 * squashed. The same rotation applied directly on the `<image>` element renders correctly.
 *
 * `hoistRotatedSvgImages` moves such images next to their outermost transformed ancestor
 * (keeping paint order) and writes the accumulated transform onto the `<image>` itself.
 * Browsers render both forms identically, so the exported SVG stays portable.
 */

export type SvgMatrix = [number, number, number, number, number, number]

const IDENTITY: SvgMatrix = [1, 0, 0, 1, 0, 0]
const TRANSFORM_TOKEN = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g

export function multiplySvgMatrices(a: SvgMatrix, b: SvgMatrix): SvgMatrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ]
}

/** Parse an SVG `transform` attribute list into a single affine matrix. */
export function parseSvgTransform(transform: string): SvgMatrix {
  let result: SvgMatrix = [...IDENTITY]
  for (const match of transform.matchAll(TRANSFORM_TOKEN)) {
    const name = match[1]
    const args = match[2]
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
    if (args.length === 0 || args.some((value) => !Number.isFinite(value))) continue
    let matrix: SvgMatrix
    switch (name) {
      case 'matrix':
        if (args.length < 6) continue
        matrix = [args[0], args[1], args[2], args[3], args[4], args[5]]
        break
      case 'translate':
        matrix = [1, 0, 0, 1, args[0], args[1] ?? 0]
        break
      case 'scale':
        matrix = [args[0], 0, 0, args[1] ?? args[0], 0, 0]
        break
      case 'rotate': {
        const radians = (args[0] * Math.PI) / 180
        const cos = Math.cos(radians)
        const sin = Math.sin(radians)
        const rotation: SvgMatrix = [cos, sin, -sin, cos, 0, 0]
        if (args.length >= 3) {
          const around: SvgMatrix = [1, 0, 0, 1, args[1], args[2]]
          const aroundInverse: SvgMatrix = [1, 0, 0, 1, -args[1], -args[2]]
          matrix = multiplySvgMatrices(multiplySvgMatrices(around, rotation), aroundInverse)
        } else {
          matrix = rotation
        }
        break
      }
      case 'skewX':
        matrix = [1, 0, Math.tan((args[0] * Math.PI) / 180), 1, 0, 0]
        break
      case 'skewY':
        matrix = [1, Math.tan((args[0] * Math.PI) / 180), 0, 1, 0, 0]
        break
      default:
        continue
    }
    result = multiplySvgMatrices(result, matrix)
  }
  return result
}

function hasOffAxisRotation(matrix: SvgMatrix): boolean {
  return Math.abs(matrix[1]) > 1e-6 || Math.abs(matrix[2]) > 1e-6
}

function formatMatrixNumber(value: number): string {
  const rounded = Math.round(value * 1e6) / 1e6
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function readImageHref(image: Element): string {
  return (
    image.getAttribute('href') ??
    image.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ??
    image.getAttribute('xlink:href') ??
    ''
  )
}

/**
 * Hoist ancestor rotations of SVG data-URL `<image>` elements onto the image itself.
 * Rotations that are already on the image, or only 180° turns (which librsvg handles),
 * are left untouched.
 */
export function hoistRotatedSvgImages(svg: Element): void {
  const images = Array.from(svg.querySelectorAll('image'))
  for (const image of images) {
    if (!/^data:image\/svg\+xml/i.test(readImageHref(image))) continue

    const transformedAncestors: Element[] = []
    let node: Node | null = image.parentNode
    while (node && node !== svg && node.nodeType === 1) {
      const element = node as Element
      if (element.getAttribute('transform')) transformedAncestors.unshift(element)
      node = node.parentNode
    }
    if (transformedAncestors.length === 0) continue

    let ancestorMatrix: SvgMatrix = [...IDENTITY]
    for (const ancestor of transformedAncestors) {
      ancestorMatrix = multiplySvgMatrices(
        ancestorMatrix,
        parseSvgTransform(ancestor.getAttribute('transform') ?? ''),
      )
    }
    if (!hasOffAxisRotation(ancestorMatrix)) continue

    const ownTransform = image.getAttribute('transform')
    const combined = ownTransform
      ? multiplySvgMatrices(ancestorMatrix, parseSvgTransform(ownTransform))
      : ancestorMatrix
    const outermost = transformedAncestors[0]
    const parent = outermost.parentNode
    if (!parent) continue

    image.setAttribute('transform', `matrix(${combined.map(formatMatrixNumber).join(' ')})`)
    // Insert right before the outermost transformed ancestor: paint order is preserved
    // (the image stays under the node's ports and labels) and no rotated ancestor remains.
    parent.insertBefore(image, outermost)
  }
}
