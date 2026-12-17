/**
 * First screen: three big boxes, one per way of learning, plus quick preferences that save
 * permanently for both the web app and extension so the user never has to redo setup.
 * Nothing speaks by itself, because a screen reader may be running.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { PROFILES, profileSettings, type Profile } from '../profile';
import type { CoreServices } from '../services';
import { useSettings, type Settings } from '../settings';
import '../core.css';

export interface StartPageProps {
  services: CoreServices;
  onDone(): void;
  /** Move focus to the heading, when the page replaces something the user was using. */
  autoFocus?: boolean;
}

const READ_ALOUD = [
  'How do you want to learn? Pick one. Your choice and preferences are saved automatically for next time.',
  ...PROFILES.map((p) => `${p.title}. ${p.text} ${p.madeFor}.`),
  'Each one asks if you want voice.',
].join(' ');

export function StartPage({ services, onDone, autoFocus = false }: StartPageProps) {
  const s = useSettings(services.settings);
  const id = useId();
  const headRef = useRef<HTMLHeadingElement>(null);
  const [touchedTheme, setTouchedTheme] = useState(false);
  const [touchedFont, setTouchedFont] = useState(false);

  useEffect(() => {
    if (autoFocus) headRef.current?.focus();
  }, [autoFocus]);

  const choose = (profile: Profile, voice: boolean) => {
    services.stopAll();
    const current = services.settings.get();
    const patch = profileSettings(profile, voice);
    // Preserve any theme or font the user explicitly selected in preferences instead of resetting it.
    if (touchedTheme || (current.profile !== null && current.theme !== 'auto')) {
      delete patch.theme;
    }
    if (touchedFont || (current.profile !== null && current.ndFont !== 'atkinson')) {
      delete patch.ndFont;
    }
    services.settings.set(patch);
    onDone();
  };

  const currentProfileTitle = s.profile ? PROFILES.find((p) => p.id === s.profile)?.title : null;

  return (
    <section className="start-page" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} ref={headRef} tabIndex={-1}>
        How do you want to learn?
      </h2>
      <p className="start-lead">
        Pick one once — your mode and preferences are saved automatically for next time (and synced with the browser extension).
      </p>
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

      <div className="start-prefs">
        <h3 id={`${id}-prefs-h`} className="start-prefs-title">
          Optional preferences (saved automatically)
        </h3>
        <div className="start-prefs-grid">
          <div className="start-pref-item">
            <label htmlFor={`${id}-theme`}>Colours</label>
            <select
              id={`${id}-theme`}
              value={s.theme}
              onChange={(e) => {
                setTouchedTheme(true);
                services.settings.set({ theme: e.target.value as Settings['theme'] });
              }}
            >
              <option value="auto">Match my system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
          <div className="start-pref-item">
            <label htmlFor={`${id}-font`}>Reading font</label>
            <select
              id={`${id}-font`}
              value={s.ndFont}
              onChange={(e) => {
                setTouchedFont(true);
                services.settings.set({ ndFont: e.target.value as Settings['ndFont'] });
              }}
            >
              <option value="atkinson">Atkinson Hyperlegible</option>
              <option value="opendyslexic">OpenDyslexic</option>
              <option value="system">System font</option>
            </select>
          </div>
          <div className="start-pref-item">
            <label htmlFor={`${id}-rate`}>Voice speed ({s.rate.toFixed(1)}×)</label>
            <input
              id={`${id}-rate`}
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={s.rate}
              aria-valuetext={`${s.rate} times`}
              onChange={(e) => services.settings.set({ rate: Number(e.target.value) })}
            />
          </div>
          <div className="start-pref-item">
            <label htmlFor={`${id}-math`}>Maths style</label>
            <select
              id={`${id}-math`}
              value={s.mathStyle}
              onChange={(e) => services.settings.set({ mathStyle: e.target.value as Settings['mathStyle'] })}
            >
              <option value="clearspeak">ClearSpeak (friendlier)</option>
              <option value="mathspeak">MathSpeak (precise)</option>
            </select>
          </div>
          <div className="start-pref-item is-check">
            <input
              id={`${id}-ocr-auto`}
              type="checkbox"
              checked={s.ocrAutoExplore}
              onChange={(e) => services.settings.set({ ocrAutoExplore: e.target.checked })}
            />
            <label htmlFor={`${id}-ocr-auto`}>Explore equations right after OCR scan</label>
          </div>
        </div>
      </div>

      <div className="start-footer-actions">
        {/* Straight to the voice, whatever is saved: pressing this is asking to hear it. */}
        <button type="button" className="ss-button secondary" onClick={() => services.speech.speakAloud(READ_ALOUD)}>
          Hear the choices
        </button>
        {currentProfileTitle && (
          <button type="button" className="ss-button" onClick={onDone}>
            Keep saved mode ({currentProfileTitle})
          </button>
        )}
      </div>
    </section>
  );
}
