/**
 * Plot keys: `p` play the focused part, `Shift+P` stop, `,` / `.` move an audio cursor one data
 * point back / forward (plays its tone and speaks "x 2.5 seconds, y 3.1 volts").
 */
import type { AppContext, ModuleAction } from '../../core/module';
import { findById, pathTo, type NavNode } from '../../core/navnode';
import type { PlotNodeMeta } from './describe';
import type { PlotModel } from './model';
import { player, playPoint, playSpec, stopPlayback } from './sonify';
import { sayQuantity } from './units';

export function plotModel(tree: NavNode): PlotModel | null {
  return (tree.meta?.plot as PlotModel | undefined) ?? null;
}

/** The focused node or its nearest ancestor that has something to play, else the whole plot. */
export function playableNode(node: NavNode, tree: NavNode): NavNode {
  const path = pathTo(tree, node.id);
  for (let i = path.length - 1; i >= 0; i--) {
    const n = findById(tree, path[i]);
    if (n?.sonify) return n;
  }
  return tree;
}

export function playNode(node: NavNode, tree: NavNode, ctx: AppContext): void {
  const target = playableNode(node, tree);
  const spec = target.sonify;
  if (!spec) return;
  const model = plotModel(tree);
  const meta = (target.meta ?? {}) as PlotNodeMeta;
  const timbres = spec.series.map((s) => Math.max(0, model?.series.findIndex((m) => m.name === s.name) ?? 0));
  ctx.stopSpeech();
  playSpec(ctx, spec, { mode: meta.playMode ?? 'sequence', timbres });
}

// ---------------------------------------------------------------------------
// Audio cursor
// ---------------------------------------------------------------------------

interface Cursor {
  tree: NavNode;
  /** The node the cursor was started from; focusing another node restarts it there. */
  nodeId: string;
  series: number;
  index: number;
}

let cursor: Cursor | null = null;

/** Where the next step lands: from the cursor if we are still on the same node, else from the node. */
export function nextCursorIndex(prev: number | null, meta: PlotNodeMeta, dir: 1 | -1, n: number): { index: number; atEnd: boolean } {
  let target: number;
  if (prev !== null) target = prev + dir;
  else if (meta.index !== undefined) target = meta.index + dir;
  else {
    const [a, b] = meta.range ?? [0, n - 1];
    target = dir === 1 ? a : b;
  }
  const index = Math.min(n - 1, Math.max(0, target));
  return { index, atEnd: index !== target };
}

export function stepCursor(node: NavNode, tree: NavNode, ctx: AppContext, dir: 1 | -1): void {
  const model = plotModel(tree);
  if (!model) return;
  const meta = (node.meta ?? {}) as PlotNodeMeta;
  const same = cursor !== null && cursor.tree === tree && cursor.nodeId === node.id;
  const si = same && cursor ? cursor.series : (meta.series ?? 0);
  const series = model.series[si] ?? model.series[0];
  const { index, atEnd } = nextCursorIndex(same && cursor ? cursor.index : null, meta, dir, series.points.length);
  cursor = { tree, nodeId: node.id, series: si, index };

  const [x, y] = series.points[index];
  const spec = findById(tree, `s${si}`)?.sonify;
  const cats = model.x.categories;
  const xWords = cats ? (cats[Math.round(x)] ?? String(x)) : sayQuantity(x, model.x.unit);
  const yWords = sayQuantity(y, series.unit ?? model.y.unit);
  const edge = atEnd ? (dir === 1 ? 'Last point. ' : 'First point. ') : '';
  const who = model.series.length > 1 ? `${series.name}: ` : '';
  if (atEnd) ctx.earcon('edge');
  if (spec) playPoint(ctx, x, y, series.name, spec.xRange, spec.yRange, si);
  ctx.speak(`${edge}${who}x ${xWords}, y ${yWords}`);
}

export const plotActions: ModuleAction[] = [
  {
    key: 'p',
    label: 'Play the focused part of the plot as sound',
    run: (node, tree, ctx) => playNode(node, tree, ctx),
  },
  {
    key: 'P',
    label: 'Stop the plot sound',
    run: (_node, _tree, ctx) => {
      if (player.isPlaying()) stopPlayback();
      else ctx.speak('Nothing is playing.');
    },
  },
  {
    key: ',',
    label: 'Audio cursor: previous data point',
    run: (node, tree, ctx) => stepCursor(node, tree, ctx, -1),
  },
  {
    key: '.',
    label: 'Audio cursor: next data point',
    run: (node, tree, ctx) => stepCursor(node, tree, ctx, 1),
  },
];
