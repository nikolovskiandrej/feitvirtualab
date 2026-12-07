// Lesson worker: step evaluation, demonstrations, table records and reference solutions run off the main thread,
// through the same simulation entry point as every other analysis.
import { runAnalysis } from '../sim/run';
import { completeStep, demoStep, evaluateStep, recordRow, startWork, newProgress, EvalEnv } from '../lessons/session';
import type { Check } from '../lessons/schema';
import type { RunKind } from '../sim/run';
import type { SelfTestStep } from './lessonTypes';
import type { LessonReq, LessonRes } from './lessonTypes';

const env: EvalEnv = { sim: (r) => runAnalysis({ reqId: 0, ...r }) };

function ranKind(c: Check | undefined): RunKind | null {
  if (!c) return null;
  if (c.kind === 'ran') return c.analysis;
  if (c.kind === 'all' || c.kind === 'any') for (const x of c.checks) {
    const k = ranKind(x);
    if (k) return k;
  }
  if (c.kind === 'not') return ranKind(c.check);
  return null;
}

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
      case 'selftest': {
        let work = startWork(q.ex);
        let prog = newProgress(q.ex, 'demo');
        const steps: SelfTestStep[] = [];
        for (let i = 0; i < q.ex.steps.length; i++) {
          const st = q.ex.steps[i];
          const base = { id: st.id, hasDemo: !!st.demo?.length, hasCheck: !!st.check };
          try {
            const d = demoStep(q.ex, { ...prog, step: i }, work, env, i);
            work = d.work;
            prog = d.progress;
            const rk = ranKind(st.check);
            const lastRun = rk ? { kind: rk, docId: work.doc.id, revision: q.ex.workspace === 'bench' && work.bench ? work.bench.revision : work.doc.revision } : null;
            const r = evaluateStep(q.ex, { ...prog, step: i }, work, { ...env, lastRun }, i);
            const bad = [...r.outcomes.filter((o) => !o.ok).map((o) => o.detail), ...r.regressions.map((g) => ({ mk: `регресија во ${g.step.id}: ${g.outcome.detail.mk}`, en: `regression in ${g.step.id}: ${g.outcome.detail.en}` }))];
            steps.push({ ...base, ok: r.ok, detail: r.ok ? { mk: r.outcomes.map((o) => o.detail.mk).join('; '), en: r.outcomes.map((o) => o.detail.en).join('; ') } : { mk: bad.map((x) => x.mk).join(' | '), en: bad.map((x) => x.en).join(' | ') } });
            prog = completeStep(q.ex, { ...prog, step: i }, r);
          } catch (err) {
            const m = err instanceof Error ? err.message : String(err);
            steps.push({ ...base, ok: false, detail: { mk: `Демонстрацијата не може да се изврши: ${m}`, en: `The demonstration cannot run: ${m}` } });
            break;
          }
        }
        res = { id: q.id, ok: true, op: 'selftest', steps };
        break;
      }
    }
  } catch (err) {
    res = { id: q.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  (self as unknown as Worker).postMessage(res);
};
