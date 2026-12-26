import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Production builds carry a restrictive Content-Security-Policy: same-origin scripts, workers and fonts only; blob:
// frames/objects for previewing locally stored PDF attachments; no network destinations other than the page's own.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "object-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const cspPlugin = {
  name: 'feit-csp',
  apply: 'build' as const,
  transformIndexHtml(html: string) {
    return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
  },
};

// Handout import runs entirely in the browser: pdf.js fonts, CMaps and image decoders and the OCR engine with its
// Macedonian/English models are served from the app's own origin (dev server) and copied into the build.
const ROOT = fileURLToPath(new URL('.', import.meta.url));
const VENDOR: Array<[from: string, to: string]> = [
  ['node_modules/pdfjs-dist/standard_fonts', 'vendor/pdfjs/standard_fonts'],
  ['node_modules/pdfjs-dist/cmaps', 'vendor/pdfjs/cmaps'],
  ['node_modules/pdfjs-dist/wasm', 'vendor/pdfjs/wasm'],
  ['node_modules/tesseract.js/dist/worker.min.js', 'vendor/ocr/worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'vendor/ocr/core/tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'vendor/ocr/core/tesseract-core-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/mkd/4.0.0_best_int/mkd.traineddata.gz', 'vendor/ocr/lang/mkd.traineddata.gz'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'vendor/ocr/lang/eng.traineddata.gz'],
];
function vendorFiles(): Map<string, string> {
  const out = new Map<string, string>();
  const add = (abs: string, url: string) => {
    if (statSync(abs).isDirectory()) for (const f of readdirSync(abs)) add(join(abs, f), `${url}/${f}`);
    else if (!url.endsWith('.map')) out.set(url, abs); // licence files stay next to the code they cover
  };
  for (const [from, to] of VENDOR) add(join(ROOT, from), to);
  return out;
}
const TYPES: Record<string, string> = { js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', gz: 'application/octet-stream', bcmap: 'application/octet-stream', pfb: 'application/octet-stream', ttf: 'font/ttf', otf: 'font/otf' };
const vendorPlugin = {
  name: 'feit-vendor',
  configureServer(server: { middlewares: { use(fn: (req: { url?: string }, res: { setHeader(k: string, v: string): void; end(b: Uint8Array): void }, next: () => void) => void): void } }) {
    const files = vendorFiles();
    server.middlewares.use((req, res, next) => {
      const path = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
      const abs = files.get(path);
      if (!abs) return next();
      res.setHeader('Content-Type', TYPES[path.split('.').pop() ?? ''] ?? 'application/octet-stream');
      res.end(readFileSync(abs));
    });
  },
  generateBundle(this: { emitFile(f: { type: 'asset'; fileName: string; source: Uint8Array }): void }) {
    for (const [url, abs] of vendorFiles()) this.emitFile({ type: 'asset', fileName: url, source: readFileSync(abs) });
  },
};

// All assets are bundled locally; the app makes no runtime requests to external hosts.
export default defineConfig({
  plugins: [react(), cspPlugin, vendorPlugin],
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 2500 },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 60000,
  },
} as any);
