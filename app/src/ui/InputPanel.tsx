/** Where content comes in: paste box, file picker, equation images, type choice and samples. */
import { useId, useRef, useState } from 'react';
import type { ModuleId, ModuleInput, Sample, StemModule } from '../core/module';
import { OcrError, recogniseEquation } from '../ingest/ocr-client';
import { PdfImport } from './PdfImport';

export interface InputPanelProps {
  modules: StemModule[];
  busy: boolean;
  onExplore(input: ModuleInput, moduleId: ModuleId | 'auto'): void;
  /** Show and speak a status message (error = assertive styling). */
  onStatus(message: string, kind: 'info' | 'error'): void;
  /** Big example cards first, with everything technical folded away. */
  simple?: boolean;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];

export function InputPanel({ modules, busy, onExplore, onStatus, simple = false }: InputPanelProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [kind, setKind] = useState<ModuleId | 'auto'>('auto');
  const [reading, setReading] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const chosen = kind === 'auto' ? undefined : modules.find((m) => m.id === kind);
  const placeholder = chosen?.placeholder ?? 'Paste LaTeX, MathML, CSV, Graphviz DOT, JFLAP or a SPICE netlist here, or paste a screenshot of an equation…';
  const accept = modules.flatMap((m) => m.extensions).join(',');
  const hasEquations = modules.some((m) => m.id === 'equation');

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (IMAGE_TYPES.includes(file.type)) return readImage(file);
    const content = await file.text();
    setText(content);
    onExplore({ text: content, filename: file.name }, kind);
  };

  /** OCR an equation image, then put the LaTeX in the box for the user to check (never auto-explore). */
  const readImage = async (img: Blob) => {
    if (!hasEquations) {
      onStatus('Equation reading is not available yet.', 'error');
      return;
    }
    setReading(true);
    setImageUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(img);
    });
    onStatus('Reading the equation in the image. This takes a few seconds.', 'info');
    try {
      const { latex } = await recogniseEquation(img);
      setText(latex);
      setKind('equation');
      onStatus(
        'I read the image as LaTeX and put it in the paste box. Please check it, correct anything wrong, then press Explore.',
        'info',
      );
      textRef.current?.focus();
      textRef.current?.select();
    } catch (err) {
      onStatus(err instanceof OcrError ? err.message : `Could not read the image: ${(err as Error).message}`, 'error');
    } finally {
      setReading(false);
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const item = Array.from(e.clipboardData.items).find((i) => i.kind === 'file' && IMAGE_TYPES.includes(i.type));
    const file = item?.getAsFile();
    if (file) {
      e.preventDefault();
      void readImage(file);
    }
  };

  const disabled = busy || reading;

  const openSample = (m: StemModule, s: Sample) => {
    setText(s.input.text);
    setKind(m.id);
    onExplore(s.input, m.id);
  };

  const ownWork = (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onExplore({ text, options: { plainText: true } }, kind);
        }}
      >
        <div className="input-row">
          <label htmlFor={`${id}-kind`}>Type</label>
          <select id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as ModuleId | 'auto')}>
            <option value="auto">Detect automatically</option>
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <label htmlFor={`${id}-text`} className="input-label">
          Paste content
        </label>
        <textarea
          id={`${id}-text`}
          ref={textRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={onPaste}
          placeholder={placeholder}
          rows={6}
          spellCheck={false}
          aria-describedby={`${id}-hint`}
        />
        <p id={`${id}-hint`} className="ss-hint">
          Then press Explore. Ctrl+Enter also explores. You can also paste a screenshot of an equation.
        </p>
        {imageUrl && (
          <figure className="input-image">
            <img src={imageUrl} alt="The equation image you gave. Its LaTeX reading is in the paste box." />
            <figcaption>Image being read{reading ? '…' : ' (check the LaTeX above)'}</figcaption>
          </figure>
        )}
        <div className="input-actions">
          <button type="submit" className="ss-button" disabled={disabled || !text.trim()}>
            {busy ? 'Working…' : 'Explore'}
          </button>
          <button type="button" className="ss-button secondary" onClick={() => fileRef.current?.click()} disabled={disabled}>
            Open a file…
          </button>
          {hasEquations && (
            <button type="button" className="ss-button secondary" onClick={() => imageRef.current?.click()} disabled={disabled}>
              {reading ? 'Reading image…' : 'Read an equation image…'}
            </button>
          )}
          <button type="button" className="ss-button secondary" onClick={() => setPdfOpen(true)} disabled={disabled} aria-expanded={pdfOpen}>
            Import from a PDF…
          </button>
          <input ref={fileRef} type="file" accept={[accept, ...IMAGE_TYPES].filter(Boolean).join(',')} onChange={onFile} hidden aria-hidden="true" tabIndex={-1} />
          <input ref={imageRef} type="file" accept={IMAGE_TYPES.join(',')} onChange={onFile} hidden aria-hidden="true" tabIndex={-1} />
        </div>
      </form>
      {pdfOpen && (
        <PdfImport
          disabled={disabled}
          onEquationImage={(img) => void readImage(img)}
          onPlotCsv={(csv, warnings) => {
            setText(csv);
            setKind('plot');
            // Explore first: it clears the status line, and this message should stay visible.
            onExplore({ text: csv, filename: 'digitized.csv' }, 'plot');
            onStatus(`I digitized the chart into a table and opened it as a plot. ${warnings.join(' ')}`, 'info');
          }}
          onStatus={onStatus}
          onClose={() => setPdfOpen(false)}
        />
      )}
    </>
  );

  const samples = modules.some((m) => m.samples.length > 0) && (
        <div className="samples">
          <h3>Samples</h3>
          {modules
            .filter((m) => m.samples.length > 0)
            .map((m) => (
              <div key={m.id} className="sample-group" role="group" aria-label={`${m.name} samples`}>
                <span className="sample-group-name" aria-hidden="true">
                  {m.name}
                </span>
                {m.samples.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="ss-button secondary sample"
                    title={s.description}
                    aria-description={s.description}
                    disabled={disabled}
                    onClick={() => openSample(m, s)}
                  >
                    {s.title}
                  </button>
                ))}
              </div>
            ))}
        </div>
      );

  if (simple) {
    return (
      <section className="input-panel is-simple" aria-labelledby={`${id}-h`}>
        <h2 id={`${id}-h`} tabIndex={-1}>
          What do you want to open?
        </h2>
        <p>Pick an example, or use your own work.</p>
        <div className="pick-cards">
          {modules
            .filter((m) => m.samples.length > 0)
            .map((m) => (
              <button key={m.id} type="button" className="pick-card" disabled={disabled} onClick={() => openSample(m, m.samples[0])}>
                <strong>{m.name}</strong> {m.samples[0].title}
              </button>
            ))}
        </div>
        <details>
          <summary>More examples</summary>
          {samples}
        </details>
        <details>
          <summary>Use my own work</summary>
          {ownWork}
        </details>
      </section>
    );
  }

  return (
    <section className="input-panel" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} tabIndex={-1}>
        Open content
      </h2>
      {ownWork}
      {samples}
    </section>
  );
}
