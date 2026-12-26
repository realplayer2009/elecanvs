import { describe, expect, it } from 'vitest'
import { loadPlugin, validatePluginManifest } from '@elecanvs/plugin-sdk'
import { installMarketplacePackage, validateMarketplaceIndex } from '@elecanvs/symbols/marketplace'
import manifest from './manifest.json'
import index from './marketplace/index.json'
import content from './marketplace/community-pack.json'
import plugin from './src/plugin.js'

describe('runnable external plugin example', () => {
  it('validates the external manifest', () => {
    expect(validatePluginManifest(manifest)).toMatchObject({
      valid: true,
      manifest: { id: 'community-demo-plugin' },
    })
  })

  it('loads the plugin outside the SDK package and registers all hook kinds', async () => {
    const kinds: string[] = []
    const result = await loadPlugin({
      host: {
        sdkVersion: '1.0.0',
        elecanvsVersion: '1.1.0',
        register(entry) {
          kinds.push(entry.kind)
        },
      },
      load: async () => plugin,
    })
    expect(result.ok).toBe(true)
    expect(kinds).toEqual(['symbolPack', 'templatePack', 'exporter'])
    ;(await result.ok) && result.deactivate()
  })

  it('installs the example marketplace fixture', () => {
    const checked = validateMarketplaceIndex(index)
    expect(checked.valid).toBe(true)
    if (!checked.value) return
    const installed = installMarketplacePackage(checked.value.packages[0]!, content)
    expect(installed.valid).toBe(true)
    expect(installed.valid && installed.customSymbols).toHaveLength(1)
    expect(installed.valid && installed.templates).toHaveLength(1)
  })
})
