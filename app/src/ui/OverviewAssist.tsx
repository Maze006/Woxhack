/**
 * Mode-tailored orientation & STEM overview (replaces the old static "Getting started" dummy tree):
 * - For blind & low-vision users (`profile === 'listen'`): an accessible AI Audio Overview panel
 *   with instant spoken synthesis (`Alt+O` or one press) covering workspace orientation before
 *   content is opened, and a natural big-picture overview once an equation/plot/circuit/automaton is loaded.
 * - For the other modes (`Easy reading` and `One step at a time`): a clean, calm Text Pop-up dialog
 *   that appears once on first setup (remembered in localStorage) and can be opened any time to see
 *   a plain-text overview of the workspace or the currently loaded STEM item.
 */
import { useEffect, useId, useRef } from 'react';
import type { StemModule } from '../core/module';
import type { NavNode } from '../core/navnode';
import type { Profile } from '../core/profile';
import type { CoreServices } from '../core/services';

export const POPUP_SEEN_KEY = 'stemsense.overview-popup.seen.v1';

export function hasSeenOverviewPopup(): boolean {
  try {
    return globalThis.localStorage?.getItem(POPUP_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOverviewPopupSeen(): void {
  try {
    globalThis.localStorage?.setItem(POPUP_SEEN_KEY, '1');
  } catch {
    /* ignore storage block */
  }
}

export interface GeneratedOverview {
  title: string;
  headline: string;
  bullets: string[];
  spokenText: string;
}

/**
 * Synthesizes a cohesive, plain-English overview either of the ready workspace (before content is
 * loaded) or of the loaded STEM NavNode tree (equation, plot, state machine, or circuit).
 */
export function buildStemOverview(
  tree: NavNode | null,
  mod: StemModule | undefined,
  warnings: string[],
  profile: Profile | null,
): GeneratedOverview {
  if (!tree || !mod) {
    if (profile === 'listen') {
      const headline =
        'Welcome to STEMSense. Built-in OCR, PDF scanning, plain-text formula reading, and voice navigation are ready in one workspace.';
      const bullets = [
        'Use OCR Scanner & Tab Snip to capture equations or charts directly from an open browser PDF, slide deck, or pasted screenshot.',
        'Type or paste formulas (such as x^2 + 3x = 5 or LaTeX), CSV plots, Graphviz/JFLAP state machines, or SPICE circuits.',
        'Once opened, use Arrow keys to explore part by part, press V for voice commands, Alt+O to hear the AI Overview, or ? for all keys.',
      ];
      return {
        title: 'AI Audio Overview',
        headline,
        bullets,
        spokenText: `${headline} ${bullets.join(' ')}`,
      };
    }

    const modeTip =
      profile === 'steps'
        ? 'One step at a time highlights just one part and fades the rest so you can focus without clutter.'
        : 'Easy reading uses short sentences, clear typography, soft colours, and a complete parts list.';
    const headline = 'Everything you need — OCR, PDF reading, and step-by-step STEM explanations — is built right into this page.';
    const bullets = [
      modeTip,
      'Scan open PDFs or images: pick "OCR Scanner & Tab Snip" or press Ctrl+V anywhere to paste an equation screenshot.',
      'Open a PDF directly: pick "Open PDF & OCR" to drag a box over any equation or chart.',
      'Type or use the browser extension: type plain formulas like x^2 + 3x = 5 or snip from the extension side panel directly into this workspace.',
    ];
    return {
      title: 'Quick Guide',
      headline,
      bullets,
      spokenText: `${headline} ${bullets.join(' ')}`,
    };
  }

  const rootSummary = tree.summary?.trim() || tree.speech.normal;
  const fullReading = tree.speech.normal;
  const bullets: string[] = [];

  if (fullReading && fullReading !== rootSummary) {
    bullets.push(`Reading: ${fullReading}`);
  }

  const topParts = tree.children.slice(0, 5).map((child) => {
    const brief = child.summary?.trim() || child.speech.brief;
    return brief && brief.toLowerCase() !== child.label.toLowerCase() ? `${child.label}: ${brief}` : child.label;
  });

  if (topParts.length > 0) {
    const more = tree.children.length > 5 ? ` (plus ${tree.children.length - 5} more)` : '';
    bullets.push(`Key parts (${tree.children.length}${more}): ${topParts.join(' · ')}`);
  }

  if (warnings.length > 0) {
    bullets.push(`Input note: ${warnings[0]}`);
  }

  const headline = `${mod.name} overview — ${rootSummary}`;
  const spokenParts = [
    `AI Overview for ${tree.label}.`,
    rootSummary,
    fullReading && fullReading !== rootSummary ? `Full reading: ${fullReading}.` : '',
    tree.children.length > 0
      ? `It breaks down into ${tree.children.length} main ${tree.children.length === 1 ? 'part' : 'parts'}: ${tree.children
          .slice(0, 5)
          .map((c) => c.label)
          .join(', ')}.`
      : '',
    warnings.length > 0 ? `Note: ${warnings[0]}` : '',
  ].filter(Boolean);

  return {
    title: `AI Overview: ${tree.label}`,
    headline,
    bullets,
    spokenText: spokenParts.join(' '),
  };
}

export interface BlindAiOverviewProps {
  services: CoreServices;
  tree: NavNode | null;
  module?: StemModule;
  warnings: string[];
}

/**
 * Accessible AI Overview bar for `Listen` mode (blind & low-vision users).
 * Replaces the old "Getting started" tree before content is loaded, and provides a spoken
 * big-picture AI summary whenever STEM content is opened (`Alt+O` speaks it from anywhere).
 */
export function BlindAiOverview({ services, tree, module, warnings }: BlindAiOverviewProps) {
  const id = useId();
  const overview = buildStemOverview(tree, module, warnings, 'listen');
  const spokenRef = useRef(overview.spokenText);
  useEffect(() => {
    spokenRef.current = overview.spokenText;
  }, [overview.spokenText]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        services.speech.speakAloud(spokenRef.current);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [services]);

  return (
    <section className="ai-overview-panel" aria-labelledby={`${id}-h`}>
      <div className="ai-overview-header">
        <div>
          <span className="ai-overview-tag">AI Overview · Blind &amp; Audio Mode</span>
          <h2 id={`${id}-h`}>{overview.title}</h2>
        </div>
        <div className="input-actions">
          <button
            type="button"
            className="ss-button"
            aria-keyshortcuts="Alt+O"
            onClick={() => services.speech.speakAloud(overview.spokenText)}
          >
            Listen to AI Overview (Alt+O)
          </button>
          <button type="button" className="ss-button secondary" onClick={() => services.stopAll()}>
            Stop audio
          </button>
        </div>
      </div>
      <p className="ai-overview-headline">{overview.headline}</p>
      {overview.bullets.length > 0 && (
        <ul className="ai-overview-list">
          {overview.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export interface TextOverviewPopupProps {
  open: boolean;
  onClose(): void;
  profile: Profile | null;
  tree: NavNode | null;
  module?: StemModule;
  warnings: string[];
}

/**
 * Clean, dismissible text pop-up modal for the visual modes (`Easy reading` and `One step at a time`).
 * Pops up once on first setup (then saved as seen) and can be opened any time via the header button.
 */
export function TextOverviewPopup({ open, onClose, profile, tree, module, warnings }: TextOverviewPopupProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const overview = buildStemOverview(tree, module, warnings, profile);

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

  const dismiss = () => {
    markOverviewPopupSeen();
    onClose();
  };

  return (
    <dialog
      ref={ref}
      className="ss-dialog overview-popup"
      aria-labelledby={`${id}-title`}
      onClose={dismiss}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <h2 id={`${id}-title`}>{tree && module ? `Overview: ${tree.label}` : overview.title}</h2>
      <p className="overview-popup-lead">{overview.headline}</p>
      {overview.bullets.length > 0 && (
        <ul className="overview-popup-list">
          {overview.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      )}
      <div className="ss-dialog-actions">
        <button type="button" className="ss-button" onClick={dismiss}>
          Got it
        </button>
      </div>
    </dialog>
  );
}
