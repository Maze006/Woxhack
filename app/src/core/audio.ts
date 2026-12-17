/**
 * The one shared AudioContext (modules get it through AppContext.audio()).
 * Browsers only allow audio after a user gesture, so it is created lazily and resumed on use.
 */
let ctx: AudioContext | null = null;

type AudioContextCtor = new () => AudioContext;

export function audioSupported(): boolean {
  const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return !!(g.AudioContext ?? g.webkitAudioContext);
}

export function getAudioContext(): AudioContext {
  if (!ctx) {
    const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) throw new Error('Web Audio is not supported in this browser');
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}
