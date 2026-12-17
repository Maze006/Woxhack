/**
 * Step-by-step screen for the "Easy reading" and "One step at a time" profiles. It walks the same
 * tree as the Explorer, but shows one part as a card: the diagram, two short sentences and big
 * buttons. Speech only ever starts from something the user pressed.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AppContext, StemModule } from '../module';
import { findById, pageQuote, type NavNode } from '../navnode';
import type { CoreServices } from '../services';
import { useSettings } from '../settings';
import { getAudioContext } from '../audio';
import { currentPart, framesTo, hasMore, partsOf, shortText, type Frame } from './steps';
import '../core.css';

export interface StepExplorerProps {
  tree: NavNode;
  module?: StemModule;
  services: CoreServices;
  /** Move focus to the first part and, with voice on, read it. */
  autoFocus?: boolean;
  warnings?: string[];
}

export function StepExplorer({ tree, module, services, autoFocus = false, warnings = [] }: StepExplorerProps) {
  const settings = useSettings(services.settings);
  const id = useId();
  const headRef = useRef<HTMLHeadingElement>(null);
  const [frames, setFrames] = useState<Frame[]>(() => framesTo(tree, tree.id));
  const [cameFrom, setCameFrom] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [range, setRange] = useState<[number, number] | null>(null);

  const oneAtATime = settings.profile === 'steps';
  const voiceOn = settings.outputMode === 'voice';
  const frame = frames[frames.length - 1];
  const parts = partsOf(tree, frame.containerId);
  const part = currentPart(tree, frames);
  const container = frames.length > 1 ? findById(tree, frame.containerId) : null;
  const last = frame.index >= parts.length - 1;

  useEffect(
    () =>
      services.speech.onSpeakingChange((s) => {
        setSpeaking(s);
        if (!s) setRange(null);
      }),
    [services],
  );

  const read = useCallback(
    (n: NavNode) => {
      setRange(null);
      const text = shortText(n);
      const lead = `${n.label}. `;
      services.speech.speakTracked(lead + text, (r) =>
        // Only the sentence is highlighted, not the title before it.
        setRange(r && r[1] > lead.length ? [Math.max(0, r[0] - lead.length), r[1] - lead.length] : null),
      );
    },
    [services],
  );

  const go = useCallback(
    (next: Frame[]) => {
      setFrames(next);
      setMore(false);
      read(currentPart(tree, next));
    },
    [read, tree],
  );
  const goTo = useCallback((nodeId: string) => go(framesTo(tree, nodeId)), [go, tree]);
  const move = (index: number) => {
    setCameFrom(null);
    go([...frames.slice(0, -1), { ...frame, index }]);
  };

  const ctx = useMemo<AppContext>(
    () => ({
      speak: (t) => services.speech.speak(t),
      speakQueued: (t) => services.speech.speakQueued(t),
      stopSpeech: () => services.speech.stop(),
      earcon: (n) => services.earcons.play(n),
      focus: goTo,
      audio: () => getAudioContext(),
      onStopAll: (l) => services.onStopAll(l),
    }),
    [goTo, services],
  );

  useEffect(() => {
    if (!autoFocus) return;
    headRef.current?.focus();
    read(tree);
    services.speech.speakNotes(warnings);
    // Only when a new tree is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Control' && !e.repeat) services.stopAll();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [services]);

  const onArrow = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (e.key === 'ArrowRight' && !last) move(frame.index + 1);
    else if (e.key === 'ArrowLeft' && frame.index > 0) move(frame.index - 1);
    else return;
    e.preventDefault();
  };

  const text = shortText(part);
  const inside = part.id === tree.id ? [] : partsOf(tree, part.id);
  const links = (part.links ?? []).filter((l) => findById(tree, l.targetId));
  const play = part.sonify || tree.sonify ? module?.actions?.find((a) => a.key === 'p') : undefined;
  const View = module?.View;
  const Controls = module?.Controls;
  const colour = typeof part.meta?.variableKey === 'string' ? ` ss-var-${(container?.children.indexOf(part) ?? 0) % 6}` : '';

  return (
    // The arrow keys are a shortcut for the Back and Next buttons inside.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className={`steps${oneAtATime ? ' one-at-a-time' : ''}`} onKeyDown={onArrow}>
      {View && (
        <div className="steps-view">
          <View tree={tree} focusedId={part.id} onSelect={goTo} ctx={ctx} />
        </div>
      )}

      <section className="steps-card" aria-labelledby={`${id}-h`}>
        <p className="steps-count">
          Part {frame.index + 1} of {parts.length}
          {container ? `, inside ${container.label}` : ''}
        </p>
        <div className="steps-bar" aria-hidden="true">
          {parts.map((p, i) => (
            <span key={p.id} className={i <= frame.index ? 'is-done' : ''} />
          ))}
        </div>
        <h3 id={`${id}-h`} ref={headRef} tabIndex={-1} className={`steps-title${colour}`}>
          {part.label}
        </h3>
        <p className="steps-text">
          {range ? (
            <>
              {text.slice(0, range[0])}
              <mark>{text.slice(range[0], range[1])}</mark>
              {text.slice(range[1])}
            </>
          ) : (
            text
          )}
        </p>

        {typeof pageQuote(part) === 'string' && (
          <p className="from-page">
            <strong>From this page:</strong> “{pageQuote(part)}”
          </p>
        )}

        <div className="steps-tools">
          {voiceOn && (
            <button type="button" className="ss-button secondary" onClick={() => (speaking ? services.stopAll() : read(part))}>
              {speaking ? 'Stop' : 'Hear it again'}
            </button>
          )}
          {play && (
            <button type="button" className="ss-button secondary" onClick={() => void play.run(part, tree, ctx)}>
              Play the curve
            </button>
          )}
          {inside.length > 0 && (
            <button type="button" className="ss-button secondary" onClick={() => go([...frames, { containerId: part.id, index: 0 }])}>
              Look inside ({inside.length})
            </button>
          )}
          {hasMore(part) && (
            <button type="button" className="ss-button secondary" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? 'Less' : 'More detail'}
            </button>
          )}
        </div>
        {more && <p className="steps-more">{part.speech.verbose}</p>}

        {links.length > 0 && (
          <div className="steps-links" role="group" aria-label="Follow a connection">
            {links.map((l, i) => (
              <button
                key={`${l.targetId}-${i}`}
                type="button"
                className="ss-button secondary"
                onClick={() => {
                  setCameFrom(part.id);
                  goTo(l.targetId);
                }}
              >
                {l.label.charAt(0).toUpperCase() + l.label.slice(1)}
              </button>
            ))}
          </div>
        )}

        <div className="steps-nav">
          <button type="button" className="ss-button secondary" aria-disabled={frame.index === 0} onClick={() => frame.index > 0 && move(frame.index - 1)}>
            Back
          </button>
          {last ? (
            <button type="button" className="ss-button" onClick={() => (container ? go(frames.slice(0, -1)) : move(0))}>
              {container ? `Done: back to ${container.label}` : 'All done. Start again'}
            </button>
          ) : (
            <button type="button" className="ss-button" onClick={() => move(frame.index + 1)}>
              Next
            </button>
          )}
        </div>
        {((container && !last) || cameFrom) && (
          <div className="steps-out">
            {cameFrom && (
              <button
                type="button"
                className="steps-link"
                onClick={() => {
                  setCameFrom(null);
                  goTo(cameFrom);
                }}
              >
                Return to {findById(tree, cameFrom)?.label}
              </button>
            )}
            {container && !last && (
              <button type="button" className="steps-link" onClick={() => go(frames.slice(0, -1))}>
                Go back out to {container.label}
              </button>
            )}
          </div>
        )}
      </section>

      {Controls && (
        <div className="steps-controls">
          <Controls tree={tree} focusedId={part.id} onSelect={goTo} ctx={ctx} />
        </div>
      )}

      {!oneAtATime && parts.length > 1 && (
        <nav className="steps-all" aria-label="All parts">
          <h3>All parts</h3>
          {parts.map((p, i) => (
            <button key={p.id} type="button" className="ss-button secondary" aria-current={i === frame.index ? 'step' : undefined} onClick={() => move(i)}>
              {i + 1}. {p.label}
            </button>
          ))}
        </nav>
      )}

      {warnings.length > 0 && (
        <details className="steps-notes" open>
          <summary>
            {warnings.length} {warnings.length === 1 ? 'note' : 'notes'} about this input
          </summary>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
