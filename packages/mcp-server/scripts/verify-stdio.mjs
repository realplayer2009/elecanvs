import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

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
  assert.equal((await client.listTools()).tools.length, 16)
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
  console.log('stdio: initialize → tools/list (16) → create → summary OK')
} finally {
  await client.close()
  await rm(root, { recursive: true, force: true })
}
