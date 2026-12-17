/** Export buttons (plan.md §6.9): transcript, Braille Ready Format, accessible HTML for an LMS. */
import { useId } from 'react';
import { fileSlug, toAccessibleHtml, toBrf, toTranscript } from '../core/export';
import type { NavNode } from '../core/navnode';
import type { CoreServices } from '../core/services';

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportBar({ tree, services }: { tree: NavNode; services: CoreServices }) {
  const id = useId();
  const slug = fileSlug(tree.label);
  const brf = toBrf(tree);

  const copyHtml = async () => {
    const html = toAccessibleHtml(tree);
    try {
      await navigator.clipboard.writeText(html);
      services.earcons.play('success');
      services.speech.speak('Accessible HTML copied. Paste it into your course page or document.');
    } catch {
      download(`${slug}.html`, html, 'text/html');
      services.speech.speak('Copying was blocked, so I saved the HTML as a file instead.');
    }
  };

  return (
    <section className="export-bar" aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`}>Save or share</h3>
      <div className="input-actions">
        <button
          type="button"
          className="ss-button secondary"
          onClick={() => {
            download(`${slug}.txt`, toTranscript(tree), 'text/plain;charset=utf-8');
            services.speech.speak('Transcript saved.');
          }}
        >
          Save transcript (.txt)
        </button>
        {brf && (
          <button
            type="button"
            className="ss-button secondary"
            onClick={() => {
              download(`${slug}.brf`, brf, 'text/plain;charset=us-ascii');
              services.speech.speak('Braille file saved.');
            }}
          >
            Save Braille (.brf)
          </button>
        )}
        <button type="button" className="ss-button secondary" onClick={() => void copyHtml()}>
          Copy accessible HTML
        </button>
      </div>
    </section>
  );
}
