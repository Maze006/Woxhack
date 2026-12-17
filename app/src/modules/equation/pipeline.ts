/**
 * The heavy part of the equation module, loaded on first parse (MathJax + SRE).
 * LaTeX/MathML → MathML (MathJax) → enriched semantic MathML with speech and Braille (SRE)
 * → NavNode tree (describe.ts) + SVG (MathJax) for the view.
 */
import { ParseError, type ModuleInput, type ModuleResult } from '../../core/module';
import { node, type NavNode } from '../../core/navnode';
import { listJoin } from '../../core/format';
import { createTexConverter, normalizeMathML, renderSvg, TexInputError, type TexConverter } from './tex';
import { enrich, semanticOnly, serializeEnriched, STYLES, ensureSre, type SreStyle } from './sre';
import { buildSemTree, speechById, walkSem } from './semantic';
import { canonicalKey, findKnown, loadLibrary } from './known';
import { buildDerivation, buildEquation, type EqData, type KnownInfo, type MathStyle } from './describe';
import { extractEquations, splitMultiline, unwrapEquationEnv, type EquationSource } from './extract';
import type { KnownPart } from './known-equations';

function texHint(err: TexInputError): string {
  switch (err.id) {
    case 'MissingCloseBrace':
      return 'an opening brace { has no matching closing brace }.';
    case 'ExtraCloseMissingOpen':
      return 'there is a closing brace } without a matching opening brace {.';
    case 'UndefinedControlSequence':
      return `${err.message.replace('Undefined control sequence', 'unknown command')}. Check its spelling.`;
    case 'MissingOpenForSup':
      return 'a ^ (superscript) has nothing after it.';
    case 'MissingOpenForSub':
      return 'a _ (subscript) has nothing after it.';
    case 'ExtraLeftMissingRight':
      return 'a \\left has no matching \\right.';
    case 'MissingLeftExtraRight':
      return 'a \\right has no matching \\left.';
    case 'EnvMissingEnd':
      return `${err.message.replace('Missing', 'missing')}.`;
    default:
      return `${err.message}.`;
  }
}

function toParseError(err: unknown, line?: number): ParseError {
  if (err instanceof ParseError) return err;
  if (err instanceof TexInputError) return new ParseError(`Could not read the LaTeX: ${texHint(err)}`, line);
  const msg = err instanceof Error ? err.message : String(err);
  return new ParseError(`Could not read this equation: ${msg}`, line);
}

async function semanticTrees(converter: TexConverter, latexList: string[]) {
  const mmls = latexList.map((l) => {
    try {
      return converter.toMathML(l);
    } catch {
      return null;
    }
  });
  const els = await semanticOnly(mmls.map((m) => m ?? '<math></math>'));
  return els.map((el, i) => {
    if (!el || !mmls[i]) return null;
    try {
      return buildSemTree(el);
    } catch {
      return null;
    }
  });
}

let eqCounter = 0;

async function toEqData(mathml: string, latex: string | undefined, prefix: string, style: MathStyle): Promise<EqData> {
  const styles: SreStyle[] = style === 'mathspeak' ? [STYLES.mathspeakBrief, STYLES.mathspeak, STYLES.nemeth] : [STYLES.clearspeak, STYLES.clearspeakVerbose, STYLES.nemeth];
  // A stack without a fraction bar is "n choose k"; ClearSpeak reads it as a small matrix unless told.
  if (style === 'clearspeak' && /linethickness="0(?:\.0*)?[a-z]*"/.test(mathml)) {
    for (const i of [0, 1]) styles[i] = { ...styles[i], style: 'Matrix_Combinatoric' };
  }
  const [a, b, c] = await enrich(mathml, styles);
  const sem = buildSemTree(a);
  const svgPrefix = `stemeq${++eqCounter}-${prefix}`;
  const svg = renderSvg(serializeEnriched(a), svgPrefix);
  return { prefix, svgPrefix, latex, mathml, sem, normal: speechById(a), verbose: speechById(b), braille: speechById(c), svg };
}

async function attachKnown(d: EqData, converter: TexConverter): Promise<void> {
  const lib = await loadLibrary((l) => semanticTrees(converter, l));
  const hit = findKnown(lib, d.latex, canonicalKey(d.sem));
  if (!hit) return;
  const parts = new Map<string, KnownPart>();
  if (hit.parts.length) {
    walkSem(d.sem, (n) => {
      const k = canonicalKey(n);
      const p = hit.parts.find((x) => x.key === k);
      if (p && !parts.has(n.id)) parts.set(n.id, p.part);
    });
  }
  const info: KnownInfo = { name: hit.entry.name, meaning: hit.entry.meaning, variables: hit.variables, parts };
  d.known = info;
}

interface Unit {
  kind: 'equation' | 'derivation';
  data: EqData[];
}

async function buildUnit(src: EquationSource, prefix: string, style: MathStyle, converter: TexConverter): Promise<Unit> {
  if (src.kind === 'mathml') {
    let mml: string;
    try {
      mml = normalizeMathML(src.text);
    } catch (e) {
      throw new ParseError(`Could not read the MathML: ${e instanceof Error ? e.message : String(e)}`, src.line);
    }
    const d = await toEqData(mml, undefined, prefix, style);
    await attachKnown(d, converter);
    return { kind: 'equation', data: [d] };
  }
  const lines = splitMultiline(src.text);
  const texts = lines && lines.length >= 2 ? lines : [lines?.[0] ?? unwrapEquationEnv(src.text)];
  const data: EqData[] = [];
  for (let i = 0; i < texts.length; i++) {
    let mml: string;
    try {
      mml = converter.toMathML(texts[i]);
    } catch (e) {
      const err = toParseError(e, src.line);
      if (texts.length > 1) throw new ParseError(`Line ${i + 1}: ${err.message}`, src.line);
      throw err;
    }
    const d = await toEqData(mml, texts[i], texts.length > 1 ? `${prefix}-l${i + 1}` : prefix, style);
    await attachKnown(d, converter);
    data.push(d);
  }
  return { kind: texts.length > 1 ? 'derivation' : 'equation', data };
}

function unitNode(u: Unit, id: string, label?: string): NavNode {
  if (u.kind === 'derivation') return buildDerivation(u.data, id, label);
  return buildEquation(u.data[0], { id, label, withGlossary: true }).node;
}

/** Parse any supported input into a NavNode tree. */
export async function parseEquationInput(input: ModuleInput): Promise<ModuleResult> {
  const style: MathStyle = input.options?.mathStyle === 'mathspeak' ? 'mathspeak' : 'clearspeak';
  const extracted = extractEquations(input);
  try {
    await ensureSre();
  } catch (e) {
    throw new ParseError(`The speech engine could not start. ${e instanceof Error ? e.message : ''}`.trim());
  }
  const converter = createTexConverter();
  const warnings: string[] = [];

  if (extracted.mode === 'single') {
    const src = extracted.items[0];
    let unit: Unit;
    try {
      unit = await buildUnit(src, 'eq', style, converter);
    } catch (e) {
      throw toParseError(e, src.line > 1 ? src.line : undefined);
    }
    return { tree: unitNode(unit, 'eq'), warnings };
  }

  const n = extracted.items.length;
  const children: NavNode[] = [];
  const names: string[] = [];
  let firstError: ParseError | null = null;
  for (let k = 0; k < n; k++) {
    const src = extracted.items[k];
    try {
      const unit = await buildUnit(src, `eq${k + 1}`, style, converter);
      const child = unitNode(unit, `eq${k + 1}`, `Equation ${k + 1} of ${n}`);
      child.meta = { ...child.meta, sourceLine: src.line };
      children.push(child);
      names.push(unit.kind === 'derivation' ? 'derivation' : (unit.data[0].known?.name ?? ''));
    } catch (e) {
      const err = toParseError(e, src.line);
      firstError ??= err;
      warnings.push(`Equation ${k + 1} (line ${src.line}) was skipped. ${err.message}`);
    }
  }
  if (children.length === 0) throw firstError ?? new ParseError('No equations could be read.');
  const named = names.filter((x) => x && x !== 'derivation');
  const derivations = names.filter((x) => x === 'derivation').length;
  const others = names.filter((x) => !x).length;
  const parts = [...named];
  if (derivations) parts.push(derivations === 1 ? 'a derivation' : `${derivations} derivations`);
  if (others) parts.push(others === 1 ? (named.length || derivations ? 'one other equation' : 'one equation') : `${others} ${named.length || derivations ? 'other ' : ''}equations`);
  const count = children.length;
  const overview = `Text with ${count} ${count === 1 ? 'equation' : 'equations'}: ${listJoin(parts)}.`;
  const root = node({
    id: 'doc',
    kind: 'equation-list',
    label: `${count} ${count === 1 ? 'equation' : 'equations'}`,
    speech: {
      brief: `${count} equations`,
      normal: overview,
      verbose: `${overview} ${children.map((c) => `${c.label}: ${c.speech.normal}`).join(' ')}`,
    },
    summary: `This text contains ${count} equations. Open each one to explore it. ${named.length ? `Recognised: ${listJoin(named)}.` : ''}`.trim(),
    children,
    meta: { glossary: children.map((c) => `${c.label}. ${String(c.meta?.glossary ?? '')}`).join(' ') },
  });
  return { tree: root, warnings };
}
