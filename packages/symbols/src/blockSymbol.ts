import type { SymbolDefinition } from './builtinSymbols.js'

/** True when a symbol has a rectangular body covering most of its canvas. */
export function isBlockSymbol(symbol: SymbolDefinition): boolean {
  const canvasArea = symbol.width * symbol.height
  if (!Number.isFinite(canvasArea) || canvasArea <= 0) return false

  for (const match of symbol.svgBody.matchAll(/<rect\b([^>]*)>/g)) {
    const attrs = match[1]
    const width = Number(attrs.match(/\bwidth=["']([^"']+)["']/)?.[1])
    const height = Number(attrs.match(/\bheight=["']([^"']+)["']/)?.[1])
    if (
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      (width * height) / canvasArea >= 0.45
    ) {
      return true
    }
  }
  return false
}
