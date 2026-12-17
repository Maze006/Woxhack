/**
 * Unified workspace input panel: built-in OCR & browser-tab snipper, PDF reader with region OCR &
 * plot digitizer, paste/type editor (supporting plain-text formulas too), and samples — persisted
 * across refreshes and connected to the browser extension handoff.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ModuleId, ModuleInput, Sample, StemModule } from '../core/module';
import {
  dataUrlToBlob,
  loadWorkspaceDraft,
  saveWorkspaceDraft,
  type WorkspaceHandoff,
  type WorkspaceTool,
} from '../ingest/handoff';
import { OcrError, recogniseEquation } from '../ingest/ocr-client';
import { OcrTool, type IncomingOcrImage } from './OcrTool';
import { PdfImport } from './PdfImport';

export interface ExternalWorkspaceRequest {
  handoff: WorkspaceHandoff;
  seq: number;
}

export interface InputPanelProps {
  modules: StemModule[];
  busy: boolean;
  ocrAutoExplore: boolean;
  onToggleAutoExplore(value: boolean): void;
  onExplore(input: ModuleInput, moduleId: ModuleId | 'auto'): void;
  /** Show and speak a status message (error = assertive styling). */
  onStatus(message: string, kind: 'info' | 'error'): void;
  /** Calmer layout for Easy reading / One step at a time, while keeping OCR & own work one click away. */
  simple?: boolean;
  externalRequest?: ExternalWorkspaceRequest | null;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];

export function InputPanel({
  modules,
  busy,
  ocrAutoExplore,
  onToggleAutoExplore,
  onExplore,
  onStatus,
  simple = false,
  externalRequest = null,
}: InputPanelProps) {
  const id = useId();
  const [tool, setTool] = useState<WorkspaceTool>(() => loadWorkspaceDraft()?.tool ?? (simple ? 'samples' : 'paste'));
  const [text, setText] = useState(() => loadWorkspaceDraft()?.text ?? '');
  const [kind, setKind] = useState<ModuleId | 'auto'>(() => loadWorkspaceDraft()?.kind ?? 'auto');
  const [reading, setReading] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [incomingImage, setIncomingImage] = useState<IncomingOcrImage | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const imgCounter = useRef(0);
  const handledSeq = useRef(0);

  const chosen = kind === 'auto' ? undefined : modules.find((m) => m.id === kind);
  const placeholder =
    chosen?.placeholder ??
    'Paste LaTeX, plain math (x^2 + 3x = 5), MathML, CSV, Graphviz DOT, JFLAP or SPICE here, or press Ctrl+V to paste an equation screenshot for OCR…';
  const accept = modules.flatMap((m) => m.extensions).join(',');
  const hasEquations = modules.some((m) => m.id === 'equation');

  useEffect(() => {
    saveWorkspaceDraft({ tool, text, kind });
  }, [tool, text, kind]);

  /** OCR an equation image, put the LaTeX in the box, and optionally auto-explore. */
  const readImage = useCallback(
    async (img: Blob, forceAutoExplore?: boolean) => {
      if (!hasEquations) {
        onStatus('Equation reading is not available yet.', 'error');
        return;
      }
      setReading(true);
      setImageUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(img);
      });
      onStatus('Reading the equation with built-in OCR. This takes a few seconds.', 'info');
      try {
        const { latex } = await recogniseEquation(img);
        setText(latex);
        setKind('equation');
        const shouldExplore = forceAutoExplore ?? ocrAutoExplore;
        if (shouldExplore) {
          onExplore({ text: latex }, 'equation');
          onStatus('Equation recognized with OCR and opened in the explorer. You can edit the LaTeX any time.', 'info');
        } else {
          onStatus(
            'I read the image as LaTeX and put it in the box below. Check or edit anything if needed, then press Explore.',
            'info',
          );
          textRef.current?.focus();
          textRef.current?.select();
        }
      } catch (err) {
        onStatus(err instanceof OcrError ? err.message : `Could not read the image: ${(err as Error).message}`, 'error');
      } finally {
        setReading(false);
      }
    },
    [hasEquations, ocrAutoExplore, onExplore, onStatus],
  );

  // Handle incoming handoffs from the Chrome/Edge extension, header "OCR Scanner" button, or global paste.
  useEffect(() => {
    if (!externalRequest || externalRequest.seq === handledSeq.current) return;
    handledSeq.current = externalRequest.seq;
    const h = externalRequest.handoff;
    if (h.openTool) setTool(h.openTool);
    if (h.kind) setKind(h.kind);
    if (typeof h.text === 'string') {
      // MathML from a web page is a wall of code: open it, but keep it out of the box.
      setText(h.autoExplore && /^\s*<math[\s>]/i.test(h.text) ? '' : h.text);
      if (!h.openTool) setTool('paste');
      if (h.autoExplore && h.text.trim()) {
        onExplore({ text: h.text, options: { plainText: h.plainText ?? true, nearby: h.nearby } }, h.kind ?? 'auto');
      } else {
        setTimeout(() => textRef.current?.focus(), 0);
      }
    }
    if (h.imageDataUrl) {
      setTool('ocr');
      void dataUrlToBlob(h.imageDataUrl)
        .then((blob) => {
          imgCounter.current += 1;
          setIncomingImage({
            blob,
            key: imgCounter.current,
            runOcr: h.runOcr !== false,
            sourceLabel: h.sourceTitle ? `Captured from ${h.sourceTitle}` : 'Captured from browser extension',
          });
        })
        .catch((err: unknown) => {
          onStatus(`Could not load handed-off image: ${(err as Error).message}`, 'error');
        });
    }
  }, [externalRequest, onExplore, onStatus]);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      setTool('pdf');
      return;
    }
    if (IMAGE_TYPES.includes(file.type)) {
      setTool('ocr');
      imgCounter.current += 1;
      setIncomingImage({ blob: file, key: imgCounter.current, runOcr: true, sourceLabel: file.name });
      return;
    }
    const content = await file.text();
    setText(content);
    setTool('paste');
    onExplore({ text: content, filename: file.name }, kind);
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const item = Array.from(e.clipboardData.items).find((i) => i.kind === 'file' && IMAGE_TYPES.includes(i.type));
    const file = item?.getAsFile();
    if (file) {
      e.preventDefault();
      setTool('ocr');
      imgCounter.current += 1;
      setIncomingImage({ blob: file, key: imgCounter.current, runOcr: true, sourceLabel: 'Pasted screenshot' });
    }
  };

  const disabled = busy || reading;

  const openSample = (m: StemModule, s: Sample) => {
    setText(s.input.text);
    setKind(m.id);
    onExplore(s.input, m.id);
  };

  const handlePlotCsv = (csv: string, warnings: string[]) => {
    setText(csv);
    setKind('plot');
    onExplore({ text: csv, filename: 'digitized.csv' }, 'plot');
    onStatus(`I digitized the chart into a table and opened it as a plot. ${warnings.join(' ')}`, 'info');
  };

  const toolButtons: { id: WorkspaceTool; label: string }[] = [
    { id: 'ocr', label: 'OCR Scanner & Tab Snip' },
    { id: 'pdf', label: 'Open PDF & OCR' },
    { id: 'paste', label: 'Type or Paste' },
    { id: 'samples', label: 'Examples' },
  ];

  const editorForm = (
    <form
      className="workspace-editor-form"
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
        {tool === 'ocr' || tool === 'pdf' ? 'Recognized LaTeX / STEM content (check or edit, then Explore)' : 'Type or paste content'}
      </label>
      <textarea
        id={`${id}-text`}
        ref={textRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={onPaste}
        placeholder={placeholder}
        rows={tool === 'ocr' || tool === 'pdf' ? 4 : 6}
        spellCheck={false}
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`} className="ss-hint">
        Press Explore (or Ctrl+Enter). Plain math like x^2 + 3x = 5 works too, and Ctrl+V pasting a screenshot runs OCR.
      </p>
      {imageUrl && tool === 'paste' && (
        <figure className="input-image">
          <img src={imageUrl} alt="The equation image you scanned. Its LaTeX reading is in the box above." />
          <figcaption>Last scanned equation image{reading ? ' (reading…)' : ''}</figcaption>
        </figure>
      )}
      <div className="input-actions">
        <button type="submit" className="ss-button" disabled={disabled || !text.trim()}>
          {busy ? 'Working…' : reading ? 'Reading OCR…' : 'Explore'}
        </button>
        <button type="button" className="ss-button secondary" onClick={() => fileRef.current?.click()} disabled={disabled}>
          Open file or image…
        </button>
        {text && (
          <button
            type="button"
            className="ss-button secondary"
            disabled={disabled}
            onClick={() => {
              setText('');
              setImageUrl(null);
              textRef.current?.focus();
            }}
          >
            Clear
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept={[accept, ...IMAGE_TYPES, 'application/pdf', '.pdf'].filter(Boolean).join(',')}
          onChange={onFile}
          hidden
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>
    </form>
  );

  const samplesBlock = modules.some((m) => m.samples.length > 0) && (
    <div className="samples">
      {simple && (
        <div className="pick-cards">
          {modules
            .filter((m) => m.samples.length > 0)
            .map((m) => (
              <button key={m.id} type="button" className="pick-card" disabled={disabled} onClick={() => openSample(m, m.samples[0])}>
                <strong>{m.name}</strong> {m.samples[0].title}
              </button>
            ))}
        </div>
      )}
      <h3>{simple ? 'All examples' : 'Samples'}</h3>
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

  return (
    <section className={`input-panel${simple ? ' is-simple' : ''}`} aria-labelledby={`${id}-h`}>
      <div className="workspace-header-row">
        <h2 id={`${id}-h`} tabIndex={-1}>
          {simple ? 'What do you want to work on?' : 'Workspace & Built-in OCR'}
        </h2>
        <div className="workspace-tabs" role="group" aria-label="Workspace tools">
          {toolButtons.map((tb) => (
            <button
              key={tb.id}
              type="button"
              className={`ss-button ${tool === tb.id ? '' : 'secondary'} workspace-tab`}
              aria-pressed={tool === tb.id}
              onClick={() => setTool(tb.id)}
            >
              {tb.label}
            </button>
          ))}
        </div>
      </div>

      {tool === 'ocr' && (
        <>
          <OcrTool
            disabled={disabled}
            ocrAutoExplore={ocrAutoExplore}
            onToggleAutoExplore={onToggleAutoExplore}
            onRecogniseBlob={(blob) => void readImage(blob)}
            onPlotCsv={handlePlotCsv}
            onOpenPdfTool={() => setTool('pdf')}
            onStatus={onStatus}
            incomingImage={incomingImage}
          />
          {editorForm}
        </>
      )}

      {tool === 'pdf' && (
        <>
          <PdfImport
            disabled={disabled}
            onEquationImage={(img) => void readImage(img)}
            onPlotCsv={handlePlotCsv}
            onStatus={onStatus}
            onClose={() => setTool('ocr')}
          />
          {editorForm}
        </>
      )}

      {tool === 'paste' && editorForm}

      {tool === 'samples' && samplesBlock}
    </section>
  );
}
