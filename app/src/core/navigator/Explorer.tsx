/**
 * Explorer: the universal navigator (plan.md §6.1). Renders any NavNode tree as a WAI-ARIA
 * tree with the full keyboard map, speech, earcons, link jumps, module actions, the module's
 * visual View and Controls, and a details panel. Used by both the web app and the extension.
 */
import { useCallback, useEffect, useId, useMemo, useReducer, useRef } from 'react';
import type { AppContext, StemModule } from '../module';
import { pageQuote, type NavLink, type NavNode, type Verbosity } from '../navnode';
import type { CoreServices } from '../services';
import { useSettings } from '../settings';
import { getAudioContext } from '../audio';
import { RESERVED_LETTERS } from '../keymap';
import { NavController, type NavOutcome } from './controller';
import { composeFocusText, composeSummary, composeTerseLabel } from './compose';
import '../core.css';

export interface ExplorerProps {
  tree: NavNode;
  /** Module that produced the tree: provides View, Controls and extra key actions. */
  module?: StemModule;
  services: CoreServices;
  /** Accessible name of the tree, e.g. "Equation explorer". */
  label: string;
  /** Move keyboard focus into the tree (and speak the root) when a new tree arrives. */
  autoFocus?: boolean;
  /** Non-fatal parse warnings to show and offer to the user. */
  warnings?: string[];
  onToggleVoice?(): void;
  onHelp?(): void;
  /** Called with the AppContext so the shell can reuse it (e.g. for voice commands). */
  onContext?(ctx: AppContext, controller: NavController): void;
}

/** DOM ids must be unique per explorer instance and valid as selectors. */
function domId(prefix: string, nodeId: string): string {
  return `${prefix}-${nodeId.replace(/[^a-zA-Z0-9_-]/g, (c) => `_${c.charCodeAt(0).toString(16)}`)}`;
}

function linkText(l: NavLink, i: number, n: number): string {
  return `Link ${i + 1} of ${n}: ${l.label}`;
}

export function Explorer(props: ExplorerProps) {
  const { tree, module, services, label, autoFocus = false, warnings = [], onToggleVoice, onHelp, onContext } = props;
  const settings = useSettings(services.settings);
  const [version, bump] = useReducer((x: number) => x + 1, 0);
  const controller = useMemo(() => new NavController(tree), [tree]);
  const prefix = useId().replace(/:/g, '');
  const itemRefs = useRef(new Map<string, HTMLLIElement>());
  const treeRef = useRef<HTMLUListElement>(null);
  /** Set when the next render must move DOM focus to the focused item. */
  const focusDom = useRef(false);
  /** Set while we move DOM focus ourselves, so onFocus doesn't speak twice. */
  const programmatic = useRef(false);

  const speakFocus = useCallback(
    (prefixMsg?: string, verbosity?: Verbosity) => {
      const s = services.settings.get();
      const n = controller.focused;
      const pos = controller.position(n.id);
      const text = composeFocusText(n, {
        verbosity: verbosity ?? s.verbosity,
        index: pos.index,
        count: pos.count,
        announcePosition: s.announcePosition,
      });
      if (s.outputMode === 'voice') services.speech.speak(prefixMsg ? `${prefixMsg}. ${text}` : text);
      // Screen-reader mode: moving DOM focus makes the screen reader read the aria-label.
      // Only an explicit re-read (verbosity keys, Space) needs the live region.
      else if (verbosity) services.speech.speak(text);
    },
    [controller, services],
  );

  const apply = useCallback(
    (o: NavOutcome) => {
      if (o.earcon) services.earcons.play(o.earcon);
      if (o.moved) {
        focusDom.current = true;
        bump();
        speakFocus(o.message);
      } else {
        if (o.message) services.speech.speak(o.message);
        bump();
      }
    },
    [services, speakFocus],
  );

  const ctx = useMemo<AppContext>(
    () => ({
      speak: (t) => services.speech.speak(t),
      speakQueued: (t) => services.speech.speakQueued(t),
      stopSpeech: () => services.speech.stop(),
      earcon: (n) => services.earcons.play(n),
      focus: (id) => {
        if (controller.focusOn(id)) {
          focusDom.current = true;
          bump();
          speakFocus();
        }
      },
      audio: () => getAudioContext(),
      onStopAll: (l) => services.onStopAll(l),
    }),
    [controller, services, speakFocus],
  );

  useEffect(() => {
    onContext?.(ctx, controller);
  }, [ctx, controller, onContext]);

  // New tree: optionally take focus and announce it.
  useEffect(() => {
    if (autoFocus) {
      focusDom.current = true;
      bump();
      speakFocus();
      services.speech.speakNotes(warnings);
    }
    // Only when the tree itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller]);

  // Move DOM focus after render when navigation asked for it.
  useEffect(() => {
    if (!focusDom.current) return;
    focusDom.current = false;
    const el = itemRefs.current.get(controller.focusedId);
    if (el && document.activeElement !== el) {
      programmatic.current = true;
      el.focus();
      programmatic.current = false;
    }
  });

  // Global "stop everything": Ctrl alone (screen-reader convention) or Ctrl+Shift+S.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const loneCtrl = e.key === 'Control' && !e.shiftKey && !e.altKey && !e.metaKey && !e.repeat;
      const combo = e.ctrlKey && e.shiftKey && (e.key === 'S' || e.key === 's');
      if (loneCtrl || combo) {
        if (combo) e.preventDefault();
        services.stopAll();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [services]);

  const openHelp = useCallback(() => {
    if (onHelp) onHelp();
    else services.speech.speak('Help is not available here.');
  }, [onHelp, services]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const k = e.key;
    if (e.altKey || e.metaKey || e.ctrlKey) return; // leave browser and screen-reader shortcuts alone
    // A modifier pressed on its own (e.g. Shift before Shift+Tab) must not change anything.
    if (k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta' || k === 'CapsLock' || k === 'NumLock') return;

    // Link list mode (plan.md §6.1: L, then Tab to cycle, Enter to follow).
    if (controller.linkCursor !== null) {
      const links = controller.links();
      if (k === 'Tab' || k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        const dir = (k === 'Tab' && e.shiftKey) || k === 'ArrowUp' ? -1 : 1;
        const l = controller.cycleLink(dir);
        if (l) {
          services.earcons.play('tick');
          services.speech.speak(linkText(l, controller.linkCursor ?? 0, links.length));
        }
        bump();
        return;
      }
      if (k === 'Enter') {
        e.preventDefault();
        apply(controller.followLink());
        return;
      }
      if (k === 'Escape') {
        e.preventDefault();
        controller.closeLinks();
        services.speech.speak('Links closed');
        bump();
        return;
      }
      controller.closeLinks();
      bump();
    }

    const lower = k.length === 1 ? k.toLowerCase() : k;
    switch (k) {
      case 'ArrowDown':
        e.preventDefault();
        return apply(controller.next());
      case 'ArrowUp':
        e.preventDefault();
        return apply(controller.prev());
      case 'ArrowRight':
      case 'Enter':
        e.preventDefault();
        return apply(controller.into());
      case 'ArrowLeft':
      case 'Escape':
        e.preventDefault();
        return apply(controller.out());
      case 'Home':
        e.preventDefault();
        return apply(controller.first());
      case 'End':
        e.preventDefault();
        return apply(controller.last());
      case ' ':
        e.preventDefault();
        speakFocus(undefined, services.settings.get().verbosity);
        return;
      case '1':
      case '2':
      case '3':
        e.preventDefault();
        speakFocus(undefined, k === '1' ? 'brief' : k === '2' ? 'normal' : 'verbose');
        return;
      case '+':
      case '=': {
        e.preventDefault();
        const rate = Math.min(2.5, Math.round((services.settings.get().rate + 0.1) * 10) / 10);
        services.settings.set({ rate });
        services.speech.speak(rate >= 2.5 ? 'Fastest' : `Faster, ${rate}`);
        return;
      }
      case '-':
      case '_': {
        e.preventDefault();
        const rate = Math.max(0.5, Math.round((services.settings.get().rate - 0.1) * 10) / 10);
        services.settings.set({ rate });
        services.speech.speak(rate <= 0.5 ? 'Slowest' : `Slower, ${rate}`);
        return;
      }
      case '?':
        e.preventDefault();
        openHelp();
        return;
    }

    if (RESERVED_LETTERS.has(lower)) {
      e.preventDefault();
      switch (lower) {
        case 's':
          services.speech.speak(composeSummary(controller.focused));
          return;
        case 'l': {
          const o = controller.openLinks();
          if (controller.linkCursor === null) return apply(o);
          const links = controller.links();
          services.earcons.play('enter');
          services.speech.speak(
            `${links.length === 1 ? '1 link' : `${links.length} links`}. ${linkText(links[0], 0, links.length)}. Tab for next, Enter to follow, Escape to close.`,
          );
          bump();
          return;
        }
        case 'b':
          return apply(controller.back());
        case 'v':
          if (onToggleVoice) onToggleVoice();
          else services.speech.speak('Voice commands are not available here.');
          return;
        case 'n': {
          const on = !services.settings.get().ndMode;
          services.settings.set({ ndMode: on });
          services.speech.speak(on ? 'Focus reading mode on' : 'Focus reading mode off');
          return;
        }
      }
    }

    // Module actions (e.g. "p" to play a plot).
    const action = module?.actions?.find((a) => a.key === k && (!a.appliesTo || a.appliesTo(controller.focused, tree)));
    if (action) {
      e.preventDefault();
      Promise.resolve(action.run(controller.focused, tree, ctx)).catch((err: unknown) => {
        services.earcons.play('error');
        services.speech.speak(`${action.label} failed: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
  };

  const onItemFocus = (id: string) => (e: React.FocusEvent<HTMLLIElement>) => {
    if (e.target !== e.currentTarget) return; // bubbled from a descendant item
    if (programmatic.current) return;
    if (controller.focusedId !== id) {
      controller.focusOn(id);
      bump();
    }
    // Focus arrived from outside the tree (Tab in, click): announce where we are.
    const from = e.relatedTarget as Node | null;
    if (!from || !treeRef.current?.contains(from)) speakFocus();
  };

  const onItemClick = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    if (controller.focusedId !== id) {
      controller.focusOn(id);
      focusDom.current = true;
      bump();
      speakFocus();
    }
  };

  const onToggleClick = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    controller.toggle(id);
    focusDom.current = true;
    bump();
  };

  const selectFromView = useCallback(
    (id: string) => {
      if (!controller.has(id)) return;
      controller.focusOn(id);
      focusDom.current = true;
      bump();
      speakFocus();
    },
    [controller, speakFocus],
  );

  /**
   * Flat WAI-ARIA tree: every visible item is a direct child of the tree, with aria-level /
   * aria-posinset / aria-setsize giving the structure. Each item then contains only its own
   * row, so its visible text and its accessible name always match (WCAG 2.5.3, voice control).
   * Decorative extras (brief reading, link count) are drawn with CSS from data attributes.
   */
  const visibleRows: Array<{ n: NavNode; level: number; index: number; count: number }> = [];
  const collect = (n: NavNode, level: number, index: number, count: number) => {
    visibleRows.push({ n, level, index, count });
    if (n.children.length > 0 && controller.expanded.has(n.id)) {
      n.children.forEach((c, i) => collect(c, level + 1, i, n.children.length));
    }
  };
  collect(tree, 1, 0, 1);

  const renderItem = ({ n, level, index, count }: (typeof visibleRows)[number]) => {
    const hasKids = n.children.length > 0;
    const expanded = hasKids && controller.expanded.has(n.id);
    const focused = controller.focusedId === n.id;
    const ariaLabel =
      settings.outputMode === 'screenreader'
        ? composeFocusText(n, { verbosity: settings.verbosity, index, count, announcePosition: settings.announcePosition })
        : composeTerseLabel(n, { index, count });
    const showBrief = settings.verbosity !== 'brief' && n.speech.brief.toLowerCase() !== n.label.toLowerCase();
    const linkCount = n.links?.length ?? 0;
    return (
      <li
        key={n.id}
        id={domId(prefix, n.id)}
        role="treeitem"
        aria-level={level}
        aria-setsize={count}
        aria-posinset={index + 1}
        aria-expanded={hasKids ? expanded : undefined}
        aria-label={ariaLabel}
        tabIndex={focused ? 0 : -1}
        className={`nav-item${focused ? ' is-focused' : ''}`}
        style={{ paddingLeft: `${(level - 1) * 1.1}rem` }}
        data-kind={n.kind}
        ref={(el) => {
          if (el) itemRefs.current.set(n.id, el);
          else itemRefs.current.delete(n.id);
        }}
        onFocus={onItemFocus(n.id)}
        onClick={onItemClick(n.id)}
      >
        <div className="nav-row">
          <span
            className={`nav-twisty${hasKids ? (expanded ? ' is-open' : ' is-closed') : ' is-leaf'}`}
            aria-hidden="true"
            onClick={hasKids ? onToggleClick(n.id) : undefined}
          />
          <span className="nav-label">{n.label}</span>
          {showBrief && <span className="nav-brief" aria-hidden="true" data-text={n.speech.brief} />}
          {linkCount > 0 && <span className="nav-badge" aria-hidden="true" data-text={`⇄ ${linkCount}`} />}
        </div>
      </li>
    );
  };

  const focusedNode = controller.focused;
  const links = controller.linkCursor !== null ? controller.links() : [];
  const View = module?.View;
  const Controls = module?.Controls;
  void version; // re-render trigger

  return (
    <div className={`explorer${settings.ndMode ? ' is-nd' : ''}`}>
      <div className={`explorer-main${View ? ' has-view' : ''}`}>
        <div className="explorer-tree-panel">
          <ul role="tree" aria-label={label} className="nav-tree" ref={treeRef} onKeyDown={onKeyDown}>
            {visibleRows.map(renderItem)}
          </ul>
          {links.length > 0 && (
            <div className="nav-links" aria-hidden="true">
              <p className="nav-links-title">Links from {focusedNode.label}</p>
              <ol>
                {links.map((l, i) => (
                  <li key={`${l.targetId}-${i}`} className={i === controller.linkCursor ? 'is-current' : ''}>
                    {l.label}
                  </li>
                ))}
              </ol>
              <p className="nav-links-hint">Tab: next · Enter: follow · Esc: close</p>
            </div>
          )}
        </div>
        {View && (
          <div className="explorer-view">
            <View tree={tree} focusedId={controller.focusedId} onSelect={selectFromView} ctx={ctx} />
          </div>
        )}
      </div>
      {Controls && (
        <div className="explorer-controls">
          <Controls tree={tree} focusedId={controller.focusedId} onSelect={selectFromView} ctx={ctx} />
        </div>
      )}
      <DetailPanel node={focusedNode} nd={settings.ndMode} prefix={prefix} />
      {warnings.length > 0 && (
        <section className="explorer-warnings" aria-labelledby={`${prefix}-warn`}>
          <h3 id={`${prefix}-warn`}>Notes about this input</h3>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function DetailPanel({ node: n, nd, prefix }: { node: NavNode; nd: boolean; prefix: string }) {
  // The full reading often ends with the summary; don't show the same words twice.
  const summary = n.summary && (nd || !n.speech.verbose.includes(n.summary)) ? <p className="detail-summary">{n.summary}</p> : null;
  return (
    <section className="explorer-detail" aria-labelledby={`${prefix}-detail`}>
      <h3 id={`${prefix}-detail`}>
        Current item: <span className="detail-label">{n.label}</span>
      </h3>
      {nd && summary}
      <p className="detail-speech">{n.speech.verbose}</p>
      {!nd && summary}
      {typeof pageQuote(n) === 'string' && (
        <p className="from-page">
          <strong>From this page:</strong> “{pageQuote(n)}”
        </p>
      )}
    </section>
  );
}
