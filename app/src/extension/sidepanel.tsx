/// <reference types="chrome" />
/**
 * Extension side panel (P8+):
 * - Explores equations on any web page by ear, keyboard, step-by-step, and braille
 * - Supports plain "M" to explore at the cursor and copying/pasting plain-text or LaTeX formulas
 * - Lets a student viewing a PDF, slide deck, or scanned page snip any visible region for instant OCR
 * - Lets a student type or paste content directly in the extension and explore here OR jump straight
 *   to the main STEMSense workspace with OCR & their work preloaded
 */
import { StrictMode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '../ui/base.css';
import '../ui/app.css';
import '../ui/pdf-import.css';
import { useApplyAppearance } from '../core/appearance';
import { AiGuess } from '../core/components/AiGuess';
import { HelpDialog } from '../core/components/HelpDialog';
import { SettingsPanel } from '../core/components/SettingsPanel';
import { StartPage } from '../core/components/StartPage';
import { listJoin } from '../core/format';
import { ParseError } from '../core/module';
import type { NavNode } from '../core/navnode';
import { Explorer } from '../core/navigator/Explorer';
import { StepExplorer } from '../core/navigator/StepExplorer';
import { createCoreServices, type CoreServices } from '../core/services';
import { useSettings } from '../core/settings';
import { blobToDataUrl, type WorkspaceHandoff } from '../ingest/handoff';
import { OcrError, recogniseEquation } from '../ingest/ocr-client';
import equationModule, { isKnownEquation, setSreBasePath } from '../modules/equation';
import { addDefinitions } from '../modules/equation/context';
import { looksLikeFormula } from '../modules/equation/plain';
import {
  STATE_KEY,
  type CaptureTabReply,
  type EquationReply,
  type EquationRequest,
  type PanelState,
} from './messages';
import { followActiveTab, isQuickKey } from './panel-link';
import { chromeBackend, onStoredSettingsChange } from './settings-sync';

setSreBasePath(chrome.runtime.getURL('sre/mathmaps'));
const services = createCoreServices(chromeBackend);
onStoredSettingsChange(() => void services.settings.reload());

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];

interface Region {
  left: number;
  top: number;
  width: number;
  height: number;
}
const WHOLE: Region = { left: 0, top: 0, width: 1, height: 1 };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function cropCanvasPng(canvas: HTMLCanvasElement, r: Region): Promise<Blob> {
  const x = Math.max(0, Math.round(r.left * canvas.width));
  const y = Math.max(0, Math.round(r.top * canvas.height));
  const w = Math.min(canvas.width - x, Math.round(r.width * canvas.width));
  const h = Math.min(canvas.height - y, Math.round(r.height * canvas.height));
  if (w < 4 || h < 4) return Promise.reject(new Error('Selected region is too small. Drag a box around the equation.'));
  const pad = 12;
  const out = document.createElement('canvas');
  out.width = w + 2 * pad;
  out.height = h + 2 * pad;
  const ctx = out.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Could not read cropped image.'));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, x, y, w, h, pad, pad, w, h);
  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode cropped PNG.'))), 'image/png'),
  );
}

interface Loaded {
  tree: NavNode;
  warnings: string[];
  sourceText: string;
  /** The page's text around the equation, if it came from a page. */
  nearby?: string;
  key: number;
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

function Panel({ services }: { services: CoreServices }) {
  useApplyAppearance(services);
  const { profile, ocrAutoExplore } = useSettings(services.settings);
  const simple = profile === 'reading' || profile === 'steps';
  const id = useId();
  const [ready, setReady] = useState(false);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    void services.settings.whenReady().then(() => setReady(true));
  }, [services]);

  const [state, setState] = useState<PanelState | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [customText, setCustomText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [hasSnip, setHasSnip] = useState(false);
  const [snipTitle, setSnipTitle] = useState('');
  const [region, setRegion] = useState<Region>(WHOLE);
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const loadKey = useRef(1);
  /** Only the newest request may show its result: parsing is asynchronous. */
  const parseSeq = useRef(0);

  const parseEquationHere = useCallback(
    async (source: string, plainText = false, nearby?: string) => {
      const trimmed = source.trim();
      if (!trimmed) return;
      const seq = ++parseSeq.current;
      setBusy(true);
      setError(null);
      try {
        const r = await equationModule.parse({
          text: trimmed,
          options: { mathStyle: services.settings.get().mathStyle, plainText },
        });
        if (seq !== parseSeq.current) return;
        const { tree, found } = addDefinitions(r.tree, nearby ?? '');
        const letters = listJoin(found.map((d) => d.symbol));
        const note = found.length > 0 ? [`This page says what ${letters} ${found.length > 1 ? 'mean' : 'means'}. Look under Variables.`] : [];
        loadKey.current += 1;
        setLoaded({ tree, warnings: [...r.warnings, ...note], sourceText: trimmed, nearby, key: loadKey.current });
      } catch (e: unknown) {
        if (seq !== parseSeq.current) return;
        const msg =
          e instanceof ParseError
            ? `This equation could not be read here (try Work on Main Page for plots, circuits or state machines): ${e.message}`
            : `Something went wrong: ${(e as Error).message}`;
        setError(msg);
        setLoaded(null);
        services.earcons.play('error');
        services.speech.speak(msg);
      } finally {
        if (seq === parseSeq.current) setBusy(false);
      }
    },
    [services],
  );

  const sendToMainWorkspace = useCallback(async (handoff: Omit<WorkspaceHandoff, 'at'>) => {
    await chrome.runtime.sendMessage({
      type: 'stemsense:open-workspace',
      handoff: { ...handoff, at: Date.now() },
    });
  }, []);

  const request = useCallback(
    async (req: EquationRequest, tabId?: number) => {
      const targetTab = tabId ?? state?.tabId ?? (await activeTabId());
      if (targetTab === undefined) return;
      const reply = (await chrome.runtime.sendMessage({
        type: 'stemsense:panel',
        tabId: targetTab,
        req,
      })) as EquationReply | null;
      if (!reply) setState({ index: -1, count: 0, equation: null, pageTitle: '', tabId: targetTab, at: Date.now() });
    },
    [state?.tabId],
  );

  const drawDataUrlToSnip = useCallback(async (dataUrl: string, title: string) => {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode captured image.'));
      el.src = dataUrl;
    });
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    setHasSnip(true);
    setSnipTitle(title);
    setRegion(WHOLE);
  }, []);

  const runOcrInExtension = useCallback(
    async (blob: Blob) => {
      setOcrBusy(true);
      setError(null);
      setInfo('Reading equation with OCR…');
      try {
        const { latex } = await recogniseEquation(blob);
        setCustomText(latex);
        if (ocrAutoExplore) {
          setInfo('Equation recognized and loaded below.');
          await parseEquationHere(latex, false);
        } else {
          // The explanation on screen is of another formula: take it away.
          setLoaded(null);
          setInfo('I read the picture into the box below. Please check it, then press Explore here.');
        }
      } catch (e) {
        setError(e instanceof OcrError ? e.message : `OCR failed: ${(e as Error).message}`);
        setInfo(null);
      } finally {
        setOcrBusy(false);
      }
    },
    [ocrAutoExplore, parseEquationHere],
  );

  // M explores the equation at the cursor; copying a formula on the page, or pasting one in the
  // panel (from a PDF or screenshot), explains it.
  useEffect(() => {
    const explore = (tabId?: number) => void request({ type: 'stemsense:current' }, tabId);
    const explain = (text: string, count: number, tabId: number, nearby?: string) =>
      void chrome.storage.session.set({
        [STATE_KEY]: {
          index: -1,
          count,
          equation: { source: text, format: 'latex' },
          pageTitle: '',
          tabId,
          at: Date.now(),
          copied: true,
          nearby,
        } satisfies PanelState,
      });
    const stop = followActiveTab((m, tabId) => {
      if (m.type === 'explore') explore(tabId);
      else if (m.copied.type === 'equation') void request({ type: 'stemsense:goto', index: m.copied.index }, tabId);
      else explain(m.copied.text, m.count, tabId, m.nearby);
    });
    const onDocPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)) return;
      const items = e.clipboardData?.items;
      if (items) {
        const imgItem = Array.from(items).find((i) => i.kind === 'file' && IMAGE_TYPES.includes(i.type));
        const file = imgItem?.getAsFile();
        if (file) {
          e.preventDefault();
          void blobToDataUrl(file).then(async (url) => {
            await drawDataUrlToSnip(url, 'pasted screenshot');
            await runOcrInExtension(file);
          });
          return;
        }
      }
      const text = e.clipboardData?.getData('text/plain').trim() ?? '';
      if (looksLikeFormula(text)) void activeTabId().then((tab) => explain(text, 0, tab ?? -1));
      else if (text) services.speech.speak('That does not look like a formula.');
    };
    document.addEventListener('paste', onDocPaste);
    const onKey = (e: KeyboardEvent) => {
      if (!isQuickKey(e)) return;
      e.preventDefault();
      explore();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      stop();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('paste', onDocPaste);
    };
  }, [request, services, drawDataUrlToSnip, runOcrInExtension]);

  // Follow session storage updates from context menu / keyboard shortcuts.
  useEffect(() => {
    let first = true;
    void chrome.storage.session.get(STATE_KEY).then(async (r) => {
      const s = r[STATE_KEY] as PanelState | undefined;
      if (s) setState(s);
      else if (first) {
        const tab = await activeTabId();
        if (tab !== undefined) void request({ type: 'stemsense:current' }, tab);
      }
      first = false;
    });
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes[STATE_KEY]?.newValue) setState(changes[STATE_KEY].newValue as PanelState);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [request]);

  useEffect(() => {
    const eq = state?.equation;
    if (!eq) {
      setLoaded(null);
      return;
    }
    // MathML is a wall of code: keep it out of the box (it is still what "Main Page" receives).
    setCustomText(eq.format === 'mathml' ? '' : eq.source);
    void parseEquationHere(eq.source, !!state.copied, state.nearby);
  }, [state, parseEquationHere]);

  const snipCurrentTab = async () => {
    setError(null);
    setInfo(null);
    const res = (await chrome.runtime.sendMessage({ type: 'stemsense:capture-tab' })) as CaptureTabReply;
    if (!res?.ok || !res.dataUrl) {
      setError(res?.error || 'Could not capture the current tab.');
      return;
    }
    try {
      await drawDataUrlToSnip(res.dataUrl, res.pageTitle || 'open tab');
      const msg = 'Captured tab! Drag over the equation below, then press Read snip here or Send snip to Main Page.';
      setInfo(msg);
      services.speech.speak(msg);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const readCroppedSnipHere = async () => {
    if (!canvasRef.current || !hasSnip) return;
    try {
      const png = await cropCanvasPng(canvasRef.current, region);
      await runOcrInExtension(png);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const sendCroppedSnipToMain = async () => {
    if (!canvasRef.current || !hasSnip) return;
    try {
      const png = await cropCanvasPng(canvasRef.current, region);
      const imageDataUrl = await blobToDataUrl(png);
      await sendToMainWorkspace({
        openTool: 'ocr',
        imageDataUrl,
        runOcr: true,
        sourceTitle: snipTitle || state?.pageTitle || 'browser PDF / tab',
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const onTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const item = Array.from(e.clipboardData.items).find((i) => i.kind === 'file' && IMAGE_TYPES.includes(i.type));
    const file = item?.getAsFile();
    if (!file) return;
    e.preventDefault();
    void blobToDataUrl(file).then(async (url) => {
      await drawDataUrlToSnip(url, 'pasted screenshot');
      await runOcrInExtension(file);
    });
  };

  const point = (e: React.PointerEvent) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (!hasSnip || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = point(e);
    setRegion({ left: drag.current.x, top: drag.current.y, width: 0, height: 0 });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const p = point(e);
    const s = drag.current;
    setRegion({ left: Math.min(s.x, p.x), top: Math.min(s.y, p.y), width: Math.abs(p.x - s.x), height: Math.abs(p.y - s.y) });
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    setRegion((r) => (r.width < 0.01 || r.height < 0.01 ? WHOLE : r));
  };

  const starting = choosing || profile === null;
  const currentText = customText.trim() || loaded?.sourceText;
  const where = state?.copied
    ? 'The formula you copied'
    : state && state.count > 0
      ? `Equation ${state.index + 1} of ${state.count}${state.pageTitle ? ` on ${state.pageTitle}` : ''}`
      : '';

  const explanation = loaded && !starting && (
    <section key="explanation" className="explore-section" aria-labelledby="explore-h">
      <h2 id="explore-h">{(loaded.sourceText === state?.equation?.source.trim() && where) || loaded.tree.label}</h2>
      <p className="ss-hint">
        Copy a formula to explain it, or press M for the equation at the cursor. Alt+Shift+period and comma move to the next and
        previous one.
      </p>
      {simple ? (
        <StepExplorer key={loaded.key} tree={loaded.tree} module={equationModule} services={services} autoFocus warnings={loaded.warnings} />
      ) : (
        <Explorer
          key={loaded.key}
          tree={loaded.tree}
          module={equationModule}
          services={services}
          label={`Equation explorer: ${loaded.tree.label}`}
          autoFocus
          warnings={loaded.warnings}
          onHelp={() => setHelpOpen(true)}
        />
      )}
      {!isKnownEquation(loaded.tree) && (
        <AiGuess services={services} formula={String(loaded.tree.meta?.latex ?? loaded.tree.speech.normal)} spoken={loaded.tree.speech.normal} nearby={loaded.nearby} />
      )}
    </section>
  );

  const toolBox = !starting && (
    <section key="tools" className="ext-workspace-box" aria-labelledby={`${id}-box-h`}>
      <h2 id={`${id}-box-h`}>Type, paste, or snip from open PDF / tab</h2>
      <div className="input-actions">
        <button type="button" className="ss-button" disabled={busy || ocrBusy} onClick={() => void snipCurrentTab()}>
          Snip from this PDF / tab (OCR)
        </button>
        <button
          type="button"
          className="ss-button secondary"
          disabled={busy || ocrBusy}
          onClick={() => void sendToMainWorkspace({ openTool: 'ocr', sourceTitle: state?.pageTitle || undefined })}
        >
          Open Main OCR &amp; PDF Studio
        </button>
      </div>

      <div hidden={!hasSnip}>
        <p className="ss-hint">Drag a box over the equation in {snipTitle || 'this snapshot'}:</p>
        <div className="ext-snip-wrap">
          <div
            ref={stageRef}
            className="pdf-stage"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            aria-hidden="true"
          >
            <canvas ref={canvasRef} />
            <div
              className="pdf-region"
              style={{
                left: `${region.left * 100}%`,
                top: `${region.top * 100}%`,
                width: `${region.width * 100}%`,
                height: `${region.height * 100}%`,
              }}
            />
          </div>
        </div>
        <div className="input-actions">
          <button type="button" className="ss-button" disabled={ocrBusy || busy} onClick={() => void readCroppedSnipHere()}>
            {ocrBusy ? 'Reading OCR…' : 'Read snip here (OCR)'}
          </button>
          <button
            type="button"
            className="ss-button secondary"
            disabled={ocrBusy || busy}
            onClick={() => void sendCroppedSnipToMain()}
          >
            Send snip to Main Page with OCR
          </button>
        </div>
      </div>

      <label htmlFor={`${id}-text`} className="input-label">
        Type formula / STEM content (or Ctrl+V an equation screenshot)
      </label>
      <textarea
        id={`${id}-text`}
        rows={3}
        value={customText}
        onChange={(e) => setCustomText(e.target.value)}
        onPaste={onTextareaPaste}
        spellCheck={false}
        placeholder="Type e.g. x^2 + 3x = 5 or \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}, paste CSV/SPICE/DOT, or Ctrl+V an image…"
      />
      <div className="input-actions">
        <button
          type="button"
          className="ss-button"
          disabled={busy || ocrBusy || !customText.trim()}
          onClick={() => void parseEquationHere(customText, true)}
        >
          Explore here
        </button>
        <button
          type="button"
          className="ss-button secondary"
          disabled={busy || ocrBusy || !customText.trim()}
          onClick={() =>
            void sendToMainWorkspace({
              openTool: 'paste',
              text: customText,
              autoExplore: true,
              sourceTitle: state?.pageTitle || snipTitle || 'extension',
            })
          }
        >
          Work on Main Page
        </button>
      </div>
    </section>
  );

  if (!ready) return null;

  return (
    <>
      <header className="app-header">
        <h1>
          STEMSense <span className="tagline">equations on this page</span>
        </h1>
        <div className="header-actions">
          {!starting && (
            <>
              <button
                type="button"
                className="ss-button"
                onClick={() =>
                  void sendToMainWorkspace({
                    openTool: currentText ? 'paste' : 'ocr',
                    text: currentText,
                    autoExplore: !!currentText,
                    sourceTitle: state?.pageTitle || snipTitle || undefined,
                  })
                }
              >
                Open Main Page
              </button>
              <button type="button" className="ss-button secondary" onClick={() => setChoosing(true)}>
                Change mode
              </button>
            </>
          )}
          <button type="button" className="ss-button secondary" onClick={() => setSettingsOpen(true)}>
            Settings
          </button>
          {!starting && !simple && (
            <button type="button" className="ss-button secondary" onClick={() => setHelpOpen(true)}>
              Keyboard help
            </button>
          )}
        </div>
      </header>
      <main className="app-main">
        {starting && <StartPage services={services} onDone={() => setChoosing(false)} autoFocus={choosing} />}

        {!starting && state && state.count === 0 && !state.equation && !hasSnip && (
          <div className="app-info">
            I found no equations on this page. STEMSense reads MathML and the LaTeX kept by MathJax, KaTeX and Wikipedia. You can
            copy a formula like x^2 + 3x = 5, press <strong>Snip from this PDF / tab (OCR)</strong> above, or type directly in the box.
          </div>
        )}

        {!starting && state && state.count > 0 && (
          <div className="input-actions" role="group" aria-label="Equations on the page">
            <button
              type="button"
              className="ss-button secondary"
              disabled={busy}
              onClick={() => void request({ type: 'stemsense:step', delta: -1 })}
            >
              Previous equation
            </button>
            <button
              type="button"
              className="ss-button secondary"
              disabled={busy}
              onClick={() => void request({ type: 'stemsense:step', delta: 1 })}
            >
              Next equation
            </button>
            {state.list && state.list.length > 1 && (
              <label>
                Go to{' '}
                <select value={state.index} onChange={(e) => void request({ type: 'stemsense:goto', index: Number(e.target.value) })}>
                  {state.list.map((p, i) => (
                    <option key={i} value={i}>
                      {i + 1}. {p}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {error && <div className="app-error">{error}</div>}
        {info && <div className="app-info">{info}</div>}
        {!state && <p className="ss-hint">Looking for equations on this page…</p>}

        {/* Keyed, so moving the box below the explanation keeps a snip that is in it. */}
        {loaded ? [explanation, toolBox] : [toolBox]}
      </main>
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} services={services} moduleName="Equation" moduleActions={equationModule.actions} />
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} services={services} />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Panel services={services} />
  </StrictMode>,
);
