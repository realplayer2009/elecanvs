import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING, createProjectPackage } from '@elecanvs/ir'
import type { ElecanvsProjectPackage } from '@elecanvs/ir'
import { LocalProjectNotFoundError } from '@elecanvs/bridge-protocol/local-project'
import {
  LocalProjectBindingError,
  assertLocalProjectSaveAllowed,
  createLocalProjectBinding,
  isLocalProjectBindingCompatible,
  readLocalProjectDirectory,
  recoverLocalProjectTransaction,
  writeLocalProjectDirectory,
  writeLocalProjectDirectoryAsNew,
} from './localProject'

interface FakeState {
  files: Map<string, string>
  directories: Set<string>
  permission: PermissionState
  failWrite?: (path: string) => boolean
}

function notFound(name = 'NotFoundError'): Error {
  const error = new Error(name)
  error.name = name
  return error
}

function parentPath(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

function joinPath(prefix: string, name: string): string {
  return prefix ? `${prefix}/${name}` : name
}

class FakeFileHandle {
  constructor(
    private readonly state: FakeState,
    private readonly path: string,
    private readonly name: string,
  ) {}

  async createWritable() {
    let buffer = ''
    const fail = () => {
      if (this.state.failWrite?.(this.path)) throw new Error(`write failed: ${this.path}`)
    }
    return {
      write: async (content: string) => {
        fail()
        buffer = content
      },
      close: async () => {
        fail()
        this.state.files.set(this.path, buffer)
      },
      abort: async () => {},
    }
  }

  async getFile() {
    const content = this.state.files.get(this.path)
    if (content === undefined) throw notFound()
    return new File([content], this.name)
  }
}

class FakeDirectoryHandle {
  constructor(
    private readonly state: FakeState,
    private readonly prefix = '',
  ) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    const path = joinPath(this.prefix, name)
    if (!this.state.directories.has(path)) {
      if (!options?.create) throw notFound()
      this.state.directories.add(path)
    }
    return new FakeDirectoryHandle(this.state, path) as unknown as FileSystemDirectoryHandle
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    const path = joinPath(this.prefix, name)
    if (!this.state.files.has(path)) {
      if (!options?.create) throw notFound()
      const parent = parentPath(path)
      if (parent) this.state.directories.add(parent)
      this.state.files.set(path, '')
    }
    return new FakeFileHandle(this.state, path, name) as unknown as FileSystemFileHandle
  }

  async removeEntry(name: string) {
    const path = joinPath(this.prefix, name)
    if (this.state.files.delete(path)) return
    if (this.state.directories.delete(path)) return
    throw notFound()
  }

  async queryPermission() {
    return this.state.permission
  }

  async requestPermission() {
    return this.state.permission
  }

  async *values() {
    const seen = new Set<string>()
    for (const path of [...this.state.files.keys(), ...this.state.directories]) {
      if (parentPath(path) !== this.prefix) continue
      const name = path.slice(this.prefix ? this.prefix.length + 1 : 0)
      if (!name || name.includes('/') || seen.has(name)) continue
      seen.add(name)
      yield { name, kind: this.state.files.has(path) ? 'file' : 'directory' }
    }
  }
}

function createFakeDirectory(initialFiles: Record<string, string> = {}): {
  directory: FileSystemDirectoryHandle
  state: FakeState
} {
  const state: FakeState = {
    files: new Map(Object.entries(initialFiles)),
    directories: new Set(),
    permission: 'granted',
  }
  for (const path of state.files.keys()) {
    const parent = parentPath(path)
    if (parent) state.directories.add(parent)
  }
  return {
    directory: new FakeDirectoryHandle(state) as unknown as FileSystemDirectoryHandle,
    state,
  }
}

function packageFor(documentId: string, projectId: string): ElecanvsProjectPackage {
  return createProjectPackage({
    document: { ...SAMPLE_CABINET_WIRING, id: documentId },
    name: `Project ${projectId}`,
    appVersion: '0.3.0',
    id: projectId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    customSymbols: [{ id: 'custom-switch' }],
  })
}

describe('local project identity binding', () => {
  it('binds a directory to the opened document and project identity', () => {
    const { directory } = createFakeDirectory()
    const pkg = packageFor('doc-a', 'project-a')
    const binding = createLocalProjectBinding(directory, {
      fileName: 'project.elecanvs',
      document: pkg.document,
      project: pkg,
    })
    expect(binding).toMatchObject({ documentId: 'doc-a', projectId: 'project-a' })
    expect(
      isLocalProjectBindingCompatible(binding, { documentId: 'doc-a', projectId: 'project-a' }),
    ).toBe(true)
    expect(
      isLocalProjectBindingCompatible(binding, { documentId: 'doc-b', projectId: 'project-a' }),
    ).toBe(false)
    expect(
      isLocalProjectBindingCompatible(binding, { documentId: 'doc-a', projectId: 'project-b' }),
    ).toBe(false)
  })

  it('allows plain documents to gain a project id and rejects a switched project', () => {
    const { directory } = createFakeDirectory()
    const binding = createLocalProjectBinding(directory, {
      fileName: 'document.json',
      document: SAMPLE_CABINET_WIRING,
    })
    expect(binding.projectId).toBeUndefined()
    expect(
      isLocalProjectBindingCompatible(binding, {
        documentId: SAMPLE_CABINET_WIRING.id,
        projectId: 'p',
      }),
    ).toBe(true)
    expect(() =>
      assertLocalProjectSaveAllowed(binding, { documentId: 'another-doc', projectId: 'p' }),
    ).toThrow(LocalProjectBindingError)
  })
})

describe('local project source discovery', () => {
  it('opens a raw .elecanvs.json document instead of treating it as a project package', async () => {
    const { directory } = createFakeDirectory({
      'drawing.elecanvs.json': JSON.stringify(SAMPLE_CABINET_WIRING),
    })
    await expect(readLocalProjectDirectory(directory)).resolves.toMatchObject({
      fileName: 'drawing.elecanvs.json',
      document: SAMPLE_CABINET_WIRING,
    })
  })

  it('still reports a damaged project package and an empty folder distinctly', async () => {
    const damaged = createFakeDirectory({ 'project.elecanvs': '{"manifest":' })
    await expect(readLocalProjectDirectory(damaged.directory)).rejects.toThrow(/project\.elecanvs/)
    const empty = createFakeDirectory()
    await expect(readLocalProjectDirectory(empty.directory)).rejects.toBeInstanceOf(
      LocalProjectNotFoundError,
    )
  })
})

describe('local project transactional writes', () => {
  it('writes all files and removes staging artifacts', async () => {
    const { directory, state } = createFakeDirectory()
    const pkg = packageFor('doc-a', 'project-a')
    await expect(writeLocalProjectDirectory(directory, pkg)).resolves.toEqual([
      'project.elecanvs',
      'document.json',
      'symbols/custom-symbols.json',
    ])
    expect(JSON.parse(state.files.get('project.elecanvs') ?? '{}')).toEqual(pkg)
    expect(JSON.parse(state.files.get('document.json') ?? '{}')).toEqual(pkg.document)
    expect(JSON.parse(state.files.get('symbols/custom-symbols.json') ?? '[]')).toEqual([
      { id: 'custom-switch' },
    ])
    expect(
      [...state.files.keys()].filter(
        (path) => path.includes('.elecanvs-tx') || path.includes('.tmp'),
      ),
    ).toEqual([])
    expect(state.directories.has('symbols')).toBe(true)
  })

  it('saves as a new timestamped project file and reopens the newest version', async () => {
    const original = packageFor('doc-a', 'project-a')
    const originalText = JSON.stringify(original)
    const { directory, state } = createFakeDirectory({ 'project.elecanvs': originalText })
    const updated: ElecanvsProjectPackage = {
      ...original,
      manifest: { ...original.manifest, name: 'Updated project' },
    }
    const savedAt = new Date(2026, 11, 25, 15, 34, 5, 6)
    const writtenPaths = await writeLocalProjectDirectoryAsNew(directory, updated, savedAt)

    expect(writtenPaths).toEqual(['Updated project_20261225-153405-006.elecanvs'])
    expect(state.files.get('project.elecanvs')).toBe(originalText)
    expect(JSON.parse(state.files.get(writtenPaths[0]) ?? '{}')).toEqual(updated)
    expect(state.files.has('document.json')).toBe(false)

    await expect(readLocalProjectDirectory(directory)).resolves.toMatchObject({
      fileName: writtenPaths[0],
      document: updated.document,
      project: updated,
    })
  })

  it('discovers the newest version by timestamp even when project names change', async () => {
    const older: ElecanvsProjectPackage = {
      ...packageFor('doc-a', 'project-a'),
      manifest: { ...packageFor('doc-a', 'project-a').manifest, name: 'Z older' },
    }
    const newer: ElecanvsProjectPackage = {
      ...packageFor('doc-a', 'project-a'),
      manifest: { ...packageFor('doc-a', 'project-a').manifest, name: 'A newer' },
    }
    const { directory } = createFakeDirectory({
      'Z older_20261225-153405-006.elecanvs': JSON.stringify(older),
    })
    const writtenPaths = await writeLocalProjectDirectoryAsNew(
      directory,
      newer,
      new Date(2026, 11, 25, 15, 34, 6, 7),
    )

    expect(writtenPaths).toEqual(['A newer_20261225-153406-007.elecanvs'])
    await expect(readLocalProjectDirectory(directory)).resolves.toMatchObject({
      fileName: writtenPaths[0],
      project: newer,
    })
  })

  it('leaves targets untouched when staging fails', async () => {
    const oldProject = JSON.stringify(packageFor('old-doc', 'old-project'))
    const oldDocument = JSON.stringify({ ...SAMPLE_CABINET_WIRING, id: 'old-doc' })
    const { directory, state } = createFakeDirectory({
      'project.elecanvs': oldProject,
      'document.json': oldDocument,
    })
    state.failWrite = (path) => path.includes('.tmp')
    await expect(
      writeLocalProjectDirectory(directory, packageFor('new-doc', 'new-project')),
    ).rejects.toThrow(/write failed/)
    expect(state.files.get('project.elecanvs')).toBe(oldProject)
    expect(state.files.get('document.json')).toBe(oldDocument)
    expect(
      [...state.files.keys()].filter(
        (path) => path.includes('.elecanvs-tx') || path.includes('.tmp') || path.includes('.bak'),
      ),
    ).toEqual([])
  })

  it('rolls back project and document when a later commit write fails', async () => {
    const oldProject = JSON.stringify(packageFor('old-doc', 'old-project'))
    const oldDocument = JSON.stringify({ ...SAMPLE_CABINET_WIRING, id: 'old-doc' })
    const oldSymbols = JSON.stringify([{ id: 'old-symbol' }])
    const { directory, state } = createFakeDirectory({
      'project.elecanvs': oldProject,
      'document.json': oldDocument,
      'symbols/custom-symbols.json': oldSymbols,
    })
    let failed = false
    state.failWrite = (path) => {
      if (path !== 'document.json' || failed) return false
      failed = true
      return true
    }
    await expect(
      writeLocalProjectDirectory(directory, packageFor('new-doc', 'new-project')),
    ).rejects.toThrow(/write failed: document\.json/)
    expect(state.files.get('project.elecanvs')).toBe(oldProject)
    expect(state.files.get('document.json')).toBe(oldDocument)
    expect(state.files.get('symbols/custom-symbols.json')).toBe(oldSymbols)
    expect(
      [...state.files.keys()].filter(
        (path) => path.includes('.elecanvs-tx') || path.includes('.tmp') || path.includes('.bak'),
      ),
    ).toEqual([])
  })

  it('recovers a pending transaction from backups on the next open', async () => {
    const { directory, state } = createFakeDirectory({
      'project.elecanvs': 'old-project',
      'document.json': 'old-document',
      '.project.elecanvs.tx.bak': 'old-project',
      '.document.json.tx.bak': 'old-document',
      '.project.elecanvs.tx.tmp': 'new-project',
      '.document.json.tx.tmp': 'new-document',
      '.elecanvs-tx.json': JSON.stringify({
        version: 1,
        id: 'tx',
        status: 'pending',
        entries: [
          {
            path: 'project.elecanvs',
            tempPath: '.project.elecanvs.tx.tmp',
            backupPath: '.project.elecanvs.tx.bak',
            existed: true,
          },
          {
            path: 'document.json',
            tempPath: '.document.json.tx.tmp',
            backupPath: '.document.json.tx.bak',
            existed: true,
          },
        ],
      }),
    })
    await expect(recoverLocalProjectTransaction(directory)).resolves.toBe(true)
    expect(state.files.get('project.elecanvs')).toBe('old-project')
    expect(state.files.get('document.json')).toBe('old-document')
    expect([...state.files.keys()].sort()).toEqual(['document.json', 'project.elecanvs'])
  })

  it('cleans a committed transaction without rolling back the new project', async () => {
    const pkg = packageFor('new-doc', 'new-project')
    const { directory, state } = createFakeDirectory({
      'project.elecanvs': JSON.stringify(pkg),
      'document.json': JSON.stringify(pkg.document),
      '.project.elecanvs.tx.bak': 'old-project',
      '.document.json.tx.bak': 'old-document',
      '.project.elecanvs.tx.tmp': 'new-project',
      '.document.json.tx.tmp': 'new-document',
      '.elecanvs-tx.json': JSON.stringify({
        version: 1,
        id: 'tx',
        status: 'committed',
        entries: [
          {
            path: 'project.elecanvs',
            tempPath: '.project.elecanvs.tx.tmp',
            backupPath: '.project.elecanvs.tx.bak',
            existed: true,
          },
          {
            path: 'document.json',
            tempPath: '.document.json.tx.tmp',
            backupPath: '.document.json.tx.bak',
            existed: true,
          },
        ],
      }),
    })
    await expect(recoverLocalProjectTransaction(directory)).resolves.toBe(true)
    expect(JSON.parse(state.files.get('project.elecanvs') ?? '{}')).toEqual(pkg)
    expect(state.files.has('.elecanvs-tx.json')).toBe(false)
    expect(state.files.has('.project.elecanvs.tx.bak')).toBe(false)
  })

  it('recovers an interrupted save before reading the directory', async () => {
    const { directory, state } = createFakeDirectory({
      'document.json': 'new-document',
      '.document.json.tx.tmp': 'new-document',
      '.document.json.tx.bak': JSON.stringify(SAMPLE_CABINET_WIRING),
      '.elecanvs-tx.json': JSON.stringify({
        version: 1,
        id: 'tx',
        status: 'pending',
        entries: [
          {
            path: 'document.json',
            tempPath: '.document.json.tx.tmp',
            backupPath: '.document.json.tx.bak',
            existed: true,
          },
        ],
      }),
    })
    const source = await readLocalProjectDirectory(directory)
    expect(source.document).toEqual(SAMPLE_CABINET_WIRING)
    expect(JSON.parse(state.files.get('document.json') ?? '{}')).toEqual(SAMPLE_CABINET_WIRING)
    expect(state.files.has('.elecanvs-tx.json')).toBe(false)
  })
})
