import type { LocalProjectFile, LocalProjectRawSource } from './localProject.js'

/**
 * Client for the standalone (desktop) server's drawing library: every drawing
 * lives in its own folder under `<Documents>/Elecanvs/`, so the first save
 * creates the folder and later saves overwrite the same files in place.
 */
export interface DesktopLibraryProject {
  folder: string
  title: string
  documentId?: string
  projectId?: string
  deviceCount?: number
  wireCount?: number
  updatedAt: string
}

export interface DesktopLibraryInfo {
  root: string
  projects: DesktopLibraryProject[]
}

export interface DesktopLibraryIdentity {
  documentId: string
  projectId?: string
}

export interface DesktopLibraryOpenResult {
  folder: string
  source: LocalProjectRawSource
}

export interface DesktopLibrarySaveResult {
  folder: string
  created: boolean
  writtenPaths: string[]
  savedAt: string
}

export class DesktopLibraryError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'DesktopLibraryError'
    this.code = code
  }
}

const LIBRARY_API = '/api/projects'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseProjectEntry(value: unknown): DesktopLibraryProject | null {
  if (!isRecord(value)) return null
  if (typeof value.folder !== 'string' || typeof value.title !== 'string') return null
  return {
    folder: value.folder,
    title: value.title,
    ...(typeof value.documentId === 'string' ? { documentId: value.documentId } : {}),
    ...(typeof value.projectId === 'string' ? { projectId: value.projectId } : {}),
    ...(typeof value.deviceCount === 'number' ? { deviceCount: value.deviceCount } : {}),
    ...(typeof value.wireCount === 'number' ? { wireCount: value.wireCount } : {}),
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
  }
}

async function readLibraryPayload(response: Response): Promise<Record<string, unknown>> {
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    const record = isRecord(payload) ? payload : {}
    const code = typeof record.error === 'string' ? record.error : `HTTP_${response.status}`
    const message = typeof record.message === 'string' ? record.message : `HTTP ${response.status}`
    throw new DesktopLibraryError(code, message)
  }
  return payload
}

/**
 * Probes whether the page is served by the desktop standalone server. Returns
 * `null` for any other host (DSH iframe, Vite dev/preview, static hosting) so
 * the browser flows stay untouched.
 */
export async function probeDesktopLibrary(): Promise<DesktopLibraryInfo | null> {
  // The standalone desktop server injects a global marker into index.html.
  // Vite dev/preview (and static hosts) do not have the API and would answer
  // with a 404, which Chrome logs as a console error in unrelated E2E flows.
  if (
    (globalThis as { __ELECANVS_DESKTOP_LIBRARY__?: boolean }).__ELECANVS_DESKTOP_LIBRARY__ !== true
  ) {
    return null
  }
  try {
    const response = await fetch(LIBRARY_API, { headers: { Accept: 'application/json' } })
    if (!response.ok) return null
    const payload: unknown = await response.json()
    if (!isRecord(payload) || payload.ok !== true || typeof payload.root !== 'string') return null
    if (!Array.isArray(payload.projects)) return null
    const projects = payload.projects
      .map(parseProjectEntry)
      .filter((entry): entry is DesktopLibraryProject => entry !== null)
    return { root: payload.root, projects }
  } catch {
    return null
  }
}

export async function refreshDesktopLibrary(): Promise<DesktopLibraryInfo> {
  const response = await fetch(LIBRARY_API, { headers: { Accept: 'application/json' } })
  const payload = await readLibraryPayload(response)
  const projects = Array.isArray(payload.projects)
    ? payload.projects
        .map(parseProjectEntry)
        .filter((entry): entry is DesktopLibraryProject => entry !== null)
    : []
  return { root: String(payload.root ?? ''), projects }
}

export async function openDesktopLibraryProject(folder: string): Promise<DesktopLibraryOpenResult> {
  const response = await fetch(`${LIBRARY_API}/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder }),
  })
  const payload = await readLibraryPayload(response)
  const source = payload.source
  if (!isRecord(source) || typeof source.text !== 'string' || typeof source.fileName !== 'string') {
    throw new DesktopLibraryError('INVALID_RESPONSE', '图纸库返回的数据不完整')
  }
  return {
    folder: String(payload.folder ?? folder),
    source: source as unknown as LocalProjectRawSource,
  }
}

export async function saveDesktopLibraryProject(options: {
  folder?: string
  identity: DesktopLibraryIdentity
  files: LocalProjectFile[]
}): Promise<DesktopLibrarySaveResult> {
  const response = await fetch(`${LIBRARY_API}/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  })
  const payload = await readLibraryPayload(response)
  return {
    folder: String(payload.folder ?? options.folder ?? ''),
    created: payload.created === true,
    writtenPaths: Array.isArray(payload.writtenPaths) ? payload.writtenPaths.map(String) : [],
    savedAt: typeof payload.savedAt === 'string' ? payload.savedAt : '',
  }
}
