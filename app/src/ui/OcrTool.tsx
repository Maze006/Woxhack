/**
 * Built-in OCR & Screen/Tab Snipping Tool.
 * Lets a student capture any open browser tab (including Chrome/Edge's PDF viewer, lecture slides,
 * or videos), drop/paste/upload an equation image, crop multiple equations or plots from the same
 * page snapshot, and recognize LaTeX directly inside STEMSense.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { DigitizeError, digitizePlot } from '../ingest/digitize';
import { ocrHealth, ocrReachable, OCR_ONLINE_MESSAGE } from '../ingest/ocr-client';
import { PdfError, regionPixels, regionPng, type Region } from '../ingest/pdf';

export interface IncomingOcrImage {
  blob: Blob;
  key: number;
  runOcr: boolean;
  sourceLabel?: string;
}

export interface OcrToolProps {
  disabled?: boolean;
  ocrAutoExplore: boolean;
  onToggleAutoExplore(value: boolean): void;
  /** Run OCR on a ready-to-read image blob (full image or cropped region). */
  onRecogniseBlob(image: Blob): void;
  /** Explore digitized plot CSV from a cropped chart region. */
  onPlotCsv(csv: string, warnings: string[]): void;
  onOpenPdfTool(): void;
  onStatus(message: string, kind: 'info' | 'error'): void;
  incomingImage?: IncomingOcrImage | null;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];
const WHOLE: Region = { left: 0, top: 0, width: 1, height: 1 };
const pct = (v: number) => Math.round(v * 1000) / 10;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function OcrTool({
  disabled = false,
  ocrAutoExplore,
  onToggleAutoExplore,
  onRecogniseBlob,
  onPlotCsv,
  onOpenPdfTool,
  onStatus,
  incomingImage,
}: OcrToolProps) {
  const id = useId();
  const [engineState, setEngineState] = useState<'checking' | 'warming' | 'ready' | 'offline' | 'remote'>(() =>
    ocrReachable() ? 'checking' : 'remote',
  );
  const [hasSnapshot, setHasSnapshot] = useState(false);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [region, setRegion] = useState<Region>(WHOLE);
  const [draggingFile, setDraggingFile] = useState(false);
  const [plotOpen, setPlotOpen] = useState(false);
  const [axes, setAxes] = useState({ xMin: '0', xMax: '1', yMin: '0', yMax: '1', xLabel: 'x', yLabel: 'y' });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const lastIncomingKey = useRef<number>(-1);

  const checkHealth = useCallback(async (signal?: AbortSignal) => {
    if (!ocrReachable()) {
      setEngineState('remote');
      return;
    }
    const h = await ocrHealth(signal);
    if (signal?.aborted) return;
    if (!h.ok) setEngineState('offline');
    else if (!h.modelLoaded) setEngineState('warming');
    else setEngineState('ready');
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void checkHealth(ctrl.signal);
    return () => ctrl.abort();
  }, [checkHealth]);

  useEffect(() => {
    if (engineState !== 'warming' && engineState !== 'checking') return;
    const ctrl = new AbortController();
    const timer = setInterval(() => void checkHealth(ctrl.signal), 2500);
    return () => {
      clearInterval(timer);
      ctrl.abort();
    };
  }, [engineState, checkHealth]);

  const drawBlobToCanvas = useCallback(async (blob: Blob, label: string): Promise<boolean> => {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('That image could not be decoded.'));
        el.src = url;
      });
      const canvas = canvasRef.current;
      if (!canvas) return false;
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      setHasSnapshot(true);
      setSnapshotLabel(label);
      setRegion(WHOLE);
      return true;
    } finally {
      URL.revokeObjectURL(url);
    }
  }, []);

  useEffect(() => {
    if (!incomingImage || incomingImage.key === lastIncomingKey.current) return;
    lastIncomingKey.current = incomingImage.key;
    void drawBlobToCanvas(incomingImage.blob, incomingImage.sourceLabel || 'Captured image').then((ok) => {
      if (ok && incomingImage.runOcr) {
        onRecogniseBlob(incomingImage.blob);
      }
    });
  }, [incomingImage, drawBlobToCanvas, onRecogniseBlob]);

  const handleImageBlob = async (blob: Blob, label: string, autoRead: boolean) => {
    try {
      const ok = await drawBlobToCanvas(blob, label);
      if (!ok) return;
      if (autoRead) {
        onRecogniseBlob(blob);
      } else {
        onStatus(
          `Captured ${label}. Drag over any equation (or plot) below to select a region, then press Read selected equation.`,
          'info',
        );
      }
    } catch (e) {
      onStatus(`Could not load image: ${(e as Error).message}`, 'error');
    }
  };

  const captureScreenOrTab = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onStatus('Screen and tab capture is not supported in this browser. Upload or paste a screenshot instead.', 'error');
      return;
    }
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      if (!video.videoWidth || !video.videoHeight) {
        await new Promise((r) => setTimeout(r, 120));
      }
      const w = video.videoWidth || 1280;
      const h = video.videoHeight || 720;
      const temp = document.createElement('canvas');
      temp.width = w;
      temp.height = h;
      const ctx = temp.getContext('2d');
      if (!ctx) throw new Error('Could not read captured frame.');
      ctx.drawImage(video, 0, 0, w, h);
      // Stop sharing immediately after grabbing the single snapshot frame.
      for (const track of stream.getTracks()) track.stop();
      stream = null;
      const blob = await new Promise<Blob>((resolve, reject) =>
        temp.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode snapshot.'))), 'image/png'),
      );
      await handleImageBlob(blob, 'browser tab / screen snapshot', false);
    } catch (e) {
      if ((e as Error)?.name === 'NotAllowedError' || (e as Error)?.name === 'AbortError') {
        return;
      }
      onStatus(`Could not capture tab or screen: ${(e as Error).message}`, 'error');
    } finally {
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
      }
    }
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      onOpenPdfTool();
      return;
    }
    void handleImageBlob(file, file.name, true);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingFile(false);
    const file = Array.from(e.dataTransfer.files).find(
      (f) => IMAGE_TYPES.includes(f.type) || f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (!file) return;
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      onOpenPdfTool();
      return;
    }
    void handleImageBlob(file, file.name, true);
  };

  const point = (e: React.PointerEvent) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (!hasSnapshot || e.button !== 0) return;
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

  const readSelectedRegion = async () => {
    if (!canvasRef.current || !hasSnapshot) return;
    try {
      const png = await regionPng(canvasRef.current, region);
      onRecogniseBlob(png);
    } catch (e) {
      onStatus((e as Error).message, 'error');
    }
  };

  const digitizeSelectedRegion = () => {
    if (!canvasRef.current || !hasSnapshot) return;
    try {
      const pixels = regionPixels(canvasRef.current, region);
      const r = digitizePlot(pixels, {
        xMin: Number(axes.xMin),
        xMax: Number(axes.xMax),
        yMin: Number(axes.yMin),
        yMax: Number(axes.yMax),
        xLabel: axes.xLabel,
        yLabel: axes.yLabel,
      });
      onPlotCsv(r.csv, r.warnings);
    } catch (e) {
      onStatus(
        e instanceof DigitizeError || e instanceof PdfError ? e.message : `Could not digitize chart: ${(e as Error).message}`,
        'error',
      );
    }
  };

  const edgeValues = {
    left: pct(region.left),
    top: pct(region.top),
    right: pct(region.left + region.width),
    bottom: pct(region.top + region.height),
  };

  const statusLabel =
    engineState === 'ready'
      ? 'Built-in OCR: Ready'
      : engineState === 'warming' || engineState === 'checking'
        ? 'Built-in OCR: Warming up model…'
        : engineState === 'remote'
          ? 'Built-in OCR: Local desktop mode only'
          : 'Built-in OCR: Not connected';

  return (
    <div
      className={`ocr-tool${draggingFile ? ' is-drop-active' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingFile(true);
      }}
      onDragLeave={() => setDraggingFile(false)}
      onDrop={onDrop}
    >
      <div className="ocr-toolbar">
        <span className={`ocr-badge is-${engineState}`}>{statusLabel}</span>
        {engineState === 'offline' && (
          <button type="button" className="ss-button secondary" onClick={() => void checkHealth()}>
            Reconnect OCR
          </button>
        )}
        <label className="ocr-auto-toggle" htmlFor={`${id}-auto`}>
          <input
            id={`${id}-auto`}
            type="checkbox"
            checked={ocrAutoExplore}
            onChange={(e) => onToggleAutoExplore(e.target.checked)}
          />
          Explore equation right after scan
        </label>
      </div>

      {engineState === 'remote' && <p className="ss-hint">{OCR_ONLINE_MESSAGE}</p>}

      <div className="ocr-dropzone">
        <p className="ocr-drop-lead">
          <strong>Scan from an open browser PDF, slides, or image without leaving this page:</strong> snip any open tab/window,
          drop or choose an image, or press <kbd>Ctrl+V</kbd> anywhere to paste a screenshot.
        </p>
        <div className="input-actions">
          <button type="button" className="ss-button" disabled={disabled} onClick={() => void captureScreenOrTab()}>
            Snip open PDF / browser tab…
          </button>
          <button type="button" className="ss-button secondary" disabled={disabled} onClick={() => fileRef.current?.click()}>
            Upload equation image…
          </button>
          <button type="button" className="ss-button secondary" disabled={disabled} onClick={onOpenPdfTool}>
            Open PDF file inside STEMSense…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={[...IMAGE_TYPES, 'application/pdf', '.pdf'].join(',')}
            onChange={onFileChange}
            hidden
            aria-hidden="true"
            tabIndex={-1}
          />
        </div>
      </div>

      <div className="ocr-stage-container" hidden={!hasSnapshot}>
        <p className="ss-hint">
          <strong>{snapshotLabel || 'Captured snapshot'}</strong> — drag a box around any equation (or chart) to scan just that
          part, or keep the whole image selected. You can crop as many equations as you like from one snapshot.
        </p>
        <div className="pdf-stage-wrap ocr-canvas-wrap">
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

        <div className="input-actions">
          <button type="button" className="ss-button" disabled={disabled || !hasSnapshot} onClick={() => void readSelectedRegion()}>
            Read selected region as equation (OCR)
          </button>
          <button type="button" className="ss-button secondary" disabled={disabled} onClick={() => setRegion(WHOLE)}>
            Select whole image
          </button>
          <button
            type="button"
            className="ss-button secondary"
            aria-expanded={plotOpen}
            onClick={() => setPlotOpen((v) => !v)}
          >
            {plotOpen ? 'Hide plot digitizer' : 'Digitize selected region as plot…'}
          </button>
        </div>

        <details className="ocr-region-details">
          <summary>Adjust selected region by percentage (keyboard accessible)</summary>
          <fieldset className="pdf-fields">
            <legend>Selected region (percent of snapshot)</legend>
            {(
              [
                ['left', 'Left edge'],
                ['top', 'Top edge'],
                ['right', 'Right edge'],
                ['bottom', 'Bottom edge'],
              ] as const
            ).map(([k, label]) => (
              <label key={k}>
                {label}
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={edgeValues[k]}
                  onChange={(e) => setEdge(k, e.target.value)}
                />
              </label>
            ))}
          </fieldset>
        </details>

        {plotOpen && (
          <fieldset className="pdf-fields">
            <legend>Digitize selected region as a plot</legend>
            <p className="ss-hint">Select only the plotting area inside the axes and enter the axis range.</p>
            {(
              [
                ['xMin', 'x at left edge', true],
                ['xMax', 'x at right edge', true],
                ['yMin', 'y at bottom edge', true],
                ['yMax', 'y at top edge', true],
                ['xLabel', 'x axis name', false],
                ['yLabel', 'y axis name', false],
              ] as const
            ).map(([k, label, numeric]) => (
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
            <button type="button" className="ss-button" disabled={disabled} onClick={digitizeSelectedRegion}>
              Digitize as plot
            </button>
          </fieldset>
        )}
      </div>
    </div>
  );
}
