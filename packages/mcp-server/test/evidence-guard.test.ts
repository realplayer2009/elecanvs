import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createElecanvsMcpServer } from '../src/server.js'
import { createOperations } from '../src/operations.js'
import { startHttpServer, closeHttpServer } from '../src/http.js'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

function payload(result: any): Record<string, any> {
  const content = result.contents?.[0] ?? result.content?.[0]
  return JSON.parse(content.text)
}

async function fixture(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-evidence-'))
  roots.push(root)
  await createOperations({ root }).create({
    outPath: 'a.elecanvs.json',
    template: 'sample-cabinet',
  })
  return root
}

async function inMemoryClient(root: string) {
  const server = createElecanvsMcpServer({ root })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'evidence-test', version: '1.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return client
}

describe('MCP evidence guard', () => {
  it('rejects write:true with references absent from prior successful reads, then accepts after a read', async () => {
    const root = await fixture()
    const client = await inMemoryClient(root)
    try {
      const before = await readFile(path.join(root, 'a.elecanvs.json'), 'utf8')
      const blocked = await client.callTool({
        name: 'terminal_shorting',
        arguments: { path: 'a.elecanvs.json', strip: 'X1', text: '1 2', write: true },
      })
      expect(blocked.isError).toBe(true)
      const blockedPayload = payload(blocked)
      expect(blockedPayload.code).toBe('EVIDENCE_REFERENCE_MISSING')
      expect(blockedPayload.violations.length).toBeGreaterThan(0)
      expect(await readFile(path.join(root, 'a.elecanvs.json'), 'utf8')).toBe(before)

      const preview = await client.callTool({
        name: 'terminal_shorting',
        arguments: { path: 'a.elecanvs.json', strip: 'X1', text: '1 2' },
      })
      expect(preview.isError).not.toBe(true)

      const listed = payload(
        await client.callTool({ name: 'terminal_list', arguments: { path: 'a.elecanvs.json' } }),
      )
      expect(listed.strips.length).toBeGreaterThan(0)
      const strip = listed.strips[0]

      const accepted = await client.callTool({
        name: 'terminal_shorting',
        arguments: { path: 'a.elecanvs.json', strip: strip.tag, text: '1 2', write: true },
      })
      expect(accepted.isError).not.toBe(true)
      expect(payload(accepted)).toMatchObject({ ok: true, written: true })

      const unknown = await client.callTool({
        name: 'terminal_shorting',
        arguments: { path: 'a.elecanvs.json', strip: 'X99', text: '1 2', write: true },
      })
      expect(unknown.isError).toBe(true)
      expect(payload(unknown).code).toBe('EVIDENCE_REFERENCE_MISSING')
    } finally {
      await client.close()
    }
  })

  it('keeps evidence across stateless HTTP requests for the same listener', async () => {
    const root = await fixture()
    const running = await startHttpServer({ root, host: '127.0.0.1', port: 0 })
    const client = new Client({ name: 'evidence-http', version: '1.0.0' })
    const transport = new StreamableHTTPClientTransport(new URL(running.url))
    try {
      await client.connect(transport)
      const beforeRead = await client.callTool({
        name: 'terminal_shorting',
        arguments: { path: 'a.elecanvs.json', strip: 'X1', text: '1 2', write: true },
      })
      expect(beforeRead.isError).toBe(true)
      expect(payload(beforeRead).code).toBe('EVIDENCE_REFERENCE_MISSING')

      await client.callTool({ name: 'terminal_list', arguments: { path: 'a.elecanvs.json' } })
      const accepted = await client.callTool({
        name: 'terminal_shorting',
        arguments: { path: 'a.elecanvs.json', strip: 'X1', text: '1 2', write: true },
      })
      expect(accepted.isError).not.toBe(true)
      expect(payload(accepted)).toMatchObject({ ok: true, written: true })
    } finally {
      await client.close()
      await closeHttpServer(running.server)
    }
  })
})
