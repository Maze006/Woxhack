/** Dev-only preview page (preview/equation.html): pick a sample, click a node, see the highlight. */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import mod from './index';
import { walk, type NavNode } from '../../core/navnode';
import type { AppContext } from '../../core/module';

const ctx: AppContext = {
  speak: (t) => console.log('speak:', t),
  speakQueued: (t) => console.log('speak (queued):', t),
  stopSpeech: () => undefined,
  earcon: () => undefined,
  focus: () => undefined,
  audio: () => new AudioContext(),
  onStopAll: () => () => undefined,
};

// oxlint-disable-next-line react/only-export-components -- dev-only entry point
function Preview() {
  const [sample, setSample] = useState(0);
  const [style, setStyle] = useState<'clearspeak' | 'mathspeak'>('clearspeak');
  const [tree, setTree] = useState<NavNode | null>(null);
  const [error, setError] = useState('');
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    mod
      .parse({ ...mod.samples[sample].input, options: { mathStyle: style } })
      .then((r) => live && (setTree(r.tree), setError(''), setFocused(r.tree.id)))
      .catch((e: unknown) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [sample, style]);
  const rows: Array<{ n: NavNode; depth: number }> = [];
  if (tree) walk(tree, (n, _p, depth) => void rows.push({ n, depth }));
  const cur = rows.find((r) => r.n.id === focused)?.n;
  const View = mod.View!;
  return (
    <main>
      <h1>Equation module preview</h1>
      <label>
        Sample{' '}
        <select value={sample} onChange={(e) => setSample(Number(e.target.value))}>
          {mod.samples.map((s, i) => (
            <option key={s.id} value={i}>{s.title}</option>
          ))}
        </select>
      </label>{' '}
      <label>
        Style{' '}
        <select value={style} onChange={(e) => setStyle(e.target.value as 'clearspeak' | 'mathspeak')}>
          <option value="clearspeak">ClearSpeak</option>
          <option value="mathspeak">MathSpeak</option>
        </select>
      </label>
      <p className="eqp-status" aria-live="polite">{error || (cur ? `${cur.label}: ${cur.speech.normal}` : '')}</p>
      <div className="eqp-layout">
        <div className="eqp-tree">
          {rows.map(({ n, depth }) => (
            <button key={n.id} style={{ paddingLeft: `${depth}rem` }} aria-current={n.id === focused} onClick={() => setFocused(n.id)}>
              {n.label}
            </button>
          ))}
        </div>
        <div>{tree && <View tree={tree} focusedId={focused} onSelect={setFocused} ctx={ctx} />}</div>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
