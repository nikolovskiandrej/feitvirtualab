// @ts-check
// Signed session tokens and the session cookie. Web Crypto only (runs in Vercel Routing Middleware, Vercel Functions
// and Node). A token is `v1.<payload>.<signature>`: base64url JSON {sub, iat, exp, lt, pv} and its HMAC-SHA-256 with
// AUTH_SECRET. Nothing secret is inside the token; it cannot be changed without the secret.
//   sub  user name            iat  issued (s)           exp  idle expiry (s)
//   lt   login time (s)       pv   password version (changes when the user's password hash changes)

export const SESSION_COOKIE = '__Host-vl_session';
/** a session ends after 12 h without use … */
export const IDLE_S = 12 * 3600;
/** … and 7 days after the login at the latest */
export const MAX_S = 7 * 24 * 3600;
/** an active session gets a fresh token (new idle expiry) at most once an hour */
export const REFRESH_S = 3600;

const enc = new TextEncoder();

/** @param {Uint8Array} bytes */
export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** @param {string} s */
export function fromB64url(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** @type {Map<string, Promise<CryptoKey>>} */
const keys = new Map();
/** @param {string} secret */
function hmacKey(secret) {
  let k = keys.get(secret);
  if (!k) {
    k = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    keys.set(secret, k);
  }
  return k;
}

/** a secret must be long and random (scripts/auth-user.mjs secret) */
export function secretOk(/** @type {string | undefined} */ secret) {
  return typeof secret === 'string' && secret.length >= 32;
}

/** short fingerprint of a password hash: sessions made with an older password stop being valid */
export async function passwordVersion(/** @type {string} */ hash) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(`pv|${hash}`));
  return b64url(new Uint8Array(d)).slice(0, 16);
}

/**
 * @typedef {{ sub: string; iat: number; exp: number; lt: number; pv: string }} Session
 */

/** @param {string} secret @param {Session} s */
export async function signSession(secret, s) {
  const body = b64url(enc.encode(JSON.stringify(s)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(`v1.${body}`));
  return `v1.${body}.${b64url(new Uint8Array(sig))}`;
}

/** a new session for a user who just signed in */
export async function newSession(/** @type {string} */ secret, /** @type {string} */ sub, /** @type {string} */ pv, nowS = Math.floor(Date.now() / 1000)) {
  return signSession(secret, { sub, iat: nowS, exp: nowS + IDLE_S, lt: nowS, pv });
}

/**
 * the session in a token, or null when it is malformed, forged or expired
 * @param {string} secret @param {string | null | undefined} token @returns {Promise<Session | null>}
 */
export async function verifySession(secret, token, nowS = Math.floor(Date.now() / 1000)) {
  if (!token || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  let ok = false;
  try {
    ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), /** @type {BufferSource} */ (fromB64url(parts[2])), enc.encode(`v1.${parts[1]}`));
  } catch {
    return null;
  }
  if (!ok) return null;
  /** @type {Session} */
  let s;
  try {
    s = JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
  } catch {
    return null;
  }
  if (!s || typeof s.sub !== 'string' || typeof s.exp !== 'number' || typeof s.lt !== 'number' || typeof s.iat !== 'number' || typeof s.pv !== 'string') return null;
  if (nowS >= s.exp || nowS >= s.lt + MAX_S || s.iat > nowS + 60) return null;
  return s;
}

/** the same session with a new idle expiry (never past the 7-day limit), or null when no refresh is due */
export async function refreshed(/** @type {string} */ secret, /** @type {Session} */ s, nowS = Math.floor(Date.now() / 1000)) {
  if (nowS - s.iat < REFRESH_S) return null;
  return signSession(secret, { ...s, iat: nowS, exp: Math.min(nowS + IDLE_S, s.lt + MAX_S) });
}

/** Set-Cookie value for a session token (HttpOnly, Secure, SameSite=Lax, whole site) */
export function sessionCookie(/** @type {string} */ token, maxAge = IDLE_S) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

/** Set-Cookie value that removes the session cookie */
export function clearedCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

/** a cookie the application can read that only says “signed in on this site” (no secret: the session cookie is
 *  HttpOnly); without it the application never asks the server about a session */
export const MARKER_COOKIE = 'vl_signed_in';
export function markerCookie(maxAge = MAX_S) {
  return `${MARKER_COOKIE}=1; Path=/; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export function clearedMarker() {
  return `${MARKER_COOKIE}=; Path=/; Secure; SameSite=Lax; Max-Age=0`;
}

/** a cookie of a request */
export function readCookie(/** @type {Request} */ request, name = SESSION_COOKIE) {
  const h = request.headers.get('cookie');
  if (!h) return null;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
