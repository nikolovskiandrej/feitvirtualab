// Lesson worker: step evaluation, demonstrations, table records and reference solutions run off the main thread,
// through the same simulation entry point as every other analysis.
import { runAnalysis } from '../sim/run';
import { demoStep, evaluateStep, recordRow, startWork, newProgress, EvalEnv } from '../lessons/session';
import { selfTest } from '../lessons/selftest';
import { calibrate } from '../handout/calibrate';
import type { LessonReq, LessonRes } from './lessonTypes';

const env: EvalEnv = { sim: (r) => runAnalysis({ reqId: 0, ...r }) };

self.onmessage = (e: MessageEvent<LessonReq>) => {
  const q = e.data;
  let res: LessonRes;
  try {
    switch (q.op) {
      case 'evaluate':
        res = { id: q.id, ok: true, op: 'evaluate', result: evaluateStep(q.ex, q.progress, q.work, { ...env, lastRun: q.lastRun ?? null }, q.idx) };
        break;
      case 'demo': {
        const r = demoStep(q.ex, q.progress, q.work, env, q.idx);
        res = { id: q.id, ok: true, op: 'demo', work: r.work, progress: r.progress };
        break;
      }
      case 'record': {
        const r = recordRow(q.ex, q.progress, q.work, q.table, env);
        res = { id: q.id, ok: true, op: 'record', progress: r.progress, outcome: r.outcome };
        break;
      }
      case 'reference': {
        let work = startWork(q.ex);
        let prog = newProgress(q.ex, 'demo');
        const works = [];
        for (let i = 0; i < q.ex.steps.length; i++) {
          const r = demoStep(q.ex, { ...prog, step: i }, work, env, i);
          work = r.work;
          prog = r.progress;
          works.push(work);
        }
        res = { id: q.id, ok: true, op: 'reference', works };
        break;
      }
      case 'selftest':
        res = { id: q.id, ok: true, op: 'selftest', steps: selfTest(q.ex, env) };
        break;
      case 'calibrate': {
        const c = calibrate(q.blueprint, env);
        res = { id: q.id, ok: true, op: 'calibrate', exercise: c.exercise, problems: c.problems, steps: c.problems.length ? [] : selfTest(c.exercise, env) };
        break;
      }
    }
  } catch (err) {
    res = { id: q.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  (self as unknown as Worker).postMessage(res);
};
