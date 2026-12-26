// Local OCR for pages without a text layer (scanned handouts, pasted images): tesseract.js with the Macedonian and
// English models, its worker and WebAssembly core served from this app. Recognised words become the same positioned
// text items as a text layer, so line assembly and analysis are shared; every field that comes from an OCR page is
// marked for review in the draft.
import type { PdfItem } from './types';
import type { OcrResult, PdfPage } from './pdf';
import { renderPage, vendorUrl } from './browser';

interface Bbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface TWord {
  text: string;
  bbox: Bbox;
  confidence: number;
}
interface TWorker {
  recognize(img: HTMLCanvasElement, o?: Record<string, unknown>, out?: Record<string, boolean>): Promise<{ data: { confidence: number; blocks: Array<{ paragraphs: Array<{ lines: Array<{ words: TWord[]; baseline?: Bbox }> }> }> | null } }>;
  terminate(): Promise<unknown>;
}

/** 200 dpi: enough for 10 pt Cyrillic text, small enough for a 360 px phone */
export const OCR_SCALE = 200 / 72;

/** WebAssembly SIMD (wasm-feature-detect's probe): picks the faster core when available */
function simd(): boolean {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch {
    return false;
  }
}

let workerP: Promise<TWorker> | null = null;
function worker(): Promise<TWorker> {
  workerP ??= import('tesseract.js').then(async (T) => {
    const w = await T.createWorker('mkd+eng', T.OEM.LSTM_ONLY, {
      workerPath: vendorUrl('ocr/worker.min.js'),
      corePath: vendorUrl(simd() ? 'ocr/core/tesseract-core-simd-lstm.wasm.js' : 'ocr/core/tesseract-core-lstm.wasm.js'),
      langPath: vendorUrl('ocr/lang'),
      workerBlobURL: false,
      gzip: true,
      cacheMethod: 'none',
    });
    return w as unknown as TWorker;
  });
  workerP.catch(() => (workerP = null));
  return workerP;
}

export async function stopOcr(): Promise<void> {
  const w = workerP;
  workerP = null;
  if (w) await (await w).terminate().catch(() => undefined);
}

/** settles as `p`, or with null as soon as the signal aborts: a terminated worker never answers what it was asked */
function unlessAborted<V>(p: Promise<V>, signal?: AbortSignal): Promise<V | null> {
  if (!signal) return p;
  return new Promise((resolve, reject) => {
    const stop = () => resolve(null);
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** recognise one page; items are in PDF units (points), like the text layer */
export async function ocrPage(page: PdfPage, signal?: AbortSignal): Promise<OcrResult | null> {
  const canvas = await renderPage(page, OCR_SCALE, undefined, signal);
  if (signal?.aborted) return null;
  const onAbort = () => void stopOcr();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const w = await unlessAborted(worker(), signal);
    const r = w && (await unlessAborted(w.recognize(canvas, {}, { blocks: true, text: false, hocr: false, tsv: false }), signal));
    if (!r) return null;
    const items: PdfItem[] = [];
    for (const b of r.data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines)
          for (const wd of l.words) {
            const t = wd.text.trim();
            if (!t || wd.confidence < 20) continue;
            const h = (wd.bbox.y1 - wd.bbox.y0) / OCR_SCALE;
            items.push({ str: `${t} `, x: wd.bbox.x0 / OCR_SCALE, base: (l.baseline?.y0 ?? wd.bbox.y1) / OCR_SCALE, w: (wd.bbox.x1 - wd.bbox.x0) / OCR_SCALE, h: Math.max(4, h), font: 'ocr' });
          }
    return { items, confidence: r.data.confidence, lang: 'mkd+eng' };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    canvas.width = canvas.height = 0;
  }
}
