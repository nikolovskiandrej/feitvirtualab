import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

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

// All assets are bundled locally; the app makes no runtime requests to external hosts.
export default defineConfig({
  plugins: [react(), cspPlugin],
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2500 },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 60000,
  },
} as any);
