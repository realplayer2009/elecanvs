import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createElecanvsMcpServer } from './server.js'
import { createEvidenceSet } from '@elecanvs/dsh-utils'
import type { GuardOptions } from './guard.js'
import { AuditLogger } from './approval.js'
import { TokenBucketRateLimiter } from './rate-limit.js'
import { VERSION, type ServerOptions } from './types.js'
import { loadTokenSet, tokenMatches, type TokenSet } from './token.js'

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024

export interface HttpServerOptions extends ServerOptions, GuardOptions {
  host?: string
  port?: number
  token?: string
  tokenFile?: string
  maxBodyBytes?: number
  rateLimitRequests?: number
  rateLimitWindowMs?: number
}

function positiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} 必须是正整数`)
  return value
}

function json(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

async function readBody(request: IncomingMessage, maxBodyBytes: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    const onData = (chunk: Buffer) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > maxBodyBytes) {
        cleanup()
        request.pause()
        const error = new Error('PAYLOAD_TOO_LARGE') as NodeJS.ErrnoException
        error.code = 'PAYLOAD_TOO_LARGE'
        reject(error)
        return
      }
      chunks.push(buffer)
    }
    const onEnd = () => {
      cleanup()
      try {
        resolve(size === 0 ? {} : JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    }
    const onError = (error: Error) => {
      cleanup()
      reject(error)
    }
    const cleanup = () => {
      request.off('data', onData)
      request.off('end', onEnd)
      request.off('error', onError)
    }
    request.on('data', onData)
    request.once('end', onEnd)
    request.once('error', onError)
  })
}

/** Start a local Streamable HTTP MCP endpoint. Returns the Node server and actual bound port. */
export async function startHttpServer(options: HttpServerOptions = {}) {
  const host = options.host ?? process.env.ELECANVS_MCP_HOST ?? '127.0.0.1'
  const port = options.port ?? Number(process.env.ELECANVS_MCP_PORT ?? 7331)
  const token = options.token ?? process.env.ELECANVS_MCP_TOKEN
  const tokenFile = options.tokenFile ?? process.env.ELECANVS_MCP_TOKEN_FILE
  if (token && tokenFile) throw new Error('--token 与 --token-file 不能同时使用')
  const readOnly = options.readOnly ?? process.env.ELECANVS_MCP_READ_ONLY === '1'
  const maxBodyBytes = positiveInteger(
    options.maxBodyBytes ??
      Number(process.env.ELECANVS_MCP_MAX_BODY_BYTES ?? DEFAULT_MAX_BODY_BYTES),
    'ELECANVS_MCP_MAX_BODY_BYTES',
  )
  const rateLimitRequests = positiveInteger(
    options.rateLimitRequests ?? Number(process.env.ELECANVS_MCP_RATE_LIMIT_REQUESTS ?? 120),
    'ELECANVS_MCP_RATE_LIMIT_REQUESTS',
  )
  const rateLimitWindowMs = positiveInteger(
    options.rateLimitWindowMs ?? Number(process.env.ELECANVS_MCP_RATE_LIMIT_WINDOW_MS ?? 60_000),
    'ELECANVS_MCP_RATE_LIMIT_WINDOW_MS',
  )
  const limiter = new TokenBucketRateLimiter(rateLimitRequests, rateLimitWindowMs)
  const audit = new AuditLogger(options.auditLog)
  // Stateless HTTP creates one MCP server per request, so evidence must live for the whole listener.
  const evidence = createEvidenceSet()
  const auditHttpError = async (code: string) => {
    await audit
      .append({
        ts: new Date().toISOString(),
        tool: 'http',
        path: '/mcp',
        hashBefore: null,
        hashAfter: null,
        write: false,
        risk: 'read',
        decision: 'failed',
        approvedBy: null,
        outcome: 'error',
        code,
      })
      .catch(() => undefined)
  }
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
    const client = request.socket.remoteAddress ?? 'unknown'
    const rate = limiter.consume(client)
    if (!rate.allowed) {
      response.setHeader('retry-after', String(rate.retryAfterSeconds))
      await auditHttpError('RATE_LIMITED')
      json(response, 429, {
        code: 'RATE_LIMITED',
        message: 'Too many requests',
        retryAfterSeconds: rate.retryAfterSeconds,
      })
      return
    }
    if (token || tokenFile) {
      let tokenSet: TokenSet
      try {
        tokenSet = tokenFile ? await loadTokenSet(tokenFile) : { tokens: [token as string] }
      } catch {
        await auditHttpError('TOKEN_FILE_UNAVAILABLE')
        json(response, 503, { code: 'TOKEN_FILE_UNAVAILABLE', message: 'Token file unavailable' })
        return
      }
      if (!tokenMatches(request.headers.authorization, tokenSet.tokens)) {
        response.setHeader('www-authenticate', 'Bearer')
        await auditHttpError('UNAUTHORIZED')
        json(response, 401, { code: 'UNAUTHORIZED', message: 'Unauthorized' })
        return
      }
    }
    try {
      const declaredLength = Number(request.headers['content-length'] ?? 0)
      if (declaredLength > maxBodyBytes) {
        request.pause()
        const error = new Error('PAYLOAD_TOO_LARGE') as NodeJS.ErrnoException
        error.code = 'PAYLOAD_TOO_LARGE'
        throw error
      }
      const body = await readBody(request, maxBodyBytes)
      const mcp = createElecanvsMcpServer({ ...options, readOnly, evidence })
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
        response.setHeader('connection', 'close')
        await auditHttpError('PAYLOAD_TOO_LARGE')
        json(response, 413, {
          code: 'PAYLOAD_TOO_LARGE',
          message: `JSON body exceeds ${maxBodyBytes} bytes`,
        })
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
  return {
    server: httpServer,
    host,
    port: actualPort,
    url: `http://${host}:${actualPort}/mcp`,
    maxBodyBytes,
    rateLimitRequests,
    rateLimitWindowMs,
  }
}

export function closeHttpServer(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
}
