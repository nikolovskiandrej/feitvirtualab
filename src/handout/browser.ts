// pdf.js in the browser. The library, its worker, standard fonts, CMaps and image decoders are files of this app
// (see the vendor plugin in vite.config.ts): opening a handout makes no request to another host.
import type { PdfDoc, PdfLib, PdfPage } from './pdf';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** absolute URL of a vendored file */
export const vendorUrl = (p: string): string => new URL(`vendor/${p}`, document.baseURI).href;

let libP: Promise<PdfLib> | null = null;
export function pdfLib(): Promise<PdfLib> {
  libP ??= import('pdfjs-dist').then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL(workerSrc, document.baseURI).href;
    return m as unknown as PdfLib;
  });
  libP.catch(() => (libP = null));
  return libP;
}

export function pdfParams(): Record<string, unknown> {
  return {
    cMapUrl: vendorUrl('pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: vendorUrl('pdfjs/standard_fonts/'),
    wasmUrl: vendorUrl('pdfjs/wasm/'),
    useSystemFonts: false,
    disableAutoFetch: true,
    disableStream: true,
    enableXfa: false,
  };
}

interface Renderable extends PdfPage {
  render(o: { canvas: HTMLCanvasElement; canvasContext?: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void>; cancel(): void };
}

/** draw a page into a canvas at the given scale (1 = 72 dpi) */
export async function renderPage(page: PdfPage, scale: number, canvas: HTMLCanvasElement = document.createElement('canvas'), signal?: AbortSignal): Promise<HTMLCanvasElement> {
  const vp = page.getViewport({ scale });
  canvas.width = Math.max(1, Math.round(vp.width));
  canvas.height = Math.max(1, Math.round(vp.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2D context unavailable');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const task = (page as Renderable).render({ canvas, canvasContext: ctx, viewport: vp });
  const stop = () => task.cancel();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    await task.promise;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
  return canvas;
}

/** an opened handout kept for page previews (review screen, guide source pages) */
export interface OpenPdf {
  doc: PdfDoc;
  close(): Promise<void>;
}

export async function openForPreview(data: Uint8Array): Promise<OpenPdf> {
  const lib = await pdfLib();
  const task = lib.getDocument({ data: data.slice(), isEvalSupported: false, verbosity: 0, ...pdfParams() });
  const doc = await task.promise;
  return { doc, close: () => task.destroy() };
}
