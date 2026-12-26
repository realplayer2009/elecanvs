import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // CLI tests spawn dist/cli.js processes and can exceed the 5 s default under parallel agent load.
    testTimeout: 20000,
    coverage: {
      provider: 'v8',
      // cli.ts is a thin process wrapper exercised end-to-end by test/cli.test.ts
      // (spawned dist/cli.js) and scripts/verify-*.mjs, so it is not measured in-process.
      include: ['src/**/*.ts'],
      exclude: ['src/cli.ts', 'src/index.ts'],
      reporter: ['text', 'json-summary'],
      reportsDirectory: '../../coverage/mcp-server',
      thresholds: {
        lines: 75,
        statements: 75,
      },
    },
  },
})
