import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createElecanvsMcpServer } from './server.js'
import { VERSION, type ServerOptions } from './types.js'

const MAX_BODY_BYTES = 5 * 1024 * 1024

export interface HttpServerOptions extends ServerOptions {
  host?: string
  port?: number
  token?: string
}

function json(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) {
      const error = new Error('PAYLOAD_TOO_LARGE') as NodeJS.ErrnoException
      error.code = 'PAYLOAD_TOO_LARGE'
      throw error
    }
    chunks.push(buffer)
  }
  if (size === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/** Start a local Streamable HTTP MCP endpoint. Returns the Node server and actual bound port. */
export async function startHttpServer(options: HttpServerOptions = {}) {
  const host = options.host ?? process.env.ELECANVS_MCP_HOST ?? '127.0.0.1'
  const port = options.port ?? Number(process.env.ELECANVS_MCP_PORT ?? 7331)
  const token = options.token ?? process.env.ELECANVS_MCP_TOKEN
  const readOnly = options.readOnly === true
  const httpServer = createServer(async (request, response) => {
    response.setHeader('access-control-allow-origin', '*')
    response.setHeader(
      'access-control-allow-headers',
      'content-type, authorization, mcp-session-id, mcp-protocol-version',
    )
    response.setHeader('access-control-allow-methods', 'GET, POST, DELETE, OPTIONS')
    if (request.method === 'OPTIONS') {
      response.writeHead(204)
      response.end()
      return
    }
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
    if (request.method === 'GET' && pathname === '/healthz') {
      json(response, 200, {
        ok: true,
        name: 'elecanvs-mcp',
        version: VERSION,
        transport: 'http',
        readOnly,
      })
      return
    }
    if (pathname !== '/mcp') {
      json(response, 404, { code: 'NOT_FOUND', message: 'Not found' })
      return
    }
    if (request.method !== 'POST') {
      response.setHeader('allow', 'POST')
      json(response, 405, { code: 'METHOD_NOT_ALLOWED', message: 'Use POST /mcp' })
      return
    }
    if (token && request.headers.authorization !== `Bearer ${token}`) {
      response.setHeader('www-authenticate', 'Bearer')
      json(response, 401, { code: 'UNAUTHORIZED', message: 'Unauthorized' })
      return
    }
    try {
      const body = await readBody(request)
      const mcp = createElecanvsMcpServer({ root: options.root, readOnly })
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      })
      response.on('close', () => {
        void transport.close().catch(() => undefined)
      })
      await mcp.connect(transport)
      await transport.handleRequest(request, response, body)
    } catch (error) {
      if ((error as { code?: string }).code === 'PAYLOAD_TOO_LARGE') {
        json(response, 413, { code: 'PAYLOAD_TOO_LARGE', message: 'JSON body exceeds 5 MiB' })
      } else if (error instanceof SyntaxError) {
        json(response, 400, { code: 'INVALID_JSON', message: 'Invalid JSON body' })
      } else if (!response.headersSent) {
        json(response, 500, {
          code: 'HTTP_ERROR',
          message: error instanceof Error ? error.message : String(error),
        })
      } else {
        response.end()
      }
    }
  })
  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(port, host, () => resolve())
  })
  const address = httpServer.address()
  const actualPort = address && typeof address === 'object' ? address.port : port
  return { server: httpServer, host, port: actualPort, url: `http://${host}:${actualPort}/mcp` }
}

export function closeHttpServer(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
}
