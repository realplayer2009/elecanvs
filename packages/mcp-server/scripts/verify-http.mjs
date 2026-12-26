import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Regression check for the documented CLI entry point:
//   node dist/cli.js http --host 127.0.0.1 --port <port> --root <dir> [--token <token>]
// The mode keyword must be accepted as a positional and the server must come up.
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-http-'))
const child = spawn(
  process.execPath,
  [
    path.join(packageRoot, 'dist/cli.js'),
    'http',
    '--host',
    '127.0.0.1',
    '--port',
    '0',
    '--root',
    root,
    '--token',
    'secret',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)

const url = await new Promise((resolve, reject) => {
  let stderr = ''
  const timer = setTimeout(
    () => reject(new Error(`HTTP server did not start in time: ${stderr}`)),
    15000,
  )
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk)
    const match = stderr.match(/listening on (http:\/\/[^\s]+)/)
    if (match) {
      clearTimeout(timer)
      resolve(match[1])
    }
  })
  child.once('exit', (code) => {
    clearTimeout(timer)
    reject(new Error(`HTTP server exited early (code ${code}): ${stderr}`))
  })
})

try {
  const base = new URL(url).origin
  const health = await fetch(`${base}/healthz`)
  assert.equal(health.status, 200)
  assert.equal((await health.json()).transport, 'http')
  const unauthorized = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  assert.equal(unauthorized.status, 401)
  const authorized = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: 'Bearer secret',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'verify-http', version: '0.0.0' },
      },
    }),
  })
  assert.equal(authorized.status, 200)
  const body = await authorized.text()
  assert.match(body, /"serverInfo":\{"name":"elecanvs-mcp"/)
  console.log(`http: listening → healthz → 401 → initialize OK (${base})`)
} finally {
  child.kill('SIGTERM')
  await new Promise((resolve) => child.once('exit', resolve))
  await rm(root, { recursive: true, force: true })
}
