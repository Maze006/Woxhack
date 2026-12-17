/**
 * Tiny store shared by Controls (which runs simulations) and View (which highlights them).
 * Module-local on purpose: no window globals, no persistence.
 */
import { useSyncExternalStore } from 'react';
import type { NavNode } from '../../core/navnode';
import type { SimResult } from './simulate';

export interface SimState {
  /** The tree the current result belongs to; other trees ignore it. */
  tree: NavNode | null;
  result: SimResult | null;
  /** -1 while showing the start states; k after step k has been read. */
  step: number;
  running: boolean;
  done: boolean;
}

const EMPTY: SimState = { tree: null, result: null, step: -1, running: false, done: false };
let state: SimState = EMPTY;
const listeners = new Set<() => void>();

export function getSimState(): SimState {
  return state;
}

export function setSimState(patch: Partial<SimState>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function resetSimState(): void {
  state = EMPTY;
  for (const l of listeners) l();
}

export function subscribeSim(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSimState(): SimState {
  return useSyncExternalStore(subscribeSim, getSimState, getSimState);
}

// The "t" action asks the Controls to focus their input.
let focusInput: (() => void) | null = null;

export function registerInputFocus(fn: () => void): () => void {
  focusInput = fn;
  return () => {
    if (focusInput === fn) focusInput = null;
  };
}

/** Returns false when no Controls are mounted. */
export function requestInputFocus(): boolean {
  if (!focusInput) return false;
  focusInput();
  return true;
}
