// Authoring self-test: “Покажи ми” of every step from a clean session, then that step's check — the same loop
// for the lesson worker (authoring tool, PDF import review) and the unit tests.
import type { Check, Exercise } from './schema';
import type { RunKind } from '../sim/run';
import { completeStep, demoStep, EvalEnv, evaluateStep, newProgress, startWork } from './session';

export interface SelfTestStep {
  id: string;
  ok: boolean;
  hasDemo: boolean;
  hasCheck: boolean;
  detail: { mk: string; en: string };
}

function ranKind(c: Check | undefined): RunKind | null {
  if (!c) return null;
  if (c.kind === 'ran') return c.analysis;
  if (c.kind === 'all' || c.kind === 'any')
    for (const x of c.checks) {
      const k = ranKind(x);
      if (k) return k;
    }
  if (c.kind === 'not') return ranKind(c.check);
  return null;
}

export function selfTest(ex: Exercise, env: EvalEnv): SelfTestStep[] {
  let work = startWork(ex);
  let prog = newProgress(ex, 'demo');
  const steps: SelfTestStep[] = [];
  for (let i = 0; i < ex.steps.length; i++) {
    const st = ex.steps[i];
    const base = { id: st.id, hasDemo: !!st.demo?.length, hasCheck: !!st.check };
    try {
      const d = demoStep(ex, { ...prog, step: i }, work, env, i);
      work = d.work;
      prog = d.progress;
      const rk = ranKind(st.check);
      const lastRun = rk ? { kind: rk, docId: work.doc.id, revision: ex.workspace === 'bench' && work.bench ? work.bench.revision : work.doc.revision } : null;
      const r = evaluateStep(ex, { ...prog, step: i }, work, { ...env, lastRun }, i);
      const bad = [...r.outcomes.filter((o) => !o.ok).map((o) => o.detail), ...r.regressions.map((g) => ({ mk: `регресија во ${g.step.id}: ${g.outcome.detail.mk}`, en: `regression in ${g.step.id}: ${g.outcome.detail.en}` }))];
      steps.push({ ...base, ok: r.ok, detail: r.ok ? { mk: r.outcomes.map((o) => o.detail.mk).join('; '), en: r.outcomes.map((o) => o.detail.en).join('; ') } : { mk: bad.map((x) => x.mk).join(' | '), en: bad.map((x) => x.en).join(' | ') } });
      prog = completeStep(ex, { ...prog, step: i }, r);
    } catch (err) {
      const m = err instanceof Error ? err.message : String(err);
      steps.push({ ...base, ok: false, detail: { mk: `Демонстрацијата не може да се изврши: ${m}`, en: `The demonstration cannot run: ${m}` } });
      break;
    }
  }
  return steps;
}
