import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text', 'json-summary'],
      reportsDirectory: '../../coverage/dsh-utils',
      thresholds: {
        lines: 85,
        statements: 85,
      },
    },
  },
})
