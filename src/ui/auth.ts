// The signed-in account. The deployed site is private: Vercel Routing Middleware (middleware.js, server/auth/) lets a
// request through only with a valid session cookie, and the sign-in page is /login. The application itself holds no
// credentials and no token (the cookie is HttpOnly); it only asks /api/auth/session who is signed in, to show the
// account and the sign-out button, and goes to the sign-in page when the session has ended. Where there is no such
// endpoint (development server, local preview, tests) nothing changes.
import { useStore } from './store';

const CHECK_MS = 5 * 60 * 1000;

type Session = { user: string; role: string };

/** set at sign-in next to the HttpOnly session cookie (server/auth/token.js); readable, holds no secret */
const signedInHere = () => /(?:^|;\s*)vl_signed_in=1(?:;|$)/.test(document.cookie);

async function fetchSession(): Promise<Session | 'gone' | null> {
  // no marker: this site has no accounts (development, tests) or the sign-in has ended
  if (!signedInHere()) return useStore.getState().auth ? 'gone' : null;
  try {
    const r = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    if (r.status === 401) return 'gone';
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('application/json')) return null;
    const b = (await r.json()) as Partial<Session>;
    return typeof b.user === 'string' ? { user: b.user, role: typeof b.role === 'string' ? b.role : 'user' } : null;
  } catch {
    return null;
  }
}

/** save the open work, then open the sign-in page (it returns to the same place afterwards) */
async function toLogin(query: string): Promise<void> {
  try {
    useStore.getState().journalNow();
    await useStore.getState().saveNow();
  } catch {
    /* the crash journal still has the work */
  }
  location.replace(`/login?${query}${location.hash}`);
}

let started = false;

/** ask who is signed in now, and again every 5 minutes and when the page becomes visible */
export function startAuth(): void {
  if (started) return;
  started = true;
  const check = async () => {
    const s = await fetchSession();
    if (s === 'gone') {
      // only a session that existed can end; a site without accounts never answers 401 here
      if (useStore.getState().auth) await toLogin('expired=1');
      return;
    }
    if (s) {
      const cur = useStore.getState().auth;
      if (!cur || cur.user !== s.user || cur.role !== s.role) useStore.setState({ auth: s });
    }
  };
  void check();
  setInterval(() => void check(), CHECK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
}

/** false when the server did not confirm the sign-out: the session is then still open and the page says so */
export async function signOut(): Promise<boolean> {
  try {
    useStore.getState().journalNow();
    await useStore.getState().saveNow();
  } catch {
    /* nothing open */
  }
  const r = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } }).catch(() => null);
  if (!r?.ok) return false;
  location.replace('/login?out=1');
  return true;
}
