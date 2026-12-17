/**
 * "Simulate input string" box. Running speaks every step (queued), ticks per step, ends with
 * a success or error earcon, and drives the View's path highlight through the store.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import type { ModuleViewProps } from '../../core/module';
import { automatonOf } from './describe';
import { alphabetOf } from './model';
import { runSimulation, stopSimulation } from './runner';
import { getSimState, registerInputFocus, resetSimState, useSimState } from './store';
import './statemachine.css';

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export default function StateMachineControls({ tree, ctx }: ModuleViewProps) {
  const automaton = useMemo(() => automatonOf(tree), [tree]);
  const alphabet = useMemo(() => (automaton ? alphabetOf(automaton) : []), [automaton]);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const hintId = useId();
  const sim = useSimState();

  // The "t" action focuses the input. Deferred, so the "t" key press is not typed into it.
  useEffect(
    () =>
      registerInputFocus(() => {
        setTimeout(() => inputRef.current?.focus(), 0);
      }),
    [],
  );

  // A new machine (or leaving the module) ends any simulation of the old one.
  useEffect(
    () => () => {
      if (getSimState().tree === tree) {
        stopSimulation();
        resetSimState();
      }
    },
    [tree],
  );

  if (!automaton) return null;
  const mine = sim.tree === tree ? sim : null;
  const result = mine?.result ?? null;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    runSimulation(tree, text, ctx);
  };

  // Keep typing inside the box: letters, Space, arrows and Enter must not trigger navigator shortcuts.
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Escape' && e.key !== 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) e.stopPropagation();
  };

  const symbols = alphabet.length ? alphabet.join(', ') : 'none';
  const shownSteps = result ? result.steps.slice(0, (mine?.step ?? -1) + 1) : [];

  return (
    <div className="sm-controls">
      <form className="sm-sim-form" onSubmit={onSubmit}>
        <label htmlFor={inputId}>Simulate input string</label>
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-describedby={hintId}
        />
        <button type="submit">Run</button>
        {mine?.running ? (
          <button type="button" onClick={() => stopSimulation()}>
            Stop
          </button>
        ) : null}
        {result && !mine?.running ? (
          <button
            type="button"
            onClick={() => {
              stopSimulation();
              resetSimState();
            }}
          >
            Clear
          </button>
        ) : null}
      </form>
      <p id={hintId} className="sm-hint">
        Symbols: {symbols}. Type them with or without spaces, or leave the box empty to test the empty string.
      </p>
      {result ? (
        <div className="sm-trace">
          <p className="sm-trace-start">{cap(result.startText)}.</p>
          {shownSteps.length ? (
            <ol className="sm-trace-steps">
              {shownSteps.map((s) => (
                <li key={s.index} aria-current={s.index === mine?.step ? 'step' : undefined}>
                  {cap(s.text)}
                </li>
              ))}
            </ol>
          ) : null}
          {mine?.done ? (
            <p className={`sm-trace-result ${result.accepted ? 'sm-accepted' : 'sm-rejected'}`}>
              <strong>{result.accepted ? 'Accepted' : 'Rejected'}</strong>: {result.reason.replace(/^(accepted|rejected): /, '')}.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
