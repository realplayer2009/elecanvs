import { spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { createServer } from 'node:http'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, extname, join, resolve, sep } from 'node:path'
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

// ---------------------------------------------------------------------------
// Drawing library: `<Documents>/Elecanvs/<drawing folder>/` (desktop edition)
// ---------------------------------------------------------------------------

export const DESKTOP_LIBRARY_MARKER = '<script>window.__ELECANVS_DESKTOP_LIBRARY__ = true</script>'

/** Flags the editor page as served by the desktop server (used to probe the library API). */
export function injectDesktopMarker(html) {
  if (html.includes(DESKTOP_LIBRARY_MARKER)) return html
  return html.includes('<head>') ? html.replace('<head>', `<head>${DESKTOP_LIBRARY_MARKER}`) : html
}

export const LIBRARY_PROJECT_FILE = 'project.elecanvs'
export const LIBRARY_DOCUMENT_FILE = 'document.json'
export const LIBRARY_SYMBOLS_FILE = 'symbols/custom-symbols.json'

/** A library failure with a machine-readable code mapped to an HTTP status by the API. */
export class LibraryError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'LibraryError'
    this.code = code
  }
}

/**
 * Default drawing library: `~/Documents/Elecanvs` (macOS / Linux) or
 * `%USERPROFILE%\\Documents\\Elecanvs` (Windows). `ELECANVS_PROJECTS_DIR` overrides it.
 */
export function resolveProjectsRoot({
  env = process.env,
  platform = process.platform,
  home = homedir(),
} = {}) {
  if (env.ELECANVS_PROJECTS_DIR) return resolve(env.ELECANVS_PROJECTS_DIR)
  const documents =
    platform === 'win32' ? join(env.USERPROFILE || home, 'Documents') : join(home, 'Documents')
  return join(documents, 'Elecanvs')
}

/** Turn a drawing title into a folder name that is valid on Windows and macOS. */
export function safeProjectFolderName(raw) {
  const cleaned = String(raw ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 60)
    .trim()
  return cleaned || 'elecanvs-project'
}

/** True for a plain single-segment folder name (no separators, no dot-only names). */
export function isSafeProjectFolder(folder) {
  return (
    typeof folder === 'string' &&
    folder.length > 0 &&
    folder.length <= 120 &&
    folder !== '.' &&
    folder !== '..' &&
    !folder.startsWith('.') &&
    folder.trim() === folder &&
    !/[\\/:*?"<>|\u0000-\u001f]/.test(folder)
  )
}

function isSafeLibraryFilePath(filePath) {
  return (
    typeof filePath === 'string' &&
    filePath.length > 0 &&
    filePath !== '.elecanvs-tx.json' &&
    !filePath.startsWith('/') &&
    !filePath.includes('\\') &&
    filePath.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
  )
}

async function readLibrarySource(dir, folder) {
  try {
    const text = await readFile(join(dir, LIBRARY_PROJECT_FILE), 'utf8')
    return { fileName: `${folder}/${LIBRARY_PROJECT_FILE}`, kind: 'project', text }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  let text
  try {
    text = await readFile(join(dir, LIBRARY_DOCUMENT_FILE), 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  let customSymbolsText
  try {
    customSymbolsText = await readFile(join(dir, 'symbols', 'custom-symbols.json'), 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  return {
    fileName: `${folder}/${LIBRARY_DOCUMENT_FILE}`,
    kind: 'document',
    text,
    ...(customSymbolsText !== undefined ? { customSymbolsText } : {}),
  }
}

async function summarizeLibraryProject(folder, source, dir) {
  let parsed
  try {
    parsed = JSON.parse(source.text)
  } catch {
    return null
  }
  const doc = source.kind === 'project' ? parsed?.document : parsed
  if (!doc || typeof doc !== 'object') return null
  const manifest = source.kind === 'project' ? parsed?.manifest : undefined
  let updatedAt = 0
  for (const file of [LIBRARY_PROJECT_FILE, LIBRARY_DOCUMENT_FILE]) {
    try {
      updatedAt = Math.max(updatedAt, (await stat(join(dir, file))).mtimeMs)
    } catch {
      // Missing optional file; the other one still carries the timestamp.
    }
  }
  return {
    folder,
    title: typeof doc.title === 'string' && doc.title.trim() ? doc.title : folder,
    ...(typeof doc.id === 'string' ? { documentId: doc.id } : {}),
    ...(manifest && typeof manifest.id === 'string' ? { projectId: manifest.id } : {}),
    deviceCount: Array.isArray(doc.devices) ? doc.devices.length : 0,
    wireCount: Array.isArray(doc.wires) ? doc.wires.length : 0,
    updatedAt: new Date(updatedAt || Date.now()).toISOString(),
  }
}

/** List the drawing folders under `root`, newest first. Missing root means an empty library. */
export async function listLibraryProjects(root) {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const projects = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const dir = join(root, entry.name)
    try {
      const source = await readLibrarySource(dir, entry.name)
      if (!source) continue
      const summary = await summarizeLibraryProject(entry.name, source, dir)
      if (summary) projects.push(summary)
    } catch {
      // One unreadable drawing must not hide the rest of the library.
    }
  }
  projects.sort(
    (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.folder.localeCompare(b.folder),
  )
  return projects
}

export async function openLibraryProject(root, folder) {
  if (!isSafeProjectFolder(folder)) {
    throw new LibraryError('INVALID_FOLDER', '图纸文件夹名无效')
  }
  const dir = join(resolve(root), folder)
  const source = await readLibrarySource(dir, folder)
  if (!source) throw new LibraryError('NOT_FOUND', `文档图纸库里找不到「${folder}」`)
  return { folder, source }
}

function guessProjectName(files) {
  const projectFile = files.find((file) => file.path === LIBRARY_PROJECT_FILE)
  if (projectFile) {
    try {
      const parsed = JSON.parse(projectFile.content)
      return parsed?.manifest?.name || parsed?.document?.title || parsed?.document?.id
    } catch {
      // Fall through to document.json.
    }
  }
  const documentFile = files.find((file) => file.path === LIBRARY_DOCUMENT_FILE)
  if (documentFile) {
    try {
      const parsed = JSON.parse(documentFile.content)
      return parsed?.title || parsed?.id
    } catch {
      // Fall through to the default folder name.
    }
  }
  return undefined
}

function uniqueFolderName(root, base) {
  for (let index = 1; index < 1000; index += 1) {
    const candidate = index === 1 ? base : `${base}-${index}`
    if (!existsSync(join(root, candidate))) return candidate
  }
  return `${base}-${Date.now()}`
}

function readIdentity(source) {
  try {
    const parsed = JSON.parse(source.text)
    return {
      documentId: source.kind === 'project' ? parsed?.document?.id : parsed?.id,
      projectId: source.kind === 'project' ? parsed?.manifest?.id : undefined,
    }
  } catch {
    return { documentId: undefined, projectId: undefined }
  }
}

/**
 * Save a drawing into the library. With `folder` the matching project is overwritten in place;
 * without it a new folder named after the drawing is created (existing names get a `-2` suffix).
 */
export async function saveLibraryProject(root, payload) {
  const { folder: requestedFolder, identity, files } = payload ?? {}
  if (!identity || typeof identity.documentId !== 'string' || identity.documentId.length === 0) {
    throw new LibraryError('INVALID_IDENTITY', '缺少文档标识')
  }
  if (!Array.isArray(files) || files.length === 0) {
    throw new LibraryError('INVALID_FILES', '缺少要保存的文件')
  }
  for (const file of files) {
    if (
      !file ||
      !isSafeLibraryFilePath(file.path) ||
      typeof file.content !== 'string' ||
      typeof file.mediaType !== 'string'
    ) {
      throw new LibraryError('INVALID_FILES', '文件路径或内容无效')
    }
  }
  const rootDir = resolve(root)
  let folder = requestedFolder
  let created = false
  let dir
  if (folder !== undefined && folder !== null) {
    if (!isSafeProjectFolder(folder)) throw new LibraryError('INVALID_FOLDER', '图纸文件夹名无效')
    dir = join(rootDir, folder)
    const existing = await readLibrarySource(dir, folder)
    if (!existing) throw new LibraryError('NOT_FOUND', `文档图纸库里找不到「${folder}」`)
    const current = readIdentity(existing)
    if (
      current.documentId !== identity.documentId ||
      (current.projectId && identity.projectId && current.projectId !== identity.projectId)
    ) {
      throw new LibraryError('IDENTITY_CONFLICT', `「${folder}」里已有其他图纸，已拒绝覆盖`)
    }
  } else {
    folder = uniqueFolderName(rootDir, safeProjectFolderName(guessProjectName(files)))
    dir = join(rootDir, folder)
    created = true
  }
  await mkdir(dir, { recursive: true })
  for (const file of files) {
    const target = join(dir, ...file.path.split('/'))
    if (!target.startsWith(`${dir}${sep}`)) {
      throw new LibraryError('INVALID_FILES', '文件路径超出图纸文件夹')
    }
    await mkdir(dirname(target), { recursive: true })
    const temp = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
    await writeFile(temp, file.content, 'utf8')
    await rename(temp, target)
  }
  return {
    folder,
    created,
    writtenPaths: files.map((file) => file.path),
    savedAt: new Date().toISOString(),
  }
}

const API_BODY_LIMIT = 64 * 1024 * 1024
const API_SMALL_BODY_LIMIT = 1024 * 1024
const API_STATUS = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  IDENTITY_CONFLICT: 409,
  TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INVALID_JSON: 400,
  INVALID_FOLDER: 400,
  INVALID_FILES: 400,
  INVALID_IDENTITY: 400,
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(body))
}

async function readJsonBody(request, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new LibraryError('TOO_LARGE', '请求内容过大')
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new LibraryError('INVALID_JSON', '请求内容不是合法的 JSON')
  }
}

function isSameMachineRequest(request, host, port) {
  const allowed = new Set(
    [host, '127.0.0.1', 'localhost', '[::1]'].map((name) => `${name}:${port}`.toLowerCase()),
  )
  if (!allowed.has(String(request.headers.host ?? '').toLowerCase())) return false
  const origin = request.headers.origin
  if (origin && !allowed.has(origin.replace(/^https?:\/\//, '').toLowerCase())) return false
  return true
}

/** Handle `/api/projects*`: the desktop editor's window into `<Documents>/Elecanvs`. */
export async function handleProjectsApi(
  request,
  response,
  { root, host = '127.0.0.1', port = 5190 } = {},
) {
  if (!isSameMachineRequest(request, host, port)) {
    sendJson(response, 403, {
      ok: false,
      error: 'FORBIDDEN',
      message: '仅允许本机编辑器访问图纸库',
    })
    return
  }
  try {
    const pathname = new URL(request.url ?? '/', `http://${host}:${port}`).pathname
    if (pathname === '/api/projects' && request.method === 'GET') {
      sendJson(response, 200, { ok: true, root, projects: await listLibraryProjects(root) })
      return
    }
    if (
      (pathname === '/api/projects/open' || pathname === '/api/projects/save') &&
      request.method === 'POST'
    ) {
      if (!String(request.headers['content-type'] ?? '').includes('application/json')) {
        throw new LibraryError('UNSUPPORTED_MEDIA_TYPE', '需要 application/json')
      }
      const body = await readJsonBody(
        request,
        pathname === '/api/projects/open' ? API_SMALL_BODY_LIMIT : API_BODY_LIMIT,
      )
      const result =
        pathname === '/api/projects/open'
          ? await openLibraryProject(root, body?.folder)
          : await saveLibraryProject(root, body)
      sendJson(response, 200, { ok: true, ...result })
      return
    }
    sendJson(response, 404, { ok: false, error: 'NOT_FOUND', message: '未知的图纸库接口' })
  } catch (error) {
    const code = error instanceof LibraryError ? error.code : 'LIBRARY_ERROR'
    sendJson(response, API_STATUS[code] ?? 500, {
      ok: false,
      error: code,
      message: error instanceof Error ? error.message : String(error),
    })
  }
}

export const MAX_AUTO_PORT_RETRIES = 20

/** Build the JSON payload returned by `GET /api/health`. */
export function createHealthPayload({ port, projectsRoot } = {}) {
  return {
    ok: true,
    service: 'elecanvs-editor',
    port,
    projectsRoot,
  }
}

/** Handle `GET /api/health` for launchers, readiness probes and desktop wrappers. */
export function handleHealthApi(request, response, { port, projectsRoot } = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' })
    response.end('Method not allowed')
    return
  }
  const body = JSON.stringify(createHealthPayload({ port, projectsRoot }))
  response.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(request.method === 'HEAD' ? undefined : body)
}

function readOption(argv, name, fallback) {
  const index = argv.indexOf(name)
  if (index === -1) return fallback
  const value = argv[index + 1]
  return value && !value.startsWith('--') ? value : fallback
}

/** Parse standalone server CLI flags and environment defaults. */
export function parseStandaloneArgs(argv = process.argv.slice(2), env = process.env) {
  const help = argv.includes('--help') || argv.includes('-h')
  const port = Number(readOption(argv, '--port', env.ELECANVS_PORT ?? '5190'))
  const host = readOption(argv, '--host', env.ELECANVS_HOST ?? '127.0.0.1')
  const distOverride = readOption(argv, '--dist', undefined)
  const projectsOverride = readOption(argv, '--projects-dir', undefined)
  const shouldOpen = !argv.includes('--no-open')
  const autoPort = argv.includes('--auto-port')
  return { help, port, host, distOverride, projectsOverride, shouldOpen, autoPort }
}

function startCliServer() {
  const args = parseStandaloneArgs(process.argv.slice(2), process.env)
  if (args.help) {
    console.log(
      `Usage: node scripts/standalone-server.mjs [--port 5190] [--host 127.0.0.1] [--dist DIR] [--projects-dir DIR] [--auto-port] [--no-open]`,
    )
    return
  }

  const { host, distOverride, projectsOverride, shouldOpen, autoPort } = args
  let activePort = args.port
  const serveDistDir = distOverride ? resolve(distOverride) : distDir
  const projectsRoot = projectsOverride ? resolve(projectsOverride) : resolveProjectsRoot()

  if (!Number.isInteger(activePort) || activePort < 1 || activePort > 65535) {
    console.error(`[elecanvs] Invalid port: ${activePort}`)
    process.exit(1)
  }

  const currentUrl = () => `http://${host}:${activePort}`

  function openBrowser() {
    const targetUrl = currentUrl()
    const { command, args: openArgs } = getOpenCommand(targetUrl)
    const child = spawn(command, openArgs, { stdio: 'ignore', windowsHide: true })
    child.on('error', (error) => {
      console.error(`[elecanvs] Could not open browser: ${error.message}`)
      console.error(`[elecanvs] Open manually: ${targetUrl}`)
    })
  }

  const server = createServer(async (request, response) => {
    const requestUrl = new URL(request.url ?? '/', currentUrl())
    if (requestUrl.pathname === '/api/health') {
      handleHealthApi(request, response, { port: activePort, projectsRoot })
      return
    }
    if (
      requestUrl.pathname === '/api/projects' ||
      requestUrl.pathname.startsWith('/api/projects/')
    ) {
      await handleProjectsApi(request, response, { root: projectsRoot, host, port: activePort })
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' })
      response.end('Method not allowed')
      return
    }

    const pathname = requestUrl.pathname
    const resolved = await resolveRequestFile(pathname, serveDistDir)
    if (!resolved.file) {
      response.writeHead(resolved.status, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end(
        resolved.status === 403
          ? 'Forbidden'
          : resolved.status === 400
            ? 'Bad request'
            : 'Not found',
      )
      return
    }

    try {
      let body = await readFile(resolved.file)
      if (resolved.file.endsWith('index.html')) {
        body = Buffer.from(injectDesktopMarker(body.toString('utf8')), 'utf8')
      }
      response.writeHead(200, {
        'Content-Type':
          MIME_TYPES[extname(resolved.file).toLowerCase()] ?? 'application/octet-stream',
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

  let retries = 0
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      if (autoPort && retries < MAX_AUTO_PORT_RETRIES && activePort < 65535) {
        const busyPort = activePort
        retries += 1
        activePort += 1
        console.log(`[elecanvs] Port ${busyPort} is in use; retrying on ${activePort}.`)
        server.listen(activePort, host)
        return
      }
      console.log(`[elecanvs] ${currentUrl()} is already running; opening the existing editor.`)
      if (shouldOpen) openBrowser()
      process.exit(0)
    }
    console.error(`[elecanvs] ${error.message}`)
    process.exit(1)
  })

  server.listen(activePort, host, () => {
    console.log(`[elecanvs] Standalone editor: ${currentUrl()}`)
    console.log(`[elecanvs] Drawing library: ${projectsRoot}`)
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
