import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(packageDir, '../..')
const outputDir = join(packageDir, 'dist')
const editorDist = join(repoRoot, 'packages/editor/dist')

try {
  await readFile(join(editorDist, 'index.html'), 'utf8')
} catch {
  throw new Error('Editor build is missing. Run `pnpm run build` before packing create-elecanvs.')
}

await rm(outputDir, { recursive: true, force: true })
await mkdir(outputDir, { recursive: true })
await cp(join(repoRoot, 'scripts/standalone-server.mjs'), join(outputDir, 'server.mjs'))
await cp(editorDist, join(outputDir, 'editor'), { recursive: true })

const templates = {
  starter: 'cabinet-wiring.elecanvs.json',
  '10kv': '10kv-secondary.elecanvs.json',
  robot: 'robotics-harness.elecanvs.json',
}
for (const [name, source] of Object.entries(templates)) {
  const target = join(outputDir, 'templates', `${name}.json`)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, await readFile(join(repoRoot, 'examples', source)))
}

console.log('Prepared create-elecanvs runtime, editor build, and 3 templates.')
