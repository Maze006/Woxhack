/**
 * Build for the Chrome/Edge MV3 extension (plan phase P8): `npm run build:extension` writes a
 * loadable folder to dist-extension/. Two passes, because a content script must be one classic
 * (non-module) file: first the side panel page and background worker, then content.js as IIFE (`--mode content`).
 */
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const manifest: Plugin = {
  name: 'stemsense-manifest',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'manifest.json', source: readFileSync(resolve(import.meta.dirname, 'extension/manifest.json'), 'utf8') });
  },
};

export default defineConfig(({ mode }) =>
  mode === 'content'
    ? {
        publicDir: false,
        build: {
          outDir: 'dist-extension',
          emptyOutDir: false,
          lib: { entry: resolve(import.meta.dirname, 'src/extension/content.ts'), formats: ['iife'], name: 'StemSenseContent', fileName: () => 'content.js' },
        },
      }
    : {
        base: './',
        plugins: [react(), manifest],
        define: { PACKAGE_VERSION: JSON.stringify('3.2.1') },
        build: {
          outDir: 'dist-extension',
          emptyOutDir: true,
          chunkSizeWarningLimit: 4000,
          rollupOptions: {
            input: {
              sidepanel: resolve(import.meta.dirname, 'extension/sidepanel.html'),
              background: resolve(import.meta.dirname, 'src/extension/background.ts'),
            },
            output: { entryFileNames: (c) => (c.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js') },
          },
        },
      },
);
