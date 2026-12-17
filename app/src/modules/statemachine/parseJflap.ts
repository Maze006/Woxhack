/**
 * JFLAP `.jff` (XML) finite automaton → Automaton. Uses the platform DOMParser.
 *
 *   <structure><type>fa</type><automaton>
 *     <state id="0" name="q0"><initial/></state>
 *     <state id="1" name="q1"><final/></state>
 *     <transition><from>0</from><to>1</to><read>a</read></transition>   (empty read = ε)
 *   </automaton></structure>
 *
 * `from` / `to` / `read` are accepted as child elements (what JFLAP writes) or as attributes.
 */
import { ParseError } from '../../core/module';
import { dedupeTransitions, isEpsilonToken } from './model';
import type { Automaton, ParseOutput, Transition } from './model';

const TYPE_NAMES: Record<string, string> = {
  pda: 'pushdown automaton',
  turing: 'Turing machine',
  mealy: 'Mealy machine',
  moore: 'Moore machine',
  grammar: 'grammar',
  re: 'regular expression',
  lsystem: 'L-system',
};

function childElements(el: Element, tag: string): Element[] {
  return [...el.children].filter((c) => c.tagName.toLowerCase() === tag);
}

/** Text of the first direct child `<tag>`, else the attribute `tag`, else undefined. */
function field(el: Element, tag: string): string | undefined {
  const child = childElements(el, tag)[0];
  if (child) return child.textContent ?? '';
  const attr = el.getAttribute(tag);
  return attr === null ? undefined : attr;
}

function xmlErrorLine(message: string): number | undefined {
  const m = /line\s*(?:number\s*)?:?\s*(\d+)/i.exec(message) ?? /^\s*(\d+):\d+/m.exec(message);
  return m ? Number(m[1]) : undefined;
}

export function parseJflap(text: string): ParseOutput {
  if (typeof DOMParser === 'undefined') throw new ParseError('This browser cannot read XML files.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) {
    const line = xmlErrorLine(err.textContent ?? '');
    throw new ParseError(
      `This JFLAP file is not well-formed XML${line ? ` (problem on line ${line})` : ''}.`,
      line,
    );
  }
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'structure') {
    throw new ParseError('Not a JFLAP file: the outermost element should be "structure".');
  }
  const type = (childElements(root, 'type')[0]?.textContent ?? '').trim().toLowerCase();
  if (type && type !== 'fa') {
    const name = TYPE_NAMES[type] ?? `"${type}"`;
    throw new ParseError(`This JFLAP file holds a ${name}, not a finite automaton. Only finite automata (type fa) are supported.`);
  }
  const container = childElements(root, 'automaton')[0] ?? root;

  let stateEls = childElements(container, 'state');
  if (stateEls.length === 0) stateEls = childElements(container, 'block');
  if (stateEls.length === 0) throw new ParseError('This JFLAP file has no states.');

  const nameById = new Map<string, string>();
  const usedNames = new Map<string, number>();
  const initial: string[] = [];
  const finals: string[] = [];
  const raw: Array<{ id: string; name: string }> = [];
  stateEls.forEach((el, i) => {
    const id = el.getAttribute('id');
    if (id === null || id.trim() === '') throw new ParseError(`State number ${i + 1} has no id.`);
    if (nameById.has(id)) throw new ParseError(`Two states share the id ${id}.`);
    const name = (el.getAttribute('name') ?? '').trim() || `q${id}`;
    nameById.set(id, name);
    usedNames.set(name, (usedNames.get(name) ?? 0) + 1);
    raw.push({ id, name });
    if (childElements(el, 'initial').length > 0) initial.push(id);
    if (childElements(el, 'final').length > 0) finals.push(id);
  });
  // Duplicate display names get their id appended so every state stays distinct.
  for (const r of raw) if ((usedNames.get(r.name) ?? 0) > 1) nameById.set(r.id, `${r.name} (id ${r.id})`);
  const nameOf = (id: string) => nameById.get(id) as string;

  if (initial.length === 0) throw new ParseError('No initial state. Mark one state as initial in JFLAP.');
  if (initial.length > 1) {
    throw new ParseError(
      `Found ${initial.length} initial states (${initial.map(nameOf).join(', ')}); a machine must have exactly one.`,
    );
  }

  const transitions: Transition[] = [];
  childElements(container, 'transition').forEach((el, i) => {
    const from = field(el, 'from')?.trim();
    const to = field(el, 'to')?.trim();
    if (from === undefined || to === undefined || from === '' || to === '') {
      throw new ParseError(`Transition number ${i + 1} is missing its from or to state.`);
    }
    for (const id of [from, to]) {
      if (!nameById.has(id)) {
        throw new ParseError(`Transition number ${i + 1} refers to state id ${id}, which does not exist.`);
      }
    }
    const read = field(el, 'read') ?? '';
    const symbol = read === '' || isEpsilonToken(read) ? null : read;
    transitions.push({ from: nameOf(from), to: nameOf(to), symbol });
  });

  const automaton: Automaton = {
    states: raw.map((r) => nameOf(r.id)),
    start: nameOf(initial[0]),
    accept: finals.map(nameOf),
    transitions: dedupeTransitions(transitions),
    format: 'jflap',
  };
  return { automaton, warnings: [] };
}
