/** Auto-detection of SPICE netlists. Fast, never throws, and leaves CSV, DOT and LaTeX alone. */
import type { ModuleInput } from '../../core/module';
import { looksLikeElement } from './spice';

export const EXTENSIONS = ['.cir', '.sp', '.spice', '.net'];

export function detect(input: ModuleInput): number {
  const name = (input.filename ?? '').toLowerCase();
  if (EXTENSIONS.some((e) => name.endsWith(e))) return 0.95;
  const lines = input.text
    .slice(0, 20000)
    .split(/\r\n|\r|\n/)
    .map((l) => l.split(';')[0].trim())
    .filter((l) => l && !l.startsWith('*'));
  if (lines.some((l) => /->|--|[{}\\]|^<\?xml|^</.test(l))) return 0;
  const body = lines.filter((l) => !l.startsWith('.') && !l.startsWith('+'));
  // The first line may be a title.
  if (body.length > 1 && !looksLikeElement(body[0])) body.shift();
  const hits = body.filter(looksLikeElement).length;
  if (hits === 0) return 0;
  const ratio = hits / body.length;
  return ratio >= 0.6 ? 0.5 + 0.4 * ratio : 0;
}
