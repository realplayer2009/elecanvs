import { parseProjectPackage, validateDocument, validateDocumentIntegrity } from '@elecanvs/ir'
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

export interface LocalProjectBinding {
  directory: FileSystemDirectoryHandle
  documentId: string
  projectId?: string
}

export interface LocalProjectIdentity {
  documentId: string
  projectId?: string
}

export class LocalProjectBindingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LocalProjectBindingError'
  }
}

interface LocalProjectTransactionEntry {
  path: string
  tempPath: string
  backupPath: string
  existed: boolean
}

interface LocalProjectTransactionMarker {
  version: 1
  id: string
  status: 'pending' | 'committed'
  entries: LocalProjectTransactionEntry[]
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
const LOCAL_TRANSACTION_MARKER = '.elecanvs-tx.json'

function isSafeLocalPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    !path.startsWith('/') &&
    !path.includes('\\') &&
    path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
  )
}

function isLocalTransactionMarker(value: unknown): value is LocalProjectTransactionMarker {
  if (typeof value !== 'object' || value === null) return false
  const marker = value as Partial<LocalProjectTransactionMarker>
  return (
    marker.version === 1 &&
    typeof marker.id === 'string' &&
    marker.id.length > 0 &&
    (marker.status === 'pending' || marker.status === 'committed') &&
    Array.isArray(marker.entries) &&
    marker.entries.every(
      (entry) =>
        typeof entry === 'object' &&
        entry !== null &&
        isSafeLocalPath(entry.path) &&
        isSafeLocalPath(entry.tempPath) &&
        isSafeLocalPath(entry.backupPath) &&
        typeof entry.existed === 'boolean',
    )
  )
}

export function createLocalProjectBinding(
  directory: FileSystemDirectoryHandle,
  source: LocalProjectSource,
): LocalProjectBinding {
  const projectId = source.project?.manifest.id
  return {
    directory,
    documentId: source.document.id,
    ...(projectId ? { projectId } : {}),
  }
}

export function isLocalProjectBindingCompatible(
  binding: LocalProjectBinding,
  identity: LocalProjectIdentity,
): boolean {
  if (binding.documentId !== identity.documentId) return false
  if (binding.projectId && identity.projectId && binding.projectId !== identity.projectId) {
    return false
  }
  return true
}

export function assertLocalProjectSaveAllowed(
  binding: LocalProjectBinding,
  identity: LocalProjectIdentity,
): void {
  if (!isLocalProjectBindingCompatible(binding, identity)) {
    throw new LocalProjectBindingError(
      '当前文档已切换到其他项目，已取消写入原文件夹。请重新选择保存文件夹，确认不会覆盖原项目。',
    )
  }
}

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
  const integrity = validateDocumentIntegrity(result.document)
  if (!integrity.valid) {
    throw new Error(
      `${fileName}: ${integrity.issues.map((issue) => `${issue.path ?? '$'} ${issue.message}`).join('; ')}`,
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
  await recoverLocalProjectTransaction(directory)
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

function siblingPath(path: string, suffix: string): string {
  const slash = path.lastIndexOf('/')
  return slash === -1
    ? `.${path}${suffix}`
    : `${path.slice(0, slash + 1)}.${path.slice(slash + 1)}${suffix}`
}

async function getParentDirectory(
  directory: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
): Promise<{ parent: FileSystemDirectoryHandle; name: string }> {
  const segments = path.split('/')
  let parent: FileSystemDirectoryHandle = directory
  for (const segment of segments.slice(0, -1)) {
    parent = await parent.getDirectoryHandle(segment, { create })
  }
  return { parent, name: segments[segments.length - 1] }
}

async function removeFileIfExists(
  directory: FileSystemDirectoryHandle,
  path: string,
): Promise<void> {
  let parent: FileSystemDirectoryHandle
  let name: string
  try {
    const resolved = await getParentDirectory(directory, path, false)
    parent = resolved.parent
    name = resolved.name
  } catch (error) {
    if ((error as DOMException)?.name === 'NotFoundError') return
    throw error
  }
  try {
    await parent.removeEntry(name)
  } catch (error) {
    if ((error as DOMException)?.name !== 'NotFoundError') throw error
  }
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Finish or roll back a local project save that was interrupted between
 * writing project.elecanvs, document.json and symbols/custom-symbols.json.
 */
export async function recoverLocalProjectTransaction(
  directory: FileSystemDirectoryHandle,
): Promise<boolean> {
  const text = await readOptionalText(directory, LOCAL_TRANSACTION_MARKER)
  if (text === null) return false
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(
      `检测到无法解析的保存事务标记 ${LOCAL_TRANSACTION_MARKER}，请人工检查项目文件。`,
    )
  }
  if (!isLocalTransactionMarker(parsed)) {
    throw new Error(`检测到无效的保存事务标记 ${LOCAL_TRANSACTION_MARKER}，请人工检查项目文件。`)
  }
  const marker = parsed
  await ensureWritePermission(directory)

  if (marker.status === 'pending') {
    const rollbackErrors: string[] = []
    for (const entry of marker.entries) {
      try {
        if (entry.existed) {
          const backup = await readOptionalText(directory, entry.backupPath)
          if (backup === null) throw new Error('备份文件缺失')
          await writeTextFile(directory, entry.path, backup)
        } else {
          await removeFileIfExists(directory, entry.path)
        }
      } catch (error) {
        rollbackErrors.push(`${entry.path}: ${errorMessage(error)}`)
      }
    }
    if (rollbackErrors.length > 0) {
      throw new Error(
        `上次保存中断，自动回滚未完成：${rollbackErrors.join('; ')}。事务标记已保留，请勿继续写入。`,
      )
    }
  }

  const cleanupErrors: string[] = []
  for (const entry of marker.entries) {
    for (const path of [entry.backupPath, entry.tempPath]) {
      try {
        await removeFileIfExists(directory, path)
      } catch (error) {
        cleanupErrors.push(`${path}: ${errorMessage(error)}`)
      }
    }
  }
  if (cleanupErrors.length > 0) {
    throw new Error(`保存事务已恢复，但清理临时文件失败：${cleanupErrors.join('; ')}`)
  }
  await removeFileIfExists(directory, LOCAL_TRANSACTION_MARKER)
  return true
}

export async function writeLocalProjectDirectory(
  directory: FileSystemDirectoryHandle,
  pkg: ElecanvsProjectPackage,
): Promise<string[]> {
  await ensureWritePermission(directory)
  await recoverLocalProjectTransaction(directory)
  const files = buildLocalProjectFiles(pkg)
  const txId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const entries: LocalProjectTransactionEntry[] = files.map((file) => ({
    path: file.path,
    tempPath: siblingPath(file.path, `${txId}.tmp`),
    backupPath: siblingPath(file.path, `${txId}.bak`),
    existed: false,
  }))
  let markerWritten = false
  let committed = false

  try {
    // Stage every new file first so a full disk or permission error cannot
    // partially replace an existing project.
    for (let index = 0; index < files.length; index++) {
      await writeTextFile(directory, entries[index].tempPath, files[index].content)
    }
    for (let index = 0; index < files.length; index++) {
      const original = await readOptionalText(directory, files[index].path)
      if (original !== null) {
        entries[index].existed = true
        await writeTextFile(directory, entries[index].backupPath, original)
      }
    }

    const pending: LocalProjectTransactionMarker = {
      version: 1,
      id: txId,
      status: 'pending',
      entries,
    }
    await writeTextFile(directory, LOCAL_TRANSACTION_MARKER, JSON.stringify(pending, null, 2))
    markerWritten = true

    for (let index = 0; index < files.length; index++) {
      await writeTextFile(directory, files[index].path, files[index].content)
    }
    const completed: LocalProjectTransactionMarker = {
      ...pending,
      status: 'committed',
    }
    await writeTextFile(directory, LOCAL_TRANSACTION_MARKER, JSON.stringify(completed, null, 2))
    committed = true

    for (const entry of entries) {
      if (entry.existed) await removeFileIfExists(directory, entry.backupPath)
      await removeFileIfExists(directory, entry.tempPath)
    }
    await removeFileIfExists(directory, LOCAL_TRANSACTION_MARKER)
    return files.map((file) => file.path)
  } catch (error) {
    if (committed) {
      try {
        await recoverLocalProjectTransaction(directory)
      } catch {
        // The committed marker remains for the next open/save to finish cleanup.
      }
      throw new Error(`项目已保存，但清理保存事务失败：${errorMessage(error)}`, { cause: error })
    }
    if (!markerWritten) {
      for (const entry of entries) {
        for (const path of [entry.backupPath, entry.tempPath]) {
          try {
            await removeFileIfExists(directory, path)
          } catch {
            // Best-effort cleanup; targets were not touched before the marker.
          }
        }
      }
      throw error
    }
    try {
      await recoverLocalProjectTransaction(directory)
    } catch (recoveryError) {
      throw new Error(
        `保存失败：${errorMessage(error)}；回滚失败：${errorMessage(recoveryError)}。` +
          `事务标记 ${LOCAL_TRANSACTION_MARKER} 已保留。`,
        { cause: recoveryError },
      )
    }
    throw error
  }
}
