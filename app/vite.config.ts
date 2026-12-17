/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // MathJax 3's version.js only avoids eval('require') when PACKAGE_VERSION is defined.
  define: { PACKAGE_VERSION: JSON.stringify('3.2.1') },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // MathJax + SRE start-up in jsdom is slow when the whole suite runs in parallel.
    testTimeout: 20000,
  },
})
