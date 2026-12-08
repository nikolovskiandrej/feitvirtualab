// Handout PDF → reviewable draft, in the browser: size and type checks before reading, the text layer (OCR for
// pages without one), analysis, proposed fields, and the draft stored in this browser with the original PDF.
// The PDF is only read: nothing is written back to it and nothing leaves the machine.
import { newId } from '../circuit/doc';
import type { DraftRec } from '../storage/db';
import { putDraft } from '../storage/db';
import { analyse } from './analyze';
import { pdfLib, pdfParams } from './browser';
import { extract, HandoutError, MAX_PDF_BYTES, Progress } from './pdf';
import type { DraftSpec } from './spec';
import { proposeSpec } from './spec';
import type { Extracted } from './types';
import { T } from './build/common';

export interface ImportOptions {
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
  range?: [number, number];
  /** OCR for pages without text (default on) */
  ocr?: boolean;
}

/** fields read from OCR pages are never taken as certain */
export function flagOcr(spec: DraftSpec, ex: Extracted): DraftSpec {
  const ocrPages = new Map(ex.pages.filter((p) => p.ocr).map((p) => [p.n, p.ocr!.confidence]));
  if (!ocrPages.size) return spec;
  return {
    ...spec,
    fields: spec.fields.map((f) => {
      const pg = f.src.find((s) => ocrPages.has(s.page));
      if (!pg || f.status === 'missing' || f.value === null) return f;
      const c = Math.round(ocrPages.get(pg.page)!);
      return { ...f, status: 'review', why: T(`Прочитано со OCR од скенирана страница ${pg.page} (доверба ${c}%): споредете со изворот.${f.why ? ` ${f.why.mk}` : ''}`, `Read by OCR from scanned page ${pg.page} (confidence ${c}%): compare with the source.${f.why ? ` ${f.why.en}` : ''}`) };
    }),
  };
}

export async function importHandout(file: File, o: ImportOptions = {}): Promise<DraftRec> {
  if (file.size === 0) throw new HandoutError('empty-file');
  if (file.size > MAX_PDF_BYTES) throw new HandoutError('too-big');
  const data = new Uint8Array(await file.arrayBuffer());
  if (o.signal?.aborted) throw new HandoutError('cancelled');
  const lib = await pdfLib();
  const ocr = o.ocr === false ? undefined : async (page: Parameters<NonNullable<Parameters<typeof extract>[2]['ocr']>>[0]) => (await import('./ocr')).ocrPage(page, o.signal);
  const { extracted } = await extract(lib, data, { name: file.name, signal: o.signal, onProgress: o.onProgress, range: o.range, params: pdfParams(), ocr });
  o.onProgress?.({ stage: 'analyse', page: extracted.pages.length, pages: extracted.pages.length });
  const spec = flagOcr(proposeSpec(analyse(extracted)), extracted);
  const now = new Date().toISOString();
  const rec: DraftRec = { id: newId('draft'), name: file.name, size: file.size, pdf: new Blob([data], { type: 'application/pdf' }), createdAt: now, updatedAt: now, extracted, spec, ...(o.range ? { range: o.range } : {}) };
  if (o.signal?.aborted) throw new HandoutError('cancelled');
  await putDraft(rec);
  return rec;
}
