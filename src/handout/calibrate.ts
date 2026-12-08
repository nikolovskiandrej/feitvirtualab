// Expected values of a generated exercise from the simulator: every step's “Покажи ми” is applied from a clean
// start (as the authoring self-test does), the marked measurements are read from the demonstrated circuit, and
// numeric questions are evaluated from the handout formulas over those readings and the part values.
import type { Check, Exercise, Expect } from '../lessons/schema';
import { evaluate } from '../lessons/checks';
import type { EvalEnv } from '../lessons/session';
import { attemptOf, completeStep, demoStep, evaluateStep, newProgress, startWork } from '../lessons/session';
import { formatEng } from '../core/units';
import type { Blueprint } from './build/common';
import { evalFormula, symbols } from './formula';

/** the leaves of a check in evaluation order (all/any are opened, not() is a leaf) */
export function leaves(c: Check | undefined, out: Check[] = []): Check[] {
  if (!c) return out;
  if (c.kind === 'all' || c.kind === 'any') c.checks.forEach((x) => leaves(x, out));
  else out.push(c);
  return out;
}

export interface Calibrated {
  exercise: Exercise;
  values: Record<string, number>;
  problems: string[];
}

const near = (v: number, tolRel: number, tolAbs: number): Expect => ({ value: v, tolRel, tolAbs });

export function calibrate(bp: Blueprint, env: EvalEnv): Calibrated {
  const ex: Exercise = JSON.parse(JSON.stringify(bp.exercise));
  const values: Record<string, number> = {};
  const problems: string[] = [];
  if (bp.cal.length) {
    let work = startWork(ex);
    let prog = newProgress(ex, 'demo');
    for (let i = 0; i < ex.steps.length; i++) {
      const st = ex.steps[i];
      try {
        const d = demoStep(ex, { ...prog, step: i }, work, env, i);
        work = d.work;
        prog = d.progress;
      } catch (e) {
        problems.push(`${st.id}: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
      for (const cp of bp.cal.filter((c) => c.step === st.id)) {
        const leaf = leaves(st.check)[cp.leaf];
        if (!leaf || leaf.kind !== 'measure') {
          problems.push(`${st.id}: no measurement #${cp.leaf}`);
          continue;
        }
        const probe: Check = { ...leaf, expect: { min: -1e12, max: 1e12 } };
        const ev = evaluate([probe], { ex, attempt: attemptOf(ex, work), sim: env.sim, answers: prog.answers, tables: prog.tables, preferred: prog.roles, cache: new Map() });
        const m = ev.outcomes[0]?.measurements[0];
        if (!m || !Number.isFinite(m.value)) {
          problems.push(`${st.id}: ${ev.outcomes[0]?.detail.mk ?? 'no reading'}`);
          continue;
        }
        leaf.expect = near(m.value, cp.tolRel, cp.tolAbs);
        if (cp.name) values[cp.name] = m.value;
      }
      // keep the session state consistent with what the learner would have after this step
      const r = evaluateStep(ex, { ...prog, step: i }, work, env, i);
      prog = completeStep(ex, { ...prog, step: i }, r);
    }
  }
  const scope: Record<string, number> = { ...bp.consts, ...values };
  // computed quantities may depend on each other: evaluate in passes until nothing more resolves
  const pending = [...bp.qcalc];
  for (let pass = 0; pass < 6 && pending.length; pass++) {
    for (let k = 0; k < pending.length; k++) {
      const q = pending[k];
      const syms = symbols(q.formula);
      if (!syms.every((s) => s in scope)) continue;
      pending.splice(k--, 1);
      const qq = ex.questions?.find((x) => x.id === q.question);
      try {
        const v = evalFormula(q.formula, scope);
        if (!Number.isFinite(v)) throw new Error('not a finite number');
        if (q.name) scope[q.name] = v;
        if (!qq) continue;
        qq.expect = near(v, q.tolRel, Math.max(q.tolAbs, Math.abs(v) < 1e-9 ? 1e-9 : 0));
        qq.demo = qq.unit && qq.unit !== 'dB' ? formatEng(v, '', 4).replace(/\s+/g, '').replace('µ', 'u') : String(Math.round(v * 1000) / 1000);
      } catch (e) {
        problems.push(`${q.question}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  for (const q of pending) problems.push(`${q.question}: ${q.formula} — непознати величини ${symbols(q.formula).filter((s) => !(s in scope)).join(', ')}`);
  return { exercise: ex, values, problems };
}
