// @ts-check
// Sign-in functions (Vercel Functions, Node runtime): POST /api/auth/login, POST /api/auth/logout, GET /api/auth/session.
// The sign-in page posts JSON (or, without JavaScript, an ordinary form). Answers never say whether the user name or
// the password was wrong; every failure waits a little and counts against the rate limit.
import { DUMMY_HASH, verifyPassword } from './password.js';
import { blockedFor, recordFailure, recordSuccess, storeFor } from './ratelimit.js';
import { clearedCookie, clearedMarker, markerCookie, newSession, passwordVersion, secretOk, sessionCookie } from './token.js';
import { findUser, normUser, usersFrom } from './users.js';
import { sessionOf } from './gate.js';

/** @typedef {Record<string, string | undefined>} Env */
/** @typedef {{ store?: import('./ratelimit.js').Store; delay?: () => Promise<void>; nowS?: number }} Opts */

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const MAX_BODY = 4096;

const failDelay = () => new Promise((r) => setTimeout(r, 350 + Math.floor(Math.random() * 300)));

/** only a path on this site: never another host, a scheme or a backslash trick */
export function safeNext(/** @type {unknown} */ n) {
  if (typeof n !== 'string' || n.length > 512) return '/';
  if (!n.startsWith('/') || n.startsWith('//') || n.includes('\\') || /[\u0000-\u001f]/.test(n)) return '/';
  if (n.startsWith('/login') || n.startsWith('/api/')) return '/';
  return n;
}

/** a cross-site POST is refused */
function sameOrigin(/** @type {Request} */ request) {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}

export function clientIp(/** @type {Request} */ request) {
  const real = request.headers.get('x-real-ip');
  if (real) return real.trim().slice(0, 64);
  const fwd = request.headers.get('x-forwarded-for');
  return (fwd ? fwd.split(',')[0].trim() : 'local').slice(0, 64);
}

/** @param {Request} request */
async function readBody(request) {
  const len = Number(request.headers.get('content-length') ?? 0);
  if (len > MAX_BODY) return null;
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  const type = request.headers.get('content-type') ?? '';
  try {
    if (type.includes('application/json')) {
      const o = JSON.parse(text);
      return { username: String(o.username ?? ''), password: String(o.password ?? ''), next: o.next, json: true };
    }
    const f = new URLSearchParams(text);
    return { username: f.get('username') ?? '', password: f.get('password') ?? '', next: f.get('next') ?? '/', json: false };
  } catch {
    return null;
  }
}

/**
 * @param {boolean} json @param {number} status @param {Record<string, unknown>} body @param {string} formTo
 * @param {Record<string, string>} [extra] @param {string[]} [cookies]
 */
function reply(json, status, body, formTo, extra = {}, cookies = []) {
  const headers = new Headers({ ...NO_STORE, ...extra });
  for (const c of cookies) headers.append('Set-Cookie', c);
  if (json) {
    headers.set('Content-Type', 'application/json');
    return new Response(JSON.stringify(body), { status, headers });
  }
  headers.set('Location', formTo);
  return new Response(null, { status: 303, headers });
}

/** @param {Request} request @param {Env} env @param {Opts} [o] */
export async function login(request, env, o = {}) {
  if (request.method !== 'POST') return Response.json({ error: 'method' }, { status: 405, headers: { ...NO_STORE, Allow: 'POST' } });
  if (!sameOrigin(request)) return Response.json({ error: 'origin' }, { status: 403, headers: NO_STORE });
  const body = await readBody(request);
  if (!body) return Response.json({ error: 'bad-request' }, { status: 400, headers: NO_STORE });
  const next = safeNext(body.next);
  const back = (/** @type {string} */ e) => `/login?e=${e}${next !== '/' ? `&next=${encodeURIComponent(next)}` : ''}`;
  if (!secretOk(env.AUTH_SECRET) || !usersFrom(env.AUTH_USERS).length) return reply(body.json, 503, { error: 'not-configured' }, back('config'));
  const name = body.username.slice(0, 64);
  const password = body.password.slice(0, 256);
  if (!name.trim() || !password) return reply(body.json, 400, { error: 'empty' }, back('empty'));
  const store = o.store ?? storeFor(env);
  const ip = clientIp(request);
  const key = normUser(name);
  const wait = await blockedFor(store, ip, key);
  if (wait) return reply(body.json, 429, { error: 'rate', retryAfter: wait }, back('rate'), { 'Retry-After': String(wait) });
  const user = findUser(env.AUTH_USERS, name);
  // the same scrypt work whether or not the user exists
  const ok = (await verifyPassword(password, user?.h ?? DUMMY_HASH)) && !!user;
  if (!ok || !user) {
    await recordFailure(store, ip, key);
    await (o.delay ?? failDelay)();
    return reply(body.json, 401, { error: 'invalid' }, back('invalid'));
  }
  await recordSuccess(store, ip, key);
  const token = await newSession(/** @type {string} */ (env.AUTH_SECRET), user.u, await passwordVersion(user.h), o.nowS);
  return reply(body.json, 200, { ok: true, user: user.u, next }, next, {}, [sessionCookie(token), markerCookie()]);
}

/** @param {Request} request */
export async function logout(request) {
  if (request.method !== 'POST') return Response.json({ error: 'method' }, { status: 405, headers: { ...NO_STORE, Allow: 'POST' } });
  if (!sameOrigin(request)) return Response.json({ error: 'origin' }, { status: 403, headers: NO_STORE });
  const json = (request.headers.get('accept') ?? '').includes('application/json') || (request.headers.get('content-type') ?? '').includes('application/json');
  return reply(json, 200, { ok: true }, '/login?out=1', {}, [clearedCookie(), clearedMarker()]);
}

/** @param {Request} request @param {Env} env @param {Opts} [o] */
export async function session(request, env, o = {}) {
  const who = await sessionOf(request, env, o.nowS);
  if (!who) return Response.json({ error: 'unauthenticated' }, { status: 401, headers: NO_STORE });
  return Response.json({ user: who.user.u, role: who.user.role ?? 'user', exp: who.session.exp, until: who.session.lt + 7 * 24 * 3600 }, { headers: NO_STORE });
}
