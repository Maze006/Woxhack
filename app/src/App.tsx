import { useCallback, useEffect, useRef, useState } from 'react';
import { useApplyAppearance } from './core/appearance';
import { AiGuess } from './core/components/AiGuess';
import { HelpDialog } from './core/components/HelpDialog';
import { SettingsPanel } from './core/components/SettingsPanel';
import { StartPage } from './core/components/StartPage';
import { ParseError, type ModuleId, type ModuleInput, type StemModule } from './core/module';
import type { NavNode } from './core/navnode';
import { Explorer } from './core/navigator/Explorer';
import { StepExplorer } from './core/navigator/StepExplorer';
import type { CoreServices } from './core/services';
import { useSettings } from './core/settings';
import { isKnownEquation } from './modules/equation';
import { detectModule, getModule, modules } from './modules/registry';
import type { AppContext } from './core/module';
import type { NavController } from './core/navigator/controller';
import { ExportBar } from './ui/ExportBar';
import { InputPanel } from './ui/InputPanel';
import { useVoice } from './ui/useVoice';
import { welcomeTree } from './ui/welcome';
import './ui/app.css';

interface Loaded {
  tree: NavNode;
  module?: StemModule;
  warnings: string[];
  input?: ModuleInput;
  /** Bumped on every load so the explorer resets even for an identical tree. */
  key: number;
}

export default function App({ services }: { services: CoreServices }) {
  useApplyAppearance(services);
  const settings = useSettings(services.settings);
  /** Saved settings arrive asynchronously; wait, so the start page never flashes by. */
  const [ready, setReady] = useState(false);
  /** The user asked to pick again. */
  const [choosing, setChoosing] = useState(false);
  const [inputOpen, setInputOpen] = useState(true);
  const inputRef = useRef<HTMLDivElement>(null);
  /** Set when the next render should move focus to the "open" panel's heading. */
  const focusInput = useRef(false);
  const [loaded, setLoaded] = useState<Loaded>({ tree: welcomeTree, warnings: [], key: 0 });
  const [autoFocus, setAutoFocus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const loadCounter = useRef(0);

  const explore = useCallback(
    async (input: ModuleInput, kind: ModuleId | 'auto', opts: { quiet?: boolean } = {}) => {
      const mod = kind === 'auto' ? detectModule(input) : getModule(kind);
      if (!mod) {
        const msg =
          modules.length === 0
            ? 'No content types are available yet.'
            : 'I could not tell what kind of content this is. Choose its type from the Type list and try again.';
        setError(msg);
        services.earcons.play('error');
        services.speech.speak(msg);
        return;
      }
      setBusy(true);
      setError(null);
      setInfo(null);
      try {
        const result = await mod.parse({ ...input, options: { ...input.options, mathStyle: services.settings.get().mathStyle } });
        loadCounter.current += 1;
        setLoaded({ tree: result.tree, module: mod, warnings: result.warnings, input, key: loadCounter.current });
        setAutoFocus(!opts.quiet);
        if (!opts.quiet) setInputOpen(false);
        if (!opts.quiet) services.earcons.play('success');
      } catch (e) {
        const msg =
          e instanceof ParseError
            ? `${mod.name} could not be read${e.line ? ` (line ${e.line})` : ''}: ${e.message}`
            : `Something went wrong reading this ${mod.name.toLowerCase()}: ${e instanceof Error ? e.message : String(e)}`;
        setError(msg);
        services.earcons.play('error');
        services.speech.speak(msg);
        if (!(e instanceof ParseError)) console.error(e);
      } finally {
        setBusy(false);
      }
    },
    [services],
  );

  useEffect(() => {
    void services.settings.whenReady().then(() => setReady(true));
  }, [services]);

  useEffect(() => {
    if (!focusInput.current) return;
    focusInput.current = false;
    inputRef.current?.querySelector('h2')?.focus();
  });

  // Re-read equations when the maths reading style changes (subscribe to the settings store).
  const loadedRef = useRef(loaded);
  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);
  useEffect(() => {
    let lastStyle = services.settings.get().mathStyle;
    return services.settings.subscribe(() => {
      const style = services.settings.get().mathStyle;
      if (style === lastStyle) return;
      lastStyle = style;
      const cur = loadedRef.current;
      if (cur.module?.id === 'equation' && cur.input) void explore(cur.input, 'equation', { quiet: true });
    });
  }, [services, explore]);

  // Ctrl+Enter in the paste box explores; "?" anywhere outside text fields opens help.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === 'Enter' && e.ctrlKey && t?.tagName === 'TEXTAREA') {
        e.preventDefault();
        (t.closest('form') as HTMLFormElement | null)?.requestSubmit();
      } else if (e.key === '?' && !typing && services.settings.get().profile === 'listen' && !t?.closest('[role="tree"]')) {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [services]);

  // Voice commands act on whatever the explorer is showing.
  const explorerRef = useRef<{ ctx: AppContext; controller: NavController } | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const getVoiceTarget = useCallback(() => {
    const e = explorerRef.current;
    if (!e) return null;
    const cur = loadedRef.current;
    return {
      ctx: e.ctx,
      controller: e.controller,
      tree: cur.tree,
      module: cur.module,
      root: sectionRef.current,
      openHelp: () => setHelpOpen(true),
    };
  }, []);
  const voice = useVoice(services, getVoiceTarget);
  const onContext = useCallback((ctx: AppContext, controller: NavController) => {
    explorerRef.current = { ctx, controller };
  }, []);

  const simple = settings.profile === 'reading' || settings.profile === 'steps';
  const starting = choosing || settings.profile === null;

  const chosen = () => {
    const s = services.settings.get();
    const open = loadedRef.current.module !== undefined;
    setChoosing(false);
    setAutoFocus(open);
    focusInput.current = !open;
    services.speech.speak(open ? 'Saved.' : s.profile === 'listen' ? 'Saved. Now open something. There are examples to try.' : 'Saved. Now pick something to open.');
  };

  if (!ready) return null;

  const treeLabel = loaded.module ? `${loaded.module.name} explorer` : 'Getting started tour';

  return (
    <>
      {!starting && (
        <a className="skip-link" href="#explore">
          Skip to explorer
        </a>
      )}
      <header className="app-header">
        <h1>
          STEMSense <span className="tagline">explore STEM by ear</span>
        </h1>
        <div className="header-actions">
          {!starting && (
            <button
              type="button"
              className="ss-button secondary"
              onClick={() => {
                services.stopAll();
                if (voice.listening) voice.toggle();
                setChoosing(true);
              }}
            >
              Change mode
            </button>
          )}
          {!starting && !simple && voice.supported && (
            <button
              type="button"
              className={`ss-button secondary${voice.listening ? ' is-listening' : ''}`}
              aria-pressed={voice.listening}
              aria-keyshortcuts="V"
              onClick={voice.toggle}
            >
              {voice.listening ? 'Voice commands: listening' : 'Voice commands'}
            </button>
          )}
          <button type="button" className="ss-button secondary" onClick={() => setSettingsOpen(true)}>
            Settings
          </button>
          {!starting && !simple && (
            <button type="button" className="ss-button secondary" onClick={() => setHelpOpen(true)} aria-keyshortcuts="?">
              Keyboard help
            </button>
          )}
        </div>
      </header>
      <main className="app-main">
        {starting && <StartPage services={services} onDone={chosen} autoFocus={choosing} />}
        {/* Kept mounted while hidden, so pasted work is still there when it opens again. */}
        <div ref={inputRef} hidden={starting || !inputOpen}>
          <InputPanel
            simple={simple}
            modules={modules}
            busy={busy}
            onExplore={(input, kind) => void explore(input, kind)}
            onStatus={(message, kind) => {
              // Spoken through the speech engine (voice or live region), so the boxes below are
              // deliberately not live regions: that would announce everything twice.
              if (kind === 'error') {
                setInfo(null);
                setError(message);
                services.earcons.play('error');
              } else {
                setError(null);
                setInfo(message);
              }
              services.speech.speak(message);
            }}
          />
        </div>
        {!starting && !inputOpen && (
          <div>
            <button
              type="button"
              className="ss-button secondary"
              onClick={() => {
                services.stopAll();
                focusInput.current = true;
                setInputOpen(true);
              }}
            >
              Open something else
            </button>
          </div>
        )}
        {/* Not a live region: the same words are spoken, or announced, by the speech engine. */}
        {!starting && !simple && voice.listening && (
          <div className="voice-bar">
            <strong>Listening.</strong> {voice.heard ? <>I heard: “{voice.heard}”</> : 'Say: next, previous, go inside, back, repeat, summary or stop.'}
          </div>
        )}
        {!starting && !simple && voice.problem && (
          <div className="app-error">
            {voice.problem}{' '}
            <button type="button" className="ss-button secondary" onClick={voice.dismiss}>
              Close
            </button>
          </div>
        )}
        {!starting && error && <div className="app-error">{error}</div>}
        {!starting && info && <div className="app-info">{info}</div>}
        {!starting && simple && loaded.module && (
          <section id="explore" className="explore-section" aria-label={loaded.tree.label} tabIndex={-1}>
            <StepExplorer key={loaded.key} tree={loaded.tree} module={loaded.module} services={services} autoFocus={autoFocus} warnings={loaded.warnings} />
          </section>
        )}
        {!starting && loaded.module?.id === 'equation' && loaded.tree.kind === 'equation' && !isKnownEquation(loaded.tree) && (
          <AiGuess services={services} formula={String(loaded.tree.meta?.latex ?? loaded.tree.speech.normal)} spoken={loaded.tree.speech.normal} />
        )}
        {!starting && !simple && (
          <section id="explore" ref={sectionRef} className="explore-section" aria-labelledby="explore-h" tabIndex={-1}>
            <h2 id="explore-h">{loaded.module ? `Exploring: ${loaded.tree.label}` : 'Getting started'}</h2>
            <p className="ss-hint">
              Move into the tree below with Tab, then use the arrow keys. Press ? for all keys.
            </p>
            <Explorer
              key={loaded.key}
              tree={loaded.tree}
              module={loaded.module}
              services={services}
              label={treeLabel}
              autoFocus={autoFocus}
              warnings={loaded.warnings}
              onHelp={() => setHelpOpen(true)}
              onToggleVoice={voice.toggle}
              onContext={onContext}
            />
            {loaded.module && <ExportBar tree={loaded.tree} services={services} />}
          </section>
        )}
      </main>
      <HelpDialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        services={services}
        moduleName={loaded.module?.name}
        moduleActions={loaded.module?.actions}
      />
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} services={services} />
    </>
  );
}
