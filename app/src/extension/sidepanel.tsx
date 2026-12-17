/// <reference types="chrome" />
/**
 * Extension side panel (P8): explores the equation the user picked on the page with the same
 * navigator, speech and braille as the web app. Locale files come from the extension itself.
 */
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '../ui/base.css';
import '../ui/app.css';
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
import equationModule, { isKnownEquation, setSreBasePath } from '../modules/equation';
import { STATE_KEY, type EquationReply, type EquationRequest, type PanelState } from './messages';
import { addDefinitions } from '../modules/equation/context';
import { looksLikeFormula } from '../modules/equation/plain';
import { followActiveTab, isQuickKey } from './panel-link';
import { chromeBackend, onStoredSettingsChange } from './settings-sync';

setSreBasePath(chrome.runtime.getURL('sre/mathmaps'));
const services = createCoreServices(chromeBackend);
onStoredSettingsChange(() => void services.settings.reload());

interface Loaded {
  tree: NavNode;
  warnings: string[];
  key: number;
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

function Panel({ services }: { services: CoreServices }) {
  useApplyAppearance(services);
  const { profile } = useSettings(services.settings);
  const simple = profile === 'reading' || profile === 'steps';
  const [ready, setReady] = useState(false);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    void services.settings.whenReady().then(() => setReady(true));
  }, [services]);
  const [state, setState] = useState<PanelState | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const request = useCallback(async (req: EquationRequest, tabId?: number) => {
    const id = tabId ?? state?.tabId ?? (await activeTabId());
    if (id === undefined) return;
    const reply = (await chrome.runtime.sendMessage({ type: 'stemsense:panel', tabId: id, req })) as EquationReply | null;
    if (!reply) setState({ index: -1, count: 0, equation: null, pageTitle: '', tabId: id, at: Date.now() });
  }, [state?.tabId]);

  // M explores the equation at the cursor; copying a formula on the page, or pasting one here
  // (from a PDF, say), explains it.
  useEffect(() => {
    const explore = (tabId?: number) => void request({ type: 'stemsense:current' }, tabId);
    const explain = (text: string, count: number, tabId: number, nearby?: string) =>
      void chrome.storage.session.set({
        [STATE_KEY]: { index: -1, count, equation: { source: text, format: 'latex' }, pageTitle: '', tabId, at: Date.now(), copied: true, nearby } satisfies PanelState,
      });
    const stop = followActiveTab((m, tabId) => {
      if (m.type === 'explore') explore(tabId);
      else if (m.copied.type === 'equation') void request({ type: 'stemsense:goto', index: m.copied.index }, tabId);
      else explain(m.copied.text, m.count, tabId, m.nearby);
    });
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text/plain').trim() ?? '';
      if (looksLikeFormula(text)) void activeTabId().then((id) => explain(text, 0, id ?? -1));
      else if (text) services.speech.speak('That does not look like a formula.');
    };
    document.addEventListener('paste', onPaste);
    const onKey = (e: KeyboardEvent) => {
      if (!isQuickKey(e)) return;
      e.preventDefault();
      explore();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      stop();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('paste', onPaste);
    };
  }, [request, services]);

  // The background worker writes the chosen equation to session storage; follow it.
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
    // Runs once, when the panel opens.
  }, []);

  useEffect(() => {
    const eq = state?.equation;
    if (!eq) {
      setLoaded(null);
      return;
    }
    let live = true;
    setBusy(true);
    setError(null);
    equationModule
      .parse({ text: eq.source, options: { mathStyle: services.settings.get().mathStyle, plainText: state.copied } })
      .then((r) => {
        if (!live) return;
        const { tree, found } = addDefinitions(r.tree, state.nearby ?? '');
        const letters = listJoin(found.map((d) => d.symbol));
        const note = found.length > 0 ? [`This page says what ${letters} ${found.length > 1 ? 'mean' : 'means'}. Look under Variables.`] : [];
        setLoaded({ tree, warnings: [...r.warnings, ...note], key: state.at });
      })
      .catch((e: unknown) => {
        if (!live) return;
        const msg = e instanceof ParseError ? `This equation could not be read: ${e.message}` : `Something went wrong: ${(e as Error).message}`;
        setError(msg);
        setLoaded(null);
        services.earcons.play('error');
        services.speech.speak(msg);
      })
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [state, services]);

  const starting = choosing || profile === null;
  const where = state?.copied ? 'The formula you copied' : state && state.count > 0 ? `Equation ${state.index + 1} of ${state.count}${state.pageTitle ? ` on ${state.pageTitle}` : ''}` : '';

  if (!ready) return null;

  return (
    <>
      <header className="app-header">
        <h1>
          STEMSense <span className="tagline">equations on this page</span>
        </h1>
        <div className="header-actions">
          {!starting && (
            <button type="button" className="ss-button secondary" onClick={() => setChoosing(true)}>
              Change mode
            </button>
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
        {state && state.count === 0 && !state.equation && (
          <div className="app-info">
            I found no equations on this page. STEMSense reads MathML and the LaTeX kept by MathJax, KaTeX and Wikipedia. You can also
            copy a formula, like x^2 + 3x = 5, and I will explain it.
          </div>
        )}
        {state && state.count > 0 && (
          <div className="input-actions" role="group" aria-label="Equations on the page">
            <button type="button" className="ss-button secondary" disabled={busy} onClick={() => void request({ type: 'stemsense:step', delta: -1 })}>
              Previous equation
            </button>
            <button type="button" className="ss-button secondary" disabled={busy} onClick={() => void request({ type: 'stemsense:step', delta: 1 })}>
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
        {!state && <p className="ss-hint">Looking for equations on this page…</p>}
        {loaded && !starting && (
          <section className="explore-section" aria-labelledby="explore-h">
            <h2 id="explore-h">{where || loaded.tree.label}</h2>
            <p className="ss-hint">Copy a formula to explain it, or press M for the equation at the cursor. Alt+Shift+period and comma move to the next and previous one.</p>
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
              <AiGuess services={services} formula={String(loaded.tree.meta?.latex ?? loaded.tree.speech.normal)} spoken={loaded.tree.speech.normal} nearby={state?.nearby} />
            )}
          </section>
        )}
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
