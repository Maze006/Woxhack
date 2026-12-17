/** Settings dialog. Every control is a native, labelled form element. */
import { useEffect, useId, useRef, useState } from 'react';
import type { CoreServices } from '../services';
import { useSettings, type Settings } from '../settings';
import { pickVoice, wantsLocalVoice } from '../speech';
import '../core.css';

export interface SettingsPanelProps {
  open: boolean;
  onClose(): void;
  services: CoreServices;
}

export function SettingsPanel({ open, onClose, services }: SettingsPanelProps) {
  const s = useSettings(services.settings);
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const returnFocus = useRef<HTMLElement | null>(null);
  const [voices, setVoices] = useState(() => services.speech.getVoices());

  useEffect(() => services.speech.onVoicesChanged(() => setVoices(services.speech.getVoices())), [services]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
      returnFocus.current?.focus();
    }
  }, [open]);

  const set = (patch: Partial<Settings>) => services.settings.set(patch);
  const f = (name: string) => `${id}-${name}`;
  const auto = pickVoice(voices, '', wantsLocalVoice(s));
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const others = voices.filter((v) => !v.lang.toLowerCase().startsWith('en'));

  return (
    <dialog
      ref={ref}
      className="ss-dialog"
      aria-labelledby={f('title')}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id={f('title')}>Settings</h2>
      <form className="ss-form" onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>How output is spoken</legend>
          <div className="ss-field">
            <input
              type="radio"
              id={f('mode-voice')}
              name={f('mode')}
              checked={s.outputMode === 'voice'}
              onChange={() => set({ outputMode: 'voice' })}
            />
            <label htmlFor={f('mode-voice')}>Built-in voice</label>
          </div>
          <div className="ss-field">
            <input
              type="radio"
              id={f('mode-sr')}
              name={f('mode')}
              checked={s.outputMode === 'screenreader'}
              onChange={() => set({ outputMode: 'screenreader' })}
            />
            <label htmlFor={f('mode-sr')}>No voice, or my own screen reader (NVDA, JAWS, Narrator)</label>
          </div>
          <p className="ss-hint">Choose this if a screen reader is running, so two voices don't talk at once.</p>
        </fieldset>

        <fieldset>
          <legend>Voice</legend>
          <div className="ss-field">
            <label htmlFor={f('voice')}>Voice</label>
            <select id={f('voice')} value={s.voiceURI} onChange={(e) => set({ voiceURI: e.target.value })}>
              <option value="">Automatic{auto ? ` (${auto.name})` : ''}</option>
              {english.length > 0 && (
                <optgroup label="English">
                  {english.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </optgroup>
              )}
              {others.length > 0 && (
                <optgroup label="Other languages">
                  {others.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <div className="ss-field">
            <label htmlFor={f('rate')}>Speed</label>
            <input
              type="range"
              id={f('rate')}
              min={0.5}
              max={2.5}
              step={0.1}
              value={s.rate}
              aria-valuetext={`${s.rate} times`}
              onChange={(e) => set({ rate: Number(e.target.value) })}
            />
            <output htmlFor={f('rate')}>{s.rate.toFixed(1)}×</output>
          </div>
          <div className="ss-field">
            <label htmlFor={f('pitch')}>Pitch</label>
            <input
              type="range"
              id={f('pitch')}
              min={0.5}
              max={1.5}
              step={0.1}
              value={s.pitch}
              onChange={(e) => set({ pitch: Number(e.target.value) })}
            />
            <output htmlFor={f('pitch')}>{s.pitch.toFixed(1)}</output>
          </div>
          <div className="ss-field">
            <button type="button" className="ss-button secondary" onClick={() => services.speech.speak('This is how I sound at this speed.')}>
              Test voice
            </button>
          </div>
        </fieldset>

        <fieldset>
          <legend>Detail</legend>
          <div className="ss-field">
            <label htmlFor={f('verbosity')}>Default detail level</label>
            <select id={f('verbosity')} value={s.verbosity} onChange={(e) => set({ verbosity: e.target.value as Settings['verbosity'] })}>
              <option value="brief">Brief</option>
              <option value="normal">Normal</option>
              <option value="verbose">Full</option>
            </select>
          </div>
          <div className="ss-field">
            <label htmlFor={f('math')}>Maths reading style</label>
            <select id={f('math')} value={s.mathStyle} onChange={(e) => set({ mathStyle: e.target.value as Settings['mathStyle'] })}>
              <option value="clearspeak">ClearSpeak (friendlier)</option>
              <option value="mathspeak">MathSpeak (precise, Braille-style)</option>
            </select>
          </div>
          <div className="ss-field">
            <input type="checkbox" id={f('pos')} checked={s.announcePosition} onChange={(e) => set({ announcePosition: e.target.checked })} />
            <label htmlFor={f('pos')}>Say position, like "2 of 5"</label>
          </div>
        </fieldset>

        <fieldset>
          <legend>Sounds</legend>
          <div className="ss-field">
            <input type="checkbox" id={f('earcons')} checked={s.earcons} onChange={(e) => set({ earcons: e.target.checked })} />
            <label htmlFor={f('earcons')}>Navigation sounds</label>
          </div>
          <div className="ss-field">
            <label htmlFor={f('vol')}>Sound volume</label>
            <input
              type="range"
              id={f('vol')}
              min={0}
              max={1}
              step={0.05}
              value={s.earconVolume}
              disabled={!s.earcons}
              aria-valuetext={`${Math.round(s.earconVolume * 100)} percent`}
              onChange={(e) => set({ earconVolume: Number(e.target.value) })}
            />
            <output htmlFor={f('vol')}>{Math.round(s.earconVolume * 100)}%</output>
          </div>
        </fieldset>

        <fieldset>
          <legend>Reading comfort</legend>
          <div className="ss-field">
            <input type="checkbox" id={f('nd')} checked={s.ndMode} onChange={(e) => set({ ndMode: e.target.checked })} />
            <label htmlFor={f('nd')}>Focus reading mode (summaries first, calmer layout)</label>
          </div>
          <div className="ss-field">
            <label htmlFor={f('font')}>Font</label>
            <select id={f('font')} value={s.ndFont} onChange={(e) => set({ ndFont: e.target.value as Settings['ndFont'] })}>
              <option value="atkinson">Atkinson Hyperlegible</option>
              <option value="opendyslexic">OpenDyslexic</option>
              <option value="system">System font</option>
            </select>
          </div>
          <div className="ss-field">
            <input type="checkbox" id={f('cream')} checked={s.ndCream} onChange={(e) => set({ ndCream: e.target.checked })} />
            <label htmlFor={f('cream')}>Cream background (in focus reading mode)</label>
          </div>
          <div className="ss-field">
            <label htmlFor={f('theme')}>Colours</label>
            <select id={f('theme')} value={s.theme} onChange={(e) => set({ theme: e.target.value as Settings['theme'] })}>
              <option value="auto">Match my system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </fieldset>

        <fieldset>
          <legend>OCR &amp; scanning</legend>
          <div className="ss-field">
            <input
              type="checkbox"
              id={f('ocr-auto')}
              checked={s.ocrAutoExplore}
              onChange={(e) => set({ ocrAutoExplore: e.target.checked })}
            />
            <label htmlFor={f('ocr-auto')}>Explore recognized equations immediately after OCR scan</label>
          </div>
          <p className="ss-hint">The LaTeX stays editable in the input box so you can still tweak anything.</p>
        </fieldset>
      </form>
      <div className="ss-dialog-actions">
        <button type="button" className="ss-button" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  );
}
