/** Dev-only page (preview/statemachine.html): mounts the View and Controls with each sample. */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppContext } from '../../core/module';
import { findById, walk } from '../../core/navnode';
import type { NavNode } from '../../core/navnode';
import mod from './index';

const stopListeners = new Set<() => void>();
const log: string[] = [];
let onLog = () => {};
const say = (text: string) => {
  log.push(text);
  onLog();
};

const ctx: AppContext = {
  speak: say,
  speakQueued: say,
  stopSpeech() {},
  earcon: (name) => say(`[earcon ${name}]`),
  focus() {},
  audio: () => new AudioContext(),
  onStopAll(l) {
    stopListeners.add(l);
    return () => stopListeners.delete(l);
  },
};

export default function Preview() {
  const [sample, setSample] = useState(0);
  const [tree, setTree] = useState<NavNode | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [, setCount] = useState(0);
  const View = mod.View!;
  const Controls = mod.Controls!;

  useEffect(() => {
    onLog = () => setCount(log.length);
  }, []);
  useEffect(() => {
    let live = true;
    mod.parse(mod.samples[sample].input).then((r) => {
      if (live) setTree(r.tree);
    });
    return () => {
      live = false;
    };
  }, [sample]);

  const options: NavNode[] = [];
  if (tree) walk(tree, (n) => void options.push(n));

  return (
    <main style={{ maxWidth: 720, margin: '1rem auto', fontFamily: 'sans-serif' }}>
      <p>
        {mod.samples.map((s, i) => (
          <button key={s.id} type="button" onClick={() => {
              setTree(null);
              setFocused(null);
              setSample(i);
            }}>
            {s.title}
          </button>
        ))}
        <button type="button" onClick={() => stopListeners.forEach((l) => l())}>
          Stop everything
        </button>
      </p>
      {tree ? (
        <>
          <label>
            Focused node{' '}
            <select value={focused ?? ''} onChange={(e) => setFocused(e.target.value)}>
              <option value="">(none)</option>
              {options.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
          </label>
          <p>{focused ? findById(tree, focused)?.speech.normal : tree.speech.normal}</p>
          <View tree={tree} focusedId={focused} onSelect={setFocused} ctx={ctx} />
          <Controls tree={tree} focusedId={focused} onSelect={setFocused} ctx={ctx} />
          <pre aria-label="Speech log">{log.slice(-12).join('\n')}</pre>
        </>
      ) : null}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
