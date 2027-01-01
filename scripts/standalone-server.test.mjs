import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  createHealthPayload,
  getOpenCommand,
  handleHealthApi,
  handleProjectsApi,
  injectDesktopMarker,
  isSafeProjectFolder,
  listLibraryProjects,
  openLibraryProject,
  parseStandaloneArgs,
  resolveDistDir,
  resolveProjectsRoot,
  resolveRequestFile,
  safeProjectFolderName,
  saveLibraryProject,
} from './standalone-server.mjs'

test('getOpenCommand picks the right browser opener per OS', () => {
  assert.deepEqual(getOpenCommand('http://127.0.0.1:5190', 'darwin'), {
    command: 'open',
    args: ['http://127.0.0.1:5190'],
  })
  assert.deepEqual(getOpenCommand('http://127.0.0.1:5190', 'win32'), {
    command: 'cmd',
    args: ['/c', 'start', '', 'http://127.0.0.1:5190'],
  })
  assert.deepEqual(getOpenCommand('http://127.0.0.1:5190', 'linux'), {
    command: 'xdg-open',
    args: ['http://127.0.0.1:5190'],
  })
})

test('resolveDistDir prefers override, env, repo build, then a packaged dist', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'elecanvs-dist-'))
  try {
    const override = path.join(root, 'override')
    const envDir = path.join(root, 'env-dist')
    const repoBuild = path.join(root, 'packages', 'editor', 'dist')
    const packaged = path.join(root, 'dist')
    for (const dir of [override, envDir, repoBuild, packaged]) {
      await mkdir(dir, { recursive: true })
      await writeFile(path.join(dir, 'index.html'), '<html></html>')
    }
    assert.equal(resolveDistDir({ root, override }), override)
    assert.equal(resolveDistDir({ root, env: { ELECANVS_DIST: envDir } }), envDir)
    assert.equal(resolveDistDir({ root, env: {} }), repoBuild)
    await rm(path.join(repoBuild, 'index.html'))
    assert.equal(resolveDistDir({ root, env: {} }), packaged)
    await rm(path.join(packaged, 'index.html'))
    assert.equal(resolveDistDir({ root, env: {} }), repoBuild)

    // Packaged desktop bundle: server.mjs lives in app/, with dist/ next to it.
    const appDir = path.join(root, 'app')
    await mkdir(path.join(appDir, 'dist'), { recursive: true })
    await writeFile(path.join(appDir, 'dist', 'index.html'), '<html></html>')
    assert.equal(
      resolveDistDir({ root: path.join(root, 'Resources'), env: {}, serverDir: appDir }),
      path.join(appDir, 'dist'),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('resolveRequestFile enforces root boundary, handles SPA fallback, 400 and 404', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'elecanvs-srv-'))
  try {
    await mkdir(path.join(dir, 'assets'))
    await writeFile(path.join(dir, 'index.html'), '<html></html>')
    await writeFile(path.join(dir, 'assets', 'app.js'), 'console.log(1)')

    assert.equal((await resolveRequestFile('/', dir)).file, path.join(dir, 'index.html'))
    assert.equal(
      (await resolveRequestFile('/assets/app.js', dir)).file,
      path.join(dir, 'assets', 'app.js'),
    )
    assert.equal((await resolveRequestFile('/sheets/S1', dir)).file, path.join(dir, 'index.html'))
    assert.equal((await resolveRequestFile('/assets/missing.js', dir)).status, 404)
    assert.equal((await resolveRequestFile('/%E0%A4%A', dir)).status, 400)
    assert.equal((await resolveRequestFile('/../secret.txt', dir)).status, 403)
    assert.equal((await resolveRequestFile('/%2e%2e/secret.txt', dir)).status, 403)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('resolveProjectsRoot defaults to Documents/Elecanvs and honours ELECANVS_PROJECTS_DIR', () => {
  assert.equal(
    resolveProjectsRoot({ env: {}, platform: 'darwin', home: '/Users/ana' }),
    path.join('/Users/ana', 'Documents', 'Elecanvs'),
  )
  assert.equal(
    resolveProjectsRoot({ env: {}, platform: 'win32', home: '/Users/ana' }),
    path.join('/Users/ana', 'Documents', 'Elecanvs'),
  )
  assert.equal(
    resolveProjectsRoot({
      env: { USERPROFILE: 'C:\\Users\\ana' },
      platform: 'win32',
      home: 'C:\\Users\\ana',
    }),
    path.join('C:\\Users\\ana', 'Documents', 'Elecanvs'),
  )
  assert.equal(
    resolveProjectsRoot({ env: { ELECANVS_PROJECTS_DIR: '/custom/drawings' } }),
    path.resolve('/custom/drawings'),
  )
})

test('folder names stay valid on Windows and macOS and reject traversal', () => {
  assert.equal(safeProjectFolderName('10kV/馈线:保护?'), '10kV 馈线 保护')
  assert.equal(safeProjectFolderName('  ...  '), 'elecanvs-project')
  assert.equal(safeProjectFolderName(''), 'elecanvs-project')
  assert.equal(isSafeProjectFolder('配电柜图纸'), true)
  assert.equal(isSafeProjectFolder('../evil'), false)
  assert.equal(isSafeProjectFolder('a/b'), false)
  assert.equal(isSafeProjectFolder('.hidden'), false)
  assert.equal(isSafeProjectFolder(''), false)
})

function makeLibraryFiles(title, documentId, devices = 2) {
  const document = {
    id: documentId,
    title,
    devices: Array.from({ length: devices }, (_, index) => ({ id: `d${index}` })),
    wires: [{ id: 'w0' }],
  }
  const project = {
    format: 'elecanvs-project',
    manifest: { id: `proj-${documentId}`, name: title },
    document,
  }
  return [
    { path: 'project.elecanvs', mediaType: 'application/json', content: JSON.stringify(project) },
    { path: 'document.json', mediaType: 'application/json', content: JSON.stringify(document) },
  ]
}

test('library saves into its own folder, overwrites in place and lists drawings', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'elecanvs-lib-'))
  try {
    const identity = { documentId: 'doc-1', projectId: 'proj-doc-1' }
    const files = makeLibraryFiles('配电柜图纸', 'doc-1')
    const saved = await saveLibraryProject(root, { identity, files })
    assert.equal(saved.folder, '配电柜图纸')
    assert.equal(saved.created, true)
    assert.deepEqual(saved.writtenPaths, ['project.elecanvs', 'document.json'])
    assert.deepEqual(await readdir(path.join(root, '配电柜图纸')), [
      'document.json',
      'project.elecanvs',
    ])

    const listed = await listLibraryProjects(root)
    assert.equal(listed.length, 1)
    assert.equal(listed[0].folder, '配电柜图纸')
    assert.equal(listed[0].title, '配电柜图纸')
    assert.equal(listed[0].documentId, 'doc-1')
    assert.equal(listed[0].projectId, 'proj-doc-1')
    assert.equal(listed[0].deviceCount, 2)
    assert.equal(listed[0].wireCount, 1)

    const opened = await openLibraryProject(root, '配电柜图纸')
    assert.equal(opened.source.kind, 'project')
    assert.equal(JSON.parse(opened.source.text).document.id, 'doc-1')

    // Saving the same drawing again overwrites the same folder instead of adding a copy.
    const updated = makeLibraryFiles('配电柜图纸', 'doc-1', 5)
    const again = await saveLibraryProject(root, { folder: '配电柜图纸', identity, files: updated })
    assert.equal(again.created, false)
    assert.equal(again.folder, '配电柜图纸')
    assert.equal((await readdir(root)).length, 1)
    assert.equal(
      JSON.parse(await readFile(path.join(root, '配电柜图纸', 'project.elecanvs'), 'utf8')).document
        .devices.length,
      5,
    )

    // A different drawing with the same title gets its own suffixed folder.
    const second = await saveLibraryProject(root, {
      identity: { documentId: 'doc-2', projectId: 'proj-doc-2' },
      files: makeLibraryFiles('配电柜图纸', 'doc-2'),
    })
    assert.equal(second.folder, '配电柜图纸-2')
    assert.equal((await listLibraryProjects(root)).length, 2)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('library rejects identity conflicts, traversal and malformed files', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'elecanvs-lib-'))
  try {
    const identity = { documentId: 'doc-1' }
    const files = makeLibraryFiles('图纸A', 'doc-1')
    const saved = await saveLibraryProject(root, { identity, files })

    await assert.rejects(
      saveLibraryProject(root, { folder: saved.folder, identity: { documentId: 'doc-9' }, files }),
      (error) => error.code === 'IDENTITY_CONFLICT',
    )
    await assert.rejects(
      saveLibraryProject(root, { folder: '../outside', identity, files }),
      (error) => error.code === 'INVALID_FOLDER',
    )
    await assert.rejects(
      saveLibraryProject(root, {
        identity,
        files: [{ path: '../evil.json', mediaType: 'application/json', content: '{}' }],
      }),
      (error) => error.code === 'INVALID_FILES',
    )
    await assert.rejects(
      saveLibraryProject(root, { folder: 'missing', identity, files }),
      (error) => error.code === 'NOT_FOUND',
    )
    await assert.rejects(
      openLibraryProject(root, '../secret'),
      (error) => error.code === 'INVALID_FOLDER',
    )
    await assert.rejects(openLibraryProject(root, 'missing'), (error) => error.code === 'NOT_FOUND')
    assert.deepEqual(await listLibraryProjects(path.join(root, 'does-not-exist')), [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('projects API lists, opens and saves over HTTP and blocks other origins', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'elecanvs-lib-api-'))
  const server = createServer((request, response) => {
    void handleProjectsApi(request, response, {
      root,
      host: '127.0.0.1',
      port: server.address().port,
    })
  })
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`

    const empty = await (await fetch(`${base}/api/projects`)).json()
    assert.equal(empty.ok, true)
    assert.equal(empty.root, root)
    assert.deepEqual(empty.projects, [])

    const identity = { documentId: 'doc-http', projectId: 'proj-http' }
    const files = makeLibraryFiles('HTTP 图纸', 'doc-http')
    const saveResponse = await fetch(`${base}/api/projects/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity, files }),
    })
    assert.equal(saveResponse.status, 200)
    const saved = await saveResponse.json()
    assert.equal(saved.ok, true)
    assert.equal(saved.folder, 'HTTP 图纸')

    const listResponse = await (await fetch(`${base}/api/projects`)).json()
    assert.equal(listResponse.projects.length, 1)

    const openResponse = await fetch(`${base}/api/projects/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: 'HTTP 图纸' }),
    })
    assert.equal(openResponse.status, 200)
    const opened = await openResponse.json()
    assert.equal(opened.source.kind, 'project')

    const conflict = await fetch(`${base}/api/projects/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: 'HTTP 图纸', identity: { documentId: 'other' }, files }),
    })
    assert.equal(conflict.status, 409)
    assert.equal((await conflict.json()).error, 'IDENTITY_CONFLICT')

    const forbidden = await fetch(`${base}/api/projects`, {
      headers: { Origin: 'http://evil.example' },
    })
    assert.equal(forbidden.status, 403)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  }
})

test('injectDesktopMarker flags the desktop index page exactly once', () => {
  const once = injectDesktopMarker('<html><head><meta charset="utf-8"></head><body></body></html>')
  assert.ok(once.includes('window.__ELECANVS_DESKTOP_LIBRARY__ = true'))
  assert.equal(injectDesktopMarker(once), once)
  assert.equal(
    injectDesktopMarker('<html><body>no head</body></html>'),
    '<html><body>no head</body></html>',
  )
})

test('parseStandaloneArgs reads flags, env defaults and --auto-port', () => {
  assert.deepEqual(parseStandaloneArgs([], {}), {
    help: false,
    port: 5190,
    host: '127.0.0.1',
    distOverride: undefined,
    projectsOverride: undefined,
    shouldOpen: true,
    autoPort: false,
  })
  assert.deepEqual(
    parseStandaloneArgs(['--port', '6123', '--host', 'localhost', '--auto-port', '--no-open'], {
      ELECANVS_PORT: '7000',
    }),
    {
      help: false,
      port: 6123,
      host: 'localhost',
      distOverride: undefined,
      projectsOverride: undefined,
      shouldOpen: false,
      autoPort: true,
    },
  )
  assert.equal(parseStandaloneArgs(['--help'], {}).help, true)
})

test('health API returns service readiness payload and rejects non-GET methods', async () => {
  assert.deepEqual(createHealthPayload({ port: 5190, projectsRoot: '/tmp/lib' }), {
    ok: true,
    service: 'elecanvs-editor',
    port: 5190,
    projectsRoot: '/tmp/lib',
  })

  const server = createServer((request, response) => {
    handleHealthApi(request, response, { port: 5190, projectsRoot: '/tmp/lib' })
  })
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    const okRes = await fetch(`${base}/api/health`)
    assert.equal(okRes.status, 200)
    assert.deepEqual(await okRes.json(), {
      ok: true,
      service: 'elecanvs-editor',
      port: 5190,
      projectsRoot: '/tmp/lib',
    })
    const postRes = await fetch(`${base}/api/health`, { method: 'POST' })
    assert.equal(postRes.status, 405)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('--auto-port moves to the next free port when the requested port is busy', async () => {
  const blocker = createServer((_request, response) => response.end('busy'))
  let child
  try {
    await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve))
    const busyPort = blocker.address().port
    child = spawn(
      process.execPath,
      ['scripts/standalone-server.mjs', '--port', String(busyPort), '--auto-port', '--no-open'],
      { cwd: path.resolve(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'] },
    )
    const stdout = await new Promise((resolve, reject) => {
      let buffer = ''
      const timer = setTimeout(
        () => reject(new Error(`Timed out waiting for server: ${buffer}`)),
        5000,
      )
      child.stdout.on('data', (chunk) => {
        buffer += chunk.toString()
        if (buffer.includes('Standalone editor:')) {
          clearTimeout(timer)
          resolve(buffer)
        }
      })
      child.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
    })
    const match = stdout.match(/http:\/\/127\.0\.0\.1:(\d+)/)
    assert.ok(match, `expected URL in stdout: ${stdout}`)
    const actualPort = Number(match[1])
    assert.notEqual(actualPort, busyPort)
    const health = await (await fetch(`http://127.0.0.1:${actualPort}/api/health`)).json()
    assert.equal(health.ok, true)
    assert.equal(health.service, 'elecanvs-editor')
    assert.equal(health.port, actualPort)
  } finally {
    if (child && child.exitCode === null) child.kill('SIGTERM')
    await new Promise((resolve) => blocker.close(resolve))
  }
})
