import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const entryFile = path.join(packageDir, 'src', 'client.ts')
const outFile = path.join(packageDir, 'dist', 'client.bundle.js')

export async function buildClientBundle() {
  const packageName = JSON.parse(
    fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'),
  ).name
  const result = await build({
    configFile: false,
    root: packageDir,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      sourcemap: false,
      target: 'es2022',
      lib: {
        entry: entryFile,
        formats: ['cjs'],
        fileName: () => 'client.bundle.js',
      },
      rollupOptions: {
        external: ['react', 'react/jsx-runtime'],
        output: { exports: 'named' },
      },
    },
  })
  const outputs = Array.isArray(result) ? result : [result]
  const chunk = outputs
    .flatMap((item) => ('output' in item ? item.output : []))
    .find((item) => item.type === 'chunk')
  if (!chunk) throw new Error('elecanvs: Vite did not produce a client chunk')
  return `window.__ModuleLoader__.load({id:${JSON.stringify(packageName)},factory:require=>{
var module={exports:{}};
var exports=module.exports;
${chunk.code}
return module.exports;
}});
`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const code = await buildClientBundle()
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, code)
  process.stdout.write(`built ${path.relative(packageDir, outFile)}\n`)
}
