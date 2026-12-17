/**
 * Voice commands (plan.md §6.8). `parseCommand` is pure and tested; `VoiceListener` wraps the
 * browser's SpeechRecognition (Chrome/Edge). The shell turns commands into the same actions
 * the keyboard triggers, so voice and keys can never disagree.
 */

export type VoiceCommand =
  | { type: 'key'; key: string; say: string }
  | { type: 'goto'; target: string }
  | { type: 'simulate'; input: string }
  | { type: 'stop' }
  | { type: 'unknown'; heard: string };

/** Phrase → key. Longer phrases are checked first so "more detail" beats "more". */
const PHRASES: Array<[string[], string, string]> = [
  [['more detail', 'full detail', 'read everything', 'verbose', 'in full'], '3', 'Full detail'],
  [['less detail', 'brief', 'shorter', 'short'], '1', 'Brief'],
  [['normal detail', 'normal'], '2', 'Normal detail'],
  [['what does this mean', 'summary', 'summarise', 'summarize', 'explain', 'plain words'], 's', 'Summary'],
  [['jump back', 'go back', 'return'], 'b', 'Back along jump'],
  [['follow link', 'follow', 'take link', 'jump'], 'Enter', 'Follow'],
  [['list links', 'links', 'connections', 'where does it go', 'connected to'], 'l', 'Links'],
  [['next link'], 'Tab', 'Next link'],
  [['go inside', 'go in', 'into', 'open', 'expand', 'inside', 'enter', 'details', 'parts'], 'ArrowRight', 'Into'],
  [['out', 'back', 'up a level', 'parent', 'close', 'leave'], 'ArrowLeft', 'Out'],
  [['next', 'down', 'forward'], 'ArrowDown', 'Next'],
  [['previous', 'prev', 'up', 'before', 'last one'], 'ArrowUp', 'Previous'],
  [['first', 'top', 'start'], 'Home', 'First'],
  [['final', 'end', 'bottom', 'last'], 'End', 'Last'],
  [['repeat', 'again', 'say again', 'what was that', 'where am i'], ' ', 'Repeat'],
  [['play', 'listen', 'sound'], 'p', 'Play'],
  [['faster', 'speed up'], '+', 'Faster'],
  [['slower', 'slow down'], '-', 'Slower'],
  [['help', 'what can i say', 'commands'], '?', 'Help'],
];

const STOP_WORDS = ['stop', 'quiet', 'silence', 'shut up', 'pause', 'be quiet'];

function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.,!?;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasPhrase(text: string, phrase: string): boolean {
  return ` ${text} `.includes(` ${phrase} `);
}

export function parseCommand(transcript: string): VoiceCommand {
  const t = normalise(transcript);
  if (!t) return { type: 'unknown', heard: transcript };
  if (STOP_WORDS.some((w) => hasPhrase(t, w))) return { type: 'stop' };

  const sim = t.match(/^(?:simulate|run|test|try)(?: input| string| the string)?\s+(.+)$/);
  if (sim) {
    const words: Record<string, string> = { zero: '0', oh: '0', one: '1', won: '1', two: '2', to: '2', too: '2', three: '3', four: '4', for: '4', a: 'a', b: 'b', c: 'c', epsilon: '', empty: '' };
    const input = sim[1]
      .split(/[\s,]+/)
      .map((w) => (w in words ? words[w] : w))
      .join('');
    return { type: 'simulate', input };
  }

  const go = t.match(/^(?:go to|jump to|find|show|take me to|move to)\s+(.+)$/);
  if (go) return { type: 'goto', target: go[1] };

  const all = PHRASES.flatMap(([phrases, key, say]) => phrases.map((p) => ({ p, key, say }))).sort(
    (a, b) => b.p.length - a.p.length,
  );
  for (const { p, key, say } of all) if (hasPhrase(t, p)) return { type: 'key', key, say };
  return { type: 'unknown', heard: transcript };
}

/** True when the whole transcript is a command, not a sentence that happens to contain one. */
function isWholeCommand(t: string): boolean {
  const cmd = parseCommand(t);
  if (cmd.type === 'unknown') return false;
  if (cmd.type !== 'key' && cmd.type !== 'stop') return true;
  return STOP_WORDS.includes(t) || PHRASES.some(([phrases]) => phrases.includes(t));
}

/**
 * Whether a transcript is our own voice coming back through the microphone. The user may talk
 * over us, so anything said is only dropped when it matches what we are saying, or when we are
 * speaking and it is not a clear command.
 */
export function isOwnVoice(transcript: string, said: string, speaking: boolean): boolean {
  const t = normalise(transcript);
  const ours = normalise(said);
  if (!t) return true;
  if (STOP_WORDS.includes(t)) return false;
  const words = t.split(' ');
  if (words.length >= 3 && hasPhrase(ours, t)) return true;
  if (words.length >= 5) {
    const set = new Set(ours.split(' '));
    if (words.filter((w) => set.has(w)).length / words.length >= 0.6) return true;
  }
  return speaking && (hasPhrase(ours, t) || !isWholeCommand(t));
}

/** Levenshtein distance (small strings only). */
export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/**
 * Best matching label for "go to …". Speech recognisers write "q 2", "queue two", "r one", so
 * both sides are normalised (spaces removed, number words to digits) before comparing.
 */
export function matchLabel(target: string, labels: Array<{ id: string; label: string }>): string | null {
  const nums: Record<string, string> = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', queue: 'q', cue: 'q', are: 'r', see: 'c', sea: 'c' };
  const squash = (s: string) =>
    normalise(s)
      .split(' ')
      .map((w) => nums[w] ?? w)
      .join('')
      .replace(/[^a-z0-9]/g, '');
  const want = squash(target);
  if (!want) return null;
  let best: { id: string; score: number } | null = null;
  for (const { id, label } of labels) {
    const have = squash(label);
    if (!have) continue;
    // 0 = exact; small = one is a prefix of the other; otherwise relative edit distance.
    let score: number;
    if (have === want) score = 0;
    else if (have.startsWith(want) || want.startsWith(have)) score = Math.min(0.3, 0.1 + 0.05 * Math.abs(have.length - want.length));
    else score = editDistance(have, want) / Math.max(have.length, want.length);
    if (!best || score < best.score) best = { id, score };
  }
  return best && best.score <= 0.34 ? best.id : null;
}

// ---------------------------------------------------------------------------

interface RecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type RecognitionCtor = new () => RecognitionLike;

function getCtor(): RecognitionCtor | null {
  const g = globalThis as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition ?? null;
}

export function voiceSupported(): boolean {
  return getCtor() !== null;
}

/** Errors that end listening. 'no-speech' and 'aborted' are normal and not listed. */
const ERRORS: Record<string, string> = {
  'not-allowed':
    'The microphone is blocked. Allow it for this page from the icon beside the address bar. If there is no such icon, open this page in Chrome or Edge.',
  'service-not-allowed': 'This browser does not allow voice commands. Open this page in Chrome or Edge.',
  'audio-capture': 'I cannot find a microphone. Check that one is connected and chosen in Windows sound settings.',
  network: 'Voice commands need an internet connection in this browser.',
};

export interface VoiceListenerOptions {
  onCommand(cmd: VoiceCommand, transcript: string): void;
  onState(listening: boolean, error?: string): void;
  /** Return true to drop a result, because it is our own voice. */
  ignore(transcript: string): boolean;
  /** Words as they are being recognised, to show on screen. */
  onHearing?(text: string): void;
  lang?: string;
}

export class VoiceListener {
  private rec: RecognitionLike | null = null;
  private wanted = false;
  private opts: VoiceListenerOptions;
  private startedAt = 0;
  private quickEnds = 0;

  constructor(opts: VoiceListenerOptions) {
    this.opts = opts;
  }

  get listening(): boolean {
    return this.wanted;
  }

  start(): boolean {
    const Ctor = getCtor();
    if (!Ctor) return false;
    this.wanted = true;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.lang = this.opts.lang ?? 'en-US';
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const transcript = r[0]?.transcript ?? '';
        if (this.opts.ignore(transcript)) continue;
        this.opts.onHearing?.(transcript.trim());
        if (!r.isFinal) continue;
        this.opts.onCommand(parseCommand(transcript), transcript);
      }
    };
    rec.onerror = (e) => {
      const message = ERRORS[e.error];
      if (message) this.fail(message);
      // 'no-speech' and 'aborted' are normal; onend restarts if still wanted.
    };
    rec.onend = () => {
      // Chrome ends continuous recognition after silence; restart while the user wants it on.
      if (!this.wanted) return;
      // Ending at once, again and again, means something else is wrong: don't spin silently.
      this.quickEnds = Date.now() - this.startedAt < 500 ? this.quickEnds + 1 : 0;
      if (this.quickEnds >= 5) return this.fail('Voice commands keep stopping. Close other tabs or apps that use the microphone, then try again.');
      try {
        this.startedAt = Date.now();
        rec.start();
      } catch {
        this.fail('Voice commands stopped. Turn them on again.');
      }
    };
    this.rec = rec;
    try {
      this.startedAt = Date.now();
      rec.start();
    } catch {
      this.wanted = false;
      return false;
    }
    this.opts.onState(true);
    return true;
  }

  private fail(message: string): void {
    if (!this.wanted) return;
    this.wanted = false;
    this.opts.onState(false, message);
  }

  stop(): void {
    this.wanted = false;
    try {
      this.rec?.abort();
    } catch {
      /* already stopped */
    }
    this.rec = null;
    this.opts.onState(false);
  }
}
