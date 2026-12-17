/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const OCR_ORIGIN = 'http://127.0.0.1:8000';

function checkOcrAlive(): Promise<boolean> {
  return new Promise((done) => {
    const req = httpGet(`${OCR_ORIGIN}/health`, { timeout: 800 }, (res) => {
      res.resume();
      done(res.statusCode === 200);
    });
    req.on('error', () => done(false));
    req.on('timeout', () => {
      req.destroy();
      done(false);
    });
  });
}

/**
 * Automatically starts the local Python OCR & preferences service alongside Vite (`npm run dev` or
 * `npm run preview`) when `.venv` is installed and port 8000 is not already serving `/health`.
 */
function stemsenseIntegratedOcr(): Plugin {
  let child: ChildProcess | null = null;
  let starting = false;

  const ensureOcr = async () => {
    if (process.env.VITEST || child || starting) return;
    starting = true;
    try {
      if (await checkOcrAlive()) return;
      const ocrDir = resolve(import.meta.dirname, '../ocr-service');
      const winPy = resolve(ocrDir, '.venv/Scripts/python.exe');
      const nixPy = resolve(ocrDir, '.venv/bin/python');
      const py = existsSync(winPy) ? winPy : existsSync(nixPy) ? nixPy : null;
      if (!py) return;
      child = spawn(py, ['-m', 'uvicorn', 'main:app', '--app-dir', ocrDir, '--host', '127.0.0.1', '--port', '8000'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      child.on('exit', () => {
        child = null;
      });
    } finally {
      starting = false;
    }
  };

  const stopOcr = () => {
    if (child && !child.killed) {
      child.kill();
      child = null;
    }
  };

  return {
    name: 'stemsense-integrated-ocr',
    configureServer(server) {
      void ensureOcr();
      server.httpServer?.once('close', stopOcr);
    },
    configurePreviewServer(server) {
      void ensureOcr();
      server.httpServer?.once('close', stopOcr);
    },
  };
}

const ocrProxy = {
  '/api/ocr': {
    target: OCR_ORIGIN,
    changeOrigin: false,
  },
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), stemsenseIntegratedOcr()],
  // GitHub Pages serves the site from /<repo>/; its workflow sets STEMSENSE_BASE. Local dev stays at /.
  base: process.env.STEMSENSE_BASE ?? '/',
  // MathJax 3's version.js only avoids eval('require') when PACKAGE_VERSION is defined.
  define: { PACKAGE_VERSION: JSON.stringify('3.2.1') },
  server: {
    proxy: ocrProxy,
  },
  preview: {
    proxy: ocrProxy,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // MathJax + SRE start-up in jsdom is slow when the whole suite runs in parallel.
    testTimeout: 20000,
  },
});
