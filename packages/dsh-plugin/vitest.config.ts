import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text', 'json-summary'],
      reportsDirectory: '../../coverage/dsh-plugin',
      thresholds: {
        lines: 70,
        statements: 70,
      },
    },
  },
})
