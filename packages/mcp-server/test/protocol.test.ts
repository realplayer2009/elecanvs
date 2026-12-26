import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { DOMAIN_TEMPLATES } from '@elecanvs/ir'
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
  const content = result.contents?.[0] ?? result.content?.[0]
  return JSON.parse(content.text)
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
      expect(
        listed.tools.find((tool) => tool.name === 'elecanvs_create')?.annotations?.destructiveHint,
      ).toBe(false)
      expect(
        listed.tools.find((tool) => tool.name === 'terminal_append')?.annotations?.destructiveHint,
      ).toBe(false)
      expect(
        listed.tools.find((tool) => tool.name === 'elecanvs_apply_patch')?.annotations
          ?.destructiveHint,
      ).toBe(true)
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

  it('resources and prompts expose repository-backed context with standard errors', async () => {
    const server = createElecanvsMcpServer()
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'resource-test', version: '1.0.0' })
    await server.connect(serverTransport)
    await client.connect(clientTransport)
    try {
      const resources = await client.listResources()
      expect(resources.resources).toHaveLength(DOMAIN_TEMPLATES.length + 8)
      expect(resources.resources.map((resource) => resource.uri)).toEqual(
        expect.arrayContaining([
          'elecanvs://templates',
          'elecanvs://templates/10kv-feeder',
          'elecanvs://examples/10kv',
          'elecanvs://erc/rules',
          'elecanvs://erc/rule-packs',
          'elecanvs://tools',
        ]),
      )
      for (const resource of resources.resources) {
        expect(resource.name).not.toBe('')
        expect(resource.description).not.toBe('')
        expect(resource.mimeType).toBe('application/json')
      }

      const tools = await client.readResource({ uri: 'elecanvs://tools' })
      expect(tools.contents[0]?.mimeType).toBe('application/json')
      expect(payload(tools)).toMatchObject({
        total: 22,
        counts: { read: 8, change: 4, terminal: 10 },
      })
      expect(payload(tools).tools).toHaveLength(22)
      const templateIndex = await client.readResource({ uri: 'elecanvs://templates' })
      expect(payload(templateIndex).templates).toHaveLength(DOMAIN_TEMPLATES.length + 4)
      for (const template of DOMAIN_TEMPLATES) {
        const detail = await client.readResource({
          uri: `elecanvs://templates/${template.key}`,
        })
        expect(payload(detail).devices).toBeInstanceOf(Array)
      }
      const example = await client.readResource({ uri: 'elecanvs://examples/10kv' })
      expect(payload(example).domain).toBe('power-secondary')
      const rules = await client.readResource({ uri: 'elecanvs://erc/rules' })
      expect(payload(rules).rules.length).toBeGreaterThan(0)
      const packs = await client.readResource({ uri: 'elecanvs://erc/rule-packs' })
      expect(Object.values(payload(packs).packs).map((pack: any) => pack.id)).toEqual([
        '10kv',
        'robot',
        'general-cabinet',
      ])

      const prompts = await client.listPrompts()
      expect(prompts.prompts.map((prompt) => prompt.name)).toEqual([
        'create-feeder-diagram',
        'erc-review-and-fix',
        'terminal-wiring',
      ])
      expect(prompts.prompts.every((prompt) => prompt.arguments?.length === 3)).toBe(true)
      const prompt = await client.getPrompt({
        name: 'create-feeder-diagram',
        arguments: { path: 'new.elecanvs.json', title: '101 馈线', notes: 'CT 变比 600/5' },
      })
      expect(prompt.messages).toHaveLength(1)
      expect(prompt.messages[0]?.role).toBe('user')
      expect(prompt.messages[0]?.content).toMatchObject({
        type: 'text',
        text: expect.stringContaining('new.elecanvs.json'),
      })
      expect(JSON.stringify(prompt)).toContain('CT 变比 600/5')
      expect(JSON.stringify(prompt)).toContain('elecanvs://templates/10kv-feeder')
      const erc = await client.getPrompt({
        name: 'erc-review-and-fix',
        arguments: { path: 'a.elecanvs.json', rulePack: '10kv' },
      })
      expect(JSON.stringify(erc)).toContain('elecanvs_apply_patch(write=false)')
      const terminal = await client.getPrompt({
        name: 'terminal-wiring',
        arguments: { path: 'a.elecanvs.json', strip: 'X1' },
      })
      expect(JSON.stringify(terminal)).toContain('terminal_inspect')

      await expect(client.readResource({ uri: 'elecanvs://missing' })).rejects.toThrow(
        /Resource elecanvs:\/\/missing not found/,
      )
      await expect(client.getPrompt({ name: 'missing' })).rejects.toThrow(
        /Prompt missing not found/,
      )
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
      expect((await client.listResources()).resources).toHaveLength(DOMAIN_TEMPLATES.length + 8)
      expect((await client.readResource({ uri: 'elecanvs://tools' })).contents).toHaveLength(1)
      expect(
        (await client.readResource({ uri: 'elecanvs://examples/10kv' })).contents,
      ).toHaveLength(1)
      expect((await client.listPrompts()).prompts).toHaveLength(3)
      expect(
        (
          await client.getPrompt({
            name: 'create-feeder-diagram',
            arguments: { path: 'new.elecanvs.json' },
          })
        ).messages,
      ).toHaveLength(1)
      await expect(client.readResource({ uri: 'elecanvs://missing' })).rejects.toThrow(
        /Resource elecanvs:\/\/missing not found/,
      )
      await expect(client.getPrompt({ name: 'missing' })).rejects.toThrow(
        /Prompt missing not found/,
      )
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
