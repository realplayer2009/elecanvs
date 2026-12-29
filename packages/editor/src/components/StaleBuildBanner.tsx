import { useEffect, useState } from 'react'
import { localize } from '../i18n.js'
import { startStaleBuildWatch } from '../staleBuild.js'

/**
 * A tab left open across a rebuild keeps the old entry bundle while its lazy chunks are gone.
 * Detect a newly deployed build (or a chunk-load failure) and offer a one-click refresh.
 */
export function StaleBuildBanner() {
  const [stale, setStale] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !/^https?:$/.test(window.location.protocol)) return
    const onStale = () => setStale(true)
    window.addEventListener('vite:preloadError', onStale)
    const entrySrc = document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? ''
    const stop = startStaleBuildWatch({ currentScriptSrc: entrySrc, onChange: onStale })
    return () => {
      stop()
      window.removeEventListener('vite:preloadError', onStale)
    }
  }, [])
  if (!stale) return null
  return (
    <div className="stale-build-banner" role="alert" data-testid="stale-build-banner">
      <span>{localize('检测到应用已更新，请刷新页面以使用最新功能。')}</span>
      <button
        type="button"
        data-testid="stale-build-reload"
        onClick={() => window.location.reload()}
      >
        {localize('刷新页面')}
      </button>
    </div>
  )
}
