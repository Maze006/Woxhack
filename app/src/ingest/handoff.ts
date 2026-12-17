/**
 * Seamless workspace persistence and extension -> main-site handoff helpers.
 * Lets a student type, snip a PDF/tab screenshot, or pick/copy an equation in the browser extension
 * and land straight on the main STEMSense workspace with OCR & their content already loaded.
 */
import type { ModuleId } from '../core/module';

export type WorkspaceTool = 'paste' | 'ocr' | 'pdf' | 'samples';

export interface WorkspaceHandoff {
  text?: string;
  kind?: ModuleId | 'auto';
  /** Preserve plain-text formula parsing (e.g. x^2 + 3x = 5) for typed/copied formulas. */
  plainText?: boolean;
  /** Page text around the equation, so its meanings are found on the main site too. */
  nearby?: string;
  /** Optional PNG/JPEG data URL captured from a browser PDF/tab or pasted in the extension. */
  imageDataUrl?: string;
  /** Run OCR automatically on `imageDataUrl` when the main site receives it. */
  runOcr?: boolean;
  /** Explore immediately once text/LaTeX is ready. */
  autoExplore?: boolean;
  /** Which built-in workspace tool tab to focus on the main site. */
  openTool?: WorkspaceTool;
  sourceTitle?: string;
  at: number;
}

export interface WorkspaceDraft {
  tool: WorkspaceTool;
  text: string;
  kind: ModuleId | 'auto';
}

export const HANDOFF_STORAGE_KEY = 'stemsense.handoff.v1';
export const HANDOFF_EXT_KEY = 'stemsense:handoff';
export const HANDOFF_DOM_EVENT = 'stemsense:handoff';
export const WORKSPACE_DRAFT_KEY = 'stemsense.workspace.v1';

const VALID_TOOLS: WorkspaceTool[] = ['paste', 'ocr', 'pdf', 'samples'];
const VALID_KINDS: (ModuleId | 'auto')[] = ['auto', 'equation', 'plot', 'statemachine', 'circuit'];

export function saveWorkspaceDraft(draft: WorkspaceDraft): void {
  try {
    globalThis.localStorage?.setItem(WORKSPACE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* ignore quota errors */
  }
}

export function loadWorkspaceDraft(): WorkspaceDraft | null {
  try {
    const raw = globalThis.localStorage?.getItem(WORKSPACE_DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<WorkspaceDraft>;
    if (!d || typeof d !== 'object') return null;
    const tool = VALID_TOOLS.includes(d.tool as WorkspaceTool) ? (d.tool as WorkspaceTool) : 'paste';
    const kind = VALID_KINDS.includes(d.kind as ModuleId | 'auto') ? (d.kind as ModuleId | 'auto') : 'auto';
    const text = typeof d.text === 'string' ? d.text : '';
    return { tool, text, kind };
  } catch {
    return null;
  }
}

export function encodeHandoffHash(h: WorkspaceHandoff): string {
  // Keep URL hash compact; large images travel via chrome.storage.local + content script.
  const compact: WorkspaceHandoff = {
    text: h.text,
    kind: h.kind,
    plainText: h.plainText,
    nearby: h.nearby,
    runOcr: h.runOcr,
    autoExplore: h.autoExplore,
    openTool: h.openTool,
    sourceTitle: h.sourceTitle,
    at: h.at,
  };
  if (h.imageDataUrl && h.imageDataUrl.length < 120_000) {
    compact.imageDataUrl = h.imageDataUrl;
  }
  return `#handoff=${encodeURIComponent(JSON.stringify(compact))}`;
}

export function parseHandoffFromHash(hash: string = globalThis.location?.hash ?? ''): WorkspaceHandoff | null {
  if (!hash || hash.length < 2) return null;
  const trimmed = hash.slice(1);
  const params = new URLSearchParams(trimmed);
  const rawHandoff = params.get('handoff');
  if (rawHandoff) {
    try {
      const parsed = JSON.parse(rawHandoff) as WorkspaceHandoff;
      if (parsed && typeof parsed === 'object') {
        return { ...parsed, at: typeof parsed.at === 'number' ? parsed.at : Date.now() };
      }
    } catch {
      /* fall through */
    }
  }
  const tool = params.get('tool');
  const text = params.get('text') ?? params.get('latex');
  const kind = params.get('kind');
  if (tool || text) {
    return {
      openTool: VALID_TOOLS.includes(tool as WorkspaceTool) ? (tool as WorkspaceTool) : text ? 'paste' : 'ocr',
      text: text ?? undefined,
      kind: VALID_KINDS.includes(kind as ModuleId | 'auto') ? (kind as ModuleId | 'auto') : text ? 'equation' : 'auto',
      plainText: !params.get('latex'),
      autoExplore: params.get('explore') === '1',
      at: Date.now(),
    };
  }
  return null;
}

/** Read and clear any pending handoff from localStorage or URL hash. */
export function consumePendingHandoff(): WorkspaceHandoff | null {
  try {
    const raw = globalThis.localStorage?.getItem(HANDOFF_STORAGE_KEY);
    if (raw) {
      globalThis.localStorage.removeItem(HANDOFF_STORAGE_KEY);
      const parsed = JSON.parse(raw) as WorkspaceHandoff;
      if (parsed && typeof parsed === 'object') {
        clearHandoffHash();
        return parsed;
      }
    }
  } catch {
    /* ignore storage error */
  }
  const fromHash = parseHandoffFromHash();
  if (fromHash) {
    clearHandoffHash();
    return fromHash;
  }
  return null;
}

function clearHandoffHash(): void {
  try {
    const loc = globalThis.location;
    if (loc && (loc.hash.startsWith('#handoff=') || loc.hash.startsWith('#tool=') || loc.hash.startsWith('#latex=') || loc.hash.startsWith('#text='))) {
      globalThis.history?.replaceState(null, '', `${loc.pathname}${loc.search}`);
    }
  } catch {
    /* ignore in restricted contexts */
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read image data.'));
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const r = await fetch(dataUrl);
  return await r.blob();
}
