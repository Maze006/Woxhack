/** Build the sentence spoken (or put in aria-label) when a node gets focus. Pure, tested. */
import { plural } from '../format';
import type { NavNode, Verbosity } from '../navnode';

export interface ComposeOptions {
  verbosity: Verbosity;
  index: number;
  count: number;
  announcePosition: boolean;
}

function startsWithLabel(speech: string, label: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const sp = norm(speech);
  const lb = norm(label);
  return lb.length > 0 && (sp === lb || sp.startsWith(lb + ' '));
}

/** "Numerator, negative b plus or minus the square root of …. 3 parts. 1 of 2." */
export function composeFocusText(n: NavNode, o: ComposeOptions): string {
  const speech = n.speech[o.verbosity].trim();
  const head = startsWithLabel(speech, n.label) ? speech : `${n.label}, ${speech}`;
  const extras: string[] = [];
  if (n.children.length > 0) extras.push(plural(n.children.length, 'part'));
  const links = n.links?.length ?? 0;
  if (links > 0) extras.push(plural(links, 'link'));
  if (o.announcePosition && o.count > 1) extras.push(`${o.index + 1} of ${o.count}`);
  return extras.length ? `${stripEnd(head)}. ${extras.join(', ')}.` : head;
}

/** The short accessible name used when our own voice is speaking (keeps NVDA terse). */
export function composeTerseLabel(n: NavNode, o: Pick<ComposeOptions, 'index' | 'count'>): string {
  return o.count > 1 ? `${n.label}, ${o.index + 1} of ${o.count}` : n.label;
}

export function composeSummary(n: NavNode): string {
  if (n.summary?.trim()) return n.summary.trim();
  return `No plain-language summary for this part. ${n.speech.verbose}`;
}

function stripEnd(s: string): string {
  return s.replace(/[.\s]+$/, '');
}
