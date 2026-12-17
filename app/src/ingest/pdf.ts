/**
 * PDF import (plan phase P6): render PDF pages locally with pdf.js so the user can select a
 * region (an equation or a chart) and send it to the equation reader or the plot digitizer.
 * pdf.js is loaded on first use, so the main bundle stays small. Nothing leaves the computer.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';

export interface PdfDoc {
  numPages: number;
  /** Render page `n` (1-based) into the canvas at `scale` CSS pixels per PDF point. */
  render(n: number, canvas: HTMLCanvasElement, scale?: number): Promise<void>;
  destroy(): void;
}

export class PdfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfError';
  }
}

let lib: Promise<typeof import('pdfjs-dist')> | null = null;
function loadLib() {
  lib ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(
    ([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    },
  );
  return lib;
}

export async function openPdf(data: ArrayBuffer): Promise<PdfDoc> {
  const pdfjs = await loadLib();
  let doc: PDFDocumentProxy;
  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  try {
    doc = await task.promise;
  } catch (e) {
    const name = (e as Error).name;
    if (name === 'PasswordException') throw new PdfError('This PDF is password protected, so I cannot open it.');
    throw new PdfError('That file is not a readable PDF.');
  }
  let current: { cancel(): void } | null = null;
  return {
    numPages: doc.numPages,
    async render(n, canvas, scale = 1.5) {
      current?.cancel();
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale });
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      const task = page.render({
        canvas,
        viewport,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
      });
      current = task;
      try {
        await task.promise;
      } catch (e) {
        if ((e as Error).name !== 'RenderingCancelledException') throw e;
      } finally {
        if (current === task) current = null;
      }
    },
    destroy() {
      void task.destroy();
    },
  };
}

/** A region of a canvas as fractions (0..1) of its width and height. */
export interface Region {
  left: number;
  top: number;
  width: number;
  height: number;
}

function pixelRect(canvas: HTMLCanvasElement, r: Region) {
  const x = Math.max(0, Math.round(r.left * canvas.width));
  const y = Math.max(0, Math.round(r.top * canvas.height));
  const w = Math.min(canvas.width - x, Math.round(r.width * canvas.width));
  const h = Math.min(canvas.height - y, Math.round(r.height * canvas.height));
  if (w < 4 || h < 4) throw new PdfError('The selected region is too small.');
  return { x, y, w, h };
}

/** The region's pixels, for the plot digitizer. */
export function regionPixels(canvas: HTMLCanvasElement, r: Region): ImageData {
  const { x, y, w, h } = pixelRect(canvas, r);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new PdfError('The page could not be read.');
  return ctx.getImageData(x, y, w, h);
}

/** The region as a PNG, for the equation reader (white margin added, as OCR expects). */
export function regionPng(canvas: HTMLCanvasElement, r: Region): Promise<Blob> {
  const { x, y, w, h } = pixelRect(canvas, r);
  const pad = 12;
  const out = document.createElement('canvas');
  out.width = w + 2 * pad;
  out.height = h + 2 * pad;
  const ctx = out.getContext('2d');
  if (!ctx) return Promise.reject(new PdfError('The page could not be read.'));
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, x, y, w, h, pad, pad, w, h);
  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new PdfError('The region could not be copied.'))), 'image/png'),
  );
}
