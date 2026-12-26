import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@elecanvs/plugin-sdk': fileURLToPath(
        new URL('../../packages/plugin-sdk/dist/index.js', import.meta.url),
      ),
      '@elecanvs/symbols/marketplace': fileURLToPath(
        new URL('../../packages/symbols/dist/marketplace.js', import.meta.url),
      ),
      '@elecanvs/ir': fileURLToPath(new URL('../../packages/ir/dist/index.js', import.meta.url)),
    },
  },
  test: { include: ['*.test.ts'] },
})
