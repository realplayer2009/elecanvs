import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { getOpenCommand, resolveDistDir, resolveRequestFile } from './standalone-server.mjs'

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
