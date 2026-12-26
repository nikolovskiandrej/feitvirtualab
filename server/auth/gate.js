// @ts-check
// The access gate (Vercel Routing Middleware, middleware.js): every request for the application — pages, scripts,
// workers, vendor files, exercise data, functions — needs a valid session cookie. Without one a page request is sent to
// /login (the address it wanted is kept in `next`), anything else gets 401. Only the sign-in page and its own files,
// the favicon and the sign-in functions are public. Without server configuration nothing private is served.
import { findUser } from './users.js';
import { passwordVersion, readCookie, refreshed, secretOk, sessionCookie, verifySession } from './token.js';

// compared with the address exactly as it was requested (never decoded), so no spelling of another path can match
const PUBLIC = new Set(['/login', '/login.html', '/auth/login.css', '/auth/login.js', '/favicon.svg', '/robots.txt', '/api/auth/login', '/api/auth/logout', '/api/auth/session']);

export function isPublic(/** @type {string} */ path) {
  return PUBLIC.has(path);
}

/** a page load (rather than a script, image or data request) */
function isDocument(/** @type {Request} */ request, /** @type {string} */ path) {
  const dest = request.headers.get('sec-fetch-dest');
  if (dest) return dest === 'document' || dest === 'iframe';
  if (path === '/' || path.endsWith('.html')) return true;
  return !/\.[a-z0-9]+$/i.test(path) && (request.headers.get('accept') ?? '').includes('text/html');
}

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

/**
 * the signed-in session of a request (also checks that the user still exists with the same password)
 * @param {Request} request @param {Record<string, string | undefined>} env
 */
export async function sessionOf(request, env, nowS = Math.floor(Date.now() / 1000)) {
  if (!secretOk(env.AUTH_SECRET)) return null;
  const s = await verifySession(/** @type {string} */ (env.AUTH_SECRET), readCookie(request), nowS);
  if (!s) return null;
  const u = findUser(env.AUTH_USERS, s.sub);
  if (!u || (await passwordVersion(u.h)) !== s.pv) return null;
  return { session: s, user: u };
}

/**
 * @param {Request} request
 * @param {Record<string, string | undefined>} env
 * @param {(init?: { headers?: Record<string, string> }) => Response} next  continue to the file or function
 */
export async function gate(request, env, next, nowS = Math.floor(Date.now() / 1000)) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (isPublic(path)) return next();
  if (!secretOk(env.AUTH_SECRET)) {
    return new Response('Virtual Lab: најавувањето не е поставено на серверот (AUTH_SECRET, AUTH_USERS). / Sign-in is not configured on the server.', { status: 503, headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  const who = await sessionOf(request, env, nowS);
  if (who) {
    const fresh = await refreshed(/** @type {string} */ (env.AUTH_SECRET), who.session, nowS);
    return fresh ? next({ headers: { 'Set-Cookie': sessionCookie(fresh) } }) : next();
  }
  if (path.startsWith('/api/')) return Response.json({ error: 'unauthenticated' }, { status: 401, headers: NO_STORE });
  if (isDocument(request, path)) {
    const want = url.pathname + url.search;
    const to = want === '/' ? '/login' : `/login?next=${encodeURIComponent(want)}`;
    return new Response(null, { status: 302, headers: { ...NO_STORE, Location: to } });
  }
  return new Response('Authentication required', { status: 401, headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8' } });
}
