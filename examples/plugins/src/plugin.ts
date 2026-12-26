import {
  definePlugin,
  validatePluginManifest,
  type ExporterContribution,
  type SymbolPackContribution,
  type TemplatePackContribution,
} from '@elecanvs/plugin-sdk'
import manifest from '../manifest.json' with { type: 'json' }
import packageJson from '../marketplace/community-pack.json' with { type: 'json' }

const checked = validatePluginManifest(manifest)
if (!checked.manifest) throw new Error(JSON.stringify(checked.issues))

export const symbolPack: SymbolPackContribution = {
  kind: 'symbolPack',
  id: 'community-demo-symbols',
  name: 'Community demo symbols',
  version: '1.0.0',
  symbols: packageJson.symbols,
}

export const templatePack: TemplatePackContribution = {
  kind: 'templatePack',
  id: 'community-demo-templates',
  name: 'Community demo templates',
  version: '1.0.0',
  templates: packageJson.templates,
}

export const exporter: ExporterContribution = {
  kind: 'exporter',
  id: 'community-json-exporter',
  formats: ['community-json'],
  export({ document }) {
    return JSON.stringify({ format: 'community-json', document }, null, 2)
  },
}

/** External plugins import only @elecanvs/plugin-sdk, never editor internals. */
export default definePlugin({
  manifest: checked.manifest,
  contributions: [symbolPack, templatePack, exporter],
  activate() {
    // Real plugins may perform host-approved asynchronous setup here.
  },
})
