import { describe, expect, it, vi } from 'vitest'
import {
  describeExportFailure,
  extractModuleScriptSrcs,
  hasNewBuild,
  isStaleBuildError,
  startStaleBuildWatch,
} from './staleBuild.js'

const OLD_HTML =
  '<!doctype html><html><head><script type="module" crossorigin src="/assets/main-old.js"></script></head><body></body></html>'
const NEW_HTML =
  '<!doctype html><html><head><script type="module" crossorigin src="/assets/main-new.js"></script></head><body></body></html>'

describe('staleBuild', () => {
  it('extracts only external module script sources', () => {
    const html =
      '<script>inline()</script><script type="module" src="/a.js"></script>' +
      '<script src="/classic.js"></script><script src="/b.js" type="module"></script>'
    expect(extractModuleScriptSrcs(html)).toEqual(['/a.js', '/b.js'])
    expect(extractModuleScriptSrcs('<p>no scripts</p>')).toEqual([])
  })

  it('detects a new entry script and ignores unchanged or script-less pages', () => {
    expect(hasNewBuild(OLD_HTML, '/assets/main-old.js')).toBe(false)
    expect(hasNewBuild(NEW_HTML, '/assets/main-old.js')).toBe(true)
    expect(hasNewBuild(NEW_HTML, '')).toBe(false)
    expect(hasNewBuild('<html><body>error page</body></html>', '/assets/main-old.js')).toBe(false)
    expect(
      hasNewBuild(
        '<script type="module" src="https://example.test/assets/main-old.js"></script>',
        '/assets/main-old.js',
        'https://example.test/',
      ),
    ).toBe(false)
  })

  it('recognizes stale chunk errors across browsers', () => {
    expect(isStaleBuildError(new Error('Importing a module script failed.'))).toBe(true)
    expect(
      isStaleBuildError(
        new TypeError('Failed to fetch dynamically imported module: http://x/a.js'),
      ),
    ).toBe(true)
    expect(isStaleBuildError(new Error('error loading dynamically imported module: a.js'))).toBe(
      true,
    )
    expect(isStaleBuildError(new Error('Loading chunk 42 failed.'))).toBe(true)
    expect(isStaleBuildError(new Error('导出超时'))).toBe(false)
    expect(isStaleBuildError(undefined)).toBe(false)
  })

  it('replaces stale chunk errors with an actionable refresh hint', () => {
    expect(describeExportFailure(new Error('Importing a module script failed.'))).toBe(
      '页面已更新，请刷新页面后重试。',
    )
    expect(describeExportFailure(new Error('boom'))).toBe('boom')
  })

  it('watches for a deployed build and reports it once', async () => {
    let html = OLD_HTML
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      text: async () => html,
    })) as unknown as typeof fetch
    const listeners = new Map<string, () => void>()
    const win = {
      location: { href: 'http://127.0.0.1:5190/' },
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
      addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
      removeEventListener: (name: string) => listeners.delete(name),
    }
    const doc = {
      visibilityState: 'visible',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }
    const onChange = vi.fn()
    const stop = startStaleBuildWatch({
      currentScriptSrc: '/assets/main-old.js',
      pageUrl: 'http://127.0.0.1:5190/',
      fetchImpl,
      win: win as unknown as Window,
      doc: doc as unknown as Document,
      onChange,
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(onChange).not.toHaveBeenCalled()
    html = NEW_HTML
    listeners.get('focus')?.()
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
    listeners.get('focus')?.()
    await Promise.resolve()
    expect(onChange).toHaveBeenCalledTimes(1)
    stop()
    expect(win.clearInterval).toHaveBeenCalled()
  })

  it('ignores fetch failures while checking', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline')
    }) as unknown as typeof fetch
    const onChange = vi.fn()
    const stop = startStaleBuildWatch({
      currentScriptSrc: '/assets/main-old.js',
      pageUrl: 'http://127.0.0.1:5190/',
      fetchImpl,
      win: {
        location: { href: 'http://127.0.0.1:5190/' },
        setInterval: () => 1,
        clearInterval: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
      } as unknown as Window,
      onChange,
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(onChange).not.toHaveBeenCalled()
    stop()
  })
})
