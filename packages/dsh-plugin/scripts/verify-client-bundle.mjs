import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundleFile = path.join(packageDir, 'dist', 'client.bundle.js')
if (!fs.existsSync(bundleFile)) {
  throw new Error(
    'dist/client.bundle.js is missing; run pnpm --filter @elecanvs/dsh-plugin build first',
  )
}

let loaded
const sandboxWindow = {
  __ModuleLoader__: {
    load(definition) {
      loaded = definition
    },
  },
}
vm.runInNewContext(fs.readFileSync(bundleFile, 'utf8'), {
  window: sandboxWindow,
  URL,
  Symbol,
  Object,
  console,
  setTimeout,
  clearTimeout,
  // IR 的 sha256/project 模块在求值时创建 TextEncoder/TextDecoder；vm 沙箱只带 ECMAScript 内建。
  TextEncoder,
  TextDecoder,
})
if (!loaded || loaded.id !== '@elecanvs/dsh-plugin' || typeof loaded.factory !== 'function') {
  throw new Error('bundle did not register @elecanvs/dsh-plugin through __ModuleLoader__.load')
}

const react = {
  createElement(type, props, ...children) {
    return { type, props, children }
  },
  useState(initial) {
    return [typeof initial === 'function' ? initial() : initial, () => {}]
  },
  useEffect() {},
  useRef(initial) {
    return { current: initial }
  },
}
const moduleExports = loaded.factory((id) => {
  if (id === 'react') return react
  throw new Error(`unexpected runtime import: ${id}`)
})
if (typeof moduleExports.apply !== 'function' || !Array.isArray(moduleExports.inject)) {
  throw new Error('bundle does not export apply/inject')
}

let definition
const slots = []
const context = {
  effect(fn) {
    fn()
  },
  locale: {
    bind: () => (key) => key,
    register: () => () => {},
  },
  sidebarRightTabs: {
    register(value) {
      definition = value
      return () => {}
    },
  },
  slots: {
    inject(_seat, register) {
      return register()
    },
    register(meta) {
      slots.push(meta)
      return () => {}
    },
  },
}
moduleExports.apply(context, { editorUrl: 'http://127.0.0.1:5178' }, react)
if (definition?.id !== '@elecanvs/dsh-plugin' || definition?.kind !== 'elecanvs') {
  throw new Error('bundle did not register the real SidebarRight id/kind contract')
}
if (slots.some((meta) => meta.key !== '@elecanvs/dsh-plugin')) {
  throw new Error('slot registrations must use the tab implementation id as key')
}
process.stdout.write('client bundle verified\n')
