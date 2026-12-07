// Run lifecycle in the store (src/ui/store.ts) with a scripted worker: only the current run may change what is
// shown. A run replaced by a newer one, stopped with “Запри” or belonging to a closed project never shows its
// late outcome; a stopped worker is terminated; the newer run's result is the one displayed.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AnalysisRequest, AnalysisResult } from '../../src/sim/run';
import { docFrom } from './helpers';

/** in-memory Web Storage (the store's crash journal uses localStorage; vitest runs in node) */
class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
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

/** a worker that answers only when the test says so */
class ScriptedWorker {
  static all: ScriptedWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  posted: AnalysisRequest[] = [];
  terminated = false;
  constructor(public url: URL | string) {
    ScriptedWorker.all.push(this);
  }
  postMessage(req: AnalysisRequest) {
    this.posted.push(req);
  }
  terminate() {
    this.terminated = true;
  }
  /** deliver the answer to the last request (even after terminate(): a message that was already in flight) */
  answer(ok = true, req = this.posted[this.posted.length - 1]): void {
    const res = { kind: 'op', reqId: req.reqId, requested: req.kind, docId: req.doc.id, revision: req.doc.revision, ok, error: ok ? undefined : 'VSOURCE_LOOP', issues: [], pinNet: {}, elapsedMs: 1, v: { A: req.doc.revision }, i: {}, power: {}, parts: {}, meters: {}, floating: [] } as unknown as AnalysisResult;
    this.onmessage?.({ data: res } as MessageEvent);
  }
}
const simWorkers = () => ScriptedWorker.all.filter((w) => String(w.url).includes('sim.worker'));
const lastSim = () => simWorkers()[simWorkers().length - 1];
const flush = () => new Promise((r) => setTimeout(r, 0));

type Store = typeof import('../../src/ui/store');
let S: Store['useStore'];
let nowMs = 1000;

beforeAll(async () => {
  (globalThis as { localStorage?: Storage }).localStorage = new MemStorage();
  (globalThis as { Worker?: unknown }).Worker = ScriptedWorker;
  vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
  S = (await import('../../src/ui/store')).useStore;
});

afterEach(() => {
  S.getState().cancelRun();
});

/** a 2D project with one part (a run is requested; the scripted worker decides the outcome) */
function open(title = 'Тест'): void {
  const doc = docFrom([{ type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'A', '2': '0' } }]);
  S.setState({
    screen: 'work',
    view: '2d',
    project: { format: 'feit-vlab.project', version: 1, id: `prj_${title}`, title, createdAt: '', updatedAt: '', doc: { ...doc, analysis: { ...doc.analysis, kind: 'op' } }, bench: null, view: '2d' },
    run: { status: 'idle', result: null, previous: null, target: '2d', kind: 'op', revision: -1 },
  });
}
/** a newer document revision (as after an edit) */
function edit(): void {
  const p = S.getState().project!;
  S.setState({ project: { ...p, doc: { ...p.doc, revision: p.doc.revision + 1 } } });
}

describe('run lifecycle', () => {
  it('a run replaced within 400 ms waits; its late result is not shown, the newer one is', async () => {
    open();
    nowMs = 1000;
    S.getState().runNow(); // A, document revision r
    const w = lastSim();
    const a = w.posted[0];
    edit();
    nowMs = 1100; // too soon to stop A: B waits for it
    S.getState().runNow(); // B, revision r + 1
    expect(w.posted.length).toBe(1);
    w.answer(true, a); // A finishes late
    await flush();
    const st = S.getState().run;
    expect(st.status).toBe('running'); // A's result is not presented, B is now running
    expect(st.result).toBeNull();
    expect(w.posted.length).toBe(2);
    const b = w.posted[1];
    expect(b.doc.revision).toBe(a.doc.revision + 1);
    w.answer(true, b);
    await flush();
    expect(S.getState().run.status).toBe('done');
    expect(S.getState().run.revision).toBe(b.doc.revision);
    expect((S.getState().run.result as { reqId: number }).reqId).toBe(b.reqId);
  });

  it('a long run replaced after 400 ms is stopped; its cancellation does not flash over the newer run', async () => {
    open();
    nowMs = 5000;
    S.getState().runNow(); // A
    const wa = lastSim();
    edit();
    nowMs = 6000;
    S.getState().runNow(); // B: A is stopped (its worker terminated)
    expect(wa.terminated).toBe(true);
    await flush();
    expect(S.getState().run.status).toBe('running');
    wa.answer(true, wa.posted[0]); // a message A had already sent
    await flush();
    expect(S.getState().run.status).toBe('running');
    const wb = lastSim();
    expect(wb).not.toBe(wa);
    wb.answer(true);
    await flush();
    expect(S.getState().run.status).toBe('done');
    expect(S.getState().run.revision).toBe(S.getState().project!.doc.revision);
  });

  it('Stop ends the run at once: the worker is terminated, a late message is dropped, a rerun works', async () => {
    open();
    nowMs = 9000;
    S.getState().runNow();
    const w = lastSim();
    S.getState().cancelRun();
    expect(w.terminated).toBe(true);
    expect(S.getState().run.status).toBe('cancelled');
    w.answer(true);
    await flush();
    expect(S.getState().run.status).toBe('cancelled');
    expect(S.getState().run.result).toBeNull();
    nowMs = 9500;
    S.getState().runNow();
    const w2 = lastSim();
    expect(w2).not.toBe(w);
    w2.answer(true);
    await flush();
    expect(S.getState().run.status).toBe('done');
  });

  it('a run of a project that was closed never reaches the next project', async () => {
    open('Прв');
    nowMs = 12000;
    S.getState().runNow();
    const w = lastSim();
    S.getState().closeProject();
    expect(w.terminated).toBe(true);
    open('Втор');
    w.answer(true);
    await flush();
    expect(S.getState().run.status).toBe('idle');
    expect(S.getState().run.result).toBeNull();
  });

  it('a failed run is reported without its internal code', async () => {
    open();
    nowMs = 15000;
    S.getState().runNow();
    lastSim().answer(false);
    await flush();
    expect(S.getState().run.status).toBe('error');
    expect(S.getState().run.error).toBe('VSOURCE_LOOP'); // kept for the diagnosis
    expect(S.getState().announce).toBe('Симулацијата не успеа: причината е во „Дијагноза“');
  });
});
