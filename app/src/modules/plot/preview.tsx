/* oxlint-disable react/only-export-components -- dev-only entry point, never hot-reloaded */
/**
 * Dev-only page (preview/plot.html): the plot module inside the real core Explorer, so keys,
 * highlighting, speech and sound behave as they do in the app.
 */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useApplyAppearance } from '../../core/appearance';
import type { ModuleResult } from '../../core/module';
import { Explorer } from '../../core/navigator/Explorer';
import { createCoreServices } from '../../core/services';
import mod from './index';

const services = createCoreServices({ load: async () => null, save: async () => {} });

function Preview() {
  const [sample, setSample] = useState(0);
  const [result, setResult] = useState<ModuleResult | null>(null);
  useApplyAppearance(services);

  useEffect(() => {
    let live = true;
    mod.parse(mod.samples[sample].input).then((r) => {
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [sample]);

  return (
    <main style={{ maxWidth: 1200, margin: '0 auto', padding: '1rem', fontFamily: 'system-ui, sans-serif' }}>
      <p style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {mod.samples.map((s, i) => (
          <button key={s.id} type="button" aria-pressed={i === sample} onClick={() => setSample(i)}>
            {s.title}
          </button>
        ))}
        <button type="button" onClick={() => services.settings.set({ theme: services.settings.get().theme === 'dark' ? 'light' : 'dark' })}>
          Toggle dark
        </button>
      </p>
      {result && <Explorer tree={result.tree} module={mod} services={services} label="Plot explorer" warnings={result.warnings} />}
    </main>
  );
}

const style = document.createElement('style');
style.textContent = 'body{margin:0;background:var(--ss-bg,#fff);color:var(--ss-fg,#1a1a1a)}';
document.head.append(style);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
