/** Entry for preview/circuit.html: the schematic with buttons to move the focus. Dev only. */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppContext } from '../../core/module';
import { walk } from '../../core/navnode';
import type { NavNode } from '../../core/navnode';
import circuit from './index';

export default function Preview() {
  const [index, setIndex] = useState(0);
  const [tree, setTree] = useState<NavNode | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    void circuit.parse(circuit.samples[index].input).then((r) => {
      setTree(r.tree);
      setFocused(null);
    });
  }, [index]);
  const View = circuit.View;
  if (!tree || !View) return null;
  const items: NavNode[] = [];
  walk(tree, (n) => {
    items.push(n);
  });
  const current = items.find((n) => n.id === focused);
  return (
    <>
      <p>
        {circuit.samples.map((s, i) => (
          <button key={s.id} onClick={() => setIndex(i)}>
            {s.title}
          </button>
        ))}
      </p>
      <p>{tree.speech.normal}</p>
      <View tree={tree} focusedId={focused} onSelect={setFocused} ctx={{} as AppContext} />
      <p>{current ? current.speech.normal : 'Nothing focused'}</p>
      <p>
        {items
          .filter((n) => n.highlight || n.meta?.highlightIds)
          .map((n) => (
            <button key={n.id} onClick={() => setFocused(n.id)}>
              {n.label}
            </button>
          ))}
      </p>
    </>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(<Preview />);
