// Reading a handout PDF with pdf.js: limits, cancellation, progress, the text layer of every page and the
// documented failure cases (not a PDF, encrypted, damaged, too large, no readable text). The pdf.js module is
// passed in, so the browser (bundled build + local worker) and the unit tests (Node legacy build) run the
// same extraction code. Nothing leaves the machine: the file is read from memory and all assets are local.
import { assembleLines } from './text';
import type { Extracted, PageText, PdfItem, TextNote } from './types';

export const MAX_PDF_BYTES = 40 * 1024 * 1024;
/** pages read without asking for a range */
export const MAX_PAGES = 60;

export type HandoutErrorCode = 'too-big' | 'empty-file' | 'not-pdf' | 'encrypted' | 'damaged' | 'unreadable' | 'too-many-pages' | 'cancelled' | 'no-text';

export class HandoutError extends Error {
  constructor(
    public code: HandoutErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'HandoutError';
  }
}

/** Macedonian (and English) explanation of each failure, with what the student can do next */
export const HANDOUT_ERRORS: Record<HandoutErrorCode, { mk: string; en: string }> = {
  'too-big': { mk: `Датотеката е преголема (над ${MAX_PDF_BYTES / 1048576} MB). Зачувајте ја вежбата како посебен PDF со помалку страници и обидете се повторно.`, en: `The file is too large (over ${MAX_PDF_BYTES / 1048576} MB). Save the exercise as a separate PDF with fewer pages and try again.` },
  'empty-file': { mk: 'Датотеката е празна (0 бајти).', en: 'The file is empty (0 bytes).' },
  'not-pdf': { mk: 'Ова не е PDF датотека (недостасува заглавието %PDF). Изберете го упатството за вежбата во PDF формат.', en: 'This is not a PDF file (the %PDF header is missing). Choose the exercise handout as a PDF.' },
  encrypted: { mk: 'PDF-от е заштитен со лозинка или шифриран. Отворете го во прегледувач, отстранете ја заштитата (или испечатете во нов PDF) и внесете го повторно.', en: 'The PDF is password-protected or encrypted. Open it in a viewer, remove the protection (or print to a new PDF) and import it again.' },
  damaged: { mk: 'PDF-от е оштетен или нецелосен и не може да се прочита. Преземете го упатството повторно.', en: 'The PDF is damaged or incomplete and cannot be read. Download the handout again.' },
  unreadable: { mk: 'PDF-от не може да се прочита. Обидете се повторно или зачувајте го како нов PDF.', en: 'The PDF cannot be read. Try again or save it as a new PDF.' },
  'too-many-pages': { mk: `Документот има повеќе од ${MAX_PAGES} страници. Изберете опсег на страници за вежбата.`, en: `The document has more than ${MAX_PAGES} pages. Choose the page range of the exercise.` },
  cancelled: { mk: 'Обработката е прекината.', en: 'Processing was cancelled.' },
  'no-text': { mk: 'Во документот нема читлив текст (скенирани страници), а препознавањето на текст (OCR) не даде резултат. Проверете дали страниците се читливи или внесете ги податоците рачно во прегледот.', en: 'The document has no readable text (scanned pages) and text recognition (OCR) gave no result. Check that the pages are legible or enter the data by hand in the review.' },
};

export interface Progress {
  stage: 'open' | 'text' | 'ocr' | 'analyse';
  page: number;
  pages: number;
}

/** minimal slice of the pdf.js API used here (browser and Node builds share it) */
export interface PdfLib {
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDoc>; destroy(): Promise<void> };
}
export interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  getMetadata(): Promise<{ info: unknown }>;
  /** pdf.js 6: a document is released through its loading task */
  loadingTask: { destroy(): Promise<void> };
}
export interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number; convertToViewportPoint(x: number, y: number): number[] };
  getTextContent(): Promise<{ items: unknown[]; styles: Record<string, unknown> }>;
  cleanup(): void;
}

export interface OcrResult {
  items: PdfItem[];
  confidence: number;
  lang: string;
}

export interface ExtractOptions {
  name: string;
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
  /** 1-based inclusive page range; default all pages (up to MAX_PAGES) */
  range?: [number, number];
  /** extra pdf.js getDocument parameters (asset URLs) */
  params?: Record<string, unknown>;
  /** recognise a page without a text layer (browser only) */
  ocr?: (page: PdfPage, n: number) => Promise<OcrResult | null>;
  /** keep the opened document (for page previews); otherwise it is destroyed */
  keep?: boolean;
}

export function checkBytes(data: Uint8Array): void {
  if (data.byteLength === 0) throw new HandoutError('empty-file');
  if (data.byteLength > MAX_PDF_BYTES) throw new HandoutError('too-big');
  const head = new TextDecoder('latin1').decode(data.subarray(0, Math.min(1024, data.byteLength)));
  if (!head.includes('%PDF-')) throw new HandoutError('not-pdf');
}

function mapError(e: unknown): HandoutError {
  if (e instanceof HandoutError) return e;
  const name = (e as { name?: string })?.name ?? '';
  const msg = e instanceof Error ? e.message : String(e);
  if (name === 'PasswordException' || /password/i.test(msg)) return new HandoutError('encrypted', msg);
  if (name === 'InvalidPDFException' || name === 'FormatError' || /Invalid PDF|xref|startxref|FormatError/i.test(msg)) return new HandoutError('damaged', msg);
  if (name === 'AbortException' || /aborted|destroyed|Worker was terminated/i.test(msg)) return new HandoutError('cancelled', msg);
  return new HandoutError('unreadable', msg);
}

const isText = (o: unknown): o is { str: string; transform: number[]; width: number; height: number; fontName: string } =>
  typeof o === 'object' && o !== null && typeof (o as { str?: unknown }).str === 'string' && Array.isArray((o as { transform?: unknown }).transform);

/** text runs of one page in page coordinates (origin top-left) */
export async function pageItems(page: PdfPage): Promise<{ items: PdfItem[]; width: number; height: number }> {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: PdfItem[] = [];
  for (const o of tc.items) {
    if (!isText(o) || !o.str) continue;
    const [a, b, c, d, e, f] = o.transform;
    const size = Math.hypot(c, d) || Math.hypot(a, b) || o.height;
    const [vx, vy] = vp.convertToViewportPoint(e, f);
    items.push({ str: o.str, x: vx, base: vy, w: o.width, h: o.height || size, font: o.fontName });
  }
  return { items, width: vp.width, height: vp.height };
}

export interface Opened {
  doc: PdfDoc;
  extracted: Extracted;
}

/** read the text layer (and OCR for image-only pages when available) of a handout */
export async function extract(lib: PdfLib, data: Uint8Array, o: ExtractOptions): Promise<Opened> {
  checkBytes(data);
  const abort = () => {
    if (o.signal?.aborted) throw new HandoutError('cancelled');
  };
  abort();
  o.onProgress?.({ stage: 'open', page: 0, pages: 0 });
  // pdf.js takes ownership of the buffer it is given: pass a copy so the caller can keep the original
  const task = lib.getDocument({ data: data.slice(), isEvalSupported: false, stopAtErrors: false, verbosity: 0, ...o.params });
  const onAbort = () => void task.destroy();
  o.signal?.addEventListener('abort', onAbort, { once: true });
  let doc: PdfDoc;
  try {
    doc = await task.promise;
  } catch (e) {
    o.signal?.removeEventListener('abort', onAbort);
    throw o.signal?.aborted ? new HandoutError('cancelled') : mapError(e);
  }
  try {
    const n = doc.numPages;
    let [from, to] = o.range ?? [1, n];
    from = Math.max(1, Math.min(n, Math.floor(from)));
    to = Math.max(from, Math.min(n, Math.floor(to)));
    if (!o.range && n > MAX_PAGES) throw new HandoutError('too-many-pages');
    if (to - from + 1 > MAX_PAGES) throw new HandoutError('too-many-pages');
    const info: Extracted['info'] = {};
    try {
      const md = (await doc.getMetadata()).info as Record<string, unknown>;
      if (typeof md.Title === 'string' && md.Title.trim()) info.title = md.Title.trim();
      if (typeof md.Producer === 'string') info.producer = md.Producer;
      if (typeof md.Creator === 'string') info.creator = md.Creator;
    } catch {
      /* metadata is optional */
    }
    const notes: TextNote[] = [];
    const pages: PageText[] = [];
    for (let k = from; k <= to; k++) {
      abort();
      o.onProgress?.({ stage: 'text', page: k - from + 1, pages: to - from + 1 });
      const page = await doc.getPage(k);
      const { items, width, height } = await pageItems(page);
      const chars = items.reduce((s, it) => s + it.str.trim().length, 0);
      let lines = assembleLines(items, k, notes);
      let ocr: PageText['ocr'];
      if (chars < 20 && o.ocr) {
        abort();
        o.onProgress?.({ stage: 'ocr', page: k - from + 1, pages: to - from + 1 });
        const r = await o.ocr(page, k);
        abort();
        if (r && r.items.length) {
          lines = assembleLines(r.items, k, notes);
          ocr = { confidence: r.confidence, lang: r.lang };
        }
      }
      pages.push({ n: k, width, height, lines, chars, ocr });
      page.cleanup();
    }
    if (!pages.some((p) => p.lines.length > 0)) throw new HandoutError('no-text');
    const extracted: Extracted = { name: o.name, size: data.byteLength, pageCount: n, pages, info, notes };
    if (!o.keep) await task.destroy();
    return { doc, extracted };
  } catch (e) {
    await task.destroy().catch(() => undefined);
    throw o.signal?.aborted ? new HandoutError('cancelled') : mapError(e);
  } finally {
    o.signal?.removeEventListener('abort', onAbort);
  }
}
