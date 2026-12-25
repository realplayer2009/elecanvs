import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  compareDshVersions,
  detectDshVersion,
  evaluateDshVersion,
  formatDshVersionWarning,
  VERIFIED_DSH_VERSIONS,
} from './dshVersion.js'
import { apply, type DshContextLike } from './index.js'

function fakeFs(files: Record<string, string>) {
  return {
    readFile: (path: string) => files[path] ?? null,
    exists: (path: string) => path in files,
  }
}

function manifest(name: string, version: string): string {
  return JSON.stringify({ name, version })
}

function fakeContext(logger?: { warn?: (message: string) => void }): DshContextLike {
  return {
    tools: { register: () => undefined },
    systemPrompt: {
      getSectionOrder: () => 5000,
      section: () => undefined,
    },
    ...(logger ? { logger } : {}),
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('detectDshVersion', () => {
  it('prefers the DSH_VERSION environment override', () => {
    expect(detectDshVersion({ env: { DSH_VERSION: ' 9.9.9 ' } })).toEqual({
      version: '9.9.9',
      source: 'env DSH_VERSION',
    })
  })

  it('walks up from argv[1] to the @deepseek-ai/dsh package', () => {
    const fs = fakeFs({
      '/opt/dsh/lib/bin.js': '',
      '/opt/dsh/package.json': manifest('@deepseek-ai/dsh', '0.1.2-rc.1'),
    })
    expect(detectDshVersion({ argv1: '/opt/dsh/lib/bin.js', env: {}, ...fs })).toEqual({
      version: '0.1.2-rc.1',
      source: 'argv[1]: /opt/dsh/package.json',
    })
  })

  it('finds the DSH package in node_modules while walking up from cwd', () => {
    const fs = fakeFs({
      '/repo/apps/cli/src/bin.ts': '',
      '/repo/node_modules/@deepseek-ai/dsh/package.json': manifest(
        '@deepseek-ai/dsh',
        '0.1.5-rc.2',
      ),
    })
    expect(detectDshVersion({ cwd: '/repo/apps/cli/src', env: {}, ...fs })).toEqual({
      version: '0.1.5-rc.2',
      source: 'cwd: /repo/node_modules/@deepseek-ai/dsh/package.json',
    })
  })

  it('falls back to the Electron app.asar dsh runtime manifest', () => {
    const fs = fakeFs({
      '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/package.json': manifest(
        '@deepseek-ai/dsh-desktop-runtime',
        '0.3.0-rc.5',
      ),
    })
    expect(
      detectDshVersion({
        cwd: '/tmp',
        env: {},
        resourcesPath: '/Applications/DeepSeek Harness.app/Contents/Resources',
        ...fs,
      }),
    ).toEqual({
      version: '0.3.0-rc.5',
      source: 'app.asar',
    })
  })

  it('ignores unrelated package manifests and returns null when nothing matches', () => {
    const fs = fakeFs({
      '/work/package.json': manifest('some-other-package', '1.2.3'),
      '/work/node_modules/@deepseek-ai/dsh/package.json': manifest('not-dsh', '1.2.3'),
    })
    expect(detectDshVersion({ argv1: '/work/bin.js', cwd: '/work', env: {}, ...fs })).toBeNull()
  })
})

describe('compareDshVersions', () => {
  it('orders rc prereleases numerically and releases after prereleases', () => {
    expect(compareDshVersions('0.1.2-rc.1', '0.1.5-rc.2')).toBeLessThan(0)
    expect(compareDshVersions('0.1.5-rc.2', '0.3.0-rc.5')).toBeLessThan(0)
    expect(compareDshVersions('0.3.0-rc.5', '0.3.0-rc.10')).toBeLessThan(0)
    expect(compareDshVersions('0.3.0-rc.5', '0.3.0')).toBeLessThan(0)
    expect(compareDshVersions('0.3.0', '0.3.0-rc.5')).toBeGreaterThan(0)
    expect(compareDshVersions('0.3.0', '0.3.0')).toBe(0)
    expect(compareDshVersions('not-a-version', '0.3.0')).toBeNull()
  })
})

describe('evaluateDshVersion', () => {
  it('accepts every verified version without a warning', () => {
    for (const version of VERIFIED_DSH_VERSIONS) {
      expect(evaluateDshVersion(version)).toEqual({ status: 'verified', version, warning: null })
    }
  })

  it('warns when an in-range version was not verified one by one', () => {
    const result = evaluateDshVersion('0.2.0')
    expect(result.status).toBe('untested')
    expect(result.warning).toContain('0.2.0')
    expect(result.warning).toContain('未逐版本验证')
  })

  it('warns for out-of-range versions but still describes non-blocking load', () => {
    const result = evaluateDshVersion('0.9.0')
    expect(result.status).toBe('unsupported')
    expect(result.warning).toContain('检测到未验证的 DSH 版本 0.9.0')
    expect(result.warning).toContain('插件仍会加载')
    expect(result.warning).toContain('DSH_INTEGRATION.md')
  })

  it('stays silent for unknown versions', () => {
    expect(evaluateDshVersion(null)).toEqual({ status: 'unknown', version: null, warning: null })
    expect(evaluateDshVersion('   ')).toEqual({ status: 'unknown', version: null, warning: null })
  })

  it('appends the probe source to the warning', () => {
    const warning = formatDshVersionWarning({
      version: '0.9.0',
      source: 'argv[1]: /x/package.json',
    })
    expect(warning).toContain('探测来源：argv[1]: /x/package.json')
    expect(formatDshVersionWarning({ version: '0.3.0-rc.5', source: 'app.asar' })).toBeNull()
    expect(formatDshVersionWarning(null)).toBeNull()
  })
})

describe('apply() version notice', () => {
  it('logs a non-blocking warning through ctx.logger for unverified DSH versions', () => {
    vi.stubEnv('DSH_VERSION', '9.9.9')
    const warn = vi.fn()
    apply(fakeContext({ warn }), { rootDir: '/tmp/elecanvs-root' })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('检测到未验证的 DSH 版本 9.9.9')
  })

  it('does not warn for a verified DSH version', () => {
    vi.stubEnv('DSH_VERSION', '0.3.0-rc.5')
    const warn = vi.fn()
    apply(fakeContext({ warn }), { rootDir: '/tmp/elecanvs-root' })
    expect(warn).not.toHaveBeenCalled()
  })
})
