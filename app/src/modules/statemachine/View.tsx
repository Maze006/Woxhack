/**
 * Visual aid: the automaton drawn by Graphviz (viz-js WASM, one shared instance).
 * Highlights the focused state or transition, and the simulation's current states and path.
 * The SVG is aria-hidden and has no focusable elements; the navigator is the accessible interface.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { ModuleViewProps } from '../../core/module';
import { findById, walk } from '../../core/navnode';
import type { NavNode } from '../../core/navnode';
import { automatonOf } from './describe';
import { groupEdges, svgIds } from './model';
import type { Automaton } from './model';
import { useSimState } from './store';
import type { SimState } from './store';
import { toDot } from './toDot';
import { getViz } from './viz';
import './statemachine.css';

const SIM_CLASSES = ['sm-hl', 'sm-current', 'sm-path', 'sm-step', 'sm-final-accept', 'sm-final-reject'];

/** SVG id → NavNode id for clicks: states first, then outgoing transitions, then anything else. */
function svgToNav(tree: NavNode): Map<string, string> {
  const rank = (n: NavNode) =>
    n.kind === 'state' ? 0 : n.kind === 'transition' && n.meta?.direction === 'out' ? 1 : n.kind === 'transition' ? 2 : 3;
  const best = new Map<string, NavNode>();
  walk(tree, (n) => {
    if (n.highlight) {
      const cur = best.get(n.highlight);
      if (!cur || rank(n) < rank(cur)) best.set(n.highlight, n);
    }
  });
  return new Map([...best].map(([k, v]) => [k, v.id]));
}

function focusHighlights(tree: NavNode, focusedId: string | null): string[] {
  if (!focusedId) return [];
  const n = findById(tree, focusedId);
  if (!n) return [];
  const extra = Array.isArray(n.meta?.highlights) ? (n.meta.highlights as string[]) : [];
  return [...new Set([...(n.highlight ? [n.highlight] : []), ...extra])];
}

interface SimClasses {
  current: string[];
  path: string[];
  step: string[];
  finalClass: string | null;
}

function simHighlights(a: Automaton, sim: SimState): SimClasses | null {
  const r = sim.result;
  if (!r) return null;
  const index = new Map(a.states.map((s, i) => [s, i]));
  const edgeIndex = new Map(groupEdges(a).map((e) => [`${index.get(e.from)}>${index.get(e.to)}`, e.index]));
  const edgeId = (from: string, to: string) => {
    const i = edgeIndex.get(`${index.get(from)}>${index.get(to)}`);
    return i === undefined ? null : svgIds.edge(i);
  };
  const stateId = (s: string) => {
    const i = index.get(s);
    return i === undefined ? null : svgIds.state(i);
  };
  const ids = (xs: Array<string | null>) => xs.filter((x): x is string => x !== null);

  const upTo = r.steps.slice(0, sim.step + 1);
  const pathMoves = [...r.initialMoves, ...upTo.flatMap((s) => s.moves)];
  const stepMoves = sim.step >= 0 ? (r.steps[sim.step]?.moves ?? []) : r.initialMoves;
  const lastStep = sim.step >= 0 ? r.steps[sim.step] : undefined;
  // When stuck, keep showing the states the machine was stuck in.
  const currentStates = !lastStep ? r.initial : lastStep.after.length ? lastStep.after : lastStep.before;
  return {
    current: ids(currentStates.map(stateId)),
    path: ids(pathMoves.map((m) => edgeId(m.from, m.to))),
    step: ids(stepMoves.map((m) => edgeId(m.from, m.to))),
    finalClass: sim.done ? (r.accepted ? 'sm-final-accept' : 'sm-final-reject') : null,
  };
}

export default function StateMachineView({ tree, focusedId, onSelect }: ModuleViewProps) {
  const automaton = useMemo(() => automatonOf(tree), [tree]);
  const dot = useMemo(() => (automaton ? toDot(automaton) : null), [automaton]);
  const clickMap = useMemo(() => svgToNav(tree), [tree]);
  const hostRef = useRef<HTMLDivElement>(null);
  const [renderedDot, setRenderedDot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sim = useSimState();

  useEffect(() => {
    if (!dot) return;
    let cancelled = false;
    getViz()
      .then((viz) => {
        const host = hostRef.current;
        if (cancelled || !host) return;
        const svg = viz.renderSVGElement(dot);
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.classList.add('sm-svg');
        // Graphviz adds a <title> per element; not useful as hover tooltips here.
        for (const t of svg.querySelectorAll('title')) t.remove();
        host.replaceChildren(svg);
        setRenderedDot(dot);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError('The state diagram could not be drawn. The navigator still has the full description.');
      });
    return () => {
      cancelled = true;
    };
  }, [dot]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !automaton || renderedDot !== dot) return;
    for (const cls of SIM_CLASSES) for (const el of host.querySelectorAll(`.${cls}`)) el.classList.remove(cls);
    // Our ids are plain [a-z0-9-], so they need no escaping.
    const byId = (id: string) => host.querySelector(`[id="${id}"]`);
    const add = (ids: string[], cls: string) => {
      for (const id of ids) byId(id)?.classList.add(cls);
    };
    if (sim.tree === tree) {
      const s = simHighlights(automaton, sim);
      if (s) {
        add(s.path, 'sm-path');
        add(s.step, 'sm-step');
        add(s.current, 'sm-current');
        if (s.finalClass) add(s.current, s.finalClass);
      }
    }
    add(focusHighlights(tree, focusedId), 'sm-hl');
  }, [automaton, dot, renderedDot, tree, focusedId, sim]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const g = (e.target as Element).closest?.('g.node, g.edge');
    const navId = g?.id ? clickMap.get(g.id) : undefined;
    if (navId) onSelect(navId);
  };

  if (!automaton) return null;
  const running = sim.tree === tree && sim.running;
  return (
    <div className={`sm-view${running ? ' sm-running' : ''}`}>
      {/* Mouse-only shortcut for sighted helpers; keyboard users navigate the tree. */}
      <div ref={hostRef} className="sm-graph" aria-hidden="true" onClick={onClick} />
      {error ? <p className="sm-view-error">{error}</p> : null}
    </div>
  );
}
