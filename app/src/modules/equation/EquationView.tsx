import { useEffect, useMemo, useRef } from 'react';
import type { ModuleViewProps } from '../../core/module';
import { findById, walk, type NavNode } from '../../core/navnode';
import './equation.css';

interface Display {
  key: string;
  caption?: string;
  svg: string;
}

/** Every rendered equation in the tree (one per equation, or one per derivation step), in order. */
function collectDisplays(tree: NavNode): Display[] {
  const out: Display[] = [];
  walk(tree, (n) => {
    if (typeof n.meta?.svg === 'string') {
      out.push({ key: n.id, caption: n.kind === 'step' || tree.kind === 'equation-list' ? n.label : undefined, svg: n.meta.svg });
      return false;
    }
    return true;
  });
  return out;
}

function highlightIds(n: NavNode | null): string[] {
  if (!n) return [];
  const ids = n.meta?.highlightIds;
  if (Array.isArray(ids) && ids.length) return ids.filter((x): x is string => typeof x === 'string');
  return n.highlight ? [n.highlight] : [];
}

/** Elements of each glossary variable, in glossary order, so one variable keeps one colour. */
function variableElements(tree: NavNode): string[][] {
  const out: string[][] = [];
  walk(tree, (n) => {
    if (typeof n.meta?.variableKey === 'string') out.push(highlightIds(n));
    return true;
  });
  return out;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Rendered equation (MathJax SVG). Visual aid only; the navigator is the accessible interface. */
export function EquationView({ tree, focusedId, onSelect }: ModuleViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const displays = useMemo(() => collectDisplays(tree), [tree]);

  // highlight id → node id, for clicks. Glossary entries are skipped so a click selects the symbol itself.
  const byHighlight = useMemo(() => {
    const m = new Map<string, string>();
    walk(tree, (n) => {
      if (n.kind === 'glossary' || n.kind === 'variable') return false;
      if (n.highlight && !m.has(n.highlight)) m.set(n.highlight, n.id);
      return true;
    });
    return m;
  }, [tree]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll('.equation-hl-box').forEach((el) => el.remove());
    root.querySelectorAll('.equation-hl').forEach((el) => el.classList.remove('equation-hl'));
    const focused = focusedId ? findById(tree, focusedId) : null;
    let first: Element | null = null;
    for (const id of highlightIds(focused)) {
      const el = root.querySelector(`[id="${id.replace(/"/g, '')}"]`);
      if (!el) continue;
      first ??= el;
      el.classList.add('equation-hl');
      const g = el as SVGGraphicsElement;
      if (typeof g.getBBox !== 'function') continue;
      try {
        const b = g.getBBox();
        if (b.width === 0 && b.height === 0) continue;
        const pad = 60;
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('class', 'equation-hl-box');
        rect.setAttribute('x', String(b.x - pad));
        rect.setAttribute('y', String(b.y - pad));
        rect.setAttribute('width', String(b.width + 2 * pad));
        rect.setAttribute('height', String(b.height + 2 * pad));
        rect.setAttribute('rx', '60');
        g.insertBefore(rect, g.firstChild);
      } catch {
        // getBBox can throw for hidden elements; the colour highlight is enough then.
      }
    }
    if (first && typeof (first as Element).scrollIntoView === 'function') {
      first.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }, [focusedId, tree, displays]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    variableElements(tree).forEach((ids, i) => {
      for (const id of ids) root.querySelector(`[id="${id.replace(/"/g, '')}"]`)?.classList.add(`ss-var-${i % 6}`);
    });
  }, [tree, displays]);

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    for (let el = e.target as Element | null; el && el !== ref.current; el = el.parentElement) {
      const id = el.getAttribute('id');
      const target = id ? byHighlight.get(id) : undefined;
      if (target) {
        onSelect(target);
        return;
      }
    }
  };

  return (
    // Clicking is a convenience for sighted helpers; keyboard users use the navigator.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className="equation-view" ref={ref} aria-hidden="true" onClick={onClick}>
      {displays.map((d) => (
        <figure className="equation-display" key={d.key}>
          {d.caption && <figcaption className="equation-caption">{d.caption}</figcaption>}
          <div className="equation-svg" dangerouslySetInnerHTML={{ __html: d.svg }} />
        </figure>
      ))}
    </div>
  );
}

export default EquationView;
