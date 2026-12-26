import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { closeHttpServer, startHttpServer } from '../src/http.js'
import type { AuditRecord } from '../src/index.js'

let root: string
const servers: Array<Awaited<ReturnType<typeof startHttpServer>>> = []

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'elecanvs-http-hardening-'))
})

afterEach(async () => {
  vi.unstubAllEnvs()
  for (const running of servers.splice(0)) {
    running.server.closeAllConnections()
    await closeHttpServer(running.server)
  }
  await rm(root, { recursive: true, force: true })
})

const initialize = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  },
})
const headers = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
}

async function post(url: string, body: string) {
  return fetch(url, { method: 'POST', headers, body })
}

function chunkedPost(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const req = request(
      target,
      { method: 'POST', headers: { ...headers, 'transfer-encoding': 'chunked' } },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      },
    )
    req.on('error', reject)
    req.write('{"padding":"')
    req.write('x'.repeat(2048))
    req.end('"}')
  })
}

describe('HTTP transport hardening', () => {
  it('honours body-limit and rate-limit environment variables', async () => {
    vi.stubEnv('ELECANVS_MCP_MAX_BODY_BYTES', '32')
    vi.stubEnv('ELECANVS_MCP_RATE_LIMIT_REQUESTS', '1')
    vi.stubEnv('ELECANVS_MCP_RATE_LIMIT_WINDOW_MS', '5000')
    const running = await startHttpServer({ root, host: '127.0.0.1', port: 0 })
    servers.push(running)
    expect(running).toMatchObject({
      maxBodyBytes: 32,
      rateLimitRequests: 1,
      rateLimitWindowMs: 5000,
    })
    expect((await post(running.url, initialize)).status).toBe(413)
    expect((await post(running.url, '{}')).status).toBe(429)
  })

  it('returns 413 above the configured body limit without crashing, then still serves health', async () => {
    const running = await startHttpServer({ root, host: '127.0.0.1', port: 0, maxBodyBytes: 64 })
    servers.push(running)
    const response = await post(running.url, initialize)
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' })
    const chunked = await chunkedPost(running.url)
    expect(chunked).toMatchObject({ status: 413 })
    expect(JSON.parse(chunked.body)).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' })
    const health = await fetch(running.url.replace('/mcp', '/healthz'))
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({ ok: true })
    expect(running.maxBodyBytes).toBe(64)
  })

  it('returns 429 with Retry-After after the token-bucket burst and exempts health', async () => {
    const running = await startHttpServer({
      root,
      host: '127.0.0.1',
      port: 0,
      rateLimitRequests: 2,
      rateLimitWindowMs: 60_000,
    })
    servers.push(running)
    expect((await post(running.url, initialize)).status).toBe(200)
    expect((await post(running.url, initialize)).status).toBe(200)
    const limited = await post(running.url, initialize)
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toMatch(/^[1-9]\d*$/)
    expect(await limited.json()).toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: expect.any(Number),
    })
    expect((await fetch(running.url.replace('/mcp', '/healthz'))).status).toBe(200)
  })

  it('writes structured HTTP rejection audit records when configured', async () => {
    const auditLog = path.join(root, 'audit.jsonl')
    const running = await startHttpServer({
      root,
      host: '127.0.0.1',
      port: 0,
      maxBodyBytes: 16,
      rateLimitRequests: 1,
      rateLimitWindowMs: 60_000,
      auditLog,
    })
    servers.push(running)
    await post(running.url, initialize)
    await post(running.url, initialize)
    await post(running.url, initialize)
    const records = (await readFile(auditLog, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as AuditRecord)
    expect(records[0]?.code).toBe('PAYLOAD_TOO_LARGE')
    expect(records.filter((item) => item.code === 'RATE_LIMITED')).toHaveLength(2)
    expect(
      records.every(
        (item) => item.tool === 'http' && item.path === '/mcp' && item.outcome === 'error',
      ),
    ).toBe(true)
  })

  it('rejects invalid limits at startup', async () => {
    await expect(startHttpServer({ root, port: 0, maxBodyBytes: 0 })).rejects.toThrow('正整数')
    await expect(startHttpServer({ root, port: 0, rateLimitRequests: 0 })).rejects.toThrow('正整数')
    await expect(startHttpServer({ root, port: 0, rateLimitWindowMs: 0 })).rejects.toThrow('正整数')
  })
})
