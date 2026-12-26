import { parseProjectPackage, validateDocument, validateDocumentIntegrity } from '@elecanvs/ir'
import type { ElecanvsDocument, ElecanvsProjectPackage } from '@elecanvs/ir'
import {
  LOCAL_DOCUMENT_FILE,
  LOCAL_PROJECT_FILE,
  LOCAL_SYMBOLS_FILE,
  readLocalProjectRawSource,
  writeLocalProjectFiles,
} from '@elecanvs/bridge-protocol/local-project'
import type {
  LocalProjectFile,
  LocalProjectRawSource,
} from '@elecanvs/bridge-protocol/local-project'

export {
  LOCAL_DOCUMENT_FILE,
  LOCAL_PROJECT_FILE,
  LOCAL_SYMBOLS_FILE,
  recoverLocalProjectTransaction,
} from '@elecanvs/bridge-protocol/local-project'
export type {
  LocalProjectFile,
  LocalProjectRawSource,
} from '@elecanvs/bridge-protocol/local-project'

export interface LocalProjectSource {
  fileName: string
  document: ElecanvsDocument
  project?: ElecanvsProjectPackage
  customSymbols?: unknown[]
}

export interface LocalProjectBinding {
  directory?: FileSystemDirectoryHandle
  directoryName?: string
  /** Folder inside the desktop drawing library (standalone server's Documents folder). */
  desktopFolder?: string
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

type DirectoryPicker = (options?: {
  mode?: 'read' | 'readwrite'
  id?: string
  startIn?: string
}) => Promise<FileSystemDirectoryHandle>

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

export function createLocalProjectBinding(
  directory: FileSystemDirectoryHandle,
  source: LocalProjectSource,
): LocalProjectBinding {
  const projectId = source.project?.manifest.id
  return {
    directory,
    directoryName: directory.name,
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

export function parseLocalProjectRawSource(raw: LocalProjectRawSource): LocalProjectSource {
  if (raw.kind === 'project') {
    const project = parseLocalProjectText(raw.text, raw.fileName)
    return { fileName: raw.fileName, document: project.document, project }
  }
  const document = parseLocalDocumentText(raw.text, raw.fileName)
  let customSymbols: unknown[] | undefined
  if (raw.customSymbolsText !== undefined) {
    const parsed = JSON.parse(raw.customSymbolsText) as unknown
    if (!Array.isArray(parsed)) throw new Error(`${LOCAL_SYMBOLS_FILE} 必须是 JSON 数组`)
    customSymbols = parsed
  }
  return { fileName: raw.fileName, document, customSymbols }
}

export async function readLocalProjectDirectory(
  directory: FileSystemDirectoryHandle,
): Promise<LocalProjectSource> {
  return parseLocalProjectRawSource(await readLocalProjectRawSource(directory))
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

export function createVersionedProjectFileName(
  projectName: string,
  now: Date = new Date(),
): string {
  const safeName =
    projectName
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s-]+|[.\s-]+$/g, '')
      .slice(0, 80)
      .trim() || 'elecanvs-project'
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}` +
    `-${pad(now.getMilliseconds(), 3)}`
  return `${safeName}_${stamp}.elecanvs`
}

export function buildVersionedLocalProjectFiles(
  pkg: ElecanvsProjectPackage,
  now: Date = new Date(),
): LocalProjectFile[] {
  return [
    {
      path: createVersionedProjectFileName(pkg.manifest.name || pkg.document.id, now),
      mediaType: 'application/json',
      content: JSON.stringify(pkg, null, 2),
    },
  ]
}

export async function writeLocalProjectDirectory(
  directory: FileSystemDirectoryHandle,
  pkg: ElecanvsProjectPackage,
): Promise<string[]> {
  return writeLocalProjectFiles(directory, buildLocalProjectFiles(pkg))
}

export async function writeLocalProjectDirectoryAsNew(
  directory: FileSystemDirectoryHandle,
  pkg: ElecanvsProjectPackage,
  now: Date = new Date(),
): Promise<string[]> {
  return writeLocalProjectFiles(directory, buildVersionedLocalProjectFiles(pkg, now))
}
