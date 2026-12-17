/**
 * Hand-made SVG chart for sighted helpers (aria-hidden; the navigator is the accessible
 * interface). Highlights the focused node, shows a cursor synced to the sonification, and
 * clicking an element selects the matching node.
 */
import { useEffect, useMemo, useSyncExternalStore, type MouseEvent } from 'react';
import type { ModuleViewProps } from '../../core/module';
import { findById, type NavNode } from '../../core/navnode';
import { plotModel } from './actions';
import type { Highlight, PlotNodeMeta } from './describe';
import type { PlotModel } from './model';
import { getPlaybackState, setPlaybackState, stopPlayback, subscribePlayback } from './sonify';
import type { XY } from './stats';
import { categoryTicks, niceDomain, niceTicks } from './ticks';
import { fmtQuantity, type UnitInfo } from './units';
import './plot.css';

const W = 640;
const H = 420;
const LEFT = 70;
const RIGHT = 20;
const BOTTOM = 58;
const DASHES = ['', '9 5', '2 4', '11 4 2 4', '5 5', '1 6'];
const MAX_MARKERS = 40;

const colour = (i: number) => `var(--plot-s${i % 6})`;
const dash = (i: number) => DASHES[i % DASHES.length] || undefined;

interface Scale {
  sx: (x: number) => number;
  sy: (y: number) => number;
  xDom: [number, number];
  yDom: [number, number];
  top: number;
  bottom: number;
}

function makeScale(model: PlotModel, top: number): Scale {
  const all = model.series.flatMap((s) => s.points);
  let x0 = Infinity;
  let x1 = -Infinity;
  let lo = Infinity;
  let hi = -Infinity;
  for (const [x, y] of all) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  if (model.x.categories) {
    x0 = -0.5;
    x1 = model.x.categories.length - 0.5;
  } else if (model.kind === 'bar') {
    const pad = x1 > x0 ? (x1 - x0) / Math.max(2, all.length) : 1;
    x0 -= pad;
    x1 += pad;
  } else if (x1 === x0) {
    x0 -= 1;
    x1 += 1;
  }
  if (model.kind === 'bar' || model.kind === 'area') {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  const yDom = niceDomain(lo, hi);
  const bottom = H - BOTTOM;
  return {
    xDom: [x0, x1],
    yDom,
    top,
    bottom,
    sx: (x) => LEFT + ((x - x0) / (x1 - x0)) * (W - LEFT - RIGHT),
    sy: (y) => bottom - ((y - yDom[0]) / (yDom[1] - yDom[0] || 1)) * (bottom - top),
  };
}

function pathOf(points: readonly XY[], s: Scale): string {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${s.sx(x).toFixed(1)} ${s.sy(y).toFixed(1)}`).join('');
}

function axisTitle(name: string, unit?: UnitInfo): string {
  return unit ? `${name} (${unit.symbol})` : name;
}

function shorten(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/** Marker shape differs per series as well as colour. */
function Marker({ i, x, y, r = 3.5 }: { i: number; x: number; y: number; r?: number }) {
  const fill = colour(i);
  switch (i % 4) {
    case 1:
      return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} fill={fill} />;
    case 2:
      return <path d={`M${x} ${y - r * 1.3}L${x + r * 1.2} ${y + r}L${x - r * 1.2} ${y + r}Z`} fill={fill} />;
    case 3:
      return <path d={`M${x} ${y - r * 1.4}L${x + r * 1.4} ${y}L${x} ${y + r * 1.4}L${x - r * 1.4} ${y}Z`} fill={fill} />;
    default:
      return <circle cx={x} cy={y} r={r} fill={fill} />;
  }
}

/** Lay legend entries out in rows. */
function legendLayout(names: string[]): { items: Array<{ x: number; row: number; text: string }>; rows: number } {
  const items: Array<{ x: number; row: number; text: string }> = [];
  let x = LEFT;
  let row = 0;
  for (const n of names) {
    const text = shorten(n, 28);
    const w = 44 + text.length * 7.2;
    if (x + w > W - RIGHT && x > LEFT) {
      x = LEFT;
      row++;
    }
    items.push({ x, row, text });
    x += w;
  }
  return { items, rows: row + 1 };
}

/** The segment node of series i whose x range contains x, else the series node. */
function nodeAtX(tree: NavNode, model: PlotModel, i: number, x: number): string {
  const segs = findById(tree, `s${i}-segs`);
  const pts = model.series[i].points;
  const hit = segs?.children.find((c) => {
    const range = (c.meta as PlotNodeMeta | undefined)?.range;
    return !!range && x >= pts[range[0]][0] && x <= pts[range[1]][0];
  });
  return hit?.id ?? `s${i}`;
}

function HighlightLayer({ hl, model, s }: { hl: Highlight; model: PlotModel; s: Scale }) {
  const right = W - RIGHT;
  const ring = (x: number, y: number, k: string | number = 0, r = 8) => (
    <circle key={k} className="plot-ring" cx={s.sx(x)} cy={s.sy(y)} r={r} />
  );
  const band = (a: number, b: number) =>
    s.sx(b) - s.sx(a) < 2 ? (
      <line className="plot-guide" x1={s.sx(a)} x2={s.sx(a)} y1={s.top} y2={s.bottom} />
    ) : (
      <rect className="plot-band" x={s.sx(a)} y={s.top} width={s.sx(b) - s.sx(a)} height={s.bottom - s.top} />
    );
  switch (hl.t) {
    case 'chart':
      return <rect className="plot-outline" x={LEFT} y={s.top} width={right - LEFT} height={s.bottom - s.top} />;
    case 'axis':
      return hl.axis === 'x' ? (
        <rect className="plot-outline" x={LEFT - 6} y={s.bottom - 4} width={right - LEFT + 12} height={H - s.bottom + 2} />
      ) : (
        <rect className="plot-outline" x={2} y={s.top - 6} width={LEFT + 2} height={s.bottom - s.top + 12} />
      );
    case 'series':
    case 'range': {
      const all = model.series[hl.s].points;
      const pts = hl.t === 'range' ? all.slice(hl.i0, hl.i1 + 1) : all;
      if (model.kind === 'bar' || model.kind === 'scatter' || pts.length === 1) {
        const step = Math.max(1, Math.ceil(pts.length / 100));
        return <>{pts.filter((_, k) => k % step === 0).map((p, k) => ring(p[0], p[1], k, 6))}</>;
      }
      return (
        <>
          {hl.t === 'range' && band(pts[0][0], pts[pts.length - 1][0])}
          <path className="plot-halo" d={pathOf(pts, s)} />
          <path className="plot-emph" d={pathOf(pts, s)} stroke={colour(hl.s)} strokeDasharray={dash(hl.s)} />
          {hl.t === 'range' && ring(pts[0][0], pts[0][1], 'a', 5)}
          {hl.t === 'range' && ring(pts[pts.length - 1][0], pts[pts.length - 1][1], 'b', 5)}
        </>
      );
    }
    case 'point':
      return (
        <>
          <line className="plot-guide" x1={s.sx(hl.x)} x2={s.sx(hl.x)} y1={s.sy(hl.y)} y2={s.bottom} />
          <line className="plot-guide" x1={LEFT} x2={s.sx(hl.x)} y1={s.sy(hl.y)} y2={s.sy(hl.y)} />
          {ring(hl.x, hl.y)}
          <Marker i={hl.s} x={s.sx(hl.x)} y={s.sy(hl.y)} />
        </>
      );
    case 'points':
      return <>{hl.pts.map((p, k) => ring(p[0], p[1], k, 7))}</>;
    case 'band':
      return band(hl.x0, hl.x1);
    case 'cross':
      return (
        <>
          <line className="plot-guide" x1={s.sx(hl.x)} x2={s.sx(hl.x)} y1={s.top} y2={s.bottom} />
          {ring(hl.x, hl.y, 0, 9)}
        </>
      );
  }
}

export function PlotView({ tree, focusedId, onSelect, ctx }: ModuleViewProps) {
  const model = plotModel(tree);
  const playback = useSyncExternalStore(subscribePlayback, getPlaybackState);

  // "Stop everything" from the core silences the plot; leaving or replacing the plot does too.
  useEffect(() => ctx.onStopAll(() => stopPlayback()), [ctx]);
  useEffect(() => () => stopPlayback(), [tree]);
  // A finished audio-cursor marker goes away when the focus moves on.
  useEffect(() => {
    const st = getPlaybackState();
    if (!st.playing && st.x !== null) setPlaybackState({ source: null, x: null, y: null, series: null });
  }, [focusedId]);

  const legend = useMemo(() => legendLayout(model?.series.map((s) => s.name) ?? []), [model]);
  const titleH = model?.title ? 22 : 0;
  const top = titleH + legend.rows * 20 + 12;
  const scale = useMemo(() => (model ? makeScale(model, top) : null), [model, top]);
  if (!model || !scale) return null;

  const focused = focusedId ? findById(tree, focusedId) : null;
  const hl = (focused?.meta as PlotNodeMeta | undefined)?.hl;
  const focusSeries = hl && 's' in hl ? hl.s : null;
  const s = scale;
  const cats = model.x.categories;
  const xTicks = cats ? categoryTicks(cats.length, 12) : niceTicks(s.xDom[0], s.xDom[1], 8);
  const yTicks = niceTicks(s.yDom[0], s.yDom[1], 6);
  const longCats = !!cats && xTicks.length > 6;
  const k = model.series.length;
  const slot = cats ? (W - LEFT - RIGHT) / cats.length : (W - LEFT - RIGHT) / Math.max(2, model.series[0].points.length + 1);
  const barW = Math.max(1, (slot * 0.8) / k);
  const zeroY = s.sy(Math.min(Math.max(0, s.yDom[0]), s.yDom[1]));

  const clickSeries = (i: number) => (e: MouseEvent<SVGElement>) => {
    e.stopPropagation();
    const svg = e.currentTarget.ownerSVGElement;
    const box = svg?.getBoundingClientRect();
    if (!box || !box.width) return onSelect(`s${i}`);
    const px = ((e.clientX - box.left) / box.width) * W;
    const x = s.xDom[0] + ((px - LEFT) / (W - LEFT - RIGHT)) * (s.xDom[1] - s.xDom[0]);
    onSelect(nodeAtX(tree, model, i, x));
  };
  const select = (id: string) => (e: MouseEvent) => {
    e.stopPropagation();
    onSelect(id);
  };

  return (
    <div className="plot-view">
      <svg className="plot-svg" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false" onClick={() => onSelect('plot')}>
        {model.title && (
          <text className="plot-title" x={LEFT} y={16}>
            {shorten(model.title, 70)}
          </text>
        )}
        {model.series.map((ser, i) => {
          const it = legend.items[i];
          const y = titleH + it.row * 20 + 12;
          return (
            <g key={i} className="plot-legend" data-node={`s${i}`} onClick={select(`s${i}`)}>
              <line x1={it.x} x2={it.x + 28} y1={y} y2={y} stroke={colour(i)} strokeWidth={3} strokeDasharray={dash(i)} />
              <Marker i={i} x={it.x + 14} y={y} />
              <text x={it.x + 34} y={y + 4}>
                {it.text}
              </text>
              <title>{ser.name}</title>
            </g>
          );
        })}

        {yTicks.map((t) => (
          <g key={`y${t}`}>
            <line className="plot-grid" x1={LEFT} x2={W - RIGHT} y1={s.sy(t)} y2={s.sy(t)} />
            <text x={LEFT - 8} y={s.sy(t) + 4} textAnchor="end">
              {fmtQuantity(t)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <g key={`x${t}`}>
            {!cats && <line className="plot-grid" x1={s.sx(t)} x2={s.sx(t)} y1={s.top} y2={s.bottom} />}
            <line className="plot-axis" x1={s.sx(t)} x2={s.sx(t)} y1={s.bottom} y2={s.bottom + 5} />
            <text x={s.sx(t)} y={s.bottom + 19} textAnchor="middle">
              {cats ? shorten(cats[t], longCats ? 3 + (xTicks.length <= 8 ? 4 : 1) : 12).replace('…', longCats ? '' : '…') : fmtQuantity(t)}
            </text>
          </g>
        ))}
        {s.yDom[0] < 0 && s.yDom[1] > 0 && <line className="plot-zero" x1={LEFT} x2={W - RIGHT} y1={zeroY} y2={zeroY} />}
        <path className="plot-axis" d={`M${LEFT} ${s.top}V${s.bottom}H${W - RIGHT}`} />

        <g className="plot-axis-zone" data-node="axis-x" onClick={select('axis-x')}>
          <rect x={LEFT} y={s.bottom + 4} width={W - LEFT - RIGHT} height={BOTTOM - 4} fill="transparent" />
          <text className="plot-axis-title" x={(LEFT + W - RIGHT) / 2} y={H - 12} textAnchor="middle">
            {axisTitle(model.x.name, model.x.unit)}
          </text>
        </g>
        <g className="plot-axis-zone" data-node="axis-y" onClick={select('axis-y')}>
          <rect x={0} y={s.top} width={LEFT - 4} height={s.bottom - s.top} fill="transparent" />
          <text className="plot-axis-title" transform={`rotate(-90) translate(${-(s.top + s.bottom) / 2} 16)`} textAnchor="middle">
            {shorten(axisTitle(model.y.name, model.y.unit), 45)}
          </text>
        </g>

        {model.series.map((ser, i) => (
          <g key={i} className={`plot-series${focusSeries !== null && focusSeries !== i ? ' plot-dim' : ''}`} data-series={i}>
            {model.kind === 'bar' &&
              ser.points.map(([x, y], p) => (
                <rect
                  key={p}
                  data-node={`s${i}-p${p}`}
                  onClick={select(`s${i}-p${p}`)}
                  x={s.sx(x) - (barW * k) / 2 + i * barW}
                  y={Math.min(s.sy(y), zeroY)}
                  width={Math.max(1, barW - 1)}
                  height={Math.max(1, Math.abs(s.sy(y) - zeroY))}
                  fill={colour(i)}
                />
              ))}
            {(model.kind === 'line' || model.kind === 'area') && (
              <>
                {model.kind === 'area' && (
                  <path className="plot-area" fill={colour(i)} d={`${pathOf(ser.points, s)}L${s.sx(ser.points[ser.points.length - 1][0])} ${zeroY}L${s.sx(ser.points[0][0])} ${zeroY}Z`} />
                )}
                <path className="plot-line" d={pathOf(ser.points, s)} stroke={colour(i)} strokeDasharray={dash(i)} />
                <path className="plot-hit" d={pathOf(ser.points, s)} data-node={`s${i}`} onClick={clickSeries(i)} />
              </>
            )}
            {model.kind !== 'bar' &&
              (model.kind === 'scatter' || ser.points.length <= MAX_MARKERS) &&
              ser.points.map(([x, y], p) => (
                <g key={p} data-node={`s${i}-p${p}`} onClick={select(`s${i}-p${p}`)}>
                  <Marker i={i} x={s.sx(x)} y={s.sy(y)} />
                </g>
              ))}
          </g>
        ))}

        {hl && focused?.highlight && (
          <g id={focused.highlight} className="plot-highlight">
            <HighlightLayer hl={hl} model={model} s={s} />
          </g>
        )}

        {playback.x !== null && playback.x >= s.xDom[0] && playback.x <= s.xDom[1] && (
          <g className="plot-cursor" pointerEvents="none">
            <line x1={s.sx(playback.x)} x2={s.sx(playback.x)} y1={s.top} y2={s.bottom} />
            {playback.y !== null && <circle cx={s.sx(playback.x)} cy={s.sy(playback.y)} r={6} />}
          </g>
        )}
      </svg>
      <p className="plot-hint">
        <kbd>p</kbd> play the focused part, <kbd>Shift</kbd> <kbd>P</kbd> stop, <kbd>,</kbd> <kbd>.</kbd> step through data points.
      </p>
    </div>
  );
}
