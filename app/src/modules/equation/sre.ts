/**
 * Speech Rule Engine 4.1.6 wrapper.
 *
 * SRE keeps one global engine. On import it schedules its own setup, which — in a browser —
 * would fetch the locale files from a CDN about 10 ms later. We install our own loader
 * synchronously, at module evaluation (below), so that never happens: locales are fetched
 * from `getSreBasePath()` (our own static files) and nothing else.
 *
 * All engine use goes through `locked()` because setupEngine() is async and global: two parses
 * running at once must not switch each other's speech style mid-way.
 */
import * as Sre from 'speech-rule-engine/mjs/common/system.js';
import { getSreBasePath } from './config';

const failedLocales = new Set<string>();

function fetchLocale(locale: string): Promise<string> {
  const url = `${getSreBasePath()}/${locale}.json`;
  const f = globalThis.fetch;
  if (typeof f !== 'function') {
    failedLocales.add(locale);
    return Promise.reject(new Error('fetch is not available'));
  }
  return f(url).then(
    (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res.text();
    },
  ).catch((err: unknown) => {
    failedLocales.add(locale);
    throw err;
  });
}

type Feature = Record<string, string | boolean>;

// Synchronous on purpose: see the comment at the top of the file.
void Sre.setupEngine({ custom: fetchLocale, json: getSreBasePath() } as unknown as Feature);

let queue: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

let ready: Promise<void> | null = null;

/** Load base, English and Nemeth rules once. Rejects with a readable message if they are missing. */
export function ensureSre(): Promise<void> {
  ready ??= locked(async () => {
    await Sre.setupEngine({ locale: 'en', modality: 'speech', domain: 'clearspeak', style: 'default', speech: 'none' });
    await Sre.engineReady();
    await Sre.setupEngine({ locale: 'nemeth', modality: 'braille', domain: 'default', style: 'default', speech: 'none' });
    await Sre.engineReady();
    await Sre.setupEngine({ locale: 'en', modality: 'speech', domain: 'clearspeak', style: 'default' });
    if (failedLocales.size > 0) {
      throw new Error(
        `The speech rules (${[...failedLocales].join(', ')}) could not be loaded from ${getSreBasePath()}.`,
      );
    }
  });
  return ready;
}

/** One SRE configuration to enrich with. */
export interface SreStyle {
  locale: 'en' | 'nemeth';
  modality: 'speech' | 'braille';
  domain: 'clearspeak' | 'mathspeak' | 'default';
  style: string;
}

/** ClearSpeak preferences that make structure explicit ("end root", "end fraction", …). */
export const CLEARSPEAK_VERBOSE =
  'Fraction_GeneralEndFrac:Roots_RootEnd:Enclosed_EndEnclose:AbsoluteValue_AbsEnd:Matrix_EndMatrix';

export const STYLES = {
  clearspeak: { locale: 'en', modality: 'speech', domain: 'clearspeak', style: 'default' },
  clearspeakVerbose: { locale: 'en', modality: 'speech', domain: 'clearspeak', style: CLEARSPEAK_VERBOSE },
  mathspeakBrief: { locale: 'en', modality: 'speech', domain: 'mathspeak', style: 'brief' },
  mathspeak: { locale: 'en', modality: 'speech', domain: 'mathspeak', style: 'default' },
  nemeth: { locale: 'nemeth', modality: 'braille', domain: 'default', style: 'default' },
} satisfies Record<string, SreStyle>;

function serialize(el: Element): string {
  return new XMLSerializer().serializeToString(el);
}

/**
 * Enrich MathML once per style, with speech on every node (`data-semantic-speech`).
 * Returns the enriched elements in the same order as `styles`, plus the serialised first one.
 */
export async function enrich(mathml: string, styles: SreStyle[]): Promise<Element[]> {
  await ensureSre();
  return locked(async () => {
    const out: Element[] = [];
    try {
      for (const s of styles) {
        await Sre.setupEngine({ ...s, speech: 'deep' });
        out.push(Sre.toEnriched(mathml));
      }
    } finally {
      await Sre.setupEngine({ ...STYLES.clearspeak, speech: 'none' });
    }
    return out;
  });
}

/** Enrich without speech: only the semantic structure (used for known-equation keys). */
export async function semanticOnly(mathmls: string[]): Promise<Array<Element | null>> {
  await ensureSre();
  return locked(async () => {
    await Sre.setupEngine({ ...STYLES.clearspeak, speech: 'none' });
    return mathmls.map((m) => {
      try {
        return Sre.toEnriched(m);
      } catch {
        return null;
      }
    });
  });
}

export function serializeEnriched(el: Element): string {
  return serialize(el);
}
