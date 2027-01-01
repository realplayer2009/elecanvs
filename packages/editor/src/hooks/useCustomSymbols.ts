import { useCallback, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import { createSymbolRegistry } from '@elecanvs/symbols'
import type { SymbolDefinition, SymbolRegistry } from '@elecanvs/symbols'
import { saveCustomSymbolsToDB } from '../customSymbolStore.js'
import { createSymbolFromGenericComponent } from '../genericComponent.js'
import { installMissingExtensionSymbols } from '../extensionPackInstall.js'
import type { LocalizeFn, TranslateFn } from '../i18n.js'

const CUSTOM_SYMBOLS_KEY = 'elecanvs.customSymbols'

function loadCustomSymbols(registry: SymbolRegistry): SymbolDefinition[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_SYMBOLS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (Array.isArray(parsed)) {
      registry.replace(parsed)
    }
    return registry.getCustomSymbols()
  } catch {
    return []
  }
}

export async function persistCustomSymbols(symbols: SymbolDefinition[]): Promise<boolean> {
  // Mirror synchronously so reloads and legacy readers never depend on IndexedDB timing.
  try {
    window.localStorage.setItem(CUSTOM_SYMBOLS_KEY, JSON.stringify(symbols))
  } catch {
    // IndexedDB remains the source of truth; failure is reported by the return value.
  }
  let savedToIndexedDb: boolean
  try {
    savedToIndexedDb = await saveCustomSymbolsToDB(symbols)
  } catch {
    savedToIndexedDb = false
  }
  return savedToIndexedDb
}

export interface UseCustomSymbolsOptions {
  docRef: MutableRefObject<ElecanvsDocument>
  setStatusMsg: (msg: string) => void
  t: TranslateFn
  localize: LocalizeFn
}

/**
 * Owns the editor's custom symbol registry, localStorage/IndexedDB persistence,
 * default extension pack seeding, import/remove handlers and generic-component
 * save-to-library action.
 */
export function useCustomSymbols({ docRef, setStatusMsg, t, localize }: UseCustomSymbolsOptions) {
  const [symbolRegistry] = useState<SymbolRegistry>(() => createSymbolRegistry())
  const symbolRegistryRef = useRef(symbolRegistry)
  const [customSymbols, setCustomSymbols] = useState<SymbolDefinition[]>(() =>
    loadCustomSymbols(symbolRegistry),
  )
  const [persistenceWarning, setPersistenceWarning] = useState(false)

  const persistSymbols = useCallback(() => {
    void persistCustomSymbols(symbolRegistryRef.current.getCustomSymbols()).then((ok) => {
      if (!ok) setPersistenceWarning(true)
    })
  }, [])

  const ensureDefaultExtensionPacks = useCallback(() => {
    const added = installMissingExtensionSymbols(symbolRegistryRef.current)
    if (added === 0) return
    void persistCustomSymbols(symbolRegistryRef.current.getCustomSymbols()).then((ok) => {
      if (!ok) setPersistenceWarning(true)
    })
    setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
  }, [])

  const handleImportCustomSymbols = useCallback(
    (inputs: unknown[]) => {
      const added: string[] = []
      const errors: string[] = []
      for (const input of inputs) {
        const res = symbolRegistryRef.current.register(input)
        if (res.valid && res.symbol) added.push(res.symbol.name)
        else
          errors.push(
            res.issues.map((i) => `${i.path}: ${i.message}`).join('; ') || 'invalid symbol',
          )
      }
      if (added.length > 0) {
        persistSymbols()
        setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
      }
      if (added.length === 1 && errors.length === 0) {
        setStatusMsg(t('palette.importOk', { name: added[0] }))
      } else if (added.length > 0) {
        setStatusMsg(t('palette.importMany', { n: added.length }))
      }
      if (errors.length > 0) {
        setStatusMsg(t('palette.importError', { reason: errors.join(' | ') }))
      }
    },
    [persistSymbols, setStatusMsg, t],
  )

  const handleRemoveCustomSymbol = useCallback(
    (id: string) => {
      const inUseCount = docRef.current.devices.filter((device) => device.symbolId === id).length
      if (inUseCount > 0) {
        setStatusMsg(t('palette.removeCustomInUse', { n: inUseCount }))
        return
      }
      if (!symbolRegistryRef.current.unregister(id)) return
      persistSymbols()
      setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
      setStatusMsg(localize('已移除自定义符号：{id}', { id }))
    },
    [docRef, persistSymbols, setStatusMsg, t, localize],
  )

  const handleSaveGenericComponent = useCallback(
    (device: Device) => {
      if (device.ports.length === 0) {
        setStatusMsg(t('generic.saveNeedsPort'))
        return
      }
      const result = symbolRegistryRef.current.register(createSymbolFromGenericComponent(device))
      if (!result.valid || !result.symbol) {
        const reason =
          result.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ') ||
          'invalid symbol'
        setStatusMsg(t('generic.saveToLibraryFailed', { reason }))
        return
      }
      persistSymbols()
      setCustomSymbols(symbolRegistryRef.current.getCustomSymbols())
      setStatusMsg(t('generic.savedToLibrary', { name: result.symbol.name }))
    },
    [persistSymbols, setStatusMsg, t],
  )

  return {
    symbolRegistryRef,
    customSymbols,
    setCustomSymbols,
    persistenceWarning,
    setPersistenceWarning,
    persistSymbols,
    ensureDefaultExtensionPacks,
    handleImportCustomSymbols,
    handleRemoveCustomSymbol,
    handleSaveGenericComponent,
  }
}
