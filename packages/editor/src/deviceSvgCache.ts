import { buildDeviceSvgDataUrl, type SymbolDefinition } from '@elecanvs/symbols'

const DEVICE_SVG_CACHE_LIMIT = 256
const deviceSvgDataUrlCache = new Map<string, string>()

/**
 * `buildDeviceSvgDataUrl` ignores tag/name and only renders size + svgBody, so
 * cache on that exact signature. Custom symbols can be re-registered with the
 * same id but a different body, and they still get a fresh data URL.
 */
export function getDeviceSvgDataUrl(
  sym: SymbolDefinition,
  tag: string,
  name: string,
  fontSize?: number,
): string {
  const key = `${sym.width}x${sym.height}:${sym.svgBody}:f${fontSize ?? ''}`
  const cached = deviceSvgDataUrlCache.get(key)
  if (cached !== undefined) {
    // Refresh recency so frequently reused symbols stay cached (LRU order).
    deviceSvgDataUrlCache.delete(key)
    deviceSvgDataUrlCache.set(key, cached)
    return cached
  }
  const dataUrl = buildDeviceSvgDataUrl(sym, tag, name, fontSize)
  if (deviceSvgDataUrlCache.size >= DEVICE_SVG_CACHE_LIMIT) {
    const oldestKey = deviceSvgDataUrlCache.keys().next().value
    if (oldestKey !== undefined) deviceSvgDataUrlCache.delete(oldestKey)
  }
  deviceSvgDataUrlCache.set(key, dataUrl)
  return dataUrl
}

/** Test helper: drop all cached device SVG data URLs. */
export function clearDeviceSvgDataUrlCache(): void {
  deviceSvgDataUrlCache.clear()
}
