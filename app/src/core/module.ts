/**
 * The module contract. Each content type lives in `src/modules/<id>/` and default-exports a
 * StemModule from `src/modules/<id>/index.ts`. The registry finds modules automatically
 * (see `src/modules/registry.ts`), so no shared file needs editing to add one.
 */
import type { ComponentType } from 'react';
import type { NavNode } from './navnode';

export type ModuleId = 'equation' | 'plot' | 'statemachine' | 'circuit';

/** User settings that affect parsing/description. All optional; modules pick their own defaults. */
export interface ParseOptions {
  /** Equation speech style. Default 'clearspeak'. */
  mathStyle?: 'clearspeak' | 'mathspeak';
  /** The text was typed or copied by a person, so "x^10" and "a/b" mean what they look like. */
  plainText?: boolean;
  /** Text found around an equation on a web page, which often says what its letters mean. */
  nearby?: string;
}

/** What the user gave us. Text inputs (pasted or a text file) arrive as `text`. */
export interface ModuleInput {
  text: string;
  /** Original filename if it came from a file, e.g. "rc.cir", "dfa.dot". */
  filename?: string;
  options?: ParseOptions;
}

export interface ModuleResult {
  tree: NavNode;
  /** Non-fatal issues to show and speak, e.g. "Transition from q3 on 0 is missing". */
  warnings: string[];
}

/** Thrown by `parse` for input that cannot be understood. The message is shown and spoken. */
export class ParseError extends Error {
  /** 1-based line of the problem, if known. */
  readonly line?: number;
  constructor(message: string, line?: number) {
    super(message);
    this.name = 'ParseError';
    if (line !== undefined) this.line = line;
  }
}

export interface Sample {
  id: string;
  /** Shown on the sample button, e.g. "Quadratic formula". */
  title: string;
  /** One sentence about what the sample shows. */
  description: string;
  input: ModuleInput;
}

/**
 * Services the app gives to module actions and views. Implemented by the core.
 * Modules must never use speechSynthesis / aria-live directly — always go through this,
 * so the "built-in voice" vs "my screen reader" setting is respected.
 */
export interface AppContext {
  /** Speak (built-in voice mode) or announce via aria-live (screen-reader mode). Interrupts. */
  speak(text: string): void;
  /** Queue after whatever is currently being spoken instead of interrupting. */
  speakQueued(text: string): void;
  stopSpeech(): void;
  /** Play a short UI sound. */
  earcon(name: EarconName): void;
  /** Move navigator focus to a node id in the current tree (also speaks it). */
  focus(id: string): void;
  /** Shared AudioContext (created on first user gesture). Use this; never create your own. */
  audio(): AudioContext;
  /**
   * Register a callback run when the user presses the core "stop everything" key
   * (Ctrl alone, or Ctrl+Shift+S). Modules that play sound (plot sonification, simulation
   * playback) must stop it here. Returns an unsubscribe function.
   */
  onStopAll(listener: () => void): () => void;
}

export type EarconName = 'enter' | 'exit' | 'edge' | 'error' | 'jump' | 'success' | 'tick';

/** A key the module handles while one of its nodes is focused (e.g. "p" = play plot). */
export interface ModuleAction {
  /** KeyboardEvent.key, lower case for letters, e.g. "p", "P" (shift), "Enter" is reserved. */
  key: string;
  /** Shown in the help dialog: "Play this series as sound". */
  label: string;
  /** Return true if the action applies to this node (default: always). */
  appliesTo?(node: NavNode, tree: NavNode): boolean;
  run(node: NavNode, tree: NavNode, ctx: AppContext): void | Promise<void>;
}

/** Props the app passes to a module's visual view. */
export interface ModuleViewProps {
  tree: NavNode;
  /** Currently focused node id (or null). Highlight the element for `node.highlight`. */
  focusedId: string | null;
  /** Call when the user clicks a visual element, with the NavNode id it belongs to. */
  onSelect(id: string): void;
  ctx: AppContext;
}

export interface StemModule {
  id: ModuleId;
  /** "Equation", "Plot", "State machine", "Circuit". */
  name: string;
  /** File extensions accepted, lower case with dot: [".tex", ".mml"]. */
  extensions: string[];
  /** Placeholder for the paste box, showing an example of the accepted format. */
  placeholder: string;
  /**
   * How confident (0..1) this module is that it can handle the input. Used for
   * auto-detection when the user pastes text or drops a file. Must be fast and never throw.
   */
  detect(input: ModuleInput): number;
  /** Parse + analyse + describe. Throws ParseError for bad input. */
  parse(input: ModuleInput): Promise<ModuleResult>;
  /** Visual rendering for sighted users / helpers, synced with navigator focus. */
  View?: ComponentType<ModuleViewProps>;
  /** Extra keys (letters other than the core's reserved ones — see CONTRACT.md). */
  actions?: ModuleAction[];
  /** Extra controls shown under the view (e.g. state-machine "simulate input" box). */
  Controls?: ComponentType<ModuleViewProps>;
  samples: Sample[];
}
