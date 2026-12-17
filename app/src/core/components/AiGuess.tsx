/**
 * The only place an AI answer is shown. It is kept apart from the rule-based explanation, always
 * carries its label on screen and in speech, and never runs or downloads without a press.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { aiState, guessMeaning, type AiState } from '../ai-guess';
import type { CoreServices } from '../services';
import './ai-guess.css';

export interface AiGuessProps {
  services: CoreServices;
  formula: string;
  spoken: string;
  /** Words around the formula on its page, as background for the model. */
  nearby?: string;
}

const LABEL = 'AI guess. Please check it.';

/** A new formula gets a new panel, so an old answer can never sit beside it. */
export function AiGuess(props: AiGuessProps) {
  return <Panel key={props.formula} {...props} />;
}

function Panel({ services, formula, spoken, nearby }: AiGuessProps) {
  const id = useId();
  const [state, setState] = useState<AiState>('unsupported');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const job = useRef<AbortController | null>(null);

  useEffect(() => {
    let live = true;
    void aiState().then((s) => live && setState(s));
    return () => {
      live = false;
      job.current?.abort();
      job.current = null;
    };
  }, []);

  if (state === 'unsupported') return null;
  const ready = state === 'ready';

  const cancel = () => {
    job.current?.abort();
    job.current = null;
    setRunning(false);
    setProgress(null);
    services.speech.speak('Cancelled.');
  };

  const ask = async () => {
    const mine = new AbortController();
    job.current = mine;
    setRunning(true);
    setAnswer(null);
    setError(null);
    services.speech.speak(ready ? 'Asking the AI.' : 'Setting up the AI. This can take a while.');
    try {
      const text = await guessMeaning(
        { formula, spoken, nearby },
        { signal: mine.signal, onProgress: (f) => job.current === mine && setProgress(f) },
      );
      if (job.current !== mine) return;
      setState('ready');
      setAnswer(text);
      services.speech.speak(`${LABEL} ${text}`);
    } catch (e) {
      if (job.current !== mine) return;
      const message = problem(e);
      setError(message);
      services.speech.speak(message);
    }
    job.current = null;
    setRunning(false);
    setProgress(null);
  };

  const percent = progress === null ? null : Math.round(progress * 100);
  return (
    <section className="ai-guess" aria-label="Help from AI">
      {!ready && (
        <p id={`${id}-about`} className="ai-guess-about">
          Your browser can run an AI on this computer. Setting it up is a large one-time download of several gigabytes, kept on this
          computer. It then guesses what this formula is for.
        </p>
      )}
      {/* One button for both jobs, so keyboard focus is not lost when it changes. */}
      <button type="button" className="ss-button secondary" aria-describedby={ready ? undefined : `${id}-about`} onClick={() => (running ? cancel() : void ask())}>
        {running ? 'Cancel' : ready ? 'Ask AI for a guess' : 'Set up AI on this computer'}
      </button>
      {running && (
        <div className="ai-guess-status">
          {percent === null || percent >= 100 ? (
            <p>{ready ? 'Thinking…' : 'Getting ready…'}</p>
          ) : (
            <>
              <p>Downloading: {percent}%</p>
              <progress value={percent} max={100} aria-label="AI download" />
            </>
          )}
        </div>
      )}
      {error && <p className="ai-guess-error">{error}</p>}
      {answer && (
        <div className="ai-guess-box" role="group" aria-labelledby={`${id}-h`}>
          <h4 id={`${id}-h`}>{LABEL}</h4>
          <p className="ai-guess-answer">{answer}</p>
          <p className="ai-guess-about">
            This comes from an AI on this computer and can be wrong. Everything else on this page is worked out by fixed rules.
          </p>
        </div>
      )}
    </section>
  );
}

function problem(e: unknown): string {
  const name = e instanceof Error || e instanceof DOMException ? e.name : '';
  if (name === 'QuotaExceededError') return 'There is not enough free space or memory for the AI on this computer.';
  if (name === 'NetworkError') return 'The AI could not be downloaded. Check your internet connection and try again.';
  if (name === 'NotAllowedError') return 'The browser did not allow the AI to start. Press the button again.';
  if (name === 'Error') return (e as Error).message;
  return 'The AI could not answer. Try again.';
}
