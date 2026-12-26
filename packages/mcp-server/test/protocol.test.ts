import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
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

const toolNames = [
  'elecanvs_summary',
  'elecanvs_validate',
  'elecanvs_erc',
  'elecanvs_trace',
  'elecanvs_explain_device',
  'elecanvs_search_symbols',
  'elecanvs_list_templates',
  'elecanvs_list_documents',
  'elecanvs_create',
  'elecanvs_apply_patch',
  'elecanvs_export',
  'elecanvs_import',
  'terminal_list',
  'terminal_inspect',
  'terminal_check',
  'terminal_shorting',
  'terminal_create',
  'terminal_configure',
  'terminal_append',
  'terminal_bridge',
  'terminal_auto_renumber',
  'terminal_export',
]

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-protocol-'))
  roots.push(root)
  await createOperations({ root }).create({
    outPath: 'a.elecanvs.json',
    template: 'sample-cabinet',
  })
  return root
}

function payload(result: any) {
  return JSON.parse(result.content[0].text)
}

describe('MCP protocol', () => {
  it('InMemoryTransport exposes all 22 tools and serves calls and structured errors', async () => {
    const root = await fixture()
    const server = createElecanvsMcpServer({ root })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '1.0.0' })
    await server.connect(serverTransport)
    await client.connect(clientTransport)
    try {
      const listed = await client.listTools()
      expect(listed.tools.map((tool) => tool.name).sort()).toEqual([...toolNames].sort())
      expect(
        listed.tools.find((tool) => tool.name === 'elecanvs_summary')?.annotations?.readOnlyHint,
      ).toBe(true)
      expect(listed.tools).toHaveLength(22)
      for (const name of toolNames.filter((tool) => tool.startsWith('terminal_')).slice(3)) {
        expect(listed.tools.find((tool) => tool.name === name)?.annotations?.readOnlyHint).toBe(
          false,
        )
      }
      const configure = listed.tools.find((tool) => tool.name === 'terminal_configure')
      const shorting = (configure?.inputSchema.properties?.shorting as { items?: unknown })?.items
      expect(shorting).toBeDefined()
      const summary = await client.callTool({
        name: 'elecanvs_summary',
        arguments: { path: 'a.elecanvs.json' },
      })
      expect(summary.isError).not.toBe(true)
      expect(payload(summary)).toMatchObject({ deviceCount: 8 })
      expect(summary.structuredContent).toEqual(payload(summary))
      const dry = await client.callTool({
        name: 'elecanvs_apply_patch',
        arguments: { path: 'a.elecanvs.json', ops: [] },
      })
      expect(payload(dry)).toMatchObject({ applied: 0, written: false })
      const created = await client.callTool({
        name: 'terminal_create',
        arguments: { path: 'a.elecanvs.json', tag: 'X9', unitCount: 3 },
      })
      expect(created.isError).not.toBe(true)
      expect(payload(created)).toMatchObject({ ok: true, written: false, strip: { totalUnits: 3 } })
      const exported = await client.callTool({
        name: 'terminal_export',
        arguments: { path: 'a.elecanvs.json', strip: 'X1', format: 'csv' },
      })
      expect(exported.isError).not.toBe(true)
      expect(payload(exported)).toMatchObject({ ok: true, written: false, format: 'csv' })
      const badAppend = await client.callTool({
        name: 'terminal_append',
        arguments: { path: 'a.elecanvs.json', strip: 'X1', count: 0 },
      })
      expect(badAppend.isError).toBe(true)
      const outside = await client.callTool({
        name: 'elecanvs_summary',
        arguments: { path: '../x' },
      })
      expect(outside.isError).toBe(true)
      expect(payload(outside)).toMatchObject({ code: 'PATH_OUTSIDE_ROOT' })
    } finally {
      await client.close()
      await server.close()
    }
  })

  it('real HTTP server completes initialize/listTools/callTool and health/auth/405', async () => {
    const root = await fixture()
    const running = await startHttpServer({ root, host: '127.0.0.1', port: 0, token: 'secret' })
    const base = `http://127.0.0.1:${running.port}`
    const client = new Client({ name: 'http-test', version: '1.0.0' })
    const transport = new StreamableHTTPClientTransport(new URL(running.url), {
      requestInit: { headers: { authorization: 'Bearer secret' } },
    })
    try {
      const health = await fetch(`${base}/healthz`)
      expect(health.status).toBe(200)
      expect(await health.json()).toMatchObject({
        ok: true,
        name: 'elecanvs-mcp',
        version: '0.8.0',
        readOnly: false,
      })
      expect((await fetch(`${base}/mcp`)).status).toBe(405)
      expect((await fetch(`${base}/missing`)).status).toBe(404)
      expect(
        (
          await fetch(running.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          })
        ).status,
      ).toBe(401)
      await client.connect(transport)
      expect((await client.listTools()).tools).toHaveLength(22)
      const result = await client.callTool({
        name: 'elecanvs_summary',
        arguments: { path: 'a.elecanvs.json' },
      })
      expect(payload(result)).toMatchObject({ deviceCount: 8 })
    } finally {
      await client.close()
      await closeHttpServer(running.server)
    }
  })
})
