#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const version = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8')).version
const templates = ['starter', '10kv', 'robot']

const help = `create-elecanvs ${version} — create and start a local Elecanvs workspace

Usage:
  npx create-elecanvs [directory] [options]

Options:
  --template <starter|10kv|robot>  Starter drawing (default: starter)
  --port <number>                 Editor port (default: 5190)
  --host <address>                Listen address (default: 127.0.0.1)
  --no-open                       Do not open the default browser
  --no-start                      Initialize files without starting the editor
  -h, --help                      Show this help
  --version                       Show the package version

The generated workspace has no npm dependencies. Later, run \`npm start\` inside it.
`

export function parseArgs(argv) {
  const options = {
    directory: '.',
    template: 'starter',
    port: '5190',
    host: '127.0.0.1',
    open: true,
    start: true,
  }
  let directorySeen = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--version') options.version = true
    else if (arg === '--no-open') options.open = false
    else if (arg === '--no-start') options.start = false
    else if (arg === '--template' || arg === '--port' || arg === '--host') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`)
      options[arg.slice(2)] = value
    } else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`)
    else if (directorySeen) throw new Error(`Unexpected argument: ${arg}`)
    else {
      options.directory = arg
      directorySeen = true
    }
  }
  if (!templates.includes(options.template))
    throw new Error(`Unknown template: ${options.template}`)
  const port = Number(options.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Port must be an integer from 1 to 65535')
  return options
}

async function isEmptyDirectory(path) {
  try {
    return (await readdir(path)).length === 0
  } catch (error) {
    if (error.code === 'ENOENT') return true
    throw error
  }
}

export async function scaffold(options, { packageRoot = packageDir } = {}) {
  const target = resolve(options.directory)
  if (!(await isEmptyDirectory(target))) {
    throw new Error(`Refusing to overwrite non-empty directory: ${target}`)
  }
  const runtimeDir = join(target, '.elecanvs')
  await mkdir(join(target, 'projects'), { recursive: true })
  await mkdir(runtimeDir, { recursive: true })
  await cp(join(packageRoot, 'dist', 'editor'), join(runtimeDir, 'dist'), { recursive: true })
  await cp(join(packageRoot, 'dist', 'server.mjs'), join(runtimeDir, 'server.mjs'))
  await cp(join(packageRoot, 'dist', 'templates'), join(runtimeDir, 'templates'), {
    recursive: true,
  })
  await mkdir(join(target, 'projects', 'starter'), { recursive: true })
  await writeFile(
    join(target, 'projects', 'starter', 'document.json'),
    await readFile(join(packageRoot, 'dist', 'templates', `${options.template}.json`)),
  )
  await writeFile(
    join(target, 'package.json'),
    `${JSON.stringify(
      {
        name: 'elecanvs-workspace',
        private: true,
        version: '1.0.0',
        type: 'module',
        scripts: {
          start: 'node .elecanvs/server.mjs --projects-dir projects',
          'start:no-open': 'npm start -- --no-open',
        },
        engines: { node: '>=22.13' },
      },
      null,
      2,
    )}\n`,
  )
  await writeFile(join(target, '.gitignore'), '.elecanvs/\nnode_modules/\n')
  await writeFile(
    join(target, 'README.md'),
    `# Elecanvs workspace

Run \`npm start\` to open the editor at http://127.0.0.1:5190.
Use \`npm run start:no-open\` on a headless machine, or \`npm start -- --port 5200\` for another port.
Drawings live in \`projects/\`; this workspace needs no npm install.
`,
  )
  return { target, runtimeDir, port: options.port, host: options.host }
}

export function startServer({ target, port, host }, { open = true, node = process.execPath } = {}) {
  const args = [
    join(target, '.elecanvs', 'server.mjs'),
    '--projects-dir',
    join(target, 'projects'),
    '--port',
    String(port),
    '--host',
    host,
  ]
  if (!open) args.push('--no-open')
  const child = spawn(node, args, { stdio: 'inherit', windowsHide: true })
  return new Promise((resolvePromise, reject) => {
    child.on('error', reject)
    child.on('exit', (code, signal) => {
      if (code === 0 || signal === 'SIGINT' || signal === 'SIGTERM') resolvePromise(code ?? 0)
      else reject(new Error(`Editor server exited with ${signal ?? `code ${code}`}`))
    })
  })
}

async function main() {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`create-elecanvs: ${error.message}\nRun with --help for usage.`)
    process.exitCode = 1
    return
  }
  if (options.help) {
    console.log(help)
    return
  }
  if (options.version) {
    console.log(version)
    return
  }
  try {
    const workspace = await scaffold(options)
    console.log(`Created ${workspace.target} (${options.template} template).`)
    if (!options.start) {
      console.log(`Run \`cd ${workspace.target} && npm start\` to launch the editor.`)
      return
    }
    const exitCode = await startServer(workspace, { open: options.open })
    process.exitCode = exitCode
  } catch (error) {
    console.error(`create-elecanvs: ${error.message}`)
    process.exitCode = 1
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  await main()
}
