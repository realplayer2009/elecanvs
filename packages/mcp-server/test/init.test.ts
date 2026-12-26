import { describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { initClients, normalizeRoot, renderInitConfig } from '../src/init.js'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cli = path.join(packageRoot, 'dist', 'cli.js')

function run(
  args: string[],
  cwd: string,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += String(chunk)))
    child.stderr.on('data', (chunk) => (stderr += String(chunk)))
    child.once('error', reject)
    child.once('close', (code) => resolve({ code, stdout, stderr }))
  })
}

describe('init client configuration', () => {
  async function fixture<T>(check: (root: string) => Promise<T>): Promise<T> {
    const root = await mkdtemp(path.join(tmpdir(), 'elecanvs-mcp-init-'))
    try {
      return await check(root)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  it('renders the documented stdio shape for all five clients', async () => {
    await fixture(async (rootDir) => {
      const expected = {
        'claude-code': '"mcpServers"',
        'codex-cli': '[mcp_servers.elecanvs]',
        cursor: '"mcpServers"',
        'deepseek-harness': "name: '@deepseek-ai/dsh-mcp-client'",
        'gemini-cli': '"mcpServers"',
      }
      for (const client of initClients) {
        const output = renderInitConfig(client, { client, root: rootDir, http: false })
        expect(output).toContain(expected[client])
        expect(output).toContain('dist/cli.js')
        expect(output).toContain('stdio')
        expect(output).toContain(rootDir)
        expect(output).toContain('--root')
      }
    })
  })

  it('renders HTTP transport and keeps bearer tokens out of stdio output', async () => {
    await fixture(async (rootDir) => {
      const output = renderInitConfig('claude-code', {
        client: 'claude-code',
        root: rootDir,
        http: true,
        token: 'test-token',
      })
      expect(output).toContain('"type": "http"')
      expect(output).toContain('http://127.0.0.1:7331/mcp')
      expect(output).toContain('test-token')
      expect(
        renderInitConfig('codex-cli', { client: 'codex-cli', root: rootDir, http: false }),
      ).not.toContain('test-token')
      expect(
        renderInitConfig('gemini-cli', { client: 'gemini-cli', root: rootDir, http: true }),
      ).toContain('"httpUrl"')
      expect(
        renderInitConfig('codex-cli', {
          client: 'codex-cli',
          root: rootDir,
          http: true,
          token: 'test-token',
        }),
      ).toContain('http_headers = { "Authorization" = "Bearer test-token" }')
      expect(
        renderInitConfig('deepseek-harness', {
          client: 'deepseek-harness',
          root: rootDir,
          http: true,
          token: 'test-token',
        }),
      ).toContain('ELECANVS_MCP_TOKEN: "test-token"')
    })
  })

  it('normalizes an existing root and rejects missing or non-directory roots', async () => {
    await fixture(async (rootDir) => {
      expect(normalizeRoot(path.join(rootDir, '.'))).toBe(realpathSync(rootDir))
      expect(() => normalizeRoot(path.join(rootDir, 'missing'))).toThrow('目录不存在')
      await writeFile(path.join(rootDir, 'config.json'), '{}')
      expect(() => normalizeRoot(path.join(rootDir, '.', 'config.json'))).toThrow('不是目录')
    })
  })

  it.skipIf(!existsSync(cli))('prints all configs by default without writing files', async () => {
    await fixture(async (rootDir) => {
      const before = await readdir(rootDir)
      const result = await run(['init', '--print'], rootDir)
      expect(result.code, result.stderr).toBe(0)
      const parsed = JSON.parse(result.stdout)
      expect(Object.keys(parsed)).toEqual([...initClients])
      expect(parsed['claude-code']).toContain(rootDir)
      expect(await readdir(rootDir)).toEqual(before)
    })
  })

  it.skipIf(!existsSync(cli))(
    'writes only with --out, refuses overwrite, and supports --force and --out -',
    async () => {
      await fixture(async (rootDir) => {
        const output = path.join(rootDir, 'client.json')
        const first = await run(['init', '--client', 'claude-code', '--out', output], rootDir)
        expect(first.code, first.stderr).toBe(0)
        expect(JSON.parse(await readFile(output, 'utf8')).mcpServers.elecanvs.command).toBe('node')
        const conflict = await run(['init', '--client', 'cursor', '--out', output], rootDir)
        expect(conflict.code).toBe(2)
        expect(conflict.stderr).toContain('--force')
        const forced = await run(
          ['init', '--client', 'cursor', '--out', output, '--force'],
          rootDir,
        )
        expect(forced.code, forced.stderr).toBe(0)
        const stdout = await run(['cli', 'init', '--client', 'cursor', '--out', '-'], rootDir)
        expect(stdout.code, stdout.stderr).toBe(0)
        expect(JSON.parse(stdout.stdout).mcpServers.elecanvs.command).toBe('node')
      })
    },
  )

  it.skipIf(!existsSync(cli))(
    'returns a nonzero exit code for invalid clients and roots',
    async () => {
      await fixture(async (rootDir) => {
        const invalidClient = await run(['init', '--client', 'unknown'], rootDir)
        expect(invalidClient.code).toBe(2)
        expect(invalidClient.stderr).toContain('未知客户端')
        const invalidRoot = await run(['init', '--root', 'missing'], rootDir)
        expect(invalidRoot.code).not.toBe(0)
        expect(invalidRoot.stderr).toContain('目录不存在')
      })
    },
  )
})
