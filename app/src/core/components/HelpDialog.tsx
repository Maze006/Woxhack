/** Keyboard help (plan.md §6.1 "?"). Native <dialog>: focus trap and Escape come for free. */
import { useEffect, useId, useRef } from 'react';
import { CORE_KEYS, keyName } from '../keymap';
import type { ModuleAction } from '../module';
import type { CoreServices } from '../services';
import '../core.css';

export interface HelpDialogProps {
  open: boolean;
  onClose(): void;
  services: CoreServices;
  /** Extra keys from the active module, e.g. "p: play". */
  moduleName?: string;
  moduleActions?: ModuleAction[];
}

export function HelpDialog({ open, onClose, services, moduleName, moduleActions = [] }: HelpDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
      if (services.settings.get().outputMode === 'voice') {
        const keys = CORE_KEYS.map((k) => `${k.spokenKeys}: ${k.action.replace(/\s*\/\s*/g, ' or ')}`).join('. ');
        const extra = moduleActions.map((a) => `${keyName(a.key)}: ${a.label}`).join('. ');
        services.speech.speak(`Keyboard help. ${keys}.${extra ? ` ${moduleName ?? 'This content'} keys: ${extra}.` : ''} Press Escape to close.`);
      }
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
      returnFocus.current?.focus();
    }
  }, [open, services, moduleActions, moduleName]);

  return (
    <dialog
      ref={ref}
      className="ss-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id={titleId}>Keyboard help</h2>
      <table>
        <caption className="sr-only">Keys that work everywhere</caption>
        <thead>
          <tr>
            <th scope="col">Keys</th>
            <th scope="col">What they do</th>
          </tr>
        </thead>
        <tbody>
          {CORE_KEYS.map((k) => (
            <tr key={k.keys}>
              <td>
                <kbd aria-label={k.spokenKeys}>{k.keys}</kbd>
              </td>
              <td>{k.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {moduleActions.length > 0 && (
        <>
          <h3>{moduleName ?? 'This content'} keys</h3>
          <table>
            <caption className="sr-only">Keys for {moduleName ?? 'this content'}</caption>
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">What it does</th>
              </tr>
            </thead>
            <tbody>
              {moduleActions.map((a) => (
                <tr key={a.key}>
                  <td>
                    <kbd aria-label={keyName(a.key)}>{a.key}</kbd>
                  </td>
                  <td>{a.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="ss-dialog-actions">
        <button type="button" className="ss-button" onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </dialog>
  );
}
