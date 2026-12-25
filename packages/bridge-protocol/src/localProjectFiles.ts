/**
 * Browser File System Access helpers shared by the standalone editor and the
 * dsh host. The host keeps the real directory handle; only JSON-compatible
 * project data crosses the postMessage bridge.
 */

export const LOCAL_PROJECT_FILE = 'project.elecanvs'
export const LOCAL_DOCUMENT_FILE = 'document.json'
export const LOCAL_SYMBOLS_FILE = 'symbols/custom-symbols.json'
export const LOCAL_TRANSACTION_MARKER = '.elecanvs-tx.json'

export interface LocalProjectFile {
  path: string
  mediaType: string
  content: string
}

export interface LocalProjectRawSource {
  fileName: string
  kind: 'project' | 'document'
  text: string
  customSymbolsText?: string
}

export class LocalProjectNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LocalProjectNotFoundError'
  }
}

export interface LocalProjectTransactionEntry {
  path: string
  tempPath: string
  backupPath: string
  existed: boolean
}

export interface LocalProjectTransactionMarker {
  version: 1
  id: string
  status: 'pending' | 'committed'
  entries: LocalProjectTransactionEntry[]
}

type LocalDirectoryHandle = FileSystemDirectoryHandle & {
  values?: () => AsyncIterableIterator<FileSystemHandle>
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>
}

export function isSafeLocalProjectPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    path !== LOCAL_TRANSACTION_MARKER &&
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
        isSafeLocalProjectPath(entry.path) &&
        isSafeLocalProjectPath(entry.tempPath) &&
        isSafeLocalProjectPath(entry.backupPath) &&
        typeof entry.existed === 'boolean',
    )
  )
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

function createTransactionId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.bind(globalThis.crypto)
  if (randomUuid) return randomUuid()
  return `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/** Finish or roll back a local project save interrupted between file writes. */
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

/** Read the project package or loose document as JSON text without parsing it. */
export async function readLocalProjectRawSource(
  directory: FileSystemDirectoryHandle,
): Promise<LocalProjectRawSource> {
  await recoverLocalProjectTransaction(directory)
  const names = await listRootNames(directory)
  const versionStamp = (name: string) =>
    name.match(/_(\d{8}-\d{6}-\d{3})\.elecanvs(?:\.json)?$/i)?.[1] ?? ''
  const projectCandidates = [
    ...names
      .filter((name) => name !== LOCAL_PROJECT_FILE && /\.elecanvs(?:\.json)?$/i.test(name))
      .sort((a, b) => versionStamp(b).localeCompare(versionStamp(a)) || b.localeCompare(a)),
    LOCAL_PROJECT_FILE,
  ]
  const documentCandidates = Array.from(
    new Set([LOCAL_DOCUMENT_FILE, ...names.filter((name) => /\.elecanvs\.json$/i.test(name))]),
  )

  for (const fileName of projectCandidates) {
    const text = await readOptionalText(directory, fileName)
    if (text === null) continue
    if (/\.elecanvs\.json$/i.test(fileName)) {
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch (error) {
        throw new Error(`${fileName}: JSON 解析失败：${errorMessage(error)}`, { cause: error })
      }
      if (typeof parsed !== 'object' || parsed === null || !('manifest' in parsed)) continue
    }
    return { fileName, kind: 'project', text }
  }

  for (const fileName of documentCandidates) {
    const text = await readOptionalText(directory, fileName)
    if (text === null) continue
    const customSymbolsText = await readOptionalText(directory, LOCAL_SYMBOLS_FILE)
    return {
      fileName,
      kind: 'document',
      text,
      ...(customSymbolsText !== null ? { customSymbolsText } : {}),
    }
  }

  throw new LocalProjectNotFoundError(
    '未找到可打开的项目文件。请选择包含 project.elecanvs、其他 .elecanvs 文件或 document.json 的文件夹。',
  )
}

/** Atomically replace a local project's files while keeping rollback markers. */
export async function writeLocalProjectFiles(
  directory: FileSystemDirectoryHandle,
  files: LocalProjectFile[],
): Promise<string[]> {
  if (files.length === 0) throw new Error('没有要写入的项目文件')
  const paths = new Set<string>()
  for (const file of files) {
    if (!isSafeLocalProjectPath(file.path))
      throw new Error(`非法项目文件路径：${String(file.path)}`)
    if (paths.has(file.path)) throw new Error(`重复项目文件路径：${file.path}`)
    if (typeof file.content !== 'string') throw new Error(`项目文件内容必须是字符串：${file.path}`)
    paths.add(file.path)
  }

  await ensureWritePermission(directory)
  await recoverLocalProjectTransaction(directory)
  const txId = createTransactionId()
  const entries: LocalProjectTransactionEntry[] = files.map((file) => ({
    path: file.path,
    tempPath: siblingPath(file.path, `${txId}.tmp`),
    backupPath: siblingPath(file.path, `${txId}.bak`),
    existed: false,
  }))
  let markerWritten = false
  let committed = false

  try {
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
