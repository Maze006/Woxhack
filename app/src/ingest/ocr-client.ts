/**
 * Client for the integrated STEMSense OCR engine (plan.md §6.6).
 * On localhost web pages, prefers same-origin `/api/ocr` (proxied by Vite or served directly by
 * FastAPI) and falls back transparently to `http://127.0.0.1:8000` (also used by the extension).
 */
const DEFAULT_DIRECT_URL = 'http://127.0.0.1:8000';
let customBaseUrl: string | null = null;

export function setOcrBaseUrl(url: string): void {
  customBaseUrl = url ? url.replace(/\/+$/, '') : null;
}

function candidateUrls(path: 'health' | 'equation'): string[] {
  if (customBaseUrl) {
    return [path === 'health' ? `${customBaseUrl}/health` : `${customBaseUrl}/ocr/equation`];
  }
  const loc = globalThis.location;
  const isLocalWeb =
    !!loc && /^https?:$/.test(loc.protocol) && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(loc.hostname);
  if (isLocalWeb) {
    return path === 'health'
      ? ['/api/ocr/health', `${DEFAULT_DIRECT_URL}/health`]
      : ['/api/ocr/equation', `${DEFAULT_DIRECT_URL}/ocr/equation`];
  }
  return [path === 'health' ? `${DEFAULT_DIRECT_URL}/health` : `${DEFAULT_DIRECT_URL}/ocr/equation`];
}

export interface OcrResult {
  latex: string;
}

export class OcrError extends Error {
  /** true when the service could not be reached at all (not running). */
  readonly offline: boolean;
  constructor(message: string, offline: boolean) {
    super(message);
    this.name = 'OcrError';
    this.offline = offline;
  }
}

export async function ocrHealth(signal?: AbortSignal): Promise<{ ok: boolean; modelLoaded: boolean }> {
  if (!ocrReachable()) return { ok: false, modelLoaded: false };
  for (const url of candidateUrls('health')) {
    try {
      const r = await fetch(url, { signal });
      if (!r.ok) continue;
      const j = (await r.json()) as { status?: string; model_loaded?: boolean };
      if (j.status === 'ok') return { ok: true, modelLoaded: !!j.model_loaded };
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return { ok: false, modelLoaded: false };
    }
  }
  return { ok: false, modelLoaded: false };
}

/**
 * The OCR service only accepts this computer (and the extension), so a page served from the
 * internet, like the GitHub Pages copy, can never reach it. Say so instead of failing oddly.
 */
export function ocrReachable(loc: { protocol: string; hostname: string } | undefined = globalThis.location): boolean {
  if (!loc || !/^https?:$/.test(loc.protocol)) return true;
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(loc.hostname);
}

export const OCR_ONLINE_MESSAGE =
  'Reading equations from images only works when STEMSense runs on your own computer with its built-in OCR engine. ' +
  'On this online version, please type or paste the equation as LaTeX instead.';

/** Send an equation image; returns LaTeX for the user to check or explore. */
export async function recogniseEquation(image: Blob, signal?: AbortSignal): Promise<OcrResult> {
  if (!ocrReachable()) throw new OcrError(OCR_ONLINE_MESSAGE, true);
  const urls = candidateUrls('equation');
  let lastNetworkFailure = true;

  for (const url of urls) {
    const form = new FormData();
    form.append('image', image, (image as File).name || 'equation.png');
    let r: Response;
    try {
      r = await fetch(url, { method: 'POST', body: form, signal });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      continue;
    }
    // If Vite proxy returns 502/504 because port 8000 is still booting, try direct fallback or report offline.
    if (r.status === 502 || r.status === 504) {
      continue;
    }
    lastNetworkFailure = false;
    if (!r.ok) {
      let detail = `The equation reader failed (error ${r.status}).`;
      try {
        const j = (await r.json()) as { detail?: string };
        if (j.detail) detail = j.detail;
      } catch {
        /* keep generic message */
      }
      throw new OcrError(detail, false);
    }
    const j = (await r.json()) as { latex?: string };
    if (!j.latex) throw new OcrError('No equation was recognised in this image.', false);
    return { latex: j.latex };
  }

  if (lastNetworkFailure) {
    throw new OcrError(
      'The built-in OCR engine is still starting or unavailable. Wait a few seconds and try again, or type the equation as LaTeX.',
      true,
    );
  }
  throw new OcrError('No equation was recognised in this image.', false);
}
