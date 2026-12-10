// The author's own built-in work (the solved LD-6 walkthrough) is pinned on the dashboard only in browsers unlocked once
// with the author's private link, …/?kluc=<key>; everyone else sees only the projects saved in their own browser, and
// opens the walkthrough only through a link the author shares (#/lab/ld-6-resena, the “Копирај” button). Only the
// key's SHA-256 is in the code. The unlock is remembered in this browser (localStorage); …/?kluc=off locks it again.
// This hides the work from other visitors; it is not encryption (the site has no accounts or server).
export const OWNER_SHA256 = '341e8caadef5eaa6a73fe323fb96dd3043d010617ed3b4c6bdc8245ddd1ce310';
const FLAG = 'fvl.owner';

export function isOwner(): boolean {
  try {
    return localStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

export async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** apply a key: the right one unlocks this browser, `off` locks it; returns whether the browser is unlocked */
export async function applyKey(key: string, hash = OWNER_SHA256): Promise<boolean> {
  try {
    if (key === 'off') localStorage.removeItem(FLAG);
    else if (hash && (await sha256hex(key.trim())) === hash) localStorage.setItem(FLAG, '1');
  } catch {
    /* no storage or no WebCrypto: stays as it was */
  }
  return isOwner();
}

/** read `?kluc=` from the address (then drop it from the address bar and history) */
export async function unlockFromUrl(): Promise<void> {
  const u = new URL(location.href);
  const key = u.searchParams.get('kluc');
  if (key === null) return;
  u.searchParams.delete('kluc');
  history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  await applyKey(key);
}
