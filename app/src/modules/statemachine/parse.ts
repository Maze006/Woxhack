/** Format detection and dispatch to the three parsers. */
import type { ModuleInput } from '../../core/module';
import { ParseError } from '../../core/module';
import type { ParseOutput } from './model';
import { parseDot } from './parseDot';
import { parseJflap } from './parseJflap';
import { ARROW_LINE, DIRECTIVE_LINE, parseText, stripComment } from './parseText';

export type Format = 'dot' | 'jflap' | 'text';

const DOT_HEADER = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/|#[^\n]*\n)*(strict\s+)?(di)?graph\b[^{]*\{/i;

function extensionOf(filename: string | undefined): string {
  if (!filename) return '';
  const dot = filename.lastIndexOf('.');
  return dot < 0 ? '' : filename.slice(dot).toLowerCase();
}

/** Which parser a piece of text looks like it needs. */
export function sniffFormat(input: ModuleInput): Format | null {
  const ext = extensionOf(input.filename);
  if (ext === '.jff') return 'jflap';
  if (ext === '.dot' || ext === '.gv') return 'dot';
  if (ext === '.fsm') return 'text';
  const t = input.text.trimStart();
  if (t.startsWith('<')) return /<structure[\s>]/i.test(t) ? 'jflap' : null;
  if (DOT_HEADER.test(input.text)) return 'dot';
  return textScore(input.text) > 0 ? 'text' : null;
}

/** 0..1: how much this looks like the text format. Every meaningful line must be ours. */
function textScore(text: string): number {
  let arrows = 0;
  let directives = 0;
  let other = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw);
    if (!line) continue;
    if (ARROW_LINE.test(line)) arrows++;
    else if (DIRECTIVE_LINE.test(line)) directives++;
    else other++;
  }
  if (arrows === 0) return 0;
  const ours = arrows + directives;
  const share = ours / (ours + other);
  if (share === 1) return directives > 0 ? 0.9 : 0.7;
  return share >= 0.6 ? 0.4 : 0;
}

/** StemModule.detect: fast, never throws. */
export function detect(input: ModuleInput): number {
  try {
    const ext = extensionOf(input.filename);
    if (['.jff', '.dot', '.gv', '.fsm'].includes(ext)) return 1;
    const text = input.text;
    const t = text.trimStart();
    if (t.startsWith('<')) {
      if (!/<structure[\s>]/i.test(t)) return 0;
      if (/<type>\s*fa\s*<\/type>/i.test(t)) return 0.95;
      return /<automaton[\s>]|<state[\s>]/i.test(t) ? 0.6 : 0.3;
    }
    if (DOT_HEADER.test(text)) {
      const m = DOT_HEADER.exec(text);
      const directed = !!m?.[2];
      if (!directed) return 0.3;
      const looksLikeAutomaton = /doublecircle|shape\s*=\s*"?point|label\s*=|start\s*=/i.test(text);
      return looksLikeAutomaton ? 0.95 : 0.8;
    }
    return textScore(text);
  } catch {
    return 0;
  }
}

/** Parse any supported format. Throws ParseError. */
export function parseAutomatonInput(input: ModuleInput): ParseOutput {
  if (!input.text.trim()) throw new ParseError('The input is empty. Paste a DOT graph, a JFLAP file or a transition list.');
  const format = sniffFormat(input);
  switch (format) {
    case 'jflap':
      return parseJflap(input.text);
    case 'dot':
      return parseDot(input.text);
    case 'text':
      return parseText(input.text);
    default:
      // Let the text parser report the first line it cannot understand, with its number.
      return parseText(input.text);
  }
}
