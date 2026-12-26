// Real-time replay of a slow bench circuit (src/ui/bench/playback.tsx): with the function generator at 3 Hz the live
// bench run covers 18 clock periods, and the LED brightness read at a moment of that window (playT) shows one matrix
// LED at a time, moving on with every clock — as on the real bench — instead of the window average.
import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { runAnalysis } from '../../src/sim/run';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { completeStep, demoStep, evaluateStep, newProgress, startWork, type EvalEnv } from '../../src/lessons/session';
import { requestFor } from '../../src/ui/store';
import type { Project } from '../../src/storage/project';
import { replaySpan } from '../../src/ui/bench/playback';
import { ledLevel } from '../../src/ui/results';

const env: EvalEnv = { sim: (r) => runAnalysis({ reqId: 0, ...r }) };

describe('replay of a slow bench circuit', () => {
  it('LD-7 at 3 Hz: an 18-period window, one LED lit at each moment, all nine in turn', () => {
    const ex = LESSON_BY_ID['ld-7'];
    const at = ex.steps.findIndex((s) => s.id === 'ld7-run');
    let work = startWork(ex);
    let p = newProgress(ex, 'demo');
    for (let i = 0; i <= at; i++) {
      const d = demoStep(ex, p, work, env, i);
      work = d.work;
      p = d.progress;
      if (i < at) p = completeStep(ex, p, evaluateStep(ex, p, work, env, i));
    }
    expect(work.bench!.instruments.fgen.freq).toBe(3);
    const req = requestFor({ bench: work.bench, doc: work.doc } as unknown as Project, '3d');
    expect(req.window).toBeCloseTo(6, 6);
    const res = runAnalysis({ reqId: 1, kind: req.kind, doc: req.doc, window: req.window });
    expect(res.ok).toBe(true);
    const span = replaySpan(res)!;
    expect(span).not.toBeNull();
    expect(span[1] - span[0]).toBeGreaterThan(5.9);

    const leds = work.bench!.parts.filter((x) => x.type === 'led').map((x) => x.id);
    expect(leds.length).toBe(9);
    const lit: string[] = [];
    for (let k = 1; k < 18; k++) {
      const t = span[0] + (k + 0.5) / 3;
      const on = leds.filter((id) => (ledLevel(res, id, t) ?? 0) > 0);
      expect(on.length, `t = ${t.toFixed(2)} s`).toBe(1);
      lit.push(on[0]);
    }
    // nine consecutive clocks light nine different LEDs; the pattern repeats after nine clocks
    expect(new Set(lit.slice(0, 9)).size).toBe(9);
    for (let k = 9; k < lit.length; k++) expect(lit[k]).toBe(lit[k - 9]);
    // averaged over the window each LED carries current only 1/9 of the time, ≈ 0.5 mA: the window average (what the
    // views showed before the replay) leaves the matrix dark or dim, which is why the views replay the run
    for (const id of leds) expect(ledLevel(res, id) ?? 0).toBeLessThan(0.35);
  }, 120_000);

  it('LD-7 at 900 Hz: the multiplexed matrix is seen fully lit, dimmer than one LED lit all the time', () => {
    const ex = LESSON_BY_ID['ld-7'];
    let work = startWork(ex);
    let p = newProgress(ex, 'demo');
    ex.steps.forEach((_, i) => {
      const d = demoStep(ex, p, work, env, i);
      work = d.work;
      p = d.progress;
    });
    expect(work.bench!.instruments.fgen.freq).toBe(900);
    const run = () => {
      const req = requestFor({ bench: work.bench, doc: work.doc } as unknown as Project, '3d');
      return runAnalysis({ reqId: 1, kind: req.kind, doc: req.doc, window: req.window, maxPeriods: req.maxPeriods });
    };
    const res = run();
    expect(replaySpan(res)).toBeNull();
    const leds = work.bench!.parts.filter((x) => x.type === 'led').map((x) => x.id);
    for (const id of leds) {
      expect(ledLevel(res, id)!, id).toBeGreaterThan(0.2);
      expect(ledLevel(res, id)!, id).toBeLessThan(0.35);
    }
    // the clock stopped: one LED stays lit at full brightness, the others are dark
    work = { ...work, bench: { ...work.bench!, instruments: { ...work.bench!.instruments, fgen: { ...work.bench!.instruments.fgen, on: false } } } };
    const still = run();
    const on = leds.map((id) => ledLevel(still, id)!).filter((x) => x > 0);
    expect(on.length).toBe(1);
    expect(on[0]).toBeGreaterThan(0.5);
  }, 120_000);

  it('a fast or a 2D result is not replayed', () => {
    expect(replaySpan(null)).toBeNull();
    const ex = LESSON_BY_ID['ld-7'];
    const work = startWork(ex);
    const req = requestFor({ bench: work.bench, doc: work.doc } as unknown as Project, '3d');
    // FGEN off: the window is the scope's 10 divisions
    expect(req.window).toBeLessThan(0.4);
  });
});
