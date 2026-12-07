#!/usr/bin/env node
// Integrity of the supplied course materials. The materials are only ever opened for reading.
//
//   node scripts/verify-materials.mjs verify [--materials DIR] [--manifest FILE]
//   node scripts/verify-materials.mjs create --materials DIR --manifest FILE [--force]
//
// Defaults (verify only): --materials ../materijali   --manifest docs/materials-sha256-baseline.txt
//
// The manifest is `sha256sum`-compatible: one line `<sha256>  <path>` per regular file, the path relative to the
// materials directory's parent (e.g. `materijali/Лабораториски вежби-20261206/…`), UTF-8, sorted by code point, with
// GNU escaping for a name that holds a backslash or a newline. Names may contain any Unicode and spaces; they are
// compared byte for byte, and a name that differs only in Unicode normalization (NFC/NFD) is reported as renamed.
//
// verify  reports every missing, added, modified and renamed file and every symbolic link or special file.
// create  writes a new manifest; both paths must be given, the manifest may not lie inside the materials directory
//         and an existing manifest is replaced only with --force.
//
// Exit status: 0 identical (verify) or written (create) · 1 differences found · 2 usage or I/O error.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULTS = { materials: resolve(ROOT, '..', 'materijali'), manifest: join(ROOT, 'docs', 'materials-sha256-baseline.txt') };

class UsageError extends Error {}

function parseArgs(argv) {
  const [mode = 'verify', ...rest] = argv;
  if (mode === '--help' || mode === '-h') throw new UsageError('');
  if (!['verify', 'create'].includes(mode)) throw new UsageError(`unknown mode “${mode}” (verify | create)`);
  const o = { mode, materials: null, manifest: null, force: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--force') o.force = true;
    else if (a === '--materials' || a === '--manifest') {
      const v = rest[++i];
      if (!v) throw new UsageError(`${a} needs a path`);
      o[a.slice(2)] = resolve(v);
    } else throw new UsageError(`unknown option “${a}”`);
  }
  if (o.mode === 'create' && (!o.materials || !o.manifest)) throw new UsageError('create needs both --materials and --manifest (explicit, so that a baseline is never replaced by accident)');
  if (o.mode === 'verify' && o.force) throw new UsageError('--force applies to create only');
  o.materials ??= DEFAULTS.materials;
  o.manifest ??= DEFAULTS.manifest;
  return o;
}

/** regular files under `dir`, as manifest paths; symbolic links and special files are listed apart, never followed */
function walk(dir, prefix, files, odd) {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, d.name);
    const rel = `${prefix}/${d.name}`;
    if (d.isSymbolicLink()) odd.push(`${rel} (symbolic link — not followed)`);
    else if (d.isDirectory()) walk(abs, rel, files, odd);
    else if (d.isFile()) files.set(rel, abs);
    else odd.push(`${rel} (not a regular file)`);
  }
}

function sha256(file) {
  return new Promise((ok, fail) => {
    const h = createHash('sha256');
    createReadStream(file, { flags: 'r' })
      .on('error', fail)
      .on('data', (c) => h.update(c))
      .on('end', () => ok(h.digest('hex')));
  });
}

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function formatLine(hash, path) {
  const esc = /[\\\n]/.test(path);
  return `${esc ? '\\' : ''}${hash}  ${esc ? path.replace(/\\/g, '\\\\').replace(/\n/g, '\\n') : path}`;
}

function parseManifest(text, file) {
  const entries = new Map();
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\r$/, '');
    if (!line.trim()) return;
    const esc = line.startsWith('\\');
    const m = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(esc ? line.slice(1) : line);
    if (!m) throw new UsageError(`${file}:${i + 1}: not a “<sha256>  <path>” line`);
    const path = esc ? m[2].replace(/\\(\\|n)/g, (_, c) => (c === 'n' ? '\n' : '\\')) : m[2];
    if (entries.has(path)) throw new UsageError(`${file}:${i + 1}: duplicate path ${path}`);
    entries.set(path, m[1].toLowerCase());
  });
  return entries;
}

function inside(parent, child) {
  const r = relative(parent, child);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}

async function hashAll(materials) {
  if (!existsSync(materials) || !statSync(materials).isDirectory()) throw new UsageError(`materials directory not found: ${materials}`);
  const files = new Map();
  const odd = [];
  walk(materials, basename(materials), files, odd);
  const hashes = new Map();
  for (const [rel, abs] of [...files].sort(([a], [b]) => byCodePoint(a, b))) hashes.set(rel, await sha256(abs));
  return { hashes, odd };
}

async function create(o) {
  if (inside(o.materials, o.manifest)) throw new UsageError(`the manifest may not be written inside the materials directory: ${o.manifest}`);
  if (existsSync(o.manifest) && !o.force) throw new UsageError(`${o.manifest} exists; add --force to replace it`);
  const { hashes, odd } = await hashAll(o.materials);
  if (odd.length) {
    console.error(`not recorded:\n  ${odd.join('\n  ')}`);
    return 1;
  }
  mkdirSync(dirname(o.manifest), { recursive: true });
  writeFileSync(o.manifest, [...hashes].map(([p, h]) => formatLine(h, p)).join('\n') + '\n', { encoding: 'utf8', flag: 'w' });
  console.log(`materials: ${o.materials}\nmanifest:  ${o.manifest} (written)\nfiles:     ${hashes.size}`);
  return 0;
}

async function verify(o) {
  if (!existsSync(o.manifest)) throw new UsageError(`manifest not found: ${o.manifest}`);
  const expected = parseManifest(readFileSync(o.manifest, 'utf8'), o.manifest);
  const { hashes, odd } = await hashAll(o.materials);
  const missing = [...expected.keys()].filter((p) => !hashes.has(p));
  const added = [...hashes.keys()].filter((p) => !expected.has(p));
  const renamed = [];
  for (const m of [...missing]) {
    const a = added.find((x) => x.normalize('NFC') === m.normalize('NFC'));
    if (!a) continue;
    renamed.push(`${m} → ${a} (same name after Unicode normalization; content ${hashes.get(a) === expected.get(m) ? 'unchanged' : 'CHANGED'})`);
    missing.splice(missing.indexOf(m), 1);
    added.splice(added.indexOf(a), 1);
  }
  const modified = [...expected.keys()].filter((p) => hashes.has(p) && hashes.get(p) !== expected.get(p));
  const ok = [...expected.keys()].filter((p) => hashes.get(p) === expected.get(p));
  const out = [`materials: ${o.materials}`, `manifest:  ${o.manifest}`, `files:     ${hashes.size} on disk, ${expected.size} in the manifest, ${ok.length} identical`];
  const list = (title, items) => items.length && out.push(`${title} (${items.length}):`, ...items.map((x) => `  ${x}`));
  list('MODIFIED', modified.map((p) => `${p}\n    expected ${expected.get(p)}\n    found    ${hashes.get(p)}`));
  list('MISSING', missing);
  list('ADDED', added);
  list('RENAMED', renamed);
  list('UNEXPECTED ENTRIES', odd);
  const same = !modified.length && !missing.length && !added.length && !renamed.length && !odd.length;
  out.push(`result:    ${same ? 'IDENTICAL' : 'DIFFERENT'}`);
  (same ? console.log : console.error)(out.join('\n'));
  return same ? 0 : 1;
}

try {
  const o = parseArgs(process.argv.slice(2));
  process.exitCode = o.mode === 'create' ? await create(o) : await verify(o);
} catch (e) {
  if (e instanceof UsageError) {
    if (e.message) console.error(`error: ${e.message}`);
    console.error('usage: node scripts/verify-materials.mjs verify [--materials DIR] [--manifest FILE]\n       node scripts/verify-materials.mjs create --materials DIR --manifest FILE [--force]');
  } else console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 2;
}
