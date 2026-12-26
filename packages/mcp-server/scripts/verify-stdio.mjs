import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { DOMAIN_TEMPLATES } from '@elecanvs/ir'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-stdio-'))
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(packageRoot, 'dist/cli.js'), 'stdio', '--root', root],
  stderr: 'pipe',
})
const client = new Client({ name: 'stdio-test', version: '1.0.0' })
try {
  await client.connect(transport)
  assert.equal((await client.listTools()).tools.length, 22)
  assert.equal((await client.listResources()).resources.length, DOMAIN_TEMPLATES.length + 8)
  const tools = await client.readResource({ uri: 'elecanvs://tools' })
  assert.equal(JSON.parse(tools.contents[0].text).total, 22)
  const example = await client.readResource({ uri: 'elecanvs://examples/10kv' })
  assert.ok(JSON.parse(example.contents[0].text).devices.length > 0)
  assert.equal((await client.listPrompts()).prompts.length, 3)
  const prompt = await client.getPrompt({
    name: 'create-feeder-diagram',
    arguments: { path: 'a.elecanvs.json', title: '101 馈线' },
  })
  assert.equal(prompt.messages.length, 1)
  assert.match(JSON.stringify(prompt), /101 馈线/)
  const created = await client.callTool({
    name: 'elecanvs_create',
    arguments: { outPath: 'a.elecanvs.json' },
  })
  assert.equal(created.isError, undefined)
  const summary = await client.callTool({
    name: 'elecanvs_summary',
    arguments: { path: 'a.elecanvs.json' },
  })
  assert.equal(JSON.parse(summary.content[0].text).deviceCount, 0)
  console.log(
    'stdio: initialize → tools/list (22) → resources/list/read → prompts/list/get → create → summary OK',
  )
} finally {
  await client.close()
  await rm(root, { recursive: true, force: true })
}
