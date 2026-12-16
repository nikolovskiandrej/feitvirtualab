// @ts-check
// Accounts come only from server-side configuration: AUTH_USERS is a JSON list of {"u": user name, "h": password hash
// (scripts/auth-user.mjs), "role"?: "owner" | "user"}. Nothing about an account is in the code, the bundle or the
// repository. More accounts (and later plans or subscriptions) are more entries in the list.

/** @typedef {{ u: string; h: string; role?: string }} User */

/** @type {{ raw: string | undefined; users: User[] } | null} */
let memo = null;

/** the configured users; an unreadable configuration means no users (nobody can sign in) */
export function usersFrom(/** @type {string | undefined} */ raw) {
  if (memo && memo.raw === raw) return memo.users;
  /** @type {User[]} */
  let users = [];
  try {
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) users = list.filter((x) => x && typeof x.u === 'string' && x.u.length > 0 && x.u.length <= 64 && typeof x.h === 'string' && x.h.startsWith('scrypt$'));
  } catch {
    users = [];
  }
  memo = { raw, users };
  return users;
}

/** user names are compared without regard to case and surrounding spaces */
export const normUser = (/** @type {string} */ u) => u.trim().toLowerCase();

export function findUser(/** @type {string | undefined} */ raw, /** @type {string} */ name) {
  const n = normUser(name);
  return usersFrom(raw).find((x) => normUser(x.u) === n) ?? null;
}
