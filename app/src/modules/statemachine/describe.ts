/**
 * Automaton + Analysis → NavNode tree.
 *
 *   root ("Deterministic finite automaton with 3 states, …")
 *   ├─ States → one node per state → its outgoing then incoming transitions (each links to the other end)
 *   ├─ Transition table → one row per state → one cell per symbol
 *   └─ Analysis → one node per finding
 *
 * Every state node links along its outgoing transitions, so the core's L key walks the graph.
 */
import { listJoin, plural } from '../../core/format';
import { node } from '../../core/navnode';
import type { NavLink, NavNode } from '../../core/navnode';
import type { Analysis } from './analyse';
import { compareSymbols, groupEdges, svgIds } from './model';
import type { Automaton, Edge, Sym } from './model';
import { sayInput, saySymbol, saySymbols, sayState, sayStates, showSymbol } from './speech';

export const ids = {
  root: 'sm-root',
  states: 'sm-states',
  state: (i: number) => `sm-state-${i}`,
  out: (i: number, edge: number) => `sm-state-${i}-out-${edge}`,
  in: (i: number, edge: number) => `sm-state-${i}-in-${edge}`,
  table: 'sm-table',
  row: (i: number) => `sm-row-${i}`,
  cell: (i: number, col: number) => `sm-cell-${i}-${col}`,
  findings: 'sm-findings',
  finding: (slug: string) => `sm-finding-${slug}`,
};

/** Meta stored on the root so the View and Controls can rebuild the picture and simulate. */
export interface RootMeta {
  automaton: Automaton;
}

export function automatonOf(tree: NavNode): Automaton | null {
  const a = (tree.meta as Partial<RootMeta> | undefined)?.automaton;
  return a && Array.isArray(a.states) ? a : null;
}

function showSymbols(syms: Sym[]): string {
  return listJoin(syms.map(showSymbol), 'or');
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** End with a full stop. Never capitalises: the text may start with a state name, where case matters. */
function sentence(s: string): string {
  const t = s.trim();
  return !t || /[.!?]$/.test(t) ? t : `${t}.`;
}

interface Finding {
  slug: string;
  label: string;
  brief: string;
  normal: string;
  verbose?: string;
  summary?: string;
  states?: string[];
  edges?: number[];
}

export function describe(a: Automaton, an: Analysis): NavNode {
  const index = new Map(a.states.map((s, i) => [s, i]));
  const idx = (s: string) => index.get(s) as number;
  const stateNodeId = (s: string) => ids.state(idx(s));
  const edges = groupEdges(a);
  const edgeBetween = new Map(edges.map((e) => [`${idx(e.from)}>${idx(e.to)}`, e]));
  const edgeOf = (from: string, to: string) => edgeBetween.get(`${idx(from)}>${idx(to)}`);
  const acceptSet = new Set(a.accept);
  const deadSet = new Set(an.dead);
  const trapSet = new Set(an.trap);
  const unreachableSet = new Set(an.unreachable);
  const symRank = (e: Edge) => e.symbols[0];

  const typeName = an.deterministic ? 'deterministic finite automaton' : 'nondeterministic finite automaton';
  const short = an.deterministic ? 'DFA' : 'NFA';
  const columns: Sym[] = [...an.alphabet, ...(an.hasEpsilon ? [null] : [])];

  // ---------------------------------------------------------------- states
  const outgoingOf = (s: string) =>
    edges.filter((e) => e.from === s).sort((x, y) => compareSymbols(symRank(x), symRank(y)) || idx(x.to) - idx(y.to));
  const incomingOf = (s: string) =>
    edges.filter((e) => e.to === s).sort((x, y) => idx(x.from) - idx(y.from) || compareSymbols(symRank(x), symRank(y)));
  const outMove = (e: Edge) =>
    e.to === e.from
      ? `on ${saySymbols(e.symbols)}, stay at ${sayState(e.to)}`
      : `on ${saySymbols(e.symbols)}, go to ${sayState(e.to)}`;

  const stateNodes = a.states.map((s, i) => {
    const say = sayState(s);
    const isStart = s === a.start;
    const accepting = acceptSet.has(s);
    const outs = outgoingOf(s);
    const ins = incomingOf(s);
    const outCount = a.transitions.filter((t) => t.from === s).length;
    const inCount = a.transitions.filter((t) => t.to === s).length;

    const flags: string[] = [];
    if (isStart) flags.push('start');
    if (accepting) flags.push('accepting');
    if (unreachableSet.has(s)) flags.push('unreachable');
    if (trapSet.has(s)) flags.push('trap');
    else if (deadSet.has(s) && a.accept.length > 0) flags.push('dead');
    const label = flags.length ? `${s} (${flags.join(', ')})` : s;

    let normal = `${say}${isStart ? ', start state' : ''}: ${plural(outCount, 'transition')} out, ${inCount} in, ${
      accepting ? 'accepting' : 'not accepting'
    }`;
    if (unreachableSet.has(s)) normal += ', unreachable';
    if (trapSet.has(s)) normal += ', trap state';
    else if (deadSet.has(s) && a.accept.length > 0) normal += ', dead state';

    const outSentence = outs.length ? outs.map((e) => sentence(cap(outMove(e)))).join(' ') : 'No transitions leave this state.';
    const inSentence = ins.length
      ? `Arrives ${listJoin(ins.map((e) => `from ${e.from === s ? 'itself' : sayState(e.from)} on ${saySymbols(e.symbols)}`))}.`
      : 'No transitions arrive here.';
    const missingHere = an.missing.filter((m) => m.state === s).map((m) => m.symbol);
    const missingSentence =
      an.deterministic && missingHere.length
        ? ` There is no move on ${saySymbols(missingHere)}, so reading ${missingHere.length === 1 ? 'it' : 'any of them'} here rejects the input.`
        : '';
    const verbose = `${sentence(normal)} ${outSentence} ${inSentence}${missingSentence}`;

    const summaryParts: string[] = [];
    if (isStart) summaryParts.push(`${say} is where the machine starts.`);
    summaryParts.push(
      accepting
        ? `${say} is an accepting state: if the input ends here, it is accepted.`
        : `${say} is not accepting: if the input ends here, it is rejected.`,
    );
    if (trapSet.has(s)) summaryParts.push('Once the machine gets here it can never leave, so the input will be rejected.');
    else if (deadSet.has(s) && a.accept.length > 0) summaryParts.push('From here no accepting state can be reached, so the input will be rejected.');
    if (unreachableSet.has(s)) summaryParts.push('No input ever reaches this state from the start.');
    for (const e of outs) {
      const what = e.symbols.map((x) => (x === null ? 'nothing (an epsilon move)' : saySymbol(x)));
      summaryParts.push(
        e.to === s ? `Reading ${listJoin(what, 'or')} keeps it here.` : `Reading ${listJoin(what, 'or')} moves it to ${sayState(e.to)}.`,
      );
    }

    const links: NavLink[] = outs.map((e) => ({ label: outMove(e), targetId: stateNodeId(e.to) }));

    const children: NavNode[] = [
      ...outs.map((e) =>
        node({
          id: ids.out(i, e.index),
          kind: 'transition',
          label: e.to === s ? `on ${showSymbols(e.symbols)}, stay` : `on ${showSymbols(e.symbols)} to ${e.to}`,
          speech: {
            brief: e.to === s ? 'self-loop' : `to ${sayState(e.to)}`,
            normal: outMove(e),
            verbose:
              `Transition from ${say} to ${sayState(e.to)} on input ${saySymbols(e.symbols)}.` +
              (e.to === s ? ' This is a self-loop.' : '') +
              (e.symbols.includes(null) ? ' An epsilon move happens without reading any input.' : ''),
          },
          summary:
            e.to === s
              ? `In ${say}, reading ${saySymbols(e.symbols)} keeps the machine in ${say}.`
              : `In ${say}, reading ${saySymbols(e.symbols)} moves the machine to ${sayState(e.to)}.`,
          links: [{ label: `go to ${sayState(e.to)}`, targetId: stateNodeId(e.to) }],
          highlight: svgIds.edge(e.index),
          meta: { from: e.from, to: e.to, direction: 'out' },
        }),
      ),
      ...ins.map((e) =>
        node({
          id: ids.in(i, e.index),
          kind: 'transition',
          label: `from ${e.from === s ? 'itself' : e.from} on ${showSymbols(e.symbols)}`,
          speech: {
            brief: `from ${e.from === s ? 'itself' : sayState(e.from)}`,
            normal: `in from ${e.from === s ? 'itself' : sayState(e.from)}, on ${saySymbols(e.symbols)}`,
            verbose: `Transition into ${say} from ${sayState(e.from)} on input ${saySymbols(e.symbols)}.`,
          },
          summary: `The machine comes into ${say} from ${sayState(e.from)} when it reads ${saySymbols(e.symbols)}.`,
          links: [{ label: `go to ${sayState(e.from)}`, targetId: stateNodeId(e.from) }],
          highlight: svgIds.edge(e.index),
          meta: { from: e.from, to: e.to, direction: 'in' },
        }),
      ),
    ];

    return node({
      id: ids.state(i),
      kind: 'state',
      label,
      speech: { brief: `state ${say}${accepting ? ', accepting' : ''}`, normal, verbose },
      summary: summaryParts.join(' '),
      children,
      links,
      highlight: svgIds.state(i),
      meta: { state: s },
    });
  });

  const acceptPhrase =
    a.accept.length === 0
      ? 'no accepting states'
      : a.accept.length === 1
        ? `accepting state ${sayState(a.accept[0])}`
        : `accepting states ${sayStates(a.accept)}`;

  const statesGroup = node({
    id: ids.states,
    kind: 'states',
    label: `States (${a.states.length})`,
    speech: {
      brief: `states, ${a.states.length}`,
      normal: `${plural(a.states.length, 'state')}: ${sayStates(a.states)}. Start at ${sayState(a.start)}, ${acceptPhrase}.`,
      verbose: `${plural(a.states.length, 'state')}: ${sayStates(a.states)}. The start state is ${sayState(a.start)}, and the machine has ${acceptPhrase}. Move into a state to hear its transitions, or follow its links to jump along them.`,
    },
    summary: 'The states are the places the machine can be in while it reads the input.',
    children: stateNodes,
  });

  // ---------------------------------------------------------------- transition table
  const targetsOf = (s: string, sym: Sym) =>
    a.states.filter((t) => a.transitions.some((x) => x.from === s && x.to === t && x.symbol === sym));
  const sayTargets = (ts: string[]) => (ts.length === 0 ? 'nothing' : sayStates(ts));

  const rows = a.states.map((s, i) => {
    const say = sayState(s);
    const cells = columns.map((sym, col) => {
      const targets = targetsOf(s, sym);
      const edgeIds = targets.map((t) => edgeOf(s, t)).filter((e): e is Edge => !!e).map((e) => svgIds.edge(e.index));
      const symSaid = saySymbol(sym);
      const normal = targets.length === 0 ? `${say} on ${symSaid}: no transition` : `${say} on ${symSaid}: ${sayStates(targets)}`;
      const missing = targets.length === 0 && sym !== null && an.deterministic;
      return node({
        id: ids.cell(i, col),
        kind: 'table-cell',
        label: `${s} on ${showSymbol(sym)}`,
        speech: {
          brief: sayTargets(targets),
          normal,
          verbose:
            sentence(normal) +
            (missing ? ' This transition is missing, so reading it here rejects the input.' : '') +
            (targets.length > 1 ? ' The machine goes to all of these states at once.' : ''),
        },
        links: targets.map((t) => ({ label: `go to ${sayState(t)}`, targetId: stateNodeId(t) })),
        highlight: edgeIds[0] ?? svgIds.state(i),
        meta: edgeIds.length > 1 ? { highlights: edgeIds } : undefined,
      });
    });
    const rowText = columns.map((sym) => `on ${saySymbol(sym)}, ${sayTargets(targetsOf(s, sym))}`).join('; ');
    return node({
      id: ids.row(i),
      kind: 'table-row',
      label: `Row ${s}`,
      speech: {
        brief: `row ${say}`,
        normal: columns.length ? `${say}: ${rowText}` : `${say}: no columns`,
        verbose: `Row for ${say}${s === a.start ? ', the start state' : ''}${acceptSet.has(s) ? ', accepting' : ''}. ${
          columns.length ? sentence(cap(rowText)) : ''
        }`.trim(),
      },
      children: cells,
      links: [{ label: `go to state ${say}`, targetId: stateNodeId(s) }],
      highlight: svgIds.state(i),
    });
  });

  const table = node({
    id: ids.table,
    kind: 'table',
    label: 'Transition table',
    speech: {
      brief: 'transition table',
      normal: `Transition table: ${plural(a.states.length, 'row')}, one per state, and ${plural(columns.length, 'column')}${
        columns.length ? `: ${saySymbols(columns, 'and')}` : ''
      }.`,
      verbose: `Transition table: ${plural(a.states.length, 'row')}, one per state, and ${plural(columns.length, 'column')}${
        columns.length ? `: ${saySymbols(columns, 'and')}` : ''
      }. Each cell says where the machine goes from that state on that symbol.`,
    },
    summary: 'The table lists, for every state and every symbol, where the machine goes next.',
    children: rows,
  });

  // ---------------------------------------------------------------- findings
  const findings: Finding[] = [];
  const sayReason = (r: Analysis['nondeterminism'][number]) =>
    r.kind === 'epsilon'
      ? `${sayState(r.from)} has an epsilon move to ${sayState(r.to)}`
      : `${sayState(r.from)} on ${saySymbol(r.symbol)} can go to ${sayStates(r.targets, 'or')}`;

  if (an.deterministic) {
    findings.push({
      slug: 'type',
      label: 'Deterministic (DFA)',
      brief: 'deterministic',
      normal: 'Deterministic: each state has at most one move for each symbol, and there are no epsilon moves.',
      summary: 'At every step there is never a choice: the next state is always decided by the symbol read.',
    });
  } else {
    const rs = an.nondeterminism;
    const shown = rs.slice(0, 3).map(sayReason);
    const more = rs.length > 3 ? `, and ${rs.length - 3} more` : '';
    const reasonEdges = rs
      .flatMap((r) => (r.kind === 'epsilon' ? [edgeOf(r.from, r.to)] : r.targets.map((t) => edgeOf(r.from, t))))
      .filter((e): e is Edge => !!e)
      .map((e) => e.index);
    findings.push({
      slug: 'type',
      label: 'Nondeterministic (NFA)',
      brief: 'nondeterministic',
      normal: `Nondeterministic, because ${listJoin(shown)}${more}.`,
      verbose: `Nondeterministic, because ${listJoin(rs.map(sayReason))}. An NFA follows every possible move at once, and accepts if any of them ends in an accepting state.`,
      summary: 'Sometimes the machine has a choice of moves. It tries all of them at the same time.',
      states: [...new Set(rs.map((r) => r.from))],
      edges: [...new Set(reasonEdges)],
    });
  }

  if (an.deterministic) {
    if (an.complete) {
      findings.push({
        slug: 'complete',
        label: 'Complete',
        brief: 'complete',
        normal: 'Complete: every state has a move for every symbol.',
      });
    } else {
      const items = an.missing.map((m) => `${sayState(m.state)} on ${saySymbol(m.symbol)}`);
      findings.push({
        slug: 'missing',
        label: plural(an.missing.length, 'missing transition'),
        brief: plural(an.missing.length, 'missing transition'),
        normal: `Incomplete: ${plural(an.missing.length, 'transition is', 'transitions are')} missing: ${listJoin(items)}.`,
        verbose: `Incomplete: ${plural(an.missing.length, 'transition is', 'transitions are')} missing: ${listJoin(items)}. When the machine reads a symbol that has no move, the input is rejected straight away.`,
        summary: 'Some states have no arrow for some symbols. If one of those symbols is read there, the input fails.',
        states: [...new Set(an.missing.map((m) => m.state))],
      });
    }
  }

  if (a.accept.length === 0) {
    findings.push({
      slug: 'no-accept',
      label: 'No accepting states',
      brief: 'no accepting states',
      normal: 'There are no accepting states, so every input is rejected.',
    });
  }

  if (an.unreachable.length) {
    const u = an.unreachable;
    findings.push({
      slug: 'unreachable',
      label: plural(u.length, 'unreachable state'),
      brief: plural(u.length, 'unreachable state'),
      normal: `${sayStates(u)} ${u.length === 1 ? 'is' : 'are'} unreachable: no path leads there from the start state ${sayState(a.start)}.`,
      summary: 'Some states can never be visited, whatever the input. They could be removed without changing what the machine accepts.',
      states: u,
    });
  } else {
    findings.push({
      slug: 'reachable',
      label: 'All states reachable',
      brief: 'all states reachable',
      normal: `Every state can be reached from the start state ${sayState(a.start)}.`,
    });
  }

  if (a.accept.length > 0) {
    for (const s of an.dead) {
      const trap = trapSet.has(s);
      findings.push({
        slug: `dead-${idx(s)}`,
        label: `${trap ? 'Trap' : 'Dead'} state ${s}`,
        brief: `${sayState(s)} is a ${trap ? 'trap' : 'dead'} state`,
        normal: trap
          ? `${sayState(s)} is a trap state: once the machine enters it, it stays there and can never accept.`
          : `${sayState(s)} is a dead state: it is not accepting and no accepting state can be reached from it, so any input that gets there is rejected.`,
        states: [s],
      });
    }
  }

  // Language facts: only statements that are certainly true.
  const L = an.language;
  if (L.emptyLanguage && a.accept.length > 0) {
    findings.push({
      slug: 'empty-language',
      label: 'Accepts nothing',
      brief: 'accepts nothing',
      normal: 'Accepts no strings at all: no accepting state can be reached from the start state.',
    });
  }
  if (L.acceptsEmpty) {
    const viaStart = acceptSet.has(a.start);
    findings.push({
      slug: 'empty-string',
      label: 'Accepts the empty string',
      brief: 'accepts the empty string',
      normal: viaStart
        ? `Accepts the empty string, because the start state ${sayState(a.start)} is accepting.`
        : `Accepts the empty string, because epsilon moves lead from the start state ${sayState(a.start)} to the accepting ${
            L.emptyWitness.length === 1 ? 'state' : 'states'
          } ${sayStates(L.emptyWitness)}.`,
      summary: 'If the input is empty, with no symbols at all, the machine says yes.',
      states: viaStart ? [a.start] : L.emptyWitness,
    });
  } else if (!L.emptyLanguage) {
    findings.push({
      slug: 'empty-string',
      label: 'Rejects the empty string',
      brief: 'rejects the empty string',
      normal: `Rejects the empty string, because the start state ${sayState(a.start)} is not accepting${
        an.hasEpsilon ? ' and no epsilon moves lead from it to an accepting state' : ''
      }.`,
      states: [a.start],
    });
    if (L.shortestAccepted && L.shortestAccepted.length > 0) {
      const w = L.shortestAccepted;
      findings.push({
        slug: 'shortest',
        label: 'Shortest accepted input',
        brief: `shortest accepted input has ${plural(w.length, 'symbol')}`,
        normal: `The shortest accepted inputs have ${plural(w.length, 'symbol')}, for example ${sayInput(w)}.`,
        summary: `The shortest inputs this machine accepts are ${plural(w.length, 'symbol')} long. One example is ${sayInput(w)}.`,
      });
    }
  }
  if (!L.emptyLanguage) {
    findings.push(
      L.infinite
        ? {
            slug: 'infinite',
            label: 'Infinitely many strings',
            brief: 'accepts infinitely many strings',
            normal: 'Accepts infinitely many strings, because a loop on the way to an accepting state can be repeated any number of times.',
          }
        : {
            slug: 'finite',
            label: 'Finitely many strings',
            brief: 'accepts finitely many strings',
            normal: 'Accepts only finitely many strings: no loop lies on a path to an accepting state.',
          },
    );
  }
  if (L.universal === true) {
    findings.push({
      slug: 'universal',
      label: 'Accepts every string',
      brief: 'accepts every string',
      normal: `Accepts every string made of ${saySymbols(an.alphabet, 'and')}.`,
    });
  }

  if (an.selfLoops.length) {
    const items = an.selfLoops.map((l) => `${sayState(l.state)} on ${saySymbols(l.symbols)}`);
    findings.push({
      slug: 'self-loops',
      label: plural(an.selfLoops.length, 'self-loop'),
      brief: plural(an.selfLoops.length, 'self-loop'),
      normal: `Self-loops, where a symbol keeps the machine in the same state: ${listJoin(items)}.`,
      states: an.selfLoops.map((l) => l.state),
      edges: an.selfLoops.map((l) => edgeOf(l.state, l.state)).filter((e): e is Edge => !!e).map((e) => e.index),
    });
  }

  if (an.cycles.length === 1 && an.cycles[0].length === a.states.length) {
    findings.push({
      slug: 'scc',
      label: 'Strongly connected',
      brief: 'strongly connected',
      normal: `Strongly connected: every one of the ${plural(a.states.length, 'state')} can reach every other.`,
      states: an.cycles[0],
    });
  } else if (an.cycles.length) {
    const groups = an.cycles.map((c) => sayStates(c));
    findings.push({
      slug: 'scc',
      label: plural(an.cycles.length, 'strongly connected group'),
      brief: plural(an.cycles.length, 'strongly connected group'),
      normal: `${an.cycles.length === 1 ? 'One group of states' : `${cap(plural(an.cycles.length, 'group'))} of states`} where every state can reach every other: ${groups.join('; ')}.`,
      states: an.cycles.flat(),
    });
  } else {
    findings.push({
      slug: 'scc',
      label: 'No cycles between states',
      brief: 'no cycles between states',
      normal: 'No cycles between different states: apart from self-loops, the machine never comes back to a state it has left.',
    });
  }

  const findingNodes = findings.map((f) => {
    const stateIds = (f.states ?? []).map((s) => svgIds.state(idx(s)));
    const edgeIds = (f.edges ?? []).map((e) => svgIds.edge(e));
    const highlights = [...edgeIds, ...stateIds];
    return node({
      id: ids.finding(f.slug),
      kind: 'finding',
      label: f.label,
      speech: { brief: f.brief, normal: f.normal, verbose: f.verbose ?? f.normal },
      summary: f.summary,
      links: [...new Set(f.states ?? [])].map((s) => ({ label: `go to ${sayState(s)}`, targetId: stateNodeId(s) })),
      highlight: highlights[0],
      meta: highlights.length > 1 ? { highlights } : undefined,
    });
  });

  const findingsGroup = node({
    id: ids.findings,
    kind: 'findings',
    label: `Analysis (${findings.length})`,
    speech: {
      brief: 'analysis',
      normal: `Analysis, ${plural(findings.length, 'finding')}: ${listJoin(findings.map((f) => f.brief))}.`,
      verbose: `Analysis, ${plural(findings.length, 'finding')}: ${listJoin(findings.map((f) => f.brief))}. Move into this group to hear each finding in full.`,
    },
    summary: 'Facts worked out about this machine: its type, gaps, unreachable or dead states, and what it accepts.',
    children: findingNodes,
  });

  // ---------------------------------------------------------------- root
  const alphabetPhrase =
    an.alphabet.length === 0 ? 'no input symbols' : `alphabet ${saySymbols(an.alphabet, 'and')}`;
  const epsPhrase = an.hasEpsilon ? ', plus epsilon moves' : '';
  const normal = `${cap(typeName)} with ${plural(a.states.length, 'state')}, ${alphabetPhrase}${epsPhrase}, starts at ${sayState(a.start)}, ${acceptPhrase}.`;

  const extra: string[] = [];
  if (an.deterministic) {
    extra.push(
      an.complete
        ? 'It is complete: every state has a move for every symbol.'
        : `It is incomplete: ${plural(an.missing.length, 'transition is', 'transitions are')} missing.`,
    );
  }
  if (L.acceptsEmpty) extra.push('It accepts the empty string.');
  if (an.unreachable.length) extra.push(`${plural(an.unreachable.length, 'state is', 'states are')} unreachable.`);
  extra.push(`${plural(findings.length, 'finding')} under Analysis.`);

  const summary = an.deterministic
    ? `This is a state machine called a DFA. It reads the input one symbol at a time, starting in ${sayState(a.start)}. Each symbol moves it along exactly one arrow to the next state${
        an.complete ? '' : ', and if there is no arrow for a symbol the input is rejected'
      }. If it finishes in an accepting state (${a.accept.length ? sayStates(a.accept, 'or') : 'there are none'}), the input is accepted; otherwise it is rejected.`
    : `This is a state machine called an NFA. It can be in several states at once. It starts in ${sayState(a.start)}. When a symbol has several arrows it follows all of them${
        an.hasEpsilon ? ', and epsilon arrows are followed without reading anything' : ''
      }. The input is accepted if any state it ends in is accepting (${a.accept.length ? sayStates(a.accept, 'or') : 'there are none'}).`;

  const meta: RootMeta = { automaton: a };
  return node({
    id: ids.root,
    kind: 'automaton',
    label: `${short} with ${plural(a.states.length, 'state')}`,
    speech: {
      brief: `${typeName}, ${plural(a.states.length, 'state')}`,
      normal,
      verbose: `${normal} ${extra.join(' ')}`,
    },
    summary,
    children: [statesGroup, table, findingsGroup],
    meta: meta as unknown as Record<string, unknown>,
  });
}

/** Warnings worth showing and speaking when the machine is loaded. */
export function warningsFor(an: Analysis): string[] {
  const w = [...an.warnings];
  if (an.deterministic && an.missing.length) {
    const items = an.missing.map((m) => `${sayState(m.state)} on ${saySymbol(m.symbol)}`);
    w.push(`${an.missing.length === 1 ? 'Missing transition' : 'Missing transitions'}: ${listJoin(items)}.`);
  }
  if (an.unreachable.length) w.push(`Unreachable ${an.unreachable.length === 1 ? 'state' : 'states'}: ${sayStates(an.unreachable)}.`);
  return w;
}
