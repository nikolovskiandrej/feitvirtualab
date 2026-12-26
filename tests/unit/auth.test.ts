// The private site's sign-in gateway (server/auth/): password hashes, signed session cookies, the access gate in
// front of every file and function, the sign-in / sign-out / session functions and the limit on failed attempts.
// Test accounts only: the real account exists solely in the deployment's environment variables.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../../server/auth/password.js';
import { IDLE_S, MAX_S, newSession, passwordVersion, readCookie, refreshed, SESSION_COOKIE, sessionCookie, signSession, verifySession } from '../../server/auth/token.js';
import { gate, isPublic } from '../../server/auth/gate.js';
import { login, logout, safeNext, session } from '../../server/auth/handlers.js';
import { blockedFor, MAX_IP, MAX_USER, MemoryStore, RedisRestStore, takeAttempt, WINDOW_MS } from '../../server/auth/ratelimit.js';
import { findUser, usersFrom } from '../../server/auth/users.js';

const SECRET = 'test-secret-0123456789-abcdefghijklmnopqrstuvwxyz';
const PW = 'correct horse battery';
const HASH = await hashPassword(PW);
const ENV = { AUTH_SECRET: SECRET, AUTH_USERS: JSON.stringify([{ u: 'Tester', h: HASH, role: 'owner' }]) };
const ORIGIN = 'https://lab.example';
const now = () => Math.floor(Date.now() / 1000);

const next = (init?: { headers?: Record<string, string> }) => new Response(null, { status: 299, headers: init?.headers });
const req = (path: string, init: RequestInit & { cookie?: string; dest?: string } = {}) => {
  const h = new Headers(init.headers);
  if (init.cookie) h.set('cookie', `${SESSION_COOKIE}=${init.cookie}`);
  if (init.dest) h.set('sec-fetch-dest', init.dest);
  return new Request(ORIGIN + path, { ...init, headers: h });
};
const post = (body: unknown, headers: Record<string, string> = {}) =>
  req('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-real-ip': '10.0.0.1', ...headers }, body: JSON.stringify(body) });
const noDelay = async () => undefined;
const tokenOf = (r: Response) => /__Host-vl_session=([^;]*)/.exec(r.headers.get('set-cookie') ?? '')?.[1] ?? '';

describe('password hashes', () => {
  it('scrypt with a random salt; only the right password verifies', async () => {
    expect(HASH).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(HASH).not.toContain(PW);
    expect(await hashPassword(PW)).not.toBe(HASH);
    expect(await verifyPassword(PW, HASH)).toBe(true);
    expect(await verifyPassword('correct horse batterY', HASH)).toBe(false);
    expect(await verifyPassword('', HASH)).toBe(false);
    expect(await verifyPassword(PW, DUMMY_HASH)).toBe(false);
  });
  it('refuses malformed or weak parameters', async () => {
    expect(await verifyPassword(PW, 'plain')).toBe(false);
    expect(await verifyPassword(PW, HASH.replace('scrypt$32768$', 'scrypt$1024$'))).toBe(false);
    expect(await verifyPassword(PW, HASH.replace('scrypt$32768$', 'scrypt$1048576$'))).toBe(false);
  });
});

describe('session tokens', () => {
  it('signed, tamper-proof and bound to the secret', async () => {
    const t = await newSession(SECRET, 'Tester', 'pv1');
    const s = await verifySession(SECRET, t);
    expect(s).toMatchObject({ sub: 'Tester', pv: 'pv1' });
    expect(await verifySession('another-secret-0123456789-abcdefghijkl', t)).toBeNull();
    const [v, body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...s, sub: 'admin' })).toString('base64url');
    expect(await verifySession(SECRET, `${v}.${forged}.${sig}`)).toBeNull();
    expect(await verifySession(SECRET, `${v}.${body}.${sig.slice(0, -2)}AA`)).toBeNull();
    expect(await verifySession(SECRET, 'garbage')).toBeNull();
    expect(await verifySession(SECRET, null)).toBeNull();
  });
  it('ends after 12 h idle and 7 days at the latest; a refresh never passes the 7 days', async () => {
    const t0 = 1_800_000_000;
    const t = await newSession(SECRET, 'Tester', 'pv1', t0);
    expect(await verifySession(SECRET, t, t0 + IDLE_S - 1)).not.toBeNull();
    expect(await verifySession(SECRET, t, t0 + IDLE_S)).toBeNull();
    let tok = t;
    let at = t0;
    // used every 11 hours: refreshed each time, until the 7-day limit
    while (at + 11 * 3600 < t0 + MAX_S) {
      at += 11 * 3600;
      const s = await verifySession(SECRET, tok, at);
      expect(s).not.toBeNull();
      tok = (await refreshed(SECRET, s!, at)) ?? tok;
    }
    expect(await verifySession(SECRET, tok, t0 + MAX_S)).toBeNull();
    const fresh = await verifySession(SECRET, await newSession(SECRET, 'Tester', 'pv1', t0), t0 + 60);
    expect(await refreshed(SECRET, fresh!, t0 + 60)).toBeNull(); // refreshed at most once an hour
  });
  it('the cookie is HttpOnly, Secure, SameSite=Lax and host-only', () => {
    const c = sessionCookie('abc');
    expect(c).toMatch(/^__Host-vl_session=abc; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200$/);
    expect(readCookie(new Request(ORIGIN, { headers: { cookie: `a=1; ${SESSION_COOKIE}=xyz; b=2` } }))).toBe('xyz');
  });
});

describe('the access gate', () => {
  const valid = async () => newSession(SECRET, 'Tester', await passwordVersion(HASH));

  it('without a session: pages go to /login (keeping the address), files and functions get 401', async () => {
    const page = await gate(req('/', { dest: 'document' }), ENV, next);
    expect(page.status).toBe(302);
    expect(page.headers.get('location')).toBe('/login');
    const deep = await gate(req('/index.html?x=1', { dest: 'document' }), ENV, next);
    expect(deep.headers.get('location')).toBe('/login?next=%2Findex.html%3Fx%3D1');
    for (const p of ['/assets/index-abc.js', '/vendor/ocr/lang/mkd.traineddata.gz', '/assets/sim.worker-1.js', '/materials/LD2026_LabVezba_br7.pdf']) {
      const r = await gate(req(p, { dest: 'script' }), ENV, next);
      expect(r.status, p).toBe(401);
    }
    const api = await gate(req('/api/anything'), ENV, next);
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: 'unauthenticated' });
    // a forged or foreign cookie is the same as none
    expect((await gate(req('/assets/a.js', { cookie: 'v1.e30.AAAA' }), ENV, next)).status).toBe(401);
  });
  it('the sign-in page, its files and the favicon are public', async () => {
    for (const p of ['/login', '/login.html', '/auth/login.css', '/auth/login.js', '/favicon.svg', '/api/auth/login', '/api/auth/session']) expect((await gate(req(p), ENV, next)).status, p).toBe(299);
    expect(isPublic('/auth/../assets/index.js')).toBe(false);
    expect(isPublic('/loginx')).toBe(false);
    // no other spelling of a path is public, and a malformed address is refused rather than crashing the gate
    for (const p of ['/auth/..%2fassets/index.js', '/auth/%252e%252e/assets/index.js', '/auth/secret.json', '/%6cogin', '/%', '/%E0%A4%A']) expect((await gate(req(p, { dest: 'script' }), ENV, next)).status, p).toBe(401);
  });
  it('a valid session passes everything', async () => {
    const t = await valid();
    for (const p of ['/', '/assets/index.js', '/vendor/pdfjs/cmaps/x.bcmap', '/api/whatever']) expect((await gate(req(p, { cookie: t }), ENV, next)).status, p).toBe(299);
  });
  it('an older session gets a new idle expiry (sliding), still within 7 days', async () => {
    const t0 = now() - 2 * 3600;
    const t = await newSession(SECRET, 'Tester', await passwordVersion(HASH), t0);
    const r = await gate(req('/', { cookie: t }), ENV, next);
    expect(r.status).toBe(299);
    const fresh = tokenOf(r);
    const s = await verifySession(SECRET, fresh);
    expect(s!.exp).toBeGreaterThan(now() + IDLE_S - 5);
    expect(s!.lt).toBe(t0);
  });
  it('a changed password or a removed account ends existing sessions', async () => {
    const t = await valid();
    const changed = { ...ENV, AUTH_USERS: JSON.stringify([{ u: 'Tester', h: await hashPassword('new password 2') }]) };
    expect((await gate(req('/assets/a.js', { cookie: t }), changed, next)).status).toBe(401);
    const removed = { ...ENV, AUTH_USERS: '[]' };
    expect((await gate(req('/assets/a.js', { cookie: t }), removed, next)).status).toBe(401);
  });
  it('fails closed without server configuration', async () => {
    const r = await gate(req('/', { dest: 'document' }), {}, next);
    expect(r.status).toBe(503);
    expect((await gate(req('/assets/a.js'), { AUTH_SECRET: 'short' }, next)).status).toBe(503);
  });
});

describe('sign-in, session and sign-out functions', () => {
  it('the right account signs in and gets the session cookie; the user name ignores case', async () => {
    const r = await login(post({ username: ' tester ', password: PW, next: '/#/lab/ld-7' }), ENV, { store: new MemoryStore(), delay: noDelay });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, user: 'Tester', next: '/#/lab/ld-7' });
    const cookies = r.headers.getSetCookie();
    expect(cookies[0]).toMatch(/^__Host-vl_session=v1\.[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200$/);
    // the readable marker says only that a session exists
    expect(cookies[1]).toBe('vl_signed_in=1; Path=/; Secure; SameSite=Lax; Max-Age=604800');
    expect(r.headers.get('cache-control')).toBe('no-store');
    const s = await session(req('/api/auth/session', { cookie: tokenOf(r) }), ENV);
    expect(await s.json()).toMatchObject({ user: 'Tester', role: 'owner' });
  });
  it('a wrong password or an unknown user is refused with the same answer', async () => {
    const store = new MemoryStore();
    const a = await login(post({ username: 'Tester', password: 'wrong' }), ENV, { store, delay: noDelay });
    const b = await login(post({ username: 'nobody', password: PW }), ENV, { store, delay: noDelay });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(await a.json()).toEqual({ error: 'invalid' });
    expect(await b.json()).toEqual({ error: 'invalid' });
    expect(a.headers.get('set-cookie')).toBeNull();
    expect((await login(post({ username: '', password: '' }), ENV, { store, delay: noDelay })).status).toBe(400);
  });
  it('limits failed attempts (5 per address and user in 15 minutes), even with the right password afterwards', async () => {
    const store = new MemoryStore();
    for (let i = 0; i < MAX_USER; i++) expect((await login(post({ username: 'Tester', password: `x${i}` }), ENV, { store, delay: noDelay })).status).toBe(401);
    const r = await login(post({ username: 'Tester', password: PW }), ENV, { store, delay: noDelay });
    expect(r.status).toBe(429);
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
    // another address is not blocked
    expect((await login(post({ username: 'Tester', password: PW }, { 'x-real-ip': '10.0.0.2' }), ENV, { store, delay: noDelay })).status).toBe(200);
  });
  it('the limit ends after the window', async () => {
    let t = 1_000_000;
    const store = new MemoryStore(() => t);
    for (let i = 0; i < MAX_USER; i++) expect(await takeAttempt(store, 'ip', 'tester')).toBeNull();
    expect(await blockedFor(store, 'ip', 'tester')).toBeGreaterThan(0);
    t += WINDOW_MS + 1;
    expect(await blockedFor(store, 'ip', 'tester')).toBeNull();
  });
  it('a shared Redis store (Upstash REST) keeps the counts when configured', async () => {
    const db = new Map<string, number>();
    const calls: string[] = [];
    const f = (async (_url: string, init: { body: string }) => {
      const out = (JSON.parse(init.body) as string[][]).map(([cmd, key]) => {
        calls.push(cmd);
        if (cmd === 'SET') return { result: db.has(key) ? null : (db.set(key, 0), 'OK') };
        if (cmd === 'INCR') return { result: db.set(key, (db.get(key) ?? 0) + 1).get(key) };
        if (cmd === 'DECR') return { result: db.set(key, (db.get(key) ?? 0) - 1).get(key) };
        if (cmd === 'GET') return { result: db.has(key) ? String(db.get(key)) : null };
        if (cmd === 'PTTL') return { result: db.has(key) ? 60_000 : -2 };
        if (cmd === 'DEL') return { result: Number(db.delete(key)) };
        return { error: 'unknown' };
      });
      return new Response(JSON.stringify(out), { status: 200 });
    }) as unknown as typeof fetch;
    const store = new RedisRestStore('https://kv.example/', 'tok', f);
    for (let i = 0; i < MAX_USER; i++) expect(await takeAttempt(store, 'ip', 'tester')).toBeNull();
    expect(await blockedFor(store, 'ip', 'tester')).toBe(60);
    expect(calls).toContain('INCR');
  });
  it('a burst of simultaneous attempts tests no more passwords than the limit', async () => {
    const store = new MemoryStore();
    const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => login(post({ username: 'Tester', password: `guess-${i}` }), ENV, { store, delay: noDelay })));
    expect(answers.filter((r) => r.status === 401)).toHaveLength(MAX_USER);
    expect(answers.filter((r) => r.status === 429)).toHaveLength(12 - MAX_USER);
  });
  it('successful sign-ins from one address (a classroom behind one router) never add up to the limit', async () => {
    const store = new MemoryStore();
    for (let i = 0; i < MAX_IP + 3; i++) expect((await login(post({ username: 'Tester', password: PW }), ENV, { store, delay: noDelay })).status).toBe(200);
  });
  it('refuses cross-site posts and keeps `next` on this site', async () => {
    const r = await login(post({ username: 'Tester', password: PW }, { origin: 'https://evil.example' }), ENV, { store: new MemoryStore(), delay: noDelay });
    expect(r.status).toBe(403);
    const s = await login(post({ username: 'Tester', password: PW }, { 'sec-fetch-site': 'cross-site' }), ENV, { store: new MemoryStore(), delay: noDelay });
    expect(s.status).toBe(403);
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)', '/login?next=/x', '/api/auth/logout', '/\t/evil.example', '/\n/evil.example', 42]) expect(safeNext(bad)).toBe('/');
    expect(safeNext('/#/library')).toBe('/#/library');
  });
  it('an ordinary form post (no JavaScript) is answered with redirects', async () => {
    const form = (b: string) => req('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN }, body: b });
    const ok = await login(form(`username=Tester&password=${encodeURIComponent(PW)}&next=%2F%23%2Flibrary`), ENV, { store: new MemoryStore(), delay: noDelay });
    expect(ok.status).toBe(303);
    expect(ok.headers.get('location')).toBe('/#/library');
    expect(ok.headers.get('set-cookie')).toContain(SESSION_COOKIE);
    const bad = await login(form('username=Tester&password=nope'), ENV, { store: new MemoryStore(), delay: noDelay });
    expect(bad.status).toBe(303);
    expect(bad.headers.get('location')).toBe('/login?e=invalid');
  });
  it('sign-out removes the cookie; the session function then answers 401', async () => {
    const r = await logout(req('/api/auth/logout', { method: 'POST', headers: { origin: ORIGIN, accept: 'application/json' } }));
    expect(r.status).toBe(200);
    expect(r.headers.getSetCookie()).toEqual(['__Host-vl_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0', 'vl_signed_in=; Path=/; Secure; SameSite=Lax; Max-Age=0']);
    expect((await session(req('/api/auth/session'), ENV)).status).toBe(401);
    expect((await logout(req('/api/auth/logout'))).status).toBe(405);
  });
  it('without configuration nobody can sign in', async () => {
    expect((await login(post({ username: 'Tester', password: PW }), {}, { store: new MemoryStore(), delay: noDelay })).status).toBe(503);
  });
});

describe('accounts from configuration', () => {
  it('reads AUTH_USERS; ignores entries without a scrypt hash; a broken value means no accounts', () => {
    expect(usersFrom(JSON.stringify([{ u: 'a', h: HASH }, { u: 'b', h: 'plain' }, { u: '', h: HASH }])).map((x) => x.u)).toEqual(['a']);
    expect(usersFrom('{not json')).toEqual([]);
    expect(findUser(ENV.AUTH_USERS, 'TESTER')?.u).toBe('Tester');
  });
  it('the token is just signed data, never the password', async () => {
    const t = await signSession(SECRET, { sub: 'Tester', iat: now(), exp: now() + 10, lt: now(), pv: await passwordVersion(HASH) });
    const payload = Buffer.from(t.split('.')[1], 'base64url').toString();
    expect(payload).not.toContain(PW);
    expect(payload).not.toContain(HASH);
  });
});
