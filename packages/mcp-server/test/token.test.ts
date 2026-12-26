import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lstat, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loadTokenSet, readTokenFile, rotateTokenFile, tokenMatches } from '../src/token.js'
import { startHttpServer, closeHttpServer } from '../src/http.js'

let root: string
let file: string
const running: Array<Awaited<ReturnType<typeof startHttpServer>>> = []
const now = new Date()
const body = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  },
})

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'elecanvs-token-'))
  file = path.join(root, 'token.json')
})
afterEach(async () => {
  for (const server of running.splice(0)) {
    server.server.closeAllConnections()
    await closeHttpServer(server.server)
  }
  await rm(root, { recursive: true, force: true })
})

describe('token file rotation', () => {
  it('reads legacy plain token files and rotates atomically with 0600 mode', async () => {
    await writeFile(file, 'old-token\n')
    expect(await readTokenFile(file)).toEqual({ version: 1, currentToken: 'old-token' })
    const next = await rotateTokenFile(file, { now })
    expect(next.currentToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(next.previousToken).toBeUndefined()
    expect((await lstat(file)).mode & 0o777).toBe(0o600)
    expect((await readdir(root)).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('honours the grace period and rejects expired or invalid tokens', async () => {
    await writeFile(file, 'old-token')
    const next = await rotateTokenFile(file, { graceSeconds: 60, now })
    expect(next.previousToken).toBe('old-token')
    expect((await loadTokenSet(file, new Date(now.getTime() + 59_000))).tokens).toEqual([
      next.currentToken,
      'old-token',
    ])
    expect((await loadTokenSet(file, new Date(now.getTime() + 60_000))).tokens).toEqual([
      next.currentToken,
    ])
    await writeFile(file, JSON.stringify({ version: 1, currentToken: 'x', previousToken: 'y' }))
    await expect(loadTokenSet(file)).rejects.toThrow('previousTokenValidUntil')
    await expect(rotateTokenFile(file, { graceSeconds: -1 })).rejects.toThrow('宽限期')
  })

  it('does not replace a malformed token file or follow symlinks', async () => {
    await writeFile(file, '{bad json that is not a token\n')
    await expect(rotateTokenFile(file)).rejects.toThrow()
    expect(await readFile(file, 'utf8')).toContain('{bad json')
    const link = path.join(root, 'link.json')
    await symlink(file, link)
    await expect(rotateTokenFile(link)).rejects.toThrow('符号链接')
  })

  it('compares Bearer headers without accepting prefixes or empty tokens', () => {
    expect(tokenMatches('Bearer abc', ['abc'])).toBe(true)
    expect(tokenMatches('Bearer abcd', ['abc'])).toBe(false)
    expect(tokenMatches('bearer abc', ['abc'])).toBe(false)
    expect(tokenMatches(undefined, ['abc'])).toBe(false)
    expect(tokenMatches('Bearer ', [''])).toBe(false)
  })

  it('reloads current/previous tokens for every HTTP request without restarting', async () => {
    await writeFile(file, 'old-token')
    const server = await startHttpServer({
      root,
      host: '127.0.0.1',
      port: 0,
      tokenFile: file,
      auditLog: path.join(root, 'audit.jsonl'),
    })
    running.push(server)
    const post = (token: string) =>
      fetch(server.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${token}`,
        },
        body,
      })
    expect((await post('old-token')).status).toBe(200)
    const next = await rotateTokenFile(file, { graceSeconds: 60, now })
    expect((await post(next.currentToken)).status).toBe(200)
    expect((await post('old-token')).status).toBe(200)
    const expired = await rotateTokenFile(file)
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        currentToken: 'still-valid-token',
        previousToken: expired.currentToken,
        previousTokenValidUntil: new Date(Date.now() - 1_000).toISOString(),
      }),
    )
    expect((await post(expired.currentToken)).status).toBe(401)
    expect((await post('still-valid-token')).status).toBe(200)
    await writeFile(file, 'not json with spaces\n')
    expect((await post('still-valid-token')).status).toBe(503)
  })
})
