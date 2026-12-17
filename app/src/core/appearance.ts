/** Applies theme, neurodivergent-mode and font settings to the document root. */
import { useEffect } from 'react';
import type { CoreServices } from './services';
import { useSettings } from './settings';

const FONTS: Record<string, string> = {
  atkinson: "'Atkinson Hyperlegible', system-ui, sans-serif",
  opendyslexic: "'OpenDyslexic', 'Atkinson Hyperlegible', system-ui, sans-serif",
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

export function useApplyAppearance(services: CoreServices, root: HTMLElement = document.documentElement): void {
  const s = useSettings(services.settings);
  useEffect(() => {
    root.setAttribute('data-theme', s.theme);
    root.setAttribute('data-nd', String(s.ndMode));
    root.setAttribute('data-profile', s.profile ?? 'none');
    root.setAttribute('data-cream', String(s.ndCream));
    root.setAttribute('data-font', s.ndFont);
    if (s.ndMode) root.style.setProperty('--ss-font', FONTS[s.ndFont] ?? FONTS.system);
    else root.style.removeProperty('--ss-font');
  }, [root, s.theme, s.profile, s.ndMode, s.ndCream, s.ndFont]);
}
