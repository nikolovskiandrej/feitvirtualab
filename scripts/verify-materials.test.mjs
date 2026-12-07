// Self-test of scripts/verify-materials.mjs on disposable fixtures in the system's temporary directory (never the
// real materials): Cyrillic names with spaces and punctuation, an empty file, a nested folder. Run with
//   node --test scripts/verify-materials.test.mjs        (npm run materials:selftest)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), 'verify-materials.mjs');
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

const DOC = 'Упатства за вежбите (елаборати)/LV1-E1(+LKDA)-Lab instrumentacija.pdf';
const NFC_NAME = 'Ѓорѓи шема.txt'; // Ѓ is U+0403 (precomposed); its NFD form is Г + U+0301

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'feit-materials-'));
  const mat = join(root, 'материјали за тест');
  mkdirSync(join(mat, dirname(DOC)), { recursive: true });
  writeFileSync(join(mat, DOC), '%PDF-1.4 fixture\n');
  writeFileSync(join(mat, NFC_NAME), 'ѓ\n');
  writeFileSync(join(mat, 'празна датотека'), '');
  const manifest = join(root, 'manifest', 'materials.sha256');
  const tree = () => readdirSync(mat, { recursive: true }).map(String).sort();
  return { root, mat, manifest, tree, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('create, then verify: identical (exit 0); the manifest is sha256sum-compatible and keeps the names exactly', () => {
  const f = fixture();
  try {
    const before = f.tree();
    const c = run('create', '--materials', f.mat, '--manifest', f.manifest);
    assert.equal(c.status, 0, c.stderr);
    const lines = readFileSync(f.manifest, 'utf8').trimEnd().split('\n');
    assert.equal(lines.length, 3);
    assert.ok(lines.every((l) => /^[0-9a-f]{64} {2}материјали за тест\//.test(l)));
    assert.ok(lines.some((l) => l.endsWith(`/${DOC}`)));
    assert.ok(lines.some((l) => l.endsWith('/празна датотека') && l.startsWith('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')));
    const v = run('verify', '--materials', f.mat, '--manifest', f.manifest);
    assert.equal(v.status, 0, v.stderr);
    assert.match(v.stdout, /result: +IDENTICAL/);
    assert.match(v.stdout, /3 on disk, 3 in the manifest, 3 identical/);
    assert.deepEqual(f.tree(), before, 'nothing was written into the materials');
  } finally {
    f.done();
  }
});

test('one changed byte is reported as modified with both hashes (exit 1)', () => {
  const f = fixture();
  try {
    assert.equal(run('create', '--materials', f.mat, '--manifest', f.manifest).status, 0);
    appendFileSync(join(f.mat, DOC), 'x');
    const v = run('verify', '--materials', f.mat, '--manifest', f.manifest);
    assert.equal(v.status, 1);
    assert.match(v.stderr, /MODIFIED \(1\):\n {2}материјали за тест\/Упатства за вежбите \(елаборати\)\/LV1-E1\(\+LKDA\)-Lab instrumentacija\.pdf\n {4}expected [0-9a-f]{64}\n {4}found {4}[0-9a-f]{64}/);
    assert.match(v.stderr, /result: +DIFFERENT/);
  } finally {
    f.done();
  }
});

test('a missing and an added file are both reported (exit 1)', () => {
  const f = fixture();
  try {
    assert.equal(run('create', '--materials', f.mat, '--manifest', f.manifest).status, 0);
    unlinkSync(join(f.mat, 'празна датотека'));
    writeFileSync(join(f.mat, 'нова белешка.md'), 'нов\n');
    const v = run('verify', '--materials', f.mat, '--manifest', f.manifest);
    assert.equal(v.status, 1);
    assert.match(v.stderr, /MISSING \(1\):\n {2}материјали за тест\/празна датотека/);
    assert.match(v.stderr, /ADDED \(1\):\n {2}материјали за тест\/нова белешка\.md/);
  } finally {
    f.done();
  }
});

test('a name changed only in Unicode normalization (NFC → NFD) is reported as renamed (exit 1)', () => {
  const f = fixture();
  try {
    assert.equal(run('create', '--materials', f.mat, '--manifest', f.manifest).status, 0);
    const nfd = NFC_NAME.normalize('NFD');
    assert.notEqual(nfd, NFC_NAME);
    renameSync(join(f.mat, NFC_NAME), join(f.mat, nfd));
    const v = run('verify', '--materials', f.mat, '--manifest', f.manifest);
    assert.equal(v.status, 1);
    assert.match(v.stderr, /RENAMED \(1\):\n .*same name after Unicode normalization; content unchanged/);
    assert.doesNotMatch(v.stderr, /MISSING|ADDED/);
  } finally {
    f.done();
  }
});

test('create requires explicit paths, never overwrites without --force, never writes inside the materials (exit 2)', () => {
  const f = fixture();
  try {
    assert.equal(run('create').status, 2);
    assert.equal(run('create', '--materials', f.mat).status, 2);
    assert.equal(run('create', '--materials', f.mat, '--manifest', f.manifest).status, 0);
    const again = run('create', '--materials', f.mat, '--manifest', f.manifest);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /exists; add --force/);
    assert.equal(run('create', '--materials', f.mat, '--manifest', f.manifest, '--force').status, 0);
    const inMat = join(f.mat, 'manifest.sha256');
    const bad = run('create', '--materials', f.mat, '--manifest', inMat);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /may not be written inside the materials directory/);
    assert.equal(existsSync(inMat), false);
    assert.equal(run('verify', '--materials', f.mat, '--manifest', f.manifest, '--force').status, 2);
    assert.equal(run('check').status, 2);
  } finally {
    f.done();
  }
});

test('a malformed manifest, a missing manifest and a missing materials folder are errors (exit 2)', () => {
  const f = fixture();
  try {
    mkdirSync(dirname(f.manifest), { recursive: true });
    writeFileSync(f.manifest, 'not a checksum line\n');
    const m = run('verify', '--materials', f.mat, '--manifest', f.manifest);
    assert.equal(m.status, 2);
    assert.match(m.stderr, /not a “<sha256> {2}<path>” line/);
    assert.equal(run('verify', '--materials', f.mat, '--manifest', join(f.root, 'nope.sha256')).status, 2);
    assert.equal(run('verify', '--materials', join(f.root, 'nope'), '--manifest', f.manifest).status, 2);
  } finally {
    f.done();
  }
});

test('reads a GNU sha256sum manifest produced outside the script', () => {
  const f = fixture();
  try {
    const sum = spawnSync('sha256sum', ['--', ...readdirSync(f.mat, { recursive: true }).map(String).filter((p) => !p.endsWith('(елаборати)')).map((p) => join('материјали за тест', p))], { cwd: f.root, encoding: 'utf8' });
    if (sum.error) return; // sha256sum not installed: nothing to compare with
    mkdirSync(dirname(f.manifest), { recursive: true });
    writeFileSync(f.manifest, sum.stdout);
    const v = run('verify', '--materials', f.mat, '--manifest', f.manifest);
    assert.equal(v.status, 0, v.stderr);
  } finally {
    f.done();
  }
});
