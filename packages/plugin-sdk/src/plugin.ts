import {
  formatPluginError,
  satisfiesVersion,
  validatePluginManifest,
  type PluginManifest,
} from './manifest.js'

/** Data-only extension contracts keep core execution decoupled from plugin code. */
export interface SymbolPackContribution {
  kind: 'symbolPack'
  id: string
  name: string
  version: string
  symbols: readonly unknown[]
}

export interface TemplatePackContribution {
  kind: 'templatePack'
  id: string
  name: string
  version: string
  templates: readonly { key: string; title: string; document: unknown }[]
}

export interface ExporterContribution {
  kind: 'exporter'
  id: string
  formats: readonly string[]
  export(input: { document: unknown }, options?: unknown): unknown
}

export type PluginContribution =
  SymbolPackContribution | TemplatePackContribution | ExporterContribution

export interface PluginHost {
  sdkVersion: string
  elecanvsVersion: string
  /** Hosts validate data before persisting/registering it. */
  register(contribution: PluginContribution): void
}

export interface ElecanvsPlugin {
  readonly manifest: PluginManifest
  readonly contributions: readonly PluginContribution[]
  activate(host: PluginHost): void | Promise<void>
  deactivate?(): void | Promise<void>
}

export type PluginFactory = () => ElecanvsPlugin | Promise<ElecanvsPlugin>

/** Define a plugin with inferred contribution types; manifest is validated immediately. */
export function definePlugin(input: ElecanvsPlugin): ElecanvsPlugin {
  const checked = validatePluginManifest(input.manifest)
  if (!checked.valid) throw new Error(checked.issues.map(formatPluginError).join('\n'))
  return input
}

export interface PluginLoadSuccess {
  ok: true
  plugin: ElecanvsPlugin
  registrations: readonly PluginContribution[]
  deactivate(): Promise<void>
}

export interface PluginLoadFailure {
  ok: false
  issues: { code: string; path: string; message: string }[]
}

export type PluginLoadResult = PluginLoadSuccess | PluginLoadFailure

/**
 * Validate compatibility, run the factory and activate the plugin. No module
 * resolution, network or filesystem access happens here; the host supplies load.
 */
export async function loadPlugin(options: {
  host: PluginHost
  load: PluginFactory
  installedPluginIds?: readonly string[]
}): Promise<PluginLoadResult> {
  const issues: { code: string; path: string; message: string }[] = []
  const fail = (code: string, path: string, message: string) => issues.push({ code, path, message })
  if (!satisfiesVersion(options.host.sdkVersion, '^1.0.0'))
    fail(
      'UNSUPPORTED_HOST_SDK',
      'host.sdkVersion',
      `Host SDK ${options.host.sdkVersion} is not compatible with ^1.0.0`,
    )
  let plugin: ElecanvsPlugin
  try {
    plugin = await options.load()
  } catch (error) {
    fail('FACTORY_FAILED', 'plugin', error instanceof Error ? error.message : String(error))
    return { ok: false, issues }
  }
  const checked = validatePluginManifest(plugin?.manifest)
  if (!checked.valid) {
    for (const issue of checked.issues) fail(issue.code, issue.path, issue.message)
    return { ok: false, issues }
  }
  if (!satisfiesVersion(options.host.elecanvsVersion, checked.manifest!.elecanvs ?? '*'))
    fail(
      'UNSUPPORTED_HOST_VERSION',
      'manifest.elecanvs',
      `Plugin ${checked.manifest!.id} requires elecanvs ${checked.manifest!.elecanvs}; host is ${options.host.elecanvsVersion}`,
    )
  const installed = new Set(options.installedPluginIds ?? [])
  for (const id of checked.manifest!.requires ?? []) {
    if (!installed.has(id))
      fail('MISSING_DEPENDENCY', 'manifest.requires', `Required plugin "${id}" is not installed`)
  }
  if (typeof plugin.activate !== 'function')
    fail('INVALID_PLUGIN', 'activate', 'Plugin must export an activate(host) function')
  if (!Array.isArray(plugin.contributions))
    fail('INVALID_PLUGIN', 'contributions', 'Plugin contributions must be an array')
  if (issues.length > 0) return { ok: false, issues }

  const registrations: PluginContribution[] = []
  try {
    for (const contribution of plugin.contributions) {
      if (contribution.kind === 'exporter') {
        if (typeof contribution.export !== 'function')
          fail('INVALID_EXPORTER', 'exporter.export', 'Exporter must provide export()')
      } else if (contribution.kind === 'symbolPack') {
        if (!Array.isArray(contribution.symbols))
          fail('INVALID_SYMBOL_PACK', 'symbolPack.symbols', 'symbols must be an array')
      } else if (contribution.kind === 'templatePack') {
        if (!Array.isArray(contribution.templates))
          fail('INVALID_TEMPLATE_PACK', 'templatePack.templates', 'templates must be an array')
      } else {
        fail(
          'UNKNOWN_CONTRIBUTION',
          'contributions',
          `Unsupported contribution kind "${String((contribution as { kind?: unknown }).kind)}"`,
        )
      }
      if (issues.length > 0) break
      options.host.register(contribution)
      registrations.push(contribution)
    }
    await plugin.activate(options.host)
  } catch (error) {
    fail('ACTIVATION_FAILED', 'plugin', error instanceof Error ? error.message : String(error))
    try {
      await plugin.deactivate?.()
    } catch {
      // Preserve the original activation error.
    }
    return { ok: false, issues }
  }
  if (issues.length > 0) return { ok: false, issues }
  let closed = false
  return {
    ok: true,
    plugin,
    registrations,
    async deactivate() {
      if (closed) return
      closed = true
      await plugin.deactivate?.()
    },
  }
}
