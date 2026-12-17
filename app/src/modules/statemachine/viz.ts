/** One shared Graphviz WASM instance, loaded on first use. */
import type { Viz } from '@viz-js/viz';

let vizPromise: Promise<Viz> | null = null;

export function getViz(): Promise<Viz> {
  if (!vizPromise) {
    vizPromise = import('@viz-js/viz').then((m) => m.instance());
    vizPromise.catch(() => {
      vizPromise = null;
    });
  }
  return vizPromise;
}
