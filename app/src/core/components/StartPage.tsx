/**
 * First screen: three big boxes, one per way of learning, each asking only about voice.
 * One press saves everything. Nothing speaks by itself, because a screen reader may be running.
 */
import { useEffect, useId, useRef } from 'react';
import { PROFILES, profileSettings, type Profile } from '../profile';
import type { CoreServices } from '../services';
import { useSettings } from '../settings';
import '../core.css';

export interface StartPageProps {
  services: CoreServices;
  onDone(): void;
  /** Move focus to the heading, when the page replaces something the user was using. */
  autoFocus?: boolean;
}

const READ_ALOUD = [
  'How do you want to learn? Pick one.',
  ...PROFILES.map((p) => `${p.title}. ${p.text} ${p.madeFor}.`),
  'Each one asks if you want voice.',
].join(' ');

export function StartPage({ services, onDone, autoFocus = false }: StartPageProps) {
  const s = useSettings(services.settings);
  const id = useId();
  const headRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (autoFocus) headRef.current?.focus();
  }, [autoFocus]);

  const choose = (profile: Profile, voice: boolean) => {
    services.stopAll();
    services.settings.set(profileSettings(profile, voice));
    onDone();
  };

  return (
    <section className="start-page" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} ref={headRef} tabIndex={-1}>
        How do you want to learn?
      </h2>
      <p className="start-lead">Pick one. You can change it any time.</p>
      <div className="start-boxes">
        {PROFILES.map((p) => {
          const picked = s.profile === p.id;
          const voice = s.outputMode === 'voice';
          return (
            <div
              key={p.id}
              role="group"
              className={`start-box start-${p.id}`}
              aria-labelledby={`${id}-${p.id}`}
              aria-describedby={`${id}-${p.id}-d`}
            >
              <h3 id={`${id}-${p.id}`}>{p.title}</h3>
              <div id={`${id}-${p.id}-d`}>
                <p className="start-text">{p.text}</p>
                <p className="start-for">{p.madeFor}</p>
              </div>
              <p className="start-question">{p.question}</p>
              <button type="button" className="start-choice" aria-current={picked && voice ? 'true' : undefined} onClick={() => choose(p.id, true)}>
                {p.yes}
              </button>
              <button type="button" className="start-choice is-plain" aria-current={picked && !voice ? 'true' : undefined} onClick={() => choose(p.id, false)}>
                {p.no}
              </button>
            </div>
          );
        })}
      </div>
      {/* Straight to the voice, whatever is saved: pressing this is asking to hear it. */}
      <button type="button" className="ss-button secondary" onClick={() => services.speech.speakAloud(READ_ALOUD)}>
        Hear the choices
      </button>
    </section>
  );
}
