/**
 * Browser-side host connection for the elecanvs sidebar iframe.
 *
 * Keeps the security-sensitive pieces (explicit origin, source-window check,
 * session matching) outside React so they can be unit tested without a DOM.
 */

import {
  createElecanvsPostMessageBridge,
  isValidOrigin,
  validateBridgeEditorMessage,
} from './bridge.js'
import {
  LocalProjectNotFoundError,
  readLocalProjectRawSource,
  writeLocalProjectFiles,
} from '@elecanvs/bridge-protocol/local-project'
import type {
  BridgeLocalProjectRequestMessage,
  BridgeLocalProjectIdentity,
} from '@elecanvs/bridge-protocol'
import { parseProjectPackage, validateDocument, validateDocumentIntegrity } from '@elecanvs/ir'

export interface ElecanvsHostConnectionStatus {
  phase: 'loading' | 'ready' | 'error'
  code?: string
  message?: string
  documentId?: string
  revision?: number
}

export interface ElecanvsHostConnectionOptions {
  iframe: HTMLIFrameElement
  editorUrl: string
  hostOrigin: string
  hostWindow?: HostWindow
  timeoutMs?: number
  /** How often to resend hello until the editor answers ready. Defaults to 500ms. */
  retryIntervalMs?: number
  onStatus?: (status: ElecanvsHostConnectionStatus) => void
}

export interface ElecanvsHostConnection {
  readonly sessionId: string
  readonly targetOrigin: string
  readonly editorUrl: string
  hello(): void
  dispose(): void
}

type DirectoryPicker = (options?: {
  mode?: 'read' | 'readwrite'
  id?: string
}) => Promise<FileSystemDirectoryHandle>

type HostWindow = Pick<Window, 'addEventListener' | 'removeEventListener'> & {
  showDirectoryPicker?: DirectoryPicker
}

interface HostLocalFolderBinding {
  directory: FileSystemDirectoryHandle
  identity: BridgeLocalProjectIdentity
}

export const DEFAULT_EDITOR_URL = 'http://127.0.0.1:5178'
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 12_000

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function parseRawIdentity(raw: {
  kind: 'project' | 'document'
  text: string
  fileName: string
}): BridgeLocalProjectIdentity {
  if (raw.kind === 'project') {
    const parsed = parseProjectPackage(raw.text)
    if (!parsed.ok) {
      throw new Error(
        `${raw.fileName}: ${parsed.issues.map((issue) => `[${issue.code}] ${issue.message}`).join('; ')}`,
      )
    }
    return { documentId: parsed.project.document.id, projectId: parsed.project.manifest.id }
  }
  const validated = validateDocument(JSON.parse(raw.text))
  if (!validated.valid || !validated.document) {
    throw new Error(
      `${raw.fileName}: ${validated.issues.map((issue) => `${issue.path ?? '$'} ${issue.message}`).join('; ')}`,
    )
  }
  const integrity = validateDocumentIntegrity(validated.document)
  if (!integrity.valid) {
    throw new Error(
      `${raw.fileName}: ${integrity.issues.map((issue) => `${issue.path ?? '$'} ${issue.message}`).join('; ')}`,
    )
  }
  return { documentId: validated.document.id }
}

function identitiesMatch(a: BridgeLocalProjectIdentity, b: BridgeLocalProjectIdentity): boolean {
  if (a.documentId !== b.documentId) return false
  if (a.projectId && b.projectId && a.projectId !== b.projectId) return false
  return true
}

/** Build the iframe URL and pass the host origin the editor must accept. */
export function buildElecanvsEditorUrl(editorUrl: string, hostOrigin: string): string {
  if (!isValidOrigin(hostOrigin)) {
    throw new Error(`Invalid hostOrigin "${hostOrigin}": expected an explicit http(s) origin`)
  }
  let url: URL
  try {
    url = new URL(editorUrl)
  } catch {
    throw new Error(`Invalid editorUrl "${editorUrl}": expected an absolute http(s) URL`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Invalid editorUrl "${editorUrl}": expected an absolute http(s) URL`)
  }
  if (!isValidOrigin(url.origin)) {
    throw new Error(`Invalid editorUrl "${editorUrl}": unable to determine an http(s) origin`)
  }
  url.searchParams.set('hostOrigin', hostOrigin)
  return url.toString()
}

export function createElecanvsHostConnection(
  options: ElecanvsHostConnectionOptions,
): ElecanvsHostConnection {
  const { iframe, editorUrl, hostOrigin, onStatus } = options
  const hostWindow = (options.hostWindow ?? window) as HostWindow
  const timeoutMs = options.timeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS
  const retryIntervalMs = options.retryIntervalMs ?? 500
  const iframeUrl = buildElecanvsEditorUrl(editorUrl, hostOrigin)
  const targetOrigin = new URL(editorUrl).origin
  const bridge = createElecanvsPostMessageBridge(iframe, { targetOrigin })
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setInterval> | undefined
  let started = false
  let active = false
  const localFolderBindings = new Map<string, HostLocalFolderBinding>()

  const publish = (status: ElecanvsHostConnectionStatus) => {
    if (!disposed) onStatus?.(status)
  }

  const clearTimers = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    if (retryTimer !== undefined) {
      clearInterval(retryTimer)
      retryTimer = undefined
    }
  }

  const fail = (code: string, message: string) => {
    active = false
    clearTimers()
    publish({ phase: 'error', code, message })
  }

  const pickDirectory = async (mode: 'read' | 'readwrite') => {
    const picker = hostWindow.showDirectoryPicker
    if (typeof picker !== 'function') {
      throw Object.assign(new Error('当前宿主不支持文件夹选择'), { name: 'NotSupportedError' })
    }
    return picker.call(hostWindow, { mode, id: 'elecanvs-project' })
  }

  const handleLocalProjectRequest = async (message: BridgeLocalProjectRequestMessage) => {
    const { operation } = message.payload
    try {
      if (operation === 'clear') {
        localFolderBindings.delete(message.sessionId)
        bridge.localProjectResult(message.requestId, { operation: 'clear' })
        return
      }

      if (operation === 'open') {
        const directory = await pickDirectory('readwrite')
        const source = await readLocalProjectRawSource(directory)
        const identity = parseRawIdentity(source)
        localFolderBindings.set(message.sessionId, { directory, identity })
        bridge.localProjectResult(message.requestId, {
          operation: 'open',
          directoryName: directory.name,
          source,
        })
        return
      }

      let binding = localFolderBindings.get(message.sessionId)
      if (!binding) {
        const directory = await pickDirectory('readwrite')
        binding = { directory, identity: message.payload.identity }
        localFolderBindings.set(message.sessionId, binding)
      }

      let existing: Awaited<ReturnType<typeof readLocalProjectRawSource>> | null = null
      try {
        existing = await readLocalProjectRawSource(binding.directory)
      } catch (error) {
        if (!(error instanceof LocalProjectNotFoundError)) throw error
      }
      if (existing) {
        const existingIdentity = parseRawIdentity(existing)
        if (!identitiesMatch(existingIdentity, message.payload.identity)) {
          throw Object.assign(
            new Error(
              `目标文件夹已有不同项目（${existingIdentity.projectId ?? existingIdentity.documentId}），已拒绝覆盖`,
            ),
            { name: 'TypeMismatchError' },
          )
        }
      }

      const writtenPaths = await writeLocalProjectFiles(binding.directory, message.payload.files)
      localFolderBindings.set(message.sessionId, {
        directory: binding.directory,
        identity: message.payload.identity,
      })
      bridge.localProjectResult(message.requestId, {
        operation: 'save',
        directoryName: binding.directory.name,
        writtenPaths,
      })
    } catch (error) {
      const name = error instanceof Error ? error.name : 'LOCAL_PROJECT_FAILED'
      const code =
        name === 'AbortError'
          ? 'PICKER_CANCELLED'
          : name === 'NotSupportedError'
            ? 'PICKER_UNSUPPORTED'
            : name === 'NotAllowedError'
              ? 'PERMISSION_DENIED'
              : name === 'TypeMismatchError'
                ? 'IDENTITY_CONFLICT'
                : 'LOCAL_PROJECT_FAILED'
      bridge.localProjectError(message.requestId, {
        operation,
        code,
        message: errorMessage(error),
      })
    }
  }

  const onMessage = (event: MessageEvent) => {
    if (event.origin !== targetOrigin) return
    if (event.source !== iframe.contentWindow) return
    const validation = validateBridgeEditorMessage(event.data)
    if (!validation.ok) return
    const message = validation.message
    if (message.sessionId && message.sessionId !== bridge.sessionId) return

    if (message.type === 'ready') {
      active = false
      clearTimers()
      publish({
        phase: 'ready',
        documentId: message.documentId,
        revision: message.revision,
      })
      return
    }

    if (message.type === 'error') {
      if (!message.sessionId && message.code !== 'INVALID_SESSION') return
      fail(message.code, message.message)
      return
    }

    if (message.type === 'local_project_request') {
      if (disposed) return
      void handleLocalProjectRequest(message)
      return
    }

    if (message.type === 'result') {
      const data = message.data as { revision?: unknown } | null
      const revision =
        data && typeof data === 'object' && typeof data.revision === 'number'
          ? data.revision
          : undefined
      publish({ phase: 'ready', ...(revision !== undefined ? { revision } : {}) })
    }
  }

  const hello = () => {
    if (disposed) return
    started = true
    active = true
    clearTimers()
    publish({ phase: 'loading' })
    bridge.hello()
    // The iframe's load event can fire before the editor's React effect has
    // subscribed to window messages. Keep retrying the same hello/session
    // until ready/error instead of losing the only handshake message.
    retryTimer = setInterval(() => {
      if (active) bridge.hello()
    }, retryIntervalMs)
    timer = setTimeout(() => {
      fail('HANDSHAKE_TIMEOUT', `编辑器在 ${timeoutMs}ms 内未完成握手`)
    }, timeoutMs)
  }

  const onLoad = () => {
    if (disposed) return
    if (active) {
      bridge.hello()
    } else if (!started) {
      hello()
    }
  }
  hostWindow.addEventListener('message', onMessage as EventListener)
  iframe.addEventListener('load', onLoad)

  // An iframe may already be loaded when the effect runs (keepMounted tabs).
  try {
    if (iframe.contentDocument?.readyState === 'complete') {
      setTimeout(onLoad, 0)
    }
  } catch {
    // Cross-origin iframe: contentDocument is inaccessible; the load event is enough.
  }

  return {
    sessionId: bridge.sessionId,
    targetOrigin,
    editorUrl: iframeUrl,
    hello,
    dispose() {
      if (disposed) return
      disposed = true
      active = false
      clearTimers()
      localFolderBindings.clear()
      hostWindow.removeEventListener('message', onMessage as EventListener)
      iframe.removeEventListener('load', onLoad)
    },
  }
}
