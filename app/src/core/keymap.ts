/** The core keyboard map (plan.md §6.1). Shown in the help dialog and spoken by "help". */
export interface KeyHelp {
  keys: string;
  /** How the keys are spoken: "down arrow or up arrow". */
  spokenKeys: string;
  action: string;
}

export const CORE_KEYS: KeyHelp[] = [
  { keys: '↓ / ↑', spokenKeys: 'Down arrow, up arrow', action: 'Next / previous item at this level' },
  { keys: '→ or Enter', spokenKeys: 'Right arrow or Enter', action: 'Go into the parts of this item' },
  { keys: '← or Esc', spokenKeys: 'Left arrow or Escape', action: 'Back out to the parent' },
  { keys: 'Home / End', spokenKeys: 'Home, End', action: 'First / last item at this level' },
  { keys: 'Space', spokenKeys: 'Space', action: 'Repeat the current item' },
  { keys: '1  2  3', spokenKeys: '1, 2, 3', action: 'Read the current item briefly, normally, or in full' },
  { keys: 'S', spokenKeys: 'S', action: 'Plain-language summary' },
  { keys: 'L', spokenKeys: 'L', action: 'List links (jumps along wires or transitions); Tab to cycle, Enter to follow' },
  { keys: 'B', spokenKeys: 'B', action: 'Go back along the last jump' },
  { keys: '+ / −', spokenKeys: 'Plus, minus', action: 'Speak faster / slower' },
  { keys: 'V', spokenKeys: 'V', action: 'Voice commands on / off' },
  { keys: 'N', spokenKeys: 'N', action: 'Neurodivergent mode on / off' },
  { keys: '?', spokenKeys: 'Question mark', action: 'This help' },
  { keys: 'Ctrl  (or Ctrl+Shift+S)', spokenKeys: 'Control', action: 'Stop all speech and sound' },
];

/** How to say a key: "P" → "Shift P", "," → "comma". */
export function keyName(k: string): string {
  const names: Record<string, string> = {
    ',': 'comma',
    '.': 'period',
    '[': 'left bracket',
    ']': 'right bracket',
    '/': 'slash',
    ';': 'semicolon',
  };
  if (names[k]) return names[k];
  if (k.length === 1 && k >= 'A' && k <= 'Z') return `Shift ${k}`;
  return k;
}

/** Letters the core owns (case-insensitive). Modules may not use them. */
export const RESERVED_LETTERS = new Set(['s', 'l', 'b', 'v', 'n']);
