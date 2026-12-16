// LD-7 (LED matrix with two CD4017 counters): the guided lab, its solved walkthrough, the timing diagram it draws and
// the faults its checks report — all evaluated with the real simulator.
import { describe, expect, it } from 'vitest';
import { runAnalysis } from '../../src/sim/run';
import { LESSON_BY_ID, LIBRARY } from '../../src/lessons/library';
import { LD7_TIMING } from '../../src/lessons/library/ld7';
import { validateExercise, type Exercise } from '../../src/lessons/schema';
import { completeStep, demoStep, evaluateStep, isFinished, newProgress, startWork, type EvalEnv, type LessonProgress } from '../../src/lessons/session';
import { applyActions, type Work } from '../../src/lessons/actions';
import { checkAnswer, type CheckOutcome } from '../../src/lessons/checks';
import { attemptFromBench } from '../../src/lessons/attempt';

const env: EvalEnv = { sim: (r) => runAnalysis({ reqId: 0, ...r }) };
const fails = (os: CheckOutcome[]) => os.filter((o) => !o.ok).map((o) => `${o.code}: ${o.detail.en}`).join(' | ');

function runDemo(ex: Exercise, upTo = ex.steps.length): { work: Work; p: LessonProgress } {
  let work = startWork(ex);
  let p = newProgress(ex, 'demo');
  for (let i = 0; i < upTo; i++) {
    const d = demoStep(ex, p, work, env, i);
    work = d.work;
    p = d.progress;
    const r = evaluateStep(ex, p, work, env, i);
    expect(r.ok, `${ex.id} step ${i} (${ex.steps[i].id}): ${fails(r.outcomes)}`).toBe(true);
    p = completeStep(ex, p, r);
  }
  return { work, p };
}

const ex = LESSON_BY_ID['ld-7'];
const idx = (id: string) => ex.steps.findIndex((s) => s.id === id);

describe('LD-7 — LED matrix with CD4017 counters', () => {
  it('is in the library, valid, and cites the supplied sheet', () => {
    expect(LIBRARY.some((e) => e.id === 'ld-7')).toBe(true);
    expect(validateExercise(JSON.parse(JSON.stringify(ex))).errors).toEqual([]);
    expect(ex.sources[0].doc).toMatch(/LD2026_LabVezba_br7\.pdf$/);
    expect(ex.inventory.find((i) => i.type === 'ic.CD4017B')?.qty).toBe(2);
    expect(ex.inventory.find((i) => i.type === 'led')?.qty).toBe(9);
  });

  it('the theory answers are right and wrong ones are rejected', () => {
    const q = (id: string) => ex.questions!.find((x) => x.id === id)!;
    // f(CK1) = 3 Hz: rows at f/3, columns at f/9; 8×8 matrix: 16 lines; Q3 → RESET: 3 states
    expect(checkAnswer(q('q7-fck2'), '1').ok).toBe(true);
    expect(checkAnswer(q('q7-fc1'), '0.333').ok).toBe(true);
    expect(checkAnswer(q('q7-fc1'), '1').ok).toBe(false);
    expect(checkAnswer(q('q7-lines'), '16').ok).toBe(true);
    expect(checkAnswer(q('q7-lines'), '64').ok).toBe(false);
    expect(checkAnswer(q('q7-mod'), '3').ok).toBe(true);
    expect(checkAnswer(q('q7-mod'), '4').ok).toBe(false);
    expect(checkAnswer(q('q7-f300'), '300').ok).toBe(true);
    expect(checkAnswer(q('q7-f100'), '100').ok).toBe(true);
    expect(checkAnswer(q('q7-d22'), 'r2c2').ok).toBe(true);
    expect(checkAnswer(q('q7-d22'), 'c2r2').ok).toBe(false);
  });

  it('the expected timing diagram is the sheet’s: one row per clock, one column per three clocks', () => {
    const lane = (n: string) => LD7_TIMING.lanes.find((l) => l.name === n)!.expect;
    // two samples per clock period; per period: R1 R2 R3 = 1 0 0, 0 1 0, 0 0 1, …
    const perPeriod = (v: number[]) => v.filter((_, k) => k % 2 === 0);
    expect(perPeriod(lane('R1')).join('')).toBe('100100100');
    expect(perPeriod(lane('R2')).join('')).toBe('010010010');
    expect(perPeriod(lane('R3')).join('')).toBe('001001001');
    expect(perPeriod(lane('C1′')).join('')).toBe('111000000');
    expect(perPeriod(lane('C2′')).join('')).toBe('000111000');
    expect(perPeriod(lane('C3′')).join('')).toBe('000000111');
    expect(lane('CK2')).toEqual(lane('R1'));
    // in every period exactly one row and one column are active: one LED
    for (let k = 0; k < 9; k++) {
      const rows = ['R1', 'R2', 'R3'].filter((n) => perPeriod(lane(n))[k]).length;
      const cols = ['C1′', 'C2′', 'C3′'].filter((n) => perPeriod(lane(n))[k]).length;
      expect([rows, cols]).toEqual([1, 1]);
    }
  });

  it('the simulated circuit lights D11-D21-D31-D12-D22-D32-D13-D23-D33, one at a time', () => {
    const { work, p } = runDemo(ex, idx('ld7-run'));
    const d = demoStep(ex, p, work, env, idx('ld7-run'));
    const r = evaluateStep(ex, d.progress, d.work, env, idx('ld7-run'));
    expect(r.ok, fails(r.outcomes)).toBe(true);
    const seq = r.outcomes.find((o) => o.kind === 'sequence')!;
    // observed numbers: bit k = k-th LED of the order; every sample is a single power of two
    const nums = seq.detail.en.replace('Observed sequence: ', '').split(' ').map(Number);
    expect(nums.length).toBeGreaterThanOrEqual(17);
    for (const n of nums) expect(n > 0 && (n & (n - 1)) === 0).toBe(true);
    const order = nums.map((n) => Math.log2(n));
    for (let k = 1; k < order.length; k++) expect(order[k]).toBe((order[k - 1] + 1) % 9);
  }, 120_000);

  it('the timing check records the lanes the diagram draws, matching the sheet', () => {
    const { work, p } = runDemo(ex, idx('ld7-timing'));
    const d = demoStep(ex, p, work, env, idx('ld7-timing'));
    const r = evaluateStep(ex, d.progress, d.work, env, idx('ld7-timing'));
    expect(r.ok, fails(r.outcomes)).toBe(true);
    const tr = r.outcomes.find((o) => o.trace)!.trace!;
    expect(tr.perPeriod).toBe(2);
    expect(tr.lanes.map((l) => l.name)).toEqual(LD7_TIMING.lanes.map((l) => l.name));
    // the clock alternates; R1 is high one period in three; CK2 equals R1; every observed lane fits the expected
    // lane at one common offset
    const obs = Object.fromEntries(tr.lanes.map((l) => [l.name, l.v]));
    expect(obs.CK1.slice(0, 6)).toEqual([1, 0, 1, 0, 1, 0]);
    expect(obs.CK2).toEqual(obs.R1);
    const n = obs.R1.length;
    let best = -1;
    for (let off = 0; off < 18 && best < 0; off++) if (LD7_TIMING.lanes.every((l) => obs[l.name].every((v, k) => v === l.expect[(off + k) % l.expect.length]))) best = off;
    expect(best, 'observed lanes align with the expected diagram').toBeGreaterThanOrEqual(0);
    expect(n).toBeGreaterThanOrEqual(34);
  }, 120_000);

  it('the scope step measures f/3 and f/9 at 900 Hz', () => {
    const { work, p } = runDemo(ex, idx('ld7-scope'));
    const d = demoStep(ex, p, work, env, idx('ld7-scope'));
    const r = evaluateStep(ex, d.progress, d.work, env, idx('ld7-scope'));
    expect(r.ok, fails(r.outcomes)).toBe(true);
    const ms = r.outcomes.flatMap((o) => o.measurements).filter((m) => m.unit === 'Hz').map((m) => m.value);
    expect(ms.some((f) => Math.abs(f - 300) < 6)).toBe(true);
    expect(ms.some((f) => Math.abs(f - 100) < 3)).toBe(true);
  }, 120_000);

  it('“Покажи ми” completes the lab', () => {
    const { p } = runDemo(ex);
    expect(isFinished(ex, p)).toBe(true);
  }, 120_000);
});

describe('LD-7 — wrong wiring is detected', () => {
  it('a reversed LED in the matrix is reported', () => {
    const { work, p } = runDemo(ex, idx('ld7-leds'));
    const d = demoStep(ex, p, work, env, idx('ld7-leds'));
    // D22 turned round: anode in the cathode strip and the other way round
    const bad = applyActions(d.work, { roles: d.progress.roles, answers: {} }, [{ op: 'move', role: 'D22', pins: { A: 'B:f14', K: 'B:e14' } }]).work;
    const r = evaluateStep(ex, d.progress, bad, env, idx('ld7-leds'));
    expect(r.ok).toBe(false);
  });

  it('two columns joined by mistake are reported', () => {
    const { work, p } = runDemo(ex, idx('ld7-leds'));
    const d = demoStep(ex, p, work, env, idx('ld7-leds'));
    const bad = applyActions(d.work, { roles: d.progress.roles, answers: {} }, [{ op: 'wire', a: 'B:i8', b: 'B:i12' }]).work;
    const r = evaluateStep(ex, d.progress, bad, env, idx('ld7-leds'));
    expect(r.ok).toBe(false);
    expect(fails(r.outcomes)).toMatch(/SHORTED|connected/i);
  });

  it('RESET without the Q3 feedback fails the counter step', () => {
    const { work, p } = runDemo(ex, idx('ld7-u1-wire'));
    const d = demoStep(ex, p, work, env, idx('ld7-u1-wire'));
    // the RESET wire goes from pin 7 (A:d16) to pin 15 (A:g11): take it out and tie RESET to ground instead
    const bad = applyActions(d.work, { roles: d.progress.roles, answers: {} }, [
      { op: 'unwire', a: 'A:d16' },
      { op: 'wire', a: 'A:h11', b: 'BUS2:1:11' },
    ]).work;
    const r = evaluateStep(ex, d.progress, bad, env, idx('ld7-u1-wire'));
    expect(r.ok).toBe(false);
    expect(fails(r.outcomes)).toMatch(/RST|Q3|reset/i);
  });

  it('a base without its 10 kΩ resistor fails the driver step', () => {
    const { work, p } = runDemo(ex, idx('ld7-drivers'));
    const d = demoStep(ex, p, work, env, idx('ld7-drivers'));
    const bad = applyActions(d.work, { roles: d.progress.roles, answers: {} }, [{ op: 'remove', role: 'RB2' }, { op: 'wire', a: 'B:e36', b: 'B:f36' }]).work;
    const r = evaluateStep(ex, d.progress, bad, env, idx('ld7-drivers'));
    expect(r.ok).toBe(false);
  });

  it('with RESET of U1 at ground the matrix no longer runs in the sheet’s order', () => {
    const { work, p } = runDemo(ex, idx('ld7-run'));
    const d = demoStep(ex, p, work, env, idx('ld7-run'));
    const bad = applyActions(d.work, { roles: d.progress.roles, answers: {} }, [
      { op: 'unwire', a: 'A:d16' },
      { op: 'wire', a: 'A:h11', b: 'BUS2:1:11' },
    ]).work;
    const r = evaluateStep(ex, d.progress, bad, env, idx('ld7-run'));
    expect(r.ok).toBe(false);
    expect(r.outcomes.some((o) => o.code === 'SEQUENCE_WRONG' || o.code.startsWith('REGRESS') || !o.ok)).toBe(true);
    // the circuit itself: U1 now counts to ten, so for seven clocks in ten no row is driven
    const a = attemptFromBench(bad.bench!);
    expect(a.parts.length).toBeGreaterThan(10);
  }, 120_000);
});

describe('solved LD-7 walkthrough (pinned on the dashboard)', () => {
  const sx = LESSON_BY_ID['ld-7-resena'];
  it('is valid, asks nothing, carries the answers and “Покажи ми” completes every step', () => {
    expect(validateExercise(JSON.parse(JSON.stringify(sx))).errors).toEqual([]);
    expect(sx.questions ?? []).toEqual([]);
    expect(sx.steps.every((s) => !s.questions?.length)).toBe(true);
    expect(JSON.stringify(sx.steps.map((s) => s.check ?? null))).not.toContain('"answer"');
    expect(sx.steps.length).toBe(ex.steps.length);
    expect(sx.steps.find((s) => s.id === 'ld7-plan')!.text.mk).toContain('Решение:');
    expect(sx.steps.find((s) => s.id === 'ld7-plan')!.text.mk).toContain('1 Hz');
    expect(sx.steps.find((s) => s.id === 'ld7-run')!.text.mk).toContain('D11-D21-D31-D12');
    const { p } = runDemo(sx);
    expect(isFinished(sx, p)).toBe(true);
    expect(LIBRARY.some((e) => e.id === sx.id)).toBe(false);
  }, 120_000);
});
