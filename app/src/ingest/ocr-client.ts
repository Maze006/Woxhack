/**
 * Client for the local OCR service (plan.md §6.6). The base URL is configurable because the
 * extension calls it from its background script.
 */
let baseUrl = 'http://127.0.0.1:8000';

export function setOcrBaseUrl(url: string): void {
  baseUrl = url.replace(/\/+$/, '');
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
  try {
    const r = await fetch(`${baseUrl}/health`, { signal });
    if (!r.ok) return { ok: false, modelLoaded: false };
    const j = (await r.json()) as { model_loaded?: boolean };
    return { ok: true, modelLoaded: !!j.model_loaded };
  } catch {
    return { ok: false, modelLoaded: false };
  }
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
  'Reading equations from images only works when STEMSense runs on your own computer with its OCR service. ' +
  'On this online version, please type or paste the equation as LaTeX instead.';

/** Send an equation image; returns LaTeX for the user to confirm before parsing. */
export async function recogniseEquation(image: Blob, signal?: AbortSignal): Promise<OcrResult> {
  if (!ocrReachable()) throw new OcrError(OCR_ONLINE_MESSAGE, true);
  const form = new FormData();
  form.append('image', image, (image as File).name || 'equation.png');
  let r: Response;
  try {
    r = await fetch(`${baseUrl}/ocr/equation`, { method: 'POST', body: form, signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new OcrError(
      'The equation reader is not running. Start the OCR service on this computer, or type the equation as LaTeX instead.',
      true,
    );
  }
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
