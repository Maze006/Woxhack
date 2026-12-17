/**
 * Visual aid: the circuit drawn by Graphviz (viz-js WASM, one shared instance). Highlights the
 * focused component, node or group. The SVG is aria-hidden and has no focusable elements; the
 * navigator is the accessible interface.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { Graph, Viz } from '@viz-js/viz';
import type { ModuleViewProps } from '../../core/module';
import { clickTargets, highlightIds } from './viewMap';
import './circuit.css';

let vizPromise: Promise<Viz> | null = null;

/** The Graphviz WASM instance, created on first use and then reused. */
function getViz(): Promise<Viz> {
  if (!vizPromise) {
    vizPromise = import('@viz-js/viz').then((m) => m.instance());
    vizPromise.catch(() => {
      vizPromise = null;
    });
  }
  return vizPromise;
}

export default function CircuitView({ tree, focusedId, onSelect }: ModuleViewProps) {
  const graph = tree.meta?.graph as Graph | undefined;
  const targets = useMemo(() => clickTargets(tree), [tree]);
  const hostRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState<Graph | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!graph) return;
    let cancelled = false;
    getViz()
      .then((viz) => {
        const host = hostRef.current;
        if (cancelled || !host) return;
        const svg = viz.renderSVGElement(graph);
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.classList.add('circuit-svg');
        // Graphviz adds a <title> per element; not useful as hover tooltips here.
        for (const t of svg.querySelectorAll('title')) t.remove();
        host.replaceChildren(svg);
        setRendered(graph);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError('The circuit diagram could not be drawn. The navigator still has the full description.');
      });
    return () => {
      cancelled = true;
    };
  }, [graph]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || rendered !== graph) return;
    for (const el of host.querySelectorAll('.circuit-hl')) el.classList.remove('circuit-hl');
    // Our ids are plain [A-Za-z0-9_-], so they need no escaping.
    for (const id of highlightIds(tree, focusedId)) host.querySelector(`[id="${id}"]`)?.classList.add('circuit-hl');
  }, [graph, rendered, tree, focusedId]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const g = (e.target as Element).closest?.('g.node, g.edge');
    const navId = g?.id ? targets.get(g.id) : undefined;
    if (navId) onSelect(navId);
  };

  if (!graph) return null;
  return (
    <div className="circuit-view">
      {/* Mouse-only shortcut for sighted helpers; keyboard users navigate the tree. */}
      <div ref={hostRef} className="circuit-graph" aria-hidden="true" onClick={onClick} />
      {error ? <p className="circuit-view-error">{error}</p> : null}
    </div>
  );
}
