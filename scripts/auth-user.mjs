#!/usr/bin/env node
// @ts-check
// Account configuration for the private site (server/auth/). Nothing it is given is written to disk or printed back:
// the password is read from the terminal without echo (or from standard input), and only its scrypt hash is printed.
//
//   node scripts/auth-user.mjs secret              a new random AUTH_SECRET (signs the session cookies)
//   node scripts/auth-user.mjs hash                the hash of a password
//   node scripts/auth-user.mjs users <name> [role] AUTH_USERS for one account: [{"u":"<name>","h":"<hash>","role":…}]
//   node scripts/auth-user.mjs add <name> [role]   the same account added to (or replacing it in) the AUTH_USERS
//                                                  JSON read from the AUTH_USERS environment variable
//
// The printed values go to the hosting's environment variables (Vercel: Project → Settings → Environment Variables,
// or `vercel env add AUTH_USERS production`), never into the repository.
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../server/auth/password.js';

/** read a password: hidden typing on a terminal, otherwise the first line of standard input */
function readPassword(prompt = 'Password: ') {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY) {
      let buf = '';
      input.setEncoding('utf8');
      input.on('data', (d) => (buf += d));
      input.on('end', () => resolve(buf.replace(/\r?\n$/, '')));
      input.on('error', reject);
      return;
    }
    process.stderr.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    let pw = '';
    /** @param {string} ch */
    const onData = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') {
          input.setRawMode(false);
          input.pause();
          input.off('data', onData);
          process.stderr.write('\n');
          resolve(pw);
          return;
        }
        if (c === '\u0003') {
          input.setRawMode(false);
          process.stderr.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') pw = pw.slice(0, -1);
        else pw += c;
      }
    };
    input.on('data', onData);
  });
}

async function newHash() {
  const pw = /** @type {string} */ (await readPassword());
  if (process.stdin.isTTY) {
    const again = await readPassword('Repeat: ');
    if (again !== pw) throw new Error('the passwords differ');
  }
  if (pw.length < 8) throw new Error('use a password of at least 8 characters');
  return hashPassword(pw);
}

const [cmd, name, role = 'owner'] = process.argv.slice(2);
try {
  if (cmd === 'secret') {
    process.stdout.write(`${randomBytes(48).toString('base64url')}\n`);
  } else if (cmd === 'hash') {
    process.stdout.write(`${await newHash()}\n`);
  } else if ((cmd === 'users' || cmd === 'add') && name && /^[\p{L}\p{N}._@-]{1,64}$/u.test(name)) {
    const h = await newHash();
    /** @type {Array<{ u: string; h: string; role?: string }>} */
    const list = cmd === 'add' && process.env.AUTH_USERS ? JSON.parse(process.env.AUTH_USERS) : [];
    const out = list.filter((x) => x.u.toLowerCase() !== name.toLowerCase());
    out.push({ u: name, h, role });
    process.stdout.write(`${JSON.stringify(out)}\n`);
  } else {
    process.stderr.write('usage: node scripts/auth-user.mjs secret | hash | users <name> [role] | add <name> [role]\n');
    process.exit(2);
  }
} catch (e) {
  process.stderr.write(`auth-user: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
}
