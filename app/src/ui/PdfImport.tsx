/**
 * PDF import panel (plan phase P6). Open a PDF, pick a page, select a region by dragging or by
 * typing its edges, then either read it as an equation (OCR, LaTeX shown for checking) or
 * digitize it as a plot (CSV for the plot module). Everything runs on this computer.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { DigitizeError, digitizePlot } from '../ingest/digitize';
import { openPdf, PdfError, regionPixels, regionPng, type PdfDoc, type Region } from '../ingest/pdf';
import './pdf-import.css';

export interface PdfImportProps {
  /** Send the region to the equation reader (same path as a pasted screenshot). */
  onEquationImage(image: Blob): void;
  /** Explore the digitized CSV as a plot. */
  onPlotCsv(csv: string, warnings: string[]): void;
  onStatus(message: string, kind: 'info' | 'error'): void;
  onClose(): void;
  disabled?: boolean;
}

const WHOLE: Region = { left: 0, top: 0, width: 1, height: 1 };
const pct = (v: number) => Math.round(v * 1000) / 10;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function PdfImport({ onEquationImage, onPlotCsv, onStatus, onClose, disabled }: PdfImportProps) {
  const id = useId();
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [fileName, setFileName] = useState('');
  const [page, setPage] = useState(1);
  const [rendering, setRendering] = useState(false);
  const [region, setRegion] = useState<Region>(WHOLE);
  const [axes, setAxes] = useState({ xMin: '0', xMax: '1', yMin: '0', yMax: '1', xLabel: 'x', yLabel: 'y' });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The parent passes a new onStatus each render; keep the latest without re-rendering the page.
  const statusRef = useRef(onStatus);
  useEffect(() => {
    statusRef.current = onStatus;
  }, [onStatus]);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  useEffect(() => () => doc?.destroy(), [doc]);

  useEffect(() => {
    if (!doc || !canvasRef.current) return;
    let live = true;
    setRendering(true);
    doc
      .render(page, canvasRef.current)
      .catch((e: unknown) => live && statusRef.current(`Page ${page} could not be shown: ${(e as Error).message}`, 'error'))
      .finally(() => live && setRendering(false));
    return () => {
      live = false;
    };
  }, [doc, page]);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const d = await openPdf(await file.arrayBuffer());
      setDoc(d);
      setFileName(file.name);
      setPage(1);
      setRegion(WHOLE);
      onStatus(
        `Opened ${file.name}, ${d.numPages} ${d.numPages === 1 ? 'page' : 'pages'}. Select the region with an equation or a chart, then choose what to do with it.`,
        'info',
      );
    } catch (err) {
      onStatus(err instanceof PdfError ? err.message : `Could not open the PDF: ${(err as Error).message}`, 'error');
    }
  };

  const point = (e: React.PointerEvent) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (!doc || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = point(e);
    setRegion({ left: drag.current.x, top: drag.current.y, width: 0, height: 0 });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const p = point(e);
    const s = drag.current;
    setRegion({ left: Math.min(s.x, p.x), top: Math.min(s.y, p.y), width: Math.abs(p.x - s.x), height: Math.abs(p.y - s.y) });
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    setRegion((r) => (r.width < 0.01 || r.height < 0.01 ? WHOLE : r));
  };

  /** Edit the region by its edges in percent, for keyboard and screen reader users. */
  const setEdge = (edge: 'left' | 'top' | 'right' | 'bottom', value: string) => {
    const v = clamp01(Number(value) / 100);
    if (!Number.isFinite(v)) return;
    setRegion((r) => {
      const right = r.left + r.width;
      const bottom = r.top + r.height;
      if (edge === 'left') return { ...r, left: Math.min(v, right), width: right - Math.min(v, right) };
      if (edge === 'top') return { ...r, top: Math.min(v, bottom), height: bottom - Math.min(v, bottom) };
      if (edge === 'right') return { ...r, width: Math.max(v, r.left) - r.left };
      return { ...r, height: Math.max(v, r.top) - r.top };
    });
  };

  const readEquation = async () => {
    try {
      onEquationImage(await regionPng(canvasRef.current!, region));
    } catch (err) {
      onStatus((err as Error).message, 'error');
    }
  };

  const digitize = () => {
    try {
      const img = regionPixels(canvasRef.current!, region);
      const r = digitizePlot(img, {
        xMin: Number(axes.xMin),
        xMax: Number(axes.xMax),
        yMin: Number(axes.yMin),
        yMax: Number(axes.yMax),
        xLabel: axes.xLabel,
        yLabel: axes.yLabel,
      });
      onPlotCsv(r.csv, r.warnings);
    } catch (err) {
      onStatus(err instanceof DigitizeError || err instanceof PdfError ? err.message : `Could not digitize: ${(err as Error).message}`, 'error');
    }
  };

  const busy = disabled || rendering || !doc;
  const edges: [keyof typeof edgeValues, string][] = [
    ['left', 'Left edge'],
    ['top', 'Top edge'],
    ['right', 'Right edge'],
    ['bottom', 'Bottom edge'],
  ];
  const edgeValues = {
    left: pct(region.left),
    top: pct(region.top),
    right: pct(region.left + region.width),
    bottom: pct(region.top + region.height),
  };
  const axisFields: [keyof typeof axes, string, boolean][] = [
    ['xMin', 'x at left edge', true],
    ['xMax', 'x at right edge', true],
    ['yMin', 'y at bottom edge', true],
    ['yMax', 'y at top edge', true],
    ['xLabel', 'x axis name', false],
    ['yLabel', 'y axis name', false],
  ];

  return (
    <section className="pdf-import" aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`} ref={headingRef} tabIndex={-1}>
        Import from a PDF
      </h3>
      <div className="input-actions">
        <button type="button" className="ss-button secondary" onClick={() => fileRef.current?.click()} disabled={disabled}>
          {doc ? 'Open another PDF…' : 'Choose a PDF…'}
        </button>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" onChange={onFile} hidden aria-hidden="true" tabIndex={-1} />
        <button type="button" className="ss-button secondary" onClick={onClose}>
          Close PDF import
        </button>
      </div>
      {doc && (
        <>
          <div className="input-row pdf-pager" role="group" aria-label="Page">
            <button type="button" className="ss-button secondary" disabled={page <= 1 || rendering} onClick={() => setPage((p) => p - 1)}>
              Previous page
            </button>
            <label htmlFor={`${id}-page`}>
              Page of {fileName} ({doc.numPages} in all)
            </label>
            <input
              id={`${id}-page`}
              type="number"
              min={1}
              max={doc.numPages}
              value={page}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (n >= 1 && n <= doc.numPages) setPage(n);
              }}
            />
            <button type="button" className="ss-button secondary" disabled={page >= doc.numPages || rendering} onClick={() => setPage((p) => p + 1)}>
              Next page
            </button>
          </div>
          <p className="ss-hint">
            Drag over the page to select an equation or a chart, or type the region's edges below as percentages of the page.
          </p>
          <div className="pdf-stage-wrap">
            <div
              ref={stageRef}
              className="pdf-stage"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              aria-hidden="true"
            >
              <canvas ref={canvasRef} />
              <div
                className="pdf-region"
                style={{
                  left: `${region.left * 100}%`,
                  top: `${region.top * 100}%`,
                  width: `${region.width * 100}%`,
                  height: `${region.height * 100}%`,
                }}
              />
            </div>
          </div>
          <fieldset className="pdf-fields">
            <legend>Selected region (percent of the page)</legend>
            {edges.map(([k, label]) => (
              <label key={k}>
                {label}
                <input type="number" min={0} max={100} step={0.5} value={edgeValues[k]} onChange={(e) => setEdge(k, e.target.value)} />
              </label>
            ))}
            <button type="button" className="ss-button secondary" onClick={() => setRegion(WHOLE)}>
              Select whole page
            </button>
          </fieldset>
          <div className="input-actions">
            <button type="button" className="ss-button" disabled={busy} onClick={() => void readEquation()}>
              Read region as an equation
            </button>
          </div>
          <fieldset className="pdf-fields">
            <legend>Digitize region as a plot</legend>
            <p className="ss-hint">
              Select only the plotting area, inside the axes, and give the axis values at its edges. The curve's colour is found
              automatically.
            </p>
            {axisFields.map(([k, label, numeric]) => (
              <label key={k}>
                {label}
                <input
                  type="text"
                  inputMode={numeric ? 'decimal' : undefined}
                  value={axes[k]}
                  onChange={(e) => setAxes((a) => ({ ...a, [k]: e.target.value }))}
                />
              </label>
            ))}
            <button type="button" className="ss-button" disabled={busy} onClick={digitize}>
              Digitize as a plot
            </button>
          </fieldset>
        </>
      )}
    </section>
  );
}
