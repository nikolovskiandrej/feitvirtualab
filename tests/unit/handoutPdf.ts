// Test helper: read handout PDFs with the pdf.js legacy build in Node through the same extraction code the
// app uses. The course handouts live outside the repository (../materijali, read-only); tests that need them
// are skipped when the folder is absent.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
// @ts-ignore -- the legacy build has no separate type entry; it shares the main API
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extract, ExtractOptions, PdfLib } from '../../src/handout/pdf';
import type { Extracted } from '../../src/handout/types';

const require = createRequire(import.meta.url);
export const HERE = fileURLToPath(new URL('.', import.meta.url));
export const FIXTURES = resolve(HERE, '../fixtures/handouts');
const root = resolve(HERE, '../../node_modules/pdfjs-dist');
(pdfjs as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;

export const MATERIALS = resolve(HERE, '../../../materijali');
export const LD_DIR = resolve(MATERIALS, 'Лабораториски вежби-практикум-20261206');
export const E1_DIR = resolve(MATERIALS, 'Лабораториски вежби-20261206/Упатства за вежбите (елаборати)');
export const hasMaterials = existsSync(LD_DIR) && existsSync(E1_DIR);

export const NODE_PARAMS = { standardFontDataUrl: `${root}/standard_fonts/`, cMapUrl: `${root}/cmaps/`, cMapPacked: true, wasmUrl: `${root}/wasm/`, useSystemFonts: false };

export async function readHandout(path: string, o: Partial<ExtractOptions> = {}): Promise<Extracted> {
  const data = new Uint8Array(readFileSync(path));
  const r = await extract(pdfjs as unknown as PdfLib, data, { name: path.split('/').pop()!, params: NODE_PARAMS, ...o });
  return r.extracted;
}

export async function readBytes(data: Uint8Array, name: string, o: Partial<ExtractOptions> = {}): Promise<Extracted> {
  const r = await extract(pdfjs as unknown as PdfLib, data, { name, params: NODE_PARAMS, ...o });
  return r.extracted;
}
