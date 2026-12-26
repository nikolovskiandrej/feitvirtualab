// @ts-check
// Failed sign-in attempts are limited per client address and user name (5 in 15 minutes) and per client address
// (20 in 15 minutes). Counters live in a shared Redis (Upstash REST: KV_REST_API_URL / KV_REST_API_TOKEN or
// UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) when one is configured, so every function instance sees the same
// counts; otherwise in the memory of the function instance (Vercel reuses instances, so this still slows a guesser
// down, together with the fixed delay after every failure and the cost of scrypt).

export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_USER = 5;
export const MAX_IP = 20;

/** @typedef {{ count(key: string): Promise<{ n: number; ttlMs: number }>; hit(key: string, windowMs: number): Promise<{ n: number; ttlMs: number }>; undo(key: string): Promise<void>; reset(key: string): Promise<void> }} Store */

/** @implements {Store} */
export class MemoryStore {
  constructor(now = () => Date.now()) {
    /** @type {Map<string, { n: number; until: number }>} */
    this.m = new Map();
    this.now = now;
  }
  /** @param {string} key */
  async count(key) {
    const e = this.m.get(key);
    const t = this.now();
    if (!e || e.until <= t) return { n: 0, ttlMs: 0 };
    return { n: e.n, ttlMs: e.until - t };
  }
  /** @param {string} key @param {number} windowMs */
  async hit(key, windowMs) {
    const t = this.now();
    let e = this.m.get(key);
    if (!e || e.until <= t) e = { n: 0, until: t + windowMs };
    e.n++;
    this.m.set(key, e);
    if (this.m.size > 10000) for (const [k, v] of this.m) if (v.until <= t) this.m.delete(k);
    return { n: e.n, ttlMs: e.until - t };
  }
  /** @param {string} key */
  async undo(key) {
    const e = this.m.get(key);
    if (e && e.n > 0) e.n--;
  }
  /** @param {string} key */
  async reset(key) {
    this.m.delete(key);
  }
}

/** @implements {Store} */
export class RedisRestStore {
  /** @param {string} url @param {string} token @param {typeof fetch} [f] */
  constructor(url, token, f = fetch) {
    this.url = url.replace(/\/+$/, '');
    this.token = token;
    this.f = f;
  }
  /** @param {Array<Array<string | number>>} cmds @returns {Promise<Array<{ result?: unknown; error?: string }>>} */
  async pipe(cmds) {
    const r = await this.f(`${this.url}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
    if (!r.ok) throw new Error(`rate-limit store: HTTP ${r.status}`);
    return /** @type {any} */ (await r.json());
  }
  /** @param {string} key */
  async count(key) {
    const [g, t] = await this.pipe([['GET', key], ['PTTL', key]]);
    const n = Number(g.result ?? 0) || 0;
    return { n, ttlMs: Math.max(0, Number(t.result ?? 0) || 0) };
  }
  /** @param {string} key @param {number} windowMs */
  async hit(key, windowMs) {
    const [, i, t] = await this.pipe([['SET', key, '0', 'PX', windowMs, 'NX'], ['INCR', key], ['PTTL', key]]);
    return { n: Number(i.result) || 0, ttlMs: Math.max(0, Number(t.result ?? 0) || 0) };
  }
  /** @param {string} key */
  async undo(key) {
    // only a counter that still exists is lowered (DECR on a missing key would create one without an end)
    const { n } = await this.count(key);
    if (n > 0) await this.pipe([['DECR', key]]);
  }
  /** @param {string} key */
  async reset(key) {
    await this.pipe([['DEL', key]]);
  }
}

const memory = new MemoryStore();

/** the store for this deployment */
export function storeFor(/** @type {Record<string, string | undefined>} */ env) {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new RedisRestStore(url, token) : memory;
}

const keysOf = (/** @type {string} */ ip, /** @type {string} */ user) => ({ user: `vl:fail:u:${ip}|${user}`, ip: `vl:fail:ip:${ip}` });

/** null when an attempt may be made, else the seconds to wait */
export async function blockedFor(/** @type {Store} */ store, /** @type {string} */ ip, /** @type {string} */ user) {
  const k = keysOf(ip, user);
  const [u, a] = await Promise.all([store.count(k.user), store.count(k.ip)]);
  if (u.n >= MAX_USER) return Math.ceil(u.ttlMs / 1000) || 1;
  if (a.n >= MAX_IP) return Math.ceil(a.ttlMs / 1000) || 1;
  return null;
}

/**
 * Count an attempt BEFORE the password is checked: requests sent at the same moment each take their own place in the
 * limit, so a burst cannot test more passwords than the limit allows. Null when the attempt may go on, else the
 * seconds to wait. A successful sign-in gives its place back (`recordSuccess`).
 */
export async function takeAttempt(/** @type {Store} */ store, /** @type {string} */ ip, /** @type {string} */ user) {
  const wait = await blockedFor(store, ip, user);
  if (wait) return wait;
  const k = keysOf(ip, user);
  const [u, a] = await Promise.all([store.hit(k.user, WINDOW_MS), store.hit(k.ip, WINDOW_MS)]);
  if (u.n <= MAX_USER && a.n <= MAX_IP) return null;
  await Promise.all([store.undo(k.user), store.undo(k.ip)]);
  return Math.ceil((u.n > MAX_USER ? u.ttlMs : a.ttlMs) / 1000) || 1;
}

/** the attempt was a successful sign-in: it does not count, and earlier mistakes of this user are forgotten */
export async function recordSuccess(/** @type {Store} */ store, /** @type {string} */ ip, /** @type {string} */ user) {
  const k = keysOf(ip, user);
  await Promise.all([store.reset(k.user), store.undo(k.ip)]);
}
