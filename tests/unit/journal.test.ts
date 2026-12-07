// Crash-journal rules (src/storage/journal.ts): the newest valid pending state is restored to its own project and
// persisted; stale, malformed and foreign entries never overwrite stored data; an older save cannot clear a newer
// entry; a failed persist keeps the entry for a retry; repeated start-up applies nothing twice; the single-key
// journal of earlier builds is still read.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { newProject, Project } from '../../src/storage/project';
import { loadProject, saveProject } from '../../src/storage/db';
import { clearJournal, journalKey, JOURNAL_FORMAT, LEGACY_JOURNAL_KEY, readJournal, recoverJournal, writeJournal } from '../../src/storage/journal';
import { docFrom } from './helpers';

/** in-memory Web Storage (vitest runs in node, which has no localStorage) */
class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}
const ls = new MemStorage();
(globalThis as { localStorage?: Storage }).localStorage = ls;

beforeEach(() => ls.clear());

/** a stored-able project with the given parts and save revision */
function proj(title: string, refs: string[], rev?: number, updatedAt?: string): Project {
  const p = newProject(title);
  p.doc = docFrom(refs.map((ref, i) => ({ type: 'resistor', ref, params: { R: '1k' }, pins: { '1': `n${i}`, '2': `n${i + 1}` } })));
  if (rev !== undefined) p.rev = rev;
  if (updatedAt) p.updatedAt = updatedAt;
  return p;
}
const refs = (p: Project | null) => (p ? p.doc.parts.map((x) => x.ref) : null);
const journalKeys = () => Array.from({ length: ls.length }, (_, i) => ls.key(i)!).filter((k) => k.startsWith('feit-vlab:journal'));

describe('crash journal', () => {
  it('restores a pending edit that is newer than the stored copy, persists it, then a second start does nothing', async () => {
    const stored = proj('Делител', ['R1'], 4);
    await saveProject(stored);
    const pending: Project = { ...stored, rev: 5, doc: docFrom([{ type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'a', '2': 'b' } }, { type: 'inductor', ref: 'L1', params: { L: '33m' }, pins: { '1': 'b', '2': '0' } }]) };
    expect(writeJournal(pending)).toBe(true);
    const r1 = await recoverJournal();
    expect(r1.recovered).toEqual([{ id: stored.id, title: 'Делител', rev: 5 }]);
    const back = await loadProject(stored.id);
    expect(refs(back)).toEqual(['R1', 'L1']);
    expect(back!.rev).toBe(5);
    expect(journalKeys()).toEqual([]);
    const r2 = await recoverJournal(); // repeated start-up
    expect(r2).toEqual({ recovered: [], discarded: [], kept: [] });
    expect(refs(await loadProject(stored.id))).toEqual(['R1', 'L1']);
  });

  it('a project that never reached storage (its first save was interrupted) is restored', async () => {
    const p = proj('Ново', ['R7'], 1);
    writeJournal(p);
    const r = await recoverJournal();
    expect(r.recovered.map((x) => x.id)).toEqual([p.id]);
    expect(refs(await loadProject(p.id))).toEqual(['R7']);
  });

  it('a stale entry (stored copy at the same or a newer revision) is dropped and the stored data is kept', async () => {
    const newer = proj('Нов', ['R1', 'R2', 'R3'], 9);
    await saveProject(newer);
    writeJournal({ ...newer, rev: 8, doc: docFrom([{ type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'a', '2': '0' } }]) });
    const same = proj('Ист', ['R1'], 3);
    await saveProject(same);
    writeJournal(same);
    const r = await recoverJournal();
    expect(r.recovered).toEqual([]);
    expect(r.discarded.map((d) => d.reason)).toEqual(['stale', 'stale']);
    expect(refs(await loadProject(newer.id))).toEqual(['R1', 'R2', 'R3']);
    expect(journalKeys()).toEqual([]);
  });

  it('cross-project isolation: each entry restores only its own project; other projects are untouched', async () => {
    const a = proj('A', ['RA'], 1);
    const b = proj('B', ['RB'], 1);
    const c = proj('C', ['RC'], 7);
    for (const p of [a, b, c]) await saveProject(p);
    writeJournal({ ...a, rev: 2, title: 'A*', doc: proj('A', ['RA', 'RA2']).doc });
    writeJournal({ ...b, rev: 2, title: 'B*', doc: proj('B', ['RB', 'RB2']).doc });
    // a save of A cannot drop B's entry
    clearJournal(a.id, 99);
    expect(journalKeys()).toEqual([journalKey(b.id)]);
    writeJournal({ ...a, rev: 3, title: 'A*', doc: proj('A', ['RA', 'RA2']).doc });
    const r = await recoverJournal();
    expect(r.recovered.map((x) => x.title).sort()).toEqual(['A*', 'B*']);
    expect(refs(await loadProject(a.id))).toEqual(['RA', 'RA2']);
    expect(refs(await loadProject(b.id))).toEqual(['RB', 'RB2']);
    expect((await loadProject(c.id))!.rev).toBe(7);
    expect(refs(await loadProject(c.id))).toEqual(['RC']);
  });

  it('an older save that commits late cannot clear the entry of an edit made while it was in flight', () => {
    const p = proj('Трка', ['R1'], 5);
    writeJournal(p); // edit → rev 5, its autosave starts
    writeJournal({ ...p, rev: 6, doc: proj('Трка', ['R1', 'R2']).doc }); // edit during that save → rev 6
    clearJournal(p.id, 5); // the rev-5 save commits
    expect(refs(readJournal(p.id))).toEqual(['R1', 'R2']);
    expect(readJournal(p.id)!.rev).toBe(6);
    clearJournal(p.id, 6);
    expect(readJournal(p.id)).toBeNull();
  });

  it('malformed entries are removed, unsupported ones kept, and none of them touches storage', async () => {
    const victim = proj('Жртва', ['R1'], 2);
    await saveProject(victim);
    ls.setItem(journalKey('prj_x1'), '{not json');
    ls.setItem(journalKey('prj_x2'), JSON.stringify({ format: 'other', version: 1 }));
    ls.setItem(journalKey(victim.id), JSON.stringify({ format: JOURNAL_FORMAT, version: 1, id: victim.id, rev: 9, writtenAt: '', project: { ...victim, id: 'prj_other' } }));
    const bad = { ...victim, rev: 9, doc: { ...victim.doc, parts: [{ ...victim.doc.parts[0], type: 'evil.script' }] } };
    ls.setItem(journalKey('prj_x3'), JSON.stringify({ format: JOURNAL_FORMAT, version: 1, id: 'prj_x3', rev: 1, writtenAt: '', project: { ...bad, id: 'prj_x3' } }));
    ls.setItem(journalKey('prj_v2'), JSON.stringify({ format: JOURNAL_FORMAT, version: 2, id: 'prj_v2', rev: 1, writtenAt: '', project: {} }));
    ls.setItem(journalKey('prj_p9'), JSON.stringify({ format: JOURNAL_FORMAT, version: 1, id: 'prj_p9', rev: 1, writtenAt: '', project: { ...victim, id: 'prj_p9', version: 9 } }));
    const r = await recoverJournal();
    expect(r.recovered).toEqual([]);
    expect(r.discarded.map((d) => d.reason)).toEqual(['malformed', 'malformed', 'malformed', 'malformed']);
    expect(r.kept.map((k) => [k.key, k.reason])).toEqual([
      [journalKey('prj_p9'), 'unsupported'],
      [journalKey('prj_v2'), 'unsupported'],
    ]);
    expect(journalKeys().sort()).toEqual([journalKey('prj_p9'), journalKey('prj_v2')]);
    expect(refs(await loadProject(victim.id))).toEqual(['R1']);
    expect((await loadProject(victim.id))!.rev).toBe(2);
  });

  it('a failed persist keeps the valid entry; the next start applies it', async () => {
    const p = proj('Квота', ['R1'], 1);
    await saveProject(p);
    writeJournal({ ...p, rev: 2, doc: proj('Квота', ['R1', 'C1']).doc });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Simulated quota exhaustion', 'QuotaExceededError');
    };
    try {
      const r = await recoverJournal();
      expect(r.recovered).toEqual([]);
      expect(r.kept.map((k) => k.reason)).toEqual(['storage']);
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    expect(refs(await loadProject(p.id))).toEqual(['R1']);
    expect(journalKeys()).toEqual([journalKey(p.id)]);
    const r2 = await recoverJournal();
    expect(r2.recovered.map((x) => x.id)).toEqual([p.id]);
    expect(refs(await loadProject(p.id))).toEqual(['R1', 'C1']);
  });

  it('an entry deferred by the caller (start-up gave up waiting) is neither applied nor removed', async () => {
    const p = proj('Чекај', ['R1'], 1);
    writeJournal(p);
    const r = await recoverJournal({ canApply: () => false });
    expect(r.kept.map((k) => k.reason)).toEqual(['deferred']);
    expect(await loadProject(p.id)).toBeNull();
    expect(journalKeys()).toEqual([journalKey(p.id)]);
  });

  it('the single-key journal of earlier builds is ordered by save time and works with revision-less projects', async () => {
    const old = proj('Стар', ['R1'], undefined, '2026-12-06T10:00:00.000Z');
    await saveProject(old);
    ls.setItem(LEGACY_JOURNAL_KEY, JSON.stringify({ ...old, updatedAt: '2026-12-06T10:00:05.000Z', doc: proj('Стар', ['R1', 'L1']).doc }));
    const r = await recoverJournal();
    expect(r.recovered.map((x) => x.id)).toEqual([old.id]);
    expect(refs(await loadProject(old.id))).toEqual(['R1', 'L1']);
    expect(ls.getItem(LEGACY_JOURNAL_KEY)).toBeNull();
    // older than the stored copy: dropped
    ls.setItem(LEGACY_JOURNAL_KEY, JSON.stringify({ ...old, updatedAt: '2026-12-06T09:00:00.000Z' }));
    const r2 = await recoverJournal();
    expect(r2.discarded.map((d) => d.reason)).toEqual(['stale']);
    expect(refs(await loadProject(old.id))).toEqual(['R1', 'L1']);
  });

  it('a stored project without a revision (saved before revisions existed) loses to a newer journal entry by save time only', async () => {
    const legacy = proj('Без ревизија', ['R1'], undefined, '2026-12-06T10:00:00.000Z');
    await saveProject(legacy);
    writeJournal({ ...legacy, rev: 1, updatedAt: '2026-12-06T09:59:00.000Z', doc: proj('x', ['R9']).doc });
    expect((await recoverJournal()).discarded.map((d) => d.reason)).toEqual(['stale']);
    writeJournal({ ...legacy, rev: 1, updatedAt: '2026-12-06T10:01:00.000Z', doc: proj('x', ['R1', 'R2']).doc });
    expect((await recoverJournal()).recovered.length).toBe(1);
    expect(refs(await loadProject(legacy.id))).toEqual(['R1', 'R2']);
  });
});
