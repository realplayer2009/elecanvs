import { spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Locate the built editor: an explicit --dist override, ELECANVS_DIST, the repo build
 * (`packages/editor/dist`), or a packaged desktop bundle (`dist` next to server.mjs).
 */
export function resolveDistDir({
  env = process.env,
  root = projectRoot,
  override,
  serverDir = dirname(fileURLToPath(import.meta.url)),
} = {}) {
  const candidates = [
    override,
    env.ELECANVS_DIST,
    resolve(root, 'packages/editor/dist'),
    resolve(root, 'dist'),
    // Packaged desktop bundle: server.mjs and dist/ sit side by side in `app/`.
    resolve(serverDir, 'dist'),
    resolve(serverDir, 'packages/editor/dist'),
  ]
  for (const candidate of candidates) {
    if (!candidate) continue
    const dir = resolve(candidate)
    if (existsSync(resolve(dir, 'index.html'))) return dir
  }
  return resolve(root, 'packages/editor/dist')
}

const distDir = resolveDistDir()

export const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
}

/** Build the platform-appropriate command/args to open a URL in the default browser. */
export function getOpenCommand(targetUrl, platform = process.platform) {
  if (platform === 'darwin') return { command: 'open', args: [targetUrl] }
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '', targetUrl] }
  return { command: 'xdg-open', args: [targetUrl] }
}

export async function resolveRequestFile(pathname, baseDir = distDir) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return { status: 400, file: null }
  }

  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  const candidate = resolve(baseDir, relative)
  if (candidate !== baseDir && !candidate.startsWith(`${baseDir}${sep}`)) {
    return { status: 403, file: null }
  }

  try {
    const info = await stat(candidate)
    if (info.isDirectory()) return { status: 200, file: resolve(candidate, 'index.html') }
    return { status: 200, file: candidate }
  } catch {
    if (!extname(decoded)) return { status: 200, file: resolve(baseDir, 'index.html') }
    return { status: 404, file: null }
  }
}

function readOption(name, fallback) {
  const index = process.argv.indexOf(name)
  if (index === -1) return fallback
  const value = process.argv[index + 1]
  return value && !value.startsWith('--') ? value : fallback
}

function startCliServer() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(
      `Usage: node scripts/standalone-server.mjs [--port 5190] [--host 127.0.0.1] [--dist DIR] [--no-open]`,
    )
    return
  }

  const port = Number(readOption('--port', process.env.ELECANVS_PORT ?? '5190'))
  const host = readOption('--host', process.env.ELECANVS_HOST ?? '127.0.0.1')
  const distOverride = readOption('--dist', undefined)
  const serveDistDir = distOverride ? resolve(distOverride) : distDir
  const shouldOpen = !process.argv.includes('--no-open')

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`[elecanvs] Invalid port: ${port}`)
    process.exit(1)
  }

  const url = `http://${host}:${port}`

  function openBrowser() {
    const { command, args } = getOpenCommand(url)
    const child = spawn(command, args, { stdio: 'ignore', windowsHide: true })
    child.on('error', (error) => {
      console.error(`[elecanvs] Could not open browser: ${error.message}`)
      console.error(`[elecanvs] Open manually: ${url}`)
    })
  }

  const server = createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' })
      response.end('Method not allowed')
      return
    }

    const pathname = new URL(request.url ?? '/', url).pathname
    const resolved = await resolveRequestFile(pathname, serveDistDir)
    if (!resolved.file) {
      response.writeHead(resolved.status, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end(
        resolved.status === 403 ? 'Forbidden' : resolved.status === 400 ? 'Bad request' : 'Not found',
      )
      return
    }

    try {
      const body = await readFile(resolved.file)
      response.writeHead(200, {
        'Content-Type': MIME_TYPES[extname(resolved.file).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      })
      response.end(request.method === 'HEAD' ? undefined : body)
    } catch (error) {
      console.error(`[elecanvs] ${error.message}`)
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Internal server error')
    }
  })

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.log(`[elecanvs] ${url} is already running; opening the existing editor.`)
      if (shouldOpen) openBrowser()
      process.exit(0)
    }
    console.error(`[elecanvs] ${error.message}`)
    process.exit(1)
  })

  server.listen(port, host, () => {
    console.log(`[elecanvs] Standalone editor: ${url}`)
    console.log('[elecanvs] Press Ctrl+C or quit Elecanvs to stop.')
    if (shouldOpen) setTimeout(openBrowser, 350)
  })

  function shutdown() {
    console.log('\n[elecanvs] Stopping...')
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 1500).unref()
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

// Compare real paths: Node resolves symlinks for import.meta.url (e.g. /tmp -> /private/tmp
// on macOS), while process.argv[1] keeps the path the launcher passed in.
function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMainModule()) {
  startCliServer()
}
