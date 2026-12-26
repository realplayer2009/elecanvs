import { mkdir, rm, symlink } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// Development-only links for running this out-of-workspace example in a checkout.
// A published third-party package installs the public npm packages normally.
const scope = new URL('./node_modules/@elecanvs/', import.meta.url)
await mkdir(scope, { recursive: true })
for (const name of ['ir', 'plugin-sdk', 'symbols']) {
  const target = fileURLToPath(new URL(`../../packages/${name}`, import.meta.url))
  const destination = fileURLToPath(new URL(`${name}/`, scope)).replace(/\/$/, '')
  await rm(destination, { force: true })
  await symlink(target, destination, 'dir')
}
const vitestLink = fileURLToPath(new URL('./node_modules/vitest', import.meta.url))
await rm(vitestLink, { force: true })
await symlink(
  fileURLToPath(new URL('../../packages/plugin-sdk/node_modules/vitest', import.meta.url)),
  vitestLink,
  'dir',
)
