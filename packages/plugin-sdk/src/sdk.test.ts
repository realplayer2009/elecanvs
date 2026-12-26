import { describe, expect, it, vi } from 'vitest'
import {
  compareSemver,
  definePlugin,
  formatPluginError,
  loadPlugin,
  satisfiesVersion,
  validatePluginManifest,
  type PluginContribution,
  type PluginHost,
} from './index.js'

const manifest = {
  format: 'elecanvs-plugin' as const,
  formatVersion: 1 as const,
  id: 'demo-pack',
  name: 'Demo pack',
  version: '1.2.3',
  entry: './index.js',
  sdk: '^1.0.0',
}

describe('manifest validation', () => {
  it('validates and normalizes defaults', () => {
    const result = validatePluginManifest({ ...manifest, sdk: undefined })
    expect(result.valid).toBe(true)
    expect(result.manifest?.entry).toBe('./index.js')
    expect(result.manifest?.sdk).toBe('^1.0.0')
  })

  it.each([
    [{ id: 'UPPER' }, 'INVALID_ID'],
    [{ version: '1.0' }, 'INVALID_VERSION'],
    [{ entry: '../escape.js' }, 'INVALID_ENTRY'],
    [{ formatVersion: 2 }, 'UNSUPPORTED_FORMAT_VERSION'],
    [{ sdk: '^2.0.0' }, 'UNSUPPORTED_SDK'],
    [{ requires: ['../bad'] }, 'INVALID_REQUIRES'],
  ])('rejects malformed field %o', (patch, code) => {
    const result = validatePluginManifest({ ...manifest, ...patch })
    expect(result.valid).toBe(false)
    expect(result.issues.map((entry) => entry.code)).toContain(code)
    expect(formatPluginError(result.issues[0]!)).toContain(`[${result.issues[0]!.code}]`)
  })

  it('rejects non-objects and invalid SDK range syntax', () => {
    expect(validatePluginManifest(null).valid).toBe(false)
    expect(validatePluginManifest({ ...manifest, sdk: 'not-semver' }).valid).toBe(false)
  })
})

describe('SemVer compatibility', () => {
  it('orders versions and prereleases', () => {
    expect(compareSemver('1.10.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareSemver('1.0.0-rc.1', '1.0.0')).toBeLessThan(0)
    expect(compareSemver('1.0.0-rc.10', '1.0.0-rc.2')).toBeGreaterThan(0)
    expect(compareSemver('1.0.0+one', '1.0.0+two')).toBe(0)
  })

  it('supports comparators, wildcard, tilde, caret, alternatives and hyphens', () => {
    expect(satisfiesVersion('1.4.2', '^1.0.0')).toBe(true)
    expect(satisfiesVersion('2.0.0', '^1.0.0')).toBe(false)
    expect(satisfiesVersion('0.2.9', '^0.2.3')).toBe(true)
    expect(satisfiesVersion('0.3.0', '^0.2.3')).toBe(false)
    expect(satisfiesVersion('1.2.9', '~1.2.3')).toBe(true)
    expect(satisfiesVersion('1.3.0', '~1.2.3')).toBe(false)
    expect(satisfiesVersion('1.5.0', '>=1.4.0 <2.0.0')).toBe(true)
    expect(satisfiesVersion('3.1.0', '^1.0.0 || ^3.0.0')).toBe(true)
    expect(satisfiesVersion('1.5.0', '1.0.0 - 2.0.0')).toBe(true)
    expect(satisfiesVersion('1.4.9', '1.2 - 1.4')).toBe(true)
    expect(satisfiesVersion('1.5.0', '1.2 - 1.4')).toBe(false)
    expect(satisfiesVersion('1.5.0', '*')).toBe(true)
  })
})

describe('plugin loader', () => {
  it('loads, registers and deactivates an external plugin', async () => {
    const contributions: PluginContribution[] = [
      {
        kind: 'symbolPack',
        id: 'demo-symbols',
        name: 'Demo symbols',
        version: '1.0.0',
        symbols: [{ id: 'demo_symbol', svgBody: '<rect width="16" height="16"/>' }],
      },
    ]
    const register = vi.fn()
    const deactivate = vi.fn()
    const host: PluginHost = { sdkVersion: '1.0.0', elecanvsVersion: '1.1.0', register }
    const plugin = definePlugin({ manifest, contributions, activate() {}, deactivate })
    const result = await loadPlugin({ host, load: async () => plugin })
    expect(result.ok).toBe(true)
    expect(register).toHaveBeenCalledWith(contributions[0])
    if (result.ok) await result.deactivate()
    if (result.ok) await result.deactivate()
    expect(deactivate).toHaveBeenCalledTimes(1)
  })

  it('rejects incompatible host and missing peer before activation', async () => {
    const activate = vi.fn()
    const plugin = definePlugin({
      manifest: { ...manifest, elecanvs: '^2.0.0', requires: ['base'] },
      contributions: [],
      activate,
    })
    const result = await loadPlugin({
      host: { sdkVersion: '1.0.0', elecanvsVersion: '1.1.0', register() {} },
      load: () => plugin,
    })
    expect(result.ok).toBe(false)
    expect(result.ok === false && result.issues.map((entry) => entry.code)).toEqual([
      'UNSUPPORTED_HOST_VERSION',
      'MISSING_DEPENDENCY',
    ])
    expect(activate).not.toHaveBeenCalled()
  })

  it('returns structured factory and activation errors', async () => {
    const failed = await loadPlugin({
      host: { sdkVersion: '1.0.0', elecanvsVersion: '1.0.0', register() {} },
      load: () => {
        throw new Error('module unavailable')
      },
    })
    expect(failed.ok === false && failed.issues[0]?.message).toBe('module unavailable')
    const plugin = definePlugin({
      manifest,
      contributions: [],
      activate() {
        throw new Error('bad hook')
      },
    })
    const activated = await loadPlugin({
      host: { sdkVersion: '1.0.0', elecanvsVersion: '1.0.0', register() {} },
      load: () => plugin,
    })
    expect(activated.ok === false && activated.issues[0]?.code).toBe('ACTIVATION_FAILED')
  })
})
