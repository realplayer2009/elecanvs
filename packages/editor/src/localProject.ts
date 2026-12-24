import { parseProjectPackage, validateDocument } from '@elecanvs/ir'
import type { ElecanvsDocument, ElecanvsProjectPackage } from '@elecanvs/ir'

export interface LocalProjectSource {
  fileName: string
  document: ElecanvsDocument
  project?: ElecanvsProjectPackage
  customSymbols?: unknown[]
}

export interface LocalProjectFile {
  path: string
  mediaType: string
  content: string
}

type DirectoryPicker = (options?: {
  mode?: 'read' | 'readwrite'
  id?: string
  startIn?: string
}) => Promise<FileSystemDirectoryHandle>

type LocalDirectoryHandle = FileSystemDirectoryHandle & {
  values?: () => AsyncIterableIterator<FileSystemHandle>
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
}

const LOCAL_PROJECT_FILE = 'project.elecanvs'
const LOCAL_DOCUMENT_FILE = 'document.json'
const LOCAL_SYMBOLS_FILE = 'symbols/custom-symbols.json'

function getDirectoryPicker(): DirectoryPicker | null {
  if (typeof window === 'undefined') return null
  const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker })
    .showDirectoryPicker
  return typeof picker === 'function' ? picker.bind(window) : null
}

export function isLocalFolderAccessSupported(): boolean {
  return getDirectoryPicker() !== null
}

export async function pickLocalProjectDirectory(
  mode: 'read' | 'readwrite',
): Promise<FileSystemDirectoryHandle | null> {
  const picker = getDirectoryPicker()
  if (!picker) return null
  return picker({ mode, id: 'elecanvs-project' })
}

async function listRootNames(directory: FileSystemDirectoryHandle): Promise<string[]> {
  const handle = directory as LocalDirectoryHandle
  const names: string[] = []
  if (typeof handle.values === 'function') {
    for await (const entry of handle.values()) names.push(entry.name)
  } else if (typeof handle.entries === 'function') {
    for await (const [name] of handle.entries()) names.push(name)
  } else if (typeof handle[Symbol.asyncIterator] === 'function') {
    for await (const [name] of handle as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      names.push(name)
    }
  }
  return names.sort((a, b) => a.localeCompare(b))
}

async function readOptionalText(
  directory: FileSystemDirectoryHandle,
  path: string,
): Promise<string | null> {
  try {
    const segments = path.split('/')
    let current: FileSystemDirectoryHandle = directory
    for (const segment of segments.slice(0, -1)) {
      current = await current.getDirectoryHandle(segment)
    }
    const fileHandle = await current.getFileHandle(segments[segments.length - 1])
    return await (await fileHandle.getFile()).text()
  } catch (error) {
    if ((error as DOMException)?.name === 'NotFoundError') return null
    throw error
  }
}

export function parseLocalProjectText(text: string, fileName: string): ElecanvsProjectPackage {
  const result = parseProjectPackage(text)
  if (!result.ok) {
    throw new Error(
      `${fileName}: ${result.issues.map((issue) => `[${issue.code}] ${issue.message}`).join('; ')}`,
    )
  }
  return result.project
}

export function parseLocalDocumentText(text: string, fileName: string): ElecanvsDocument {
  const result = validateDocument(JSON.parse(text))
  if (!result.valid || !result.document) {
    throw new Error(
      `${fileName}: ${result.issues.map((issue) => `${issue.path ?? '$'} ${issue.message}`).join('; ')}`,
    )
  }
  return result.document
}

async function readCustomSymbols(
  directory: FileSystemDirectoryHandle,
): Promise<unknown[] | undefined> {
  const text = await readOptionalText(directory, LOCAL_SYMBOLS_FILE)
  if (text === null) return undefined
  const parsed = JSON.parse(text) as unknown
  if (!Array.isArray(parsed)) throw new Error(`${LOCAL_SYMBOLS_FILE} 必须是 JSON 数组`)
  return parsed
}

export async function readLocalProjectDirectory(
  directory: FileSystemDirectoryHandle,
): Promise<LocalProjectSource> {
  const names = await listRootNames(directory)
  const projectCandidates = Array.from(
    new Set([LOCAL_PROJECT_FILE, ...names.filter((name) => /\.elecanvs(?:\.json)?$/i.test(name))]),
  )
  const documentCandidates = Array.from(
    new Set([LOCAL_DOCUMENT_FILE, ...names.filter((name) => /\.elecanvs\.json$/i.test(name))]),
  )

  for (const fileName of projectCandidates) {
    const text = await readOptionalText(directory, fileName)
    if (text === null) continue
    const project = parseLocalProjectText(text, fileName)
    return { fileName, document: project.document, project }
  }

  for (const fileName of documentCandidates) {
    const text = await readOptionalText(directory, fileName)
    if (text === null) continue
    const document = parseLocalDocumentText(text, fileName)
    const customSymbols = await readCustomSymbols(directory)
    return { fileName, document, customSymbols }
  }

  throw new Error(
    '未找到可打开的项目文件。请选择包含 project.elecanvs、其他 .elecanvs 文件或 document.json 的文件夹。',
  )
}

export function buildLocalProjectFiles(pkg: ElecanvsProjectPackage): LocalProjectFile[] {
  const files: LocalProjectFile[] = [
    {
      path: LOCAL_PROJECT_FILE,
      mediaType: 'application/json',
      content: JSON.stringify(pkg, null, 2),
    },
    {
      path: LOCAL_DOCUMENT_FILE,
      mediaType: 'application/json',
      content: JSON.stringify(pkg.document, null, 2),
    },
  ]
  const symbols = pkg.resources.find((resource) => resource.path === LOCAL_SYMBOLS_FILE)
  if (symbols) {
    files.push({
      path: LOCAL_SYMBOLS_FILE,
      mediaType: symbols.mediaType,
      content: symbols.content,
    })
  }
  return files
}

async function ensureWritePermission(directory: FileSystemDirectoryHandle): Promise<void> {
  const handle = directory as LocalDirectoryHandle
  if (typeof handle.queryPermission === 'function') {
    const state = await handle.queryPermission({ mode: 'readwrite' })
    if (state === 'granted') return
  }
  if (typeof handle.requestPermission === 'function') {
    const state = await handle.requestPermission({ mode: 'readwrite' })
    if (state === 'granted') return
    throw new Error('未获得本地文件夹写入权限')
  }
  throw new Error('当前浏览器不支持请求文件夹写入权限')
}

async function writeTextFile(
  directory: FileSystemDirectoryHandle,
  path: string,
  content: string,
): Promise<void> {
  const segments = path.split('/')
  let current: FileSystemDirectoryHandle = directory
  for (const segment of segments.slice(0, -1)) {
    current = await current.getDirectoryHandle(segment, { create: true })
  }
  const fileHandle = await current.getFileHandle(segments[segments.length - 1], { create: true })
  const writable = await fileHandle.createWritable()
  try {
    await writable.write(content)
    await writable.close()
  } catch (error) {
    try {
      await writable.abort()
    } catch {
      // Preserve the original write error.
    }
    throw error
  }
}

export async function writeLocalProjectDirectory(
  directory: FileSystemDirectoryHandle,
  pkg: ElecanvsProjectPackage,
): Promise<string[]> {
  await ensureWritePermission(directory)
  const files = buildLocalProjectFiles(pkg)
  for (const file of files) {
    await writeTextFile(directory, file.path, file.content)
  }
  return files.map((file) => file.path)
}
