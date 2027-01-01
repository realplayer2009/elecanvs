import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      html2canvas: fileURLToPath(new URL('./src/stubs/jspdfOptional.ts', import.meta.url)),
      dompurify: fileURLToPath(new URL('./src/stubs/jspdfOptional.ts', import.meta.url)),
    },
  },
  server: {
    port: 5178,
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        // DOM integration harness (useElecanvsGraph + x6Adapter), driven by e2e/graph-harness.spec.ts
        harness: fileURLToPath(new URL('./harness.html', import.meta.url)),
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: '../../coverage/editor',
      // Ratchet: editor was at ~71% statements / ~73% lines before the
      // x6Highlights unit tests landed (P4-6, 0.7.0).
      thresholds: {
        lines: 75,
        statements: 75,
      },
    },
  },
})
