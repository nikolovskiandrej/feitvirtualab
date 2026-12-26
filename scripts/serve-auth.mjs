#!/usr/bin/env node
// @ts-check
// The built site (dist/) behind the same sign-in gateway as on Vercel (middleware.js → server/auth/gate.js and the
// /api/auth/* functions), for checking the private site locally and for the browser tests of the sign-in
// (tests/e2e-auth/). It reads AUTH_SECRET and AUTH_USERS from the environment, like the deployment.
//
//   AUTH_SECRET=… AUTH_USERS='[…]' node scripts/serve-auth.mjs [port]      (default 4180)
//
// Plain HTTP on localhost: the cookie is `Secure`, which browsers accept on http://localhost.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { gate } from '../server/auth/gate.js';
import { login, logout, session } from '../server/auth/handlers.js';

const ROOT = resolve(new URL('..', import.meta.url).pathname, 'dist');
const PORT = Number(process.argv[2] ?? process.env.PORT ?? 4180);
/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.pdf': 'application/pdf', '.gz': 'application/octet-stream', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const PASS = 'x-vl-next';

/** @param {{ headers?: Record<string, string> }} [init] */
const next = (init) => new Response(null, { headers: { ...(init?.headers ?? {}), [PASS]: '1' } });

/** @param {string} path */
async function file(path) {
  const rel = path === '/' ? '/index.html' : path === '/login' ? '/login.html' : path;
  const abs = normalize(join(ROOT, rel));
  if (!abs.startsWith(ROOT + sep)) return null;
  try {
    const st = await stat(abs);
    if (!st.isFile()) return null;
    return { body: await readFile(abs), type: TYPES[extname(abs)] ?? 'application/octet-stream', html: extname(abs) === '.html' };
  } catch {
    return null;
  }
}

createServer(async (req, res) => {
  try {
    const url = `http://${req.headers.host ?? `localhost:${PORT}`}${req.url ?? '/'}`;
    /** @type {Buffer[]} */
    const chunks = [];
    for await (const c of req) chunks.push(c);
    /** @type {Record<string, string>} */
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
    headers['x-real-ip'] = req.socket.remoteAddress ?? 'local';
    const body = chunks.length && req.method !== 'GET' && req.method !== 'HEAD' ? Buffer.concat(chunks) : undefined;
    const request = new Request(url, { method: req.method, headers, body });

    /** @param {Response} r @param {Record<string, string>} [extra] */
    const send = async (r, extra = {}) => {
      /** @type {Record<string, string | string[]>} */
      const h = {};
      r.headers.forEach((v, k) => k !== PASS && k !== 'set-cookie' && (h[k] = v));
      const cookies = [...r.headers.getSetCookie(), ...(extra['set-cookie'] ? [extra['set-cookie']] : [])];
      if (cookies.length) h['set-cookie'] = cookies;
      const { 'set-cookie': _, ...rest } = extra;
      res.writeHead(r.status, { ...h, ...rest });
      res.end(Buffer.from(await r.arrayBuffer()));
    };
    const env = process.env;
    const g = await gate(request, env, next);
    if (!g.headers.get(PASS)) return send(g);
    /** @type {Record<string, string>} */
    const add = {};
    const cookie = g.headers.get('set-cookie');
    if (cookie) add['set-cookie'] = cookie;
    const path = new URL(url).pathname;
    if (path === '/api/auth/login') return send(await login(request, env), add);
    if (path === '/api/auth/logout') return send(await logout(request), add);
    if (path === '/api/auth/session') return send(await session(request, env), add);
    let name = '';
    try {
      name = decodeURIComponent(path);
    } catch {
      /* a malformed address names no file */
    }
    const f = name ? await file(name) : null;
    if (!f) return send(new Response('Not found', { status: 404 }), add);
    res.writeHead(200, { 'content-type': f.type, 'x-content-type-options': 'nosniff', ...(f.html ? { 'cache-control': 'no-store' } : {}), ...add });
    res.end(req.method === 'HEAD' ? undefined : f.body);
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(`server error: ${e instanceof Error ? e.message : String(e)}`);
  }
}).listen(PORT, '127.0.0.1', () => process.stdout.write(`Virtual Lab (private) on http://localhost:${PORT}\n`));
