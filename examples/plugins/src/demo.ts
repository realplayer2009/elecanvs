import { loadPlugin, validatePluginManifest } from '@elecanvs/plugin-sdk'
import { installMarketplacePackage, validateMarketplaceIndex } from '@elecanvs/symbols/marketplace'
import manifestJson from '../manifest.json' with { type: 'json' }
import indexJson from '../marketplace/index.json' with { type: 'json' }
import packageJson from '../marketplace/community-pack.json' with { type: 'json' }
import plugin from './plugin.ts'

const manifest = validatePluginManifest(manifestJson)
if (!manifest.valid) throw new Error(JSON.stringify(manifest.issues))

const index = validateMarketplaceIndex(indexJson)
if (!index.valid || !index.value) throw new Error(JSON.stringify(index.issues))
const ref = index.value.packages.find((entry) => entry.id === 'community-demo-pack')
if (!ref) throw new Error('Demo package is missing from index')
const installed = installMarketplacePackage(ref, packageJson)
if (!installed.valid) throw new Error(JSON.stringify(installed.issues))

const registrations: string[] = []
const loaded = await loadPlugin({
  host: {
    sdkVersion: '1.0.0',
    elecanvsVersion: '1.1.0',
    register(contribution) {
      registrations.push(contribution.kind)
    },
  },
  load: async () => plugin,
})
if (!loaded.ok) throw new Error(JSON.stringify(loaded.issues))
console.log(
  JSON.stringify(
    {
      plugin: manifest.manifest?.id,
      registered: registrations,
      installedPackage: installed.packageId,
      symbols: installed.customSymbols.length,
      templates: installed.templates.length,
      sha256: installed.sha256,
    },
    null,
    2,
  ),
)
await loaded.deactivate()
