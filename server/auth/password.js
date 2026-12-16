// @ts-check
// Password hashes: scrypt (N = 2^15, r = 8, p = 1, 32-byte key, 16-byte random salt), stored as
// scrypt$<N>$<r>$<p>$<salt base64url>$<key base64url>. Node runtime only (login function, scripts).
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const N = 32768;
const R = 8;
const P = 1;
const KEYLEN = 32;
const MAXMEM = 64 * 1024 * 1024;

/** @returns {Promise<Buffer>} */
function derive(/** @type {string} */ password, /** @type {Buffer} */ salt, /** @type {number} */ n, /** @type {number} */ r, /** @type {number} */ p, len = KEYLEN) {
  return new Promise((resolve, reject) => scrypt(password.normalize('NFKC'), salt, len, { N: n, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key))));
}

const b64u = (/** @type {Buffer} */ b) => b.toString('base64url');

export async function hashPassword(/** @type {string} */ password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${b64u(salt)}$${b64u(key)}`;
}

/** a hash of a password nobody has, for timing-equal work when the user name is unknown */
export const DUMMY_HASH = 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export async function verifyPassword(/** @type {string} */ password, /** @type {string} */ stored) {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/.exec(stored);
  if (!m) return false;
  const [n, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // refuse parameters that are too weak or would exhaust the function's memory
  if (n < 16384 || n > 262144 || (n & (n - 1)) !== 0 || r < 8 || r > 16 || p < 1 || p > 4) return false;
  const salt = Buffer.from(m[4], 'base64url');
  const want = Buffer.from(m[5], 'base64url');
  if (want.length < 16 || salt.length < 8) return false;
  const got = await derive(password, salt, n, r, p, want.length);
  return timingSafeEqual(got, want);
}
