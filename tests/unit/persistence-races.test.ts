// Data integrity defects found in the 2026-12 audit: two tabs editing one project, the late answer of a lesson action
// after another project was opened, a project replaced by a direct link before its autosave, deleted projects that came
// back, a database that failed to open once, and damaged settings blocks in files.
import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { docFrom } from './helpers';
import { emptyBench, benchToCircuit } from '../../src/bench/benchdoc';
import { exportProject, importProject, migrateProject, newProject, Project, revOf } from '../../src/storage/project';
import { listProjects, loadProject, openDb, resetDbCache, SaveConflict, saveProject } from '../../src/storage/db';
import { journalKey, recoverJournal, removeProject, writeJournal } from '../../src/storage/journal';

class MemStorage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear = () => this.m.clear();
  getItem = (k: string) => this.m.get(k) ?? null;
  key = (i: number) => [...this.m.keys()][i] ?? null;
  removeItem = (k: string) => void this.m.delete(k);
  setItem = (k: string, v: string) => void this.m.set(k, String(v));
}
class SilentWorker {
  onmessage = null;
  onerror = null;
  postMessage() {}
  terminate() {}
}

type StoreModule = typeof import('../../src/ui/store');
let M: StoreModule;
const S = () => M.useStore.getState();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const circuit = (v: string) =>
  docFrom([
    { type: 'vdc', ref: 'V1', params: { V: v }, pins: { '+': 'a', '-': '0' } },
    { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'a', '2': '0' } },
  ]);
const voltage = (p: Project | null) => p?.doc.parts[0]?.params.V;
const setV = (v: string) => S().editDoc((d) => ({ ...d, revision: d.revision + 1, parts: d.parts.map((p, i) => (i === 0 ? { ...p, params: { ...p.params, V: v } } : p)) }));

beforeAll(async () => {
  vi.stubGlobal('localStorage', new MemStorage());
  vi.stubGlobal('Worker', SilentWorker);
  M = await import('../../src/ui/store');
});
beforeEach(() => {
  S().closeProject();
  localStorage.clear();
});

describe('two tabs with the same project', () => {
  it('a save never overwrites newer work of the other tab; both versions are kept', async () => {
    const p = { ...newProject('Делител'), doc: circuit('1'), rev: 1 };
    await saveProject(p);
    S().openProject((await loadProject(p.id))!);
    // the other tab saves revision 5 meanwhile
    await saveProject({ ...p, doc: circuit('5'), rev: 5, by: 'tab_other' });
    setV('9');
    await S().saveNow();
    await wait(20);
    expect(voltage(await loadProject(p.id))).toBe('5');
    const mine = S().project!;
    expect(mine.id).not.toBe(p.id);
    expect(mine.title).toMatch(/копија|copy/);
    expect(voltage(await loadProject(mine.id))).toBe('9');
    expect(S().saveNote).toBeTruthy();
    expect(S().saveState).toBe('saved');
  });
  it('the comparison and the write are one transaction', async () => {
    const p = { ...newProject('x'), rev: 7, by: 'a' };
    await saveProject(p);
    await expect(saveProject({ ...p, rev: 4, by: 'b' }, 3)).rejects.toBeInstanceOf(SaveConflict);
    await saveProject({ ...p, rev: 8, by: 'b' }, 7); // knows the stored revision: allowed
    expect((await loadProject(p.id))!.rev).toBe(8);
  });
  it('one tab saving again and again is never a conflict, also after its journal was folded back by another start', async () => {
    const p = { ...newProject('y'), doc: circuit('1') };
    S().openProject(p);
    setV('2');
    await recoverJournal(); // a second tab starts now and stores this tab's journal
    await S().saveNow();
    setV('3');
    await S().saveNow();
    expect(S().project!.id).toBe(p.id);
    expect(voltage(await loadProject(p.id))).toBe('3');
  });
});

describe('late answers and replaced projects', () => {
  it('a demonstration that ends after another project was opened does not write into it', async () => {
    const { LESSON_BY_ID } = await import('../../src/lessons/library');
    const ex = Object.values(LESSON_BY_ID).find((e) => e.steps.some((s) => s.demo?.length))!;
    let answer: (r: unknown) => void = () => undefined;
    const call = vi.spyOn(M.lessonWorker, 'call').mockImplementation(() => new Promise((r) => (answer = r as typeof answer)));
    S().startLesson(ex, 'demo');
    const demo = S().demo();
    S().closeProject();
    S().startLesson(ex, 'demo'); // the same lab again: a new attempt
    const before = S().project!;
    answer({ id: 1, ok: true, op: 'demo', work: { doc: circuit('77'), bench: null }, progress: S().lesson!.progress });
    await demo;
    expect(S().project!.id).toBe(before.id);
    expect(S().project!.doc).toBe(before.doc);
    expect(S().project!.bench).toBe(before.bench);
    call.mockRestore();
  });
  it('a project replaced by a direct link is saved with its last edit', async () => {
    const a = { ...newProject('A'), doc: circuit('1') };
    S().openProject(a);
    setV('4');
    S().openProject({ ...newProject('B'), doc: circuit('2') }); // before the 0.7 s autosave of A
    await wait(30);
    expect(voltage(await loadProject(a.id))).toBe('4');
    expect(S().project!.title).toBe('B');
  });
});

describe('storage', () => {
  it('a deleted project does not come back from its journal', async () => {
    const p = { ...newProject('Избришан'), rev: 2 };
    await saveProject({ ...p, rev: 1 });
    writeJournal(p); // left by a save that failed
    await removeProject(p.id);
    expect(localStorage.getItem(journalKey(p.id))).toBeNull();
    await recoverJournal();
    expect((await listProjects()).some((m) => m.id === p.id)).toBe(false);
  });
  it('a database that failed to open once is opened again by the next save', async () => {
    resetDbCache();
    const real = indexedDB.open.bind(indexedDB);
    const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
      throw new Error('disk error');
    });
    await expect(openDb()).rejects.toThrow('disk error');
    open.mockImplementation(real);
    const p = newProject('по грешка');
    await saveProject(p);
    expect((await loadProject(p.id))!.title).toBe('по грешка');
    open.mockRestore();
  });
});

describe('the reason of a failed save is reported', () => {
  const failWith = async (put: (this: IDBObjectStore, v: unknown) => IDBRequest<IDBValidKey>, base?: number) => {
    const p = newProject('причина');
    await saveProject(p);
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(put as never);
    try {
      return await saveProject(p, base).then(() => null, (e: unknown) => e as Error);
    } finally {
      spy.mockRestore();
    }
  };
  it('refused at once or while the transaction runs, with and without a known revision', async () => {
    for (const base of [undefined, 0]) {
      const thrown = await failWith(() => {
        throw new Error('quota exhausted');
      }, base);
      expect(thrown?.message).toBe('quota exhausted');
      const async = await failWith(function (v) {
        return this.add(v); // the id exists: this request fails later, as a full disk does
      }, base);
      expect(async?.name).toBe('ConstraintError');
    }
  });
});

describe('damaged files', () => {
  const file = (change: (raw: any) => void) => {
    const p = newProject('Клупа', '3d');
    p.bench = { ...emptyBench(), power: { workstation: true, board: true } };
    const raw = JSON.parse(JSON.stringify(p));
    change(raw);
    return raw;
  };
  it('settings of the wrong type fall back to the defaults, valid ones are kept', () => {
    const m = migrateProject(
      file((r) => {
        r.bench.instruments.scope = null;
        r.bench.instruments.fgen = { shape: 'noise', freq: 'x', vpp: 3, on: true };
        r.bench.instruments.dio = { dir: ['out'], out: 'all' };
        r.bench.modules = [{ id: 'm', module: '__proto__' }, { id: 'n', module: 'pico', io: null }, 7];
        r.bench.cables = [{ from: 'SCOPE_CH0', to: 'BNC1' }, null, { from: 'X', to: 'BNC1' }];
        r.bench.power = 'on';
        r.doc.analysis = { kind: 'bogus', tran: null, ac: { fstart: 'a', scale: 'cubic', points: 11 } };
      }),
    );
    expect(m.ok, m.ok ? '' : m.errors.join()).toBe(true);
    if (!m.ok) return;
    const { bench, doc } = m.project;
    expect(bench!.instruments.scope.tdiv).toBe(1e-3);
    expect(bench!.instruments.fgen).toMatchObject({ shape: 'sine', freq: 1000, vpp: 3, on: true });
    expect(bench!.instruments.dio.dir).toHaveLength(24);
    expect(bench!.modules.map((x) => x.module)).toEqual(['pico']);
    expect(bench!.cables).toEqual([{ from: 'SCOPE_CH0', to: 'BNC1' }]);
    expect(bench!.power).toEqual({ workstation: false, board: false });
    expect(doc.analysis).toMatchObject({ kind: 'op', tran: { tstop: 10e-3 }, ac: { fstart: 10, scale: 'log', points: 11 } });
    expect(() => benchToCircuit(bench!)).not.toThrow();
  });
  it('names every object has are neither component types nor part ids', () => {
    for (const change of [(r: any) => (r.doc.parts[0].type = 'toString'), (r: any) => (r.doc.parts[0].id = '__proto__'), (r: any) => (r.bench.parts[0].type = '__proto__'), (r: any) => (r.bench.parts[0].id = 'constructor')]) {
      const raw = file((r) => {
        r.doc = JSON.parse(JSON.stringify(circuit('5')));
        r.bench.parts = [{ id: 'bp1', type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'A:a1', '2': 'A:a5' } }];
      });
      expect(migrateProject(JSON.parse(JSON.stringify(raw))).ok).toBe(true);
      change(raw);
      expect(migrateProject(raw).ok).toBe(false);
    }
  });
  it('an exercise file with a bench without settings starts with the default ones', async () => {
    const { validateExercise } = await import('../../src/lessons/schema');
    const { startWork } = await import('../../src/lessons/session');
    const { LESSON_BY_ID } = await import('../../src/lessons/library');
    const { instruments: _i, modules: _m, cables: _c, power: _p, ...bare } = emptyBench();
    const v = validateExercise({ ...JSON.parse(JSON.stringify(LESSON_BY_ID['ld-7'])), id: 'x', setup: { bench: bare } });
    expect(v.ok, v.errors.join()).toBe(true);
    expect(() => benchToCircuit(startWork(v.exercise!).bench!)).not.toThrow();
  });
  it('an intact project comes through unchanged, scope options and module pins included', async () => {
    const p = newProject('Цел', '3d');
    p.bench = emptyBench();
    p.bench.instruments.scope = { ...p.bench.instruments.scope, src1: 'AI3', pos1: -1.5, trig: 2, tlevel: 0.4, slope: 'fall', on2: false, tdiv: 5e-4 };
    p.bench.modules = [{ id: 'm1', module: 'pico', at: 'A:e5', io: { GP0: { mode: 'pwm', duty: 25 }, GP1: { mode: 'out', value: 1 } } }];
    p.doc.analysis = { ...p.doc.analysis, kind: 'tran', tran: { tstop: 1, tstep: 1e-3, maxStep: 5e-4, uic: true }, ac: { ...p.doc.analysis.ac, input: 'a', output: 'b' } };
    const r = await importProject(await exportProject(p, 'test'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.bench).toEqual(p.bench);
    expect(r.project.doc.analysis).toEqual(p.doc.analysis);
    expect(revOf(r.project)).toBe(0);
  });
});
