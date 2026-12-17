/**
 * Test helper: serve SRE's locale files from public/sre/mathmaps through a stubbed fetch, so the
 * real loader (base path + fetch) and the real speech rules run under Vitest/jsdom.
 */
import { vi } from 'vitest';
import base from '../../../public/sre/mathmaps/base.json?raw';
import en from '../../../public/sre/mathmaps/en.json?raw';
import nemeth from '../../../public/sre/mathmaps/nemeth.json?raw';
import type { AppContext } from '../../core/module';

const FILES: Record<string, string> = { base, en, nemeth };

/** URLs SRE asked for, to check the base path is used and nothing goes to a CDN. */
export const requestedUrls: string[] = [];

export function installSreFetch(): void {
  vi.stubGlobal('fetch', async (url: string | URL) => {
    const u = String(url);
    requestedUrls.push(u);
    const m = /\/sre\/mathmaps\/([a-z]+)\.json$/.exec(u);
    const body = m ? FILES[m[1]] : undefined;
    if (body === undefined) return new Response('not found', { status: 404 });
    return new Response(body, { status: 200 });
  });
}

export function mockCtx(): AppContext & { spoken: string[] } {
  const spoken: string[] = [];
  return {
    spoken,
    speak: (t: string) => void spoken.push(t),
    speakQueued: (t: string) => void spoken.push(t),
    stopSpeech: () => undefined,
    earcon: () => undefined,
    focus: () => undefined,
    audio: () => {
      throw new Error('no audio in tests');
    },
    onStopAll: () => () => undefined,
  };
}
