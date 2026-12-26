import { realpathSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const initClients = [
  'claude-code',
  'codex-cli',
  'cursor',
  'deepseek-harness',
  'gemini-cli',
] as const

export type InitClient = (typeof initClients)[number]

export type InitOptions = {
  client: InitClient | 'all'
  root: string
  http: boolean
  token?: string
}

export function normalizeRoot(input: string): string {
  const absolute = path.resolve(input)
  let stat
  try {
    stat = statSync(absolute)
  } catch {
    throw new Error(`--root 目录不存在: ${absolute}`)
  }
  if (!stat.isDirectory()) throw new Error(`--root 不是目录: ${absolute}`)
  return realpathSync(absolute)
}

export function renderInitConfig(client: InitClient, options: InitOptions): string {
  if (!initClients.includes(client)) throw new Error(`未知客户端: ${client}`)
  const entry = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
  const args = [entry, options.http ? 'http' : 'stdio', '--root', options.root]
  const env: Record<string, string> = {}
  if (options.http) {
    args.push('--host', '127.0.0.1', '--port', '7331')
    if (options.token) env.ELECANVS_MCP_TOKEN = options.token
  }
  const command = { command: 'node', args }
  const url = 'http://127.0.0.1:7331/mcp'
  const authorization = options.token
    ? `Bearer ${options.token}`
    : client === 'gemini-cli'
      ? 'Bearer $ELECANVS_MCP_TOKEN'
      : 'Bearer ${ELECANVS_MCP_TOKEN}'
  const envSection = Object.entries(env)
    .map(([key, value]) => `${key} = ${JSON.stringify(value)}\n`)
    .join('')
  const yamlEnvSection = Object.entries(env)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}\n`)
    .join('')
  const yamlValue = (value: unknown): string => JSON.stringify(value)

  switch (client) {
    case 'claude-code':
      return `${JSON.stringify(
        {
          mcpServers: {
            elecanvs: options.http
              ? { type: 'http', url, headers: { Authorization: authorization }, ...env }
              : command,
          },
        },
        null,
        2,
      )}\n`
    case 'cursor':
      return `${JSON.stringify(
        {
          mcpServers: {
            elecanvs: options.http
              ? { type: 'streamable-http', url, headers: { Authorization: authorization }, ...env }
              : command,
          },
        },
        null,
        2,
      )}\n`
    case 'gemini-cli':
      return `${JSON.stringify(
        {
          mcpServers: {
            elecanvs: options.http
              ? {
                  httpUrl: url,
                  headers: { Authorization: authorization },
                  ...(options.token ? { token: options.token } : {}),
                }
              : command,
          },
        },
        null,
        2,
      )}\n`
    case 'codex-cli':
      return options.http
        ? `# Merge into ~/.codex/config.toml; set ELECANVS_MCP_TOKEN when no token is embedded.\n[mcp_servers.elecanvs]\nurl = ${yamlValue(url)}\n${
            options.token
              ? `http_headers = { "Authorization" = ${yamlValue(`Bearer ${options.token}`)} }\n`
              : `bearer_token_env_var = "ELECANVS_MCP_TOKEN"\n`
          }` + `startup_timeout_sec = 20\ntool_timeout_sec = 60\n`
        : `# Merge into ~/.codex/config.toml.\n[mcp_servers.elecanvs]\ncommand = "node"\nargs = ${JSON.stringify(args)}\ncwd = ${yamlValue(options.root)}\n${envSection}`
    case 'deepseek-harness':
      return `# Merge this fragment into the selected DeepSeek Harness profile's cordis.yml.\n- name: '@deepseek-ai/dsh-mcp-client'\n  config:\n    mcpServers:\n      elecanvs:\n        serverName: "elecanvs"\n        transport: ${yamlValue(options.http ? 'streamable-http' : 'stdio')}\n${
        options.http
          ? `        url: ${yamlValue(url)}\n        headers:\n          Authorization: ${yamlValue(authorization)}\n`
          : `        command: "node"\n        args: ${JSON.stringify(args)}\n        cwd: ${yamlValue(options.root)}\n`
      }${
        envSection
          ? `        env:\n${yamlEnvSection
              .trimEnd()
              .split('\n')
              .map((line) => `          ${line}\n`)
              .join('')}`
          : ''
      }        failOnStartupError: false\n`
  }
}

export function renderInitConfigs(options: InitOptions): string {
  if (options.client !== 'all') return renderInitConfig(options.client, options)
  const configs = Object.fromEntries(
    initClients.map((client) => [client, renderInitConfig(client, options).trimEnd()]),
  )
  return `${JSON.stringify(configs, null, 2)}\n`
}

export async function writeInitConfig(
  output: string,
  content: string,
  force: boolean,
): Promise<void> {
  await writeFile(path.resolve(output), content, { encoding: 'utf8', flag: force ? 'w' : 'wx' })
}
