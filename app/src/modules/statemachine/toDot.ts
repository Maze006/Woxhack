/**
 * Automaton → DOT for the View. Node and edge `id`s equal the NavNodes' `highlight` values,
 * so the rendered SVG elements can be found by id.
 */
import { groupEdges, showSymbolList, svgIds } from './model';
import type { Automaton } from './model';

/** Quote a string as a DOT ID. Backslashes are doubled so Graphviz escapes (\n, \N, \l) stay literal. */
export function dotQuote(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}"`;
}

export function toDot(a: Automaton): string {
  const index = new Map(a.states.map((s, i) => [s, i]));
  const name = (s: string) => `s${index.get(s)}`;
  const accept = new Set(a.accept);
  const lines: string[] = [
    'digraph automaton {',
    '  graph [rankdir=LR, bgcolor="transparent", pad="0.2", nodesep="0.35", ranksep="0.45", fontname="Helvetica,Arial,sans-serif"];',
    '  node [shape=circle, fontname="Helvetica,Arial,sans-serif", fontsize=14, margin="0.04"];',
    '  edge [fontname="Helvetica,Arial,sans-serif", fontsize=13, arrowsize=0.8];',
    `  __sm_start [shape=point, style=invis, width=0.01, height=0.01, label="", id=${dotQuote('smv-start')}];`,
  ];
  a.states.forEach((s, i) => {
    const shape = accept.has(s) ? 'doublecircle' : 'circle';
    lines.push(`  s${i} [id=${dotQuote(svgIds.state(i))}, class="sm-state", label=${dotQuote(s)}, shape=${shape}];`);
  });
  lines.push(`  __sm_start -> ${name(a.start)} [id=${dotQuote(svgIds.startArrow)}, class="sm-start"];`);
  for (const e of groupEdges(a)) {
    lines.push(
      `  ${name(e.from)} -> ${name(e.to)} [id=${dotQuote(svgIds.edge(e.index))}, class="sm-edge", label=${dotQuote(
        showSymbolList(e.symbols),
      )}];`,
    );
  }
  lines.push('}');
  return lines.join('\n');
}
