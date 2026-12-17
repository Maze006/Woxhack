/** Export (plan.md §6.9): text transcript, Braille Ready Format, accessible HTML snippet. Pure. */
import type { NavNode } from './navnode';

/** Indented plain-text transcript of the whole tree, for notes and study. */
export function toTranscript(root: NavNode): string {
  const lines: string[] = [];
  const rec = (n: NavNode, depth: number) => {
    const pad = '  '.repeat(depth);
    lines.push(`${pad}- ${n.label}: ${n.speech.verbose}`);
    if (n.summary && n.summary !== n.speech.verbose) lines.push(`${pad}  In plain words: ${n.summary}`);
    if (n.links?.length) lines.push(`${pad}  Connects to: ${n.links.map((l) => l.label).join('; ')}`);
    for (const c of n.children) rec(c, depth + 1);
  };
  rec(root, 0);
  return `${lines.join('\n')}\n`;
}

/**
 * North American Braille ASCII, indexed by 6-dot pattern (dot1=1, dot2=2, dot3=4, dot4=8,
 * dot5=16, dot6=32). Used to turn Unicode braille (U+2800–U+283F) into a .brf file that
 * embossers and braille displays read.
 */
const BRAILLE_ASCII = ' A1B\'K2L@CIF/MSP"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=';

export function unicodeBrailleToAscii(s: string): string {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x2800 && cp <= 0x28ff) out += BRAILLE_ASCII[(cp - 0x2800) & 0x3f];
    else if (ch === '\n') out += '\r\n';
    else if (/\s/.test(ch)) out += ' ';
    // Anything else (print characters) is dropped: a .brf must be braille only.
  }
  return out;
}

/** Collect every node's braille (pre-order) and produce .brf content, one item per line. */
export function toBrf(root: NavNode): string | null {
  const lines: string[] = [];
  const rec = (n: NavNode) => {
    if (n.braille?.trim()) lines.push(unicodeBrailleToAscii(n.braille.trim()));
    // Only the top-most braille of each branch: children repeat parts of it.
    else for (const c of n.children) rec(c);
  };
  rec(root);
  return lines.length ? `${lines.join('\r\n')}\r\n` : null;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * A self-contained HTML snippet a teacher can paste into an LMS: the maths as MathML when the
 * module provides it (`meta.mathml` on the root), plus the full structured description in a
 * native <details>, so every reader gets the same meaning.
 */
export function toAccessibleHtml(root: NavNode): string {
  const mathml = typeof root.meta?.mathml === 'string' ? (root.meta.mathml as string) : '';
  const list = (n: NavNode): string => {
    const kids = n.children.length ? `<ul>${n.children.map(list).join('')}</ul>` : '';
    return `<li><strong>${esc(n.label)}</strong>: ${esc(n.speech.verbose)}${kids}</li>`;
  };
  const summary = root.summary ? `<p>${esc(root.summary)}</p>` : '';
  return [
    `<figure role="group" aria-label="${esc(root.label)}">`,
    mathml ? `  <div>${mathml}</div>` : '',
    `  <figcaption><p>${esc(root.speech.normal)}</p>${summary}</figcaption>`,
    `  <details><summary>Full structured description of ${esc(root.label)}</summary><ul>${list(root)}</ul></details>`,
    `</figure>`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Safe file name from a label: "Quadratic formula" → "quadratic-formula". */
export function fileSlug(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'stemsense'
  );
}
