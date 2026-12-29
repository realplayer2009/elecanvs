import { localize } from './i18n.js'

/**
 * Stale-build recovery helpers.
 *
 * A browser tab that stayed open across a rebuild keeps running the old entry bundle, while the
 * lazy-loaded chunks (jsPDF, svg2pdf, exceljs, elkjs …) it references no longer exist on disk.
 * Dynamic `import()` then fails with "Importing a module script failed." (Safari) or
 * "Failed to fetch dynamically imported module" (Chrome). These helpers detect that a newer build
 * is deployed, and turn chunk-load failures into an actionable "refresh the page" message.
 */

const MODULE_SCRIPT_TAG_RE = /<script\b[^>]*>/gi
const TYPE_MODULE_RE = /\btype\s*=\s*["']module["']/i
const SRC_ATTR_RE = /\bsrc\s*=\s*["']([^"']+)["']/i

/** All module script `src` attributes found in an HTML document (entry chunks of a Vite build). */
export function extractModuleScriptSrcs(html: string): string[] {
  const srcs: string[] = []
  for (const tag of html.match(MODULE_SCRIPT_TAG_RE) ?? []) {
    if (!TYPE_MODULE_RE.test(tag)) continue
    const src = SRC_ATTR_RE.exec(tag)?.[1]
    if (src) srcs.push(src)
  }
  return srcs
}

function resolveScriptSrc(src: string, baseUrl: string | undefined): string {
  if (!baseUrl) return src
  try {
    return new URL(src, baseUrl).href
  } catch {
    return src
  }
}

/**
 * Whether `html` (the freshly served page) points at a different entry script than the one this
 * page loaded. Returns false when the HTML carries no module script (e.g. an error page).
 */
export function hasNewBuild(html: string, currentScriptSrc: string, baseUrl?: string): boolean {
  if (!currentScriptSrc) return false
  const nextSrcs = extractModuleScriptSrcs(html)
  if (nextSrcs.length === 0) return false
  const current = resolveScriptSrc(currentScriptSrc, baseUrl)
  return !nextSrcs.some((src) => resolveScriptSrc(src, baseUrl) === current)
}

const STALE_CHUNK_ERROR_PATTERNS: RegExp[] = [
  /importing a module script failed/i,
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /loading (?:css )?chunk [\w-]+ failed/i,
  /chunkloaderror/i,
]

/** Whether an error thrown by a dynamic `import()` looks like a stale/missing lazy chunk. */
export function isStaleBuildError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '')
  return STALE_CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message))
}

/** Error detail shown in export failure messages; stale chunks get an actionable refresh hint. */
export function describeExportFailure(err: unknown): string {
  if (isStaleBuildError(err)) return localize('页面已更新，请刷新页面后重试。')
  return err instanceof Error ? err.message : String(err)
}

export interface StaleBuildWatchOptions {
  /** `src` attribute of the module entry script the running page loaded. */
  currentScriptSrc: string
  /** URL fetched to compare the deployed HTML against the running page (defaults to location.href). */
  pageUrl?: string
  fetchImpl?: typeof fetch
  /** Polling interval; visibility/focus checks also run between ticks. */
  intervalMs?: number
  doc?: Document
  win?: Window
  onChange: () => void
}

/**
 * Poll the deployed HTML and call `onChange` once when it references a different entry script.
 * Returns a cleanup function. Checks run on an interval and whenever the tab regains focus.
 */
export function startStaleBuildWatch(options: StaleBuildWatchOptions): () => void {
  const { currentScriptSrc, onChange, intervalMs = 60_000 } = options
  const win = options.win ?? (typeof window !== 'undefined' ? window : undefined)
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : undefined)
  const pageUrl = options.pageUrl ?? win?.location?.href ?? ''
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined)
  if (!win || !fetchImpl || !pageUrl || !currentScriptSrc) return () => {}

  let stopped = false
  let checking = false
  const check = async () => {
    if (stopped || checking) return
    checking = true
    try {
      const response = await fetchImpl(pageUrl, { cache: 'no-store' })
      if (!response.ok) return
      const html = await response.text()
      if (stopped) return
      if (hasNewBuild(html, currentScriptSrc, pageUrl)) {
        stopped = true
        onChange()
      }
    } catch {
      // Offline or server restarting: keep the current page, try again on the next tick.
    } finally {
      checking = false
    }
  }

  const onVisibility = () => {
    if (doc?.visibilityState === 'visible') void check()
  }
  const onFocus = () => void check()
  const timer = win.setInterval(() => void check(), intervalMs)
  win.addEventListener('focus', onFocus)
  doc?.addEventListener('visibilitychange', onVisibility)
  void check()

  return () => {
    stopped = true
    win.clearInterval(timer)
    win.removeEventListener('focus', onFocus)
    doc?.removeEventListener('visibilitychange', onVisibility)
  }
}
