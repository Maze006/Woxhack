/**
 * Runs a simulation for the user: speaks and ticks each step on a timer, updates the store
 * the View highlights from, and ends with a success or error earcon.
 * Also usable by the core for a voice command such as "simulate 1 0 1".
 */
import type { AppContext } from '../../core/module';
import type { NavNode } from '../../core/navnode';
import { automatonOf } from './describe';
import { alphabetOf } from './model';
import { simulate, tokenizeInput } from './simulate';
import type { SimResult } from './simulate';
import { sayInput } from './speech';
import { getSimState, setSimState } from './store';

export const STEP_MS = 1100;

let timer: ReturnType<typeof setTimeout> | null = null;
/** Removes the "stop everything" listener of the playing simulation. */
let unsubscribeStopAll: (() => void) | null = null;

function releaseStopAll(): void {
  unsubscribeStopAll?.();
  unsubscribeStopAll = null;
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function stopSimulation(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  releaseStopAll();
  if (getSimState().running) setSimState({ running: false });
}

/** Start simulating `text` on the machine in `tree`. Returns the full result (null if the tree is not ours). */
export function runSimulation(tree: NavNode, text: string, ctx: AppContext, stepMs = STEP_MS): SimResult | null {
  stopSimulation();
  const a = automatonOf(tree);
  if (!a) return null;
  const tokens = tokenizeInput(text, alphabetOf(a));
  const result = simulate(a, tokens);
  setSimState({ tree, result, step: -1, running: true, done: false });
  ctx.speak(`Simulating ${sayInput(tokens)}. ${cap(result.startText)}.`);

  // Ctrl ("stop everything") cancels the remaining steps and the animation.
  unsubscribeStopAll = ctx.onStopAll(stopSimulation);

  let k = 0;
  const tick = () => {
    if (k < result.steps.length) {
      ctx.earcon('tick');
      ctx.speakQueued(result.steps[k].text);
      setSimState({ step: k });
      k++;
      timer = setTimeout(tick, stepMs);
    } else {
      timer = null;
      releaseStopAll();
      ctx.earcon(result.accepted ? 'success' : 'error');
      ctx.speakQueued(`${cap(result.reason)}.`);
      setSimState({ running: false, done: true });
    }
  };
  timer = setTimeout(tick, stepMs);
  return result;
}
