/** Messages between the extension's background worker, content script and side panel (P8+). */
import type { WorkspaceHandoff } from '../ingest/handoff';
import type { PageEquation } from './find-math';

export type EquationRequest =
  /** The equation at the right-click, the focus or the selection; else the first one in view. */
  | { type: 'stemsense:current' }
  | { type: 'stemsense:step'; delta: 1 | -1 }
  | { type: 'stemsense:goto'; index: number }
  | { type: 'stemsense:list' };

export interface EquationReply {
  index: number;
  count: number;
  equation: Omit<PageEquation, 'element'> | null;
  /** Short previews of every equation on the page, for the side panel's list. */
  list?: string[];
  pageTitle: string;
  /** The page's own text around the equation, which often says what its letters mean. */
  nearby?: string;
}

/** What the side panel shows; kept in chrome.storage.session so it survives the panel opening. */
export interface PanelState extends EquationReply {
  tabId: number;
  at: number;
  /** The equation is text the user copied or pasted, not one found on the page. */
  copied?: boolean;
}

export type RuntimePanelMessage =
  | { type: 'stemsense:panel'; tabId: number; req: EquationRequest }
  | { type: 'stemsense:open-workspace'; handoff: WorkspaceHandoff }
  | { type: 'stemsense:capture-tab' };

export interface CaptureTabReply {
  ok: boolean;
  dataUrl?: string;
  pageTitle?: string;
  error?: string;
}

export const STATE_KEY = 'stemsense:panel';
export const DEFAULT_WORKSPACE_ORIGIN = 'http://localhost:5173/';
export const PUBLIC_WORKSPACE_ORIGIN = 'https://maze006.github.io/Woxhack/';
