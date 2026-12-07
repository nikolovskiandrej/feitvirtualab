// Step checks in the store (src/ui/store.ts) with a scripted lesson worker that answers only when the test says so.
// A result counts for the step that was checked, also when the learner opened another step meanwhile, and an accepted
// step always moves the frontier past it. The background re-check that an edit schedules never marks the panel busy
// (so no button is disabled under the learner's pointer), is cancelled by “Провери” and by a step change, and its
// result is dropped once it is stale.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { newProgress, startWork } from '../../src/lessons/session';
import type { LessonProgress } from '../../src/lessons/session';
import { newProject } from '../../src/storage/project';
import type { LessonReq, LessonRes } from '../../src/worker/lessonTypes';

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

/** a worker that records what it is asked and answers only when the test says so */
class ScriptedWorker {
  static all: ScriptedWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  posted: unknown[] = [];
  constructor(public url: URL | string) {
    ScriptedWorker.all.push(this);
  }
  postMessage(m: unknown) {
    this.posted.push(m);
  }
  terminate() {}
}

type EvalReq = Extract<LessonReq, { op: 'evaluate' }>;
const lessonWorkers = () => ScriptedWorker.all.filter((w) => String(w.url).includes('lesson.worker'));
const evaluations = (): EvalReq[] => lessonWorkers().flatMap((w) => w.posted as LessonReq[]).filter((m): m is EvalReq => m.op === 'evaluate');
const lastEval = (): EvalReq => evaluations()[evaluations().length - 1];
/** the lesson worker's answer to an evaluation: the step passes or fails */
function answer(req: EvalReq, ok: boolean): void {
  const res: LessonRes = { id: req.id, ok: true, op: 'evaluate', result: { step: req.ex.steps[req.idx], ok, outcomes: [], regressions: [], binding: {} } };
  for (const w of lessonWorkers()) w.onmessage?.({ data: res } as MessageEvent);
}
/** let pending promise callbacks run (also under fake timers) */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

type Store = typeof import('../../src/ui/store');
let S: Store['useStore'];

const EX = LESSON_BY_ID['oet-divider'];
const WIRING = ['place', 'connect', 'power', 'set'];
/** a wiring step with a check that has an earlier step to look back at */
const K = EX.steps.findIndex((s, i) => i > 0 && !!s.check && WIRING.includes(s.kind));
const idOf = (i: number) => EX.steps[i].id;

/** the lesson in “Пробај сам”, the learner on step `at`, the frontier at `frontier`, the given steps done */
function open(at: number, frontier = at, done: string[] = EX.steps.slice(0, at).map((s) => s.id)): void {
  const w = startWork(EX);
  const p = newProject(EX.title.mk, '2d');
  const progress: LessonProgress = { ...newProgress(EX, 'practice'), done: Object.fromEntries(done.map((id) => [id, '2026-12-07T12:00:00.000Z'])), step: frontier };
  S.setState({
    screen: 'work',
    view: '2d',
    autoRun: false,
    project: { ...p, doc: w.doc, bench: w.bench, lesson: progress },
    lesson: { ex: EX, progress, view: at, last: null, busy: null, demoUndo: null, note: null, error: null, reference: null, showRef: false },
  });
}
const lesson = () => S.getState().lesson!;

beforeAll(async () => {
  (globalThis as { localStorage?: Storage }).localStorage = new MemStorage();
  (globalThis as { Worker?: unknown }).Worker = ScriptedWorker;
  S = (await import('../../src/ui/store')).useStore;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('step checks', () => {
  it('the test lesson has a wiring step with a check after the first step', () => {
    expect(EX.workspace).not.toBe('bench');
    expect(K).toBeGreaterThan(0);
  });

  it('a result counts for the step that was checked, also when the learner opened an earlier step meanwhile', async () => {
    open(K);
    const check = S.getState().checkStep(); // “Провери” on the frontier step K
    const req = lastEval();
    expect(req.idx).toBe(K);
    expect(lesson().busy).toBe('evaluate');
    S.getState().gotoStep(K - 1); // the learner looks back while the check runs
    answer(req, true);
    await check;
    expect(lesson().progress.done[idOf(K)]).toBeTruthy();
    expect(lesson().progress.step).toBe(K + 1); // the frontier moves past K…
    expect(lesson().view).toBe(K - 1); // …the learner stays where they went…
    expect(lesson().last).toBeNull(); // …and K's result is not shown on step K − 1
    S.getState().gotoStep(K + 1);
    expect(lesson().view).toBe(K + 1); // the next step can be opened
  });

  it('an accepted check of a done step at the frontier moves the frontier on (a stuck lesson recovers)', async () => {
    open(K, K, EX.steps.slice(0, K + 1).map((s) => s.id));
    const check = S.getState().checkStep();
    answer(lastEval(), true);
    await check;
    expect(lesson().progress.step).toBe(K + 1);
    expect(lesson().last?.ok).toBe(true);
  });

  it('a failed check keeps the frontier and shows its result', async () => {
    open(K);
    const check = S.getState().checkStep();
    answer(lastEval(), false);
    await check;
    expect(lesson().progress.step).toBe(K);
    expect(lesson().progress.done[idOf(K)]).toBeFalsy();
    expect(lesson().last?.ok).toBe(false);
    expect(lesson().busy).toBeNull();
  });

  it('the background re-check does not mark the panel busy, and its accepted result completes the step', async () => {
    open(K);
    const n = evaluations().length;
    const bg = S.getState().checkStep(true);
    expect(evaluations().length).toBe(n + 1);
    expect(lesson().busy).toBeNull(); // “Провери”, “Покажи ми” and “Следен чекор” stay usable
    answer(lastEval(), true);
    await bg;
    expect(lesson().progress.done[idOf(K)]).toBeTruthy();
    expect(lesson().progress.step).toBe(K + 1);
  });

  it('the background re-check skips a done step, a step behind the frontier and a busy panel', async () => {
    const n = evaluations().length;
    open(K, K + 1, EX.steps.slice(0, K + 1).map((s) => s.id)); // K is done
    await S.getState().checkStep(true);
    open(K - 1, K); // looking back at an earlier step
    await S.getState().checkStep(true);
    open(K);
    S.setState({ lesson: { ...lesson(), busy: 'record' } });
    await S.getState().checkStep(true);
    expect(evaluations().length).toBe(n);
  });

  it('a background result is dropped once “Провери” started, the learner moved on or edited', async () => {
    // “Провери” while the background check runs: only the explicit result counts
    open(K);
    const bg = S.getState().checkStep(true);
    const bgReq = lastEval();
    const check = S.getState().checkStep();
    const req = lastEval();
    expect(req).not.toBe(bgReq);
    answer(bgReq, false);
    await bg;
    expect(lesson().last).toBeNull();
    expect(lesson().busy).toBe('evaluate');
    answer(req, true);
    await check;
    expect(lesson().last?.ok).toBe(true);
    expect(lesson().busy).toBeNull();

    // an edit after the background check started: its result is not applied (the edit schedules a new one)
    open(K);
    const bg2 = S.getState().checkStep(true);
    const req2 = lastEval();
    const p = S.getState().project!;
    S.setState({ project: { ...p, doc: { ...p.doc, revision: p.doc.revision + 1 } } });
    answer(req2, true);
    await bg2;
    expect(lesson().progress.done[idOf(K)]).toBeFalsy();

    // the learner looked back meanwhile
    open(K);
    const bg3 = S.getState().checkStep(true);
    const req3 = lastEval();
    S.getState().gotoStep(K - 1);
    answer(req3, true);
    await bg3;
    expect(lesson().progress.done[idOf(K)]).toBeFalsy();
    expect(lesson().view).toBe(K - 1);
  });

  it('an edit schedules a re-check 650 ms later; “Провери” and a step change cancel it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const bump = () => S.getState().editDoc((d) => ({ ...d, revision: d.revision + 1 }));

    // nothing cancels it: it runs
    open(K);
    let n = evaluations().length;
    bump();
    vi.advanceTimersByTime(600);
    expect(evaluations().length).toBe(n);
    vi.advanceTimersByTime(100);
    expect(evaluations().length).toBe(n + 1);
    expect(lesson().busy).toBeNull();
    answer(lastEval(), false);
    await settle();

    // “Провери” after the edit: the explicit check is the only one
    open(K);
    n = evaluations().length;
    bump();
    const check = S.getState().checkStep();
    answer(lastEval(), true);
    await check;
    expect(lesson().progress.step).toBe(K + 1);
    vi.advanceTimersByTime(2000);
    expect(evaluations().length).toBe(n + 1);

    // the learner moves to another step before it is due
    open(K);
    n = evaluations().length;
    bump();
    S.getState().gotoStep(K - 1);
    vi.advanceTimersByTime(2000);
    expect(evaluations().length).toBe(n);
  });
});
