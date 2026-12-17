import { beforeEach, describe, expect, it } from 'vitest';
import {
  consumePendingHandoff,
  encodeHandoffHash,
  HANDOFF_STORAGE_KEY,
  loadWorkspaceDraft,
  parseHandoffFromHash,
  saveWorkspaceDraft,
} from './handoff';

describe('workspace draft & extension handoff', () => {
  beforeEach(() => {
    localStorage.clear();
    history.replaceState(null, '', '/');
  });

  it('persists and sanitizes the active workspace tool and draft text', () => {
    saveWorkspaceDraft({ tool: 'ocr', text: 'E = mc^2', kind: 'equation' });
    expect(loadWorkspaceDraft()).toEqual({ tool: 'ocr', text: 'E = mc^2', kind: 'equation' });
  });

  it('encodes and parses extension handoff hashes cleanly', () => {
    const hash = encodeHandoffHash({
      openTool: 'ocr',
      text: '\\frac{1}{2}',
      kind: 'equation',
      autoExplore: true,
      sourceTitle: 'Lecture 4 PDF',
      at: 12345,
    });
    const parsed = parseHandoffFromHash(hash);
    expect(parsed).toMatchObject({
      openTool: 'ocr',
      text: '\\frac{1}{2}',
      kind: 'equation',
      autoExplore: true,
      sourceTitle: 'Lecture 4 PDF',
      at: 12345,
    });
  });

  it('consumes and clears pending localStorage handoffs delivered by the extension', () => {
    localStorage.setItem(
      HANDOFF_STORAGE_KEY,
      JSON.stringify({ openTool: 'ocr', runOcr: true, sourceTitle: 'Calculus.pdf', at: 99 }),
    );
    const h = consumePendingHandoff();
    expect(h?.openTool).toBe('ocr');
    expect(h?.sourceTitle).toBe('Calculus.pdf');
    expect(localStorage.getItem(HANDOFF_STORAGE_KEY)).toBeNull();
  });
});
