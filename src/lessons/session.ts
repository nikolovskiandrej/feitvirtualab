// Guided-lesson session: start, evaluate the current step (with re-checks of earlier wiring in the same
// section), demonstrate a step, record measurement-table rows, and advance. Pure functions over plain data,
// so the UI, the worker and the tests drive lessons identically.
import { emptyDoc } from '../circuit/doc';
import { emptyBench } from '../bench/benchdoc';
import type { RunKind } from '../sim/run';
import type { Tr } from '../catalog/types';
import { applyAction, ActionState, Work } from './actions';
import { Attempt, attemptFrom2d, attemptFromBench } from './attempt';
import { checkAnswer, CheckContext, CheckOutcome, evalCheck, evaluate, logicOf, readOutput, resolveEndpoint, SimFn, structuralPart, TableRecord } from './checks';
import type { Action, Check, Endpoint, Exercise, Question, Read, Step } from './schema';

const T = (mk: string, en: string): Tr => ({ mk, en });

export type LessonMode = 'demo' | 'practice' | 'review' | 'free';

export interface LessonProgress {
  exerciseId: string;
  mode: LessonMode;
  step: number;
  /** completed step ids with the time they passed */
  done: Record<string, string>;
  answers: Record<string, string>;
  attempts: Record<string, number>;
  /** measured values taken in measure steps (step id → value) */
  records: Record<string, { value: number; unit: string; at: string }>;
  tables: Record<string, TableRecord>;
  /** preferred role bindings (from demos / last successful check) */
  roles: Record<string, string>;
  /** hints revealed per step */
  hints: Record<string, number>;
}

export interface StepResult {
  step: Step;
  ok: boolean;
  outcomes: CheckOutcome[];
  /** earlier steps of the same section whose wiring no longer holds */
  regressions: Array<{ step: Step; index: number; outcome: CheckOutcome }>;
  binding: Record<string, string>;
}

export function newProgress(ex: Exercise, mode: LessonMode = 'practice'): LessonProgress {
  return { exerciseId: ex.id, mode, step: 0, done: {}, answers: {}, attempts: {}, records: {}, tables: {}, roles: {}, hints: {} };
}

/** the learner's starting state for an exercise (a copy of the setup; the template itself is never modified) */
export function startWork(ex: Exercise): Work {
  const doc = ex.setup.doc ? (JSON.parse(JSON.stringify(ex.setup.doc)) as Work['doc']) : emptyDoc(ex.title.mk);
  doc.template = ex.id;
  const bench = ex.workspace === 'bench' ? (ex.setup.bench ? (JSON.parse(JSON.stringify(ex.setup.bench)) as Work['bench']) : emptyBench(ex.board)) : null;
  return { doc, bench };
}

export function attemptOf(ex: Exercise, work: Work): Attempt {
  return ex.workspace === 'bench' && work.bench ? attemptFromBench(work.bench) : attemptFrom2d(work.doc);
}

const PERSIST_KINDS = new Set(['place', 'connect', 'power']);
export const persists = (s: Step): boolean => s.persist ?? PERSIST_KINDS.has(s.kind);

/** earlier steps of the same section whose wiring must still hold while step `idx` runs; only the structural
 *  part of their checks is kept (measurements belong to the step that asked for them) */
export function persistentBefore(ex: Exercise, idx: number): Array<{ step: Step; index: number; check: Check }> {
  const cur = ex.steps[idx];
  const out: Array<{ step: Step; index: number; check: Check }> = [];
  for (let k = 0; k < idx; k++) {
    const s = ex.steps[k];
    if (!s.check || !persists(s) || (s.section ?? '') !== (cur.section ?? '')) continue;
    const check = structuralPart(s.check);
    if (check) out.push({ step: s, index: k, check });
  }
  return out;
}

export interface EvalEnv {
  sim: SimFn;
  lastRun?: { kind: RunKind; docId: string; revision: number } | null;
}

function ctxFor(ex: Exercise, p: LessonProgress, work: Work, env: EvalEnv): CheckContext {
  return { ex, attempt: attemptOf(ex, work), sim: env.sim, answers: p.answers, tables: p.tables, lastRun: env.lastRun ?? null, preferred: p.roles, cache: new Map() };
}

/** evaluate the current step (or step `idx`) against the learner's work */
export function evaluateStep(ex: Exercise, p: LessonProgress, work: Work, env: EvalEnv, idx = p.step): StepResult {
  const step = ex.steps[idx];
  const ctx = ctxFor(ex, p, work, env);
  const prev = persistentBefore(ex, idx);
  const checks: Check[] = [...prev.map((x) => x.check), ...(step.check ? [step.check] : [])];
  const ev = evaluate(checks, ctx);
  const b = new Map<string, string | number | null>(Object.entries(ev.binding).map(([k, v]) => [k, /^\d+$/.test(v) ? Number(v) : v]));
  // roles that the search left unbound stay "missing"
  const regressions: StepResult['regressions'] = [];
  for (const x of prev) {
    const o = evalCheck(x.check, withNulls(b, x.check, ctx), ctx);
    if (o && !o.ok) regressions.push({ step: x.step, index: x.index, outcome: o });
  }
  let outcomes: CheckOutcome[] = [];
  let ok = true;
  if (step.check) {
    // evaluate the step's own check (leaf by leaf) under the joint binding
    const own = evaluate([step.check], { ...ctx, preferred: { ...p.roles, ...ev.binding } });
    outcomes = own.outcomes;
    ok = own.ok;
  }
  return { step, ok: ok && regressions.length === 0, outcomes, regressions, binding: ev.binding };
}

function withNulls(b: Map<string, string | number | null>, c: Check, ctx: CheckContext): Map<string, string | number | null> {
  const m = new Map(b);
  const need = new Set<string>();
  const walk = (x: Check) => {
    if (x.kind === 'all' || x.kind === 'any') x.checks.forEach(walk);
    else if (x.kind === 'not') walk(x.check);
    else {
      const anyX = x as any;
      for (const k of ['a', 'b', 'at', 'ref']) if (anyX[k]?.role) need.add(anyX[k].role), anyX[k].slot && need.add(anyX[k].slot);
      if (anyX.role) need.add(anyX.role);
    }
  };
  walk(c);
  for (const r of need) if (!m.has(r)) m.set(r, null);
  void ctx;
  return m;
}

/** record the current row of a measurement table: the inputs are read from the circuit itself */
export function recordRow(ex: Exercise, p: LessonProgress, work: Work, tableId: string, env: EvalEnv): { progress: LessonProgress; outcome: CheckOutcome } {
  const t = ex.tables?.find((x) => x.id === tableId);
  const fail = (mk: string, en: string): { progress: LessonProgress; outcome: CheckOutcome } => ({ progress: p, outcome: { ok: false, kind: 'record', code: 'RECORD_FAILED', detail: T(mk, en), measurements: [], targets: [], nets: [] } });
  if (!t) return fail('Непозната табела.', 'Unknown table.');
  const ctx = ctxFor(ex, p, work, env);
  // bind roles mentioned by the table (consistently with the section's wiring so far)
  const prev = persistentBefore(ex, Math.min(p.step, ex.steps.length - 1)).map((x) => x.check);
  const cur = ex.steps[p.step]?.check;
  void cur;
  const roleChecks: Check[] = [];
  const endpoints: Endpoint[] = [...t.inputs.map((i) => i.at)];
  for (const o of t.outputs) {
    if (o.at) endpoints.push(o.at);
    const r = o.read as Read | undefined;
    if (r && 'at' in r) endpoints.push(r.at);
    else if (r && 'led' in r) roleChecks.push({ kind: 'part', role: r.led });
    else if (r && 'seg7' in r) roleChecks.push({ kind: 'part', role: r.seg7 });
  }
  for (const e of endpoints) {
    if (!('role' in e)) continue;
    roleChecks.push({ kind: 'part', role: e.role });
    // a gate slot is bound to a gate whose pin is actually wired
    if (e.slot) roleChecks.push({ kind: 'connected', a: e, b: e });
  }
  const ev = evaluate([...prev, ...roleChecks], ctx);
  const b = new Map<string, string | number | null>(Object.entries(ev.binding).map(([k, v]) => [k, /^\d+$/.test(v) ? Number(v) : v]));
  const kind: RunKind = t.analysis ?? (ctx.attempt.kind === 'bench' ? 'op' : 'op');
  const res = env.sim({ doc: ctx.attempt.doc, kind });
  if (!res.ok) return fail(`Симулацијата не успеа: ${res.error}`, `Simulation failed: ${res.error}`);
  const inputs: Record<string, number> = {};
  for (const i of t.inputs) {
    const r = resolveEndpoint(i.at, b, ctx);
    if (!r.net) return fail(`Влезот ${i.name} не е поврзан (${r.missing?.mk ?? ''}).`, `Input ${i.name} is not connected (${r.missing?.en ?? ''}).`);
    const o = readOutput({ at: i.at }, res, b, ctx);
    if (o.v === null) return fail(`Влезот ${i.name} е на недефинирано ниво${o.volts !== undefined ? ` (${o.volts.toFixed(2)} V)` : ''}: поврзете го на +5 V или на маса.`, `Input ${i.name} is at an undefined level${o.volts !== undefined ? ` (${o.volts.toFixed(2)} V)` : ''}: connect it to +5 V or ground.`);
    inputs[i.name] = o.v;
  }
  const rowIdx = t.rows.findIndex((r) => Object.entries(r.in).every(([k, v]) => inputs[k] === v));
  if (rowIdx < 0) return fail(`Комбинацијата ${JSON.stringify(inputs)} не е во табелата.`, `Combination ${JSON.stringify(inputs)} is not in the table.`);
  const values: Record<string, number> = {};
  for (const o of t.outputs) {
    if (o.q === 'V' && o.at) {
      const r = resolveEndpoint(o.at, b, ctx);
      const x = readOutput({ at: o.at }, res, b, ctx);
      if (!r.net || x.volts === undefined) return fail(`Излезот ${o.name} не може да се измери.`, `Output ${o.name} cannot be measured.`);
      values[o.name] = x.volts;
    } else {
      const x = readOutput(o.read ?? { at: o.at! }, res, b, ctx);
      values[o.name] = x.v === null ? NaN : x.v;
    }
  }
  const tables = { ...p.tables, [t.id]: { rows: { ...(p.tables[t.id]?.rows ?? {}), [rowIdx]: { values, inputs, at: new Date().toISOString() } } } };
  const txt = Object.entries(values)
    .map(([k, v]) => `${k} = ${Number.isNaN(v) ? 'X' : t.outputs.find((o) => o.name === k)?.q === 'V' ? `${v.toFixed(2)} V` : v}`)
    .join(', ');
  return {
    progress: { ...p, tables, roles: { ...p.roles, ...ev.binding } },
    outcome: { ok: true, kind: 'record', code: 'ROW_RECORDED', detail: T(`Запишан ред ${rowIdx + 1}: ${txt}`, `Recorded row ${rowIdx + 1}: ${txt}`), measurements: Object.entries(values).map(([label, value]) => ({ label, value, unit: 'V' })), targets: [], nets: [] },
  };
}

/** roles a demo acts on (not the ones its own `place` actions create) */
function rolesUsed(actions: Action[]): string[] {
  const out = new Set<string>();
  const ep = (x: unknown) => {
    if (x && typeof x === 'object' && 'role' in x && typeof (x as { role: unknown }).role === 'string') out.add((x as { role: string }).role);
  };
  for (const a of actions) {
    if (a.op === 'place' || a.op === 'place2d') continue;
    if ('role' in a && typeof a.role === 'string') out.add(a.role);
    const o = a as Record<string, unknown>;
    ep(o.a);
    ep(o.b);
    ep(o.at);
  }
  return [...out];
}

/**
 * Bind the roles a demo needs that nothing has bound yet to parts already in the work — the starting state of an
 * authored lab, or the learner's own parts: the part whose designator is the role name (roles suggested from a
 * starting circuit are named after its designators), otherwise the only free part of the role's type.
 */
export function bindFromWork(ex: Exercise, work: Work, roles: Record<string, string>, needed: string[]): Record<string, string> {
  const out = { ...roles };
  const parts: Array<{ id: string; ref: string; type: string }> = [...(work.bench?.parts ?? []), ...work.doc.parts];
  const taken = new Set(Object.values(out));
  for (const role of needed) {
    if (out[role] && parts.some((p) => p.id === out[role])) continue;
    const spec = ex.roles.find((r) => r.role === role);
    const types = spec?.type === undefined ? null : Array.isArray(spec.type) ? spec.type : [spec.type];
    const free = parts.filter((p) => (!types || types.includes(p.type)) && !taken.has(p.id));
    const pick = free.find((p) => p.ref === role) ?? (free.length === 1 ? free[0] : undefined);
    if (!pick) continue;
    out[role] = pick.id;
    taken.add(pick.id);
  }
  return out;
}

/** apply the demo of step `idx` (Покажи ми): returns the new work and progress */
export function demoStep(ex: Exercise, p: LessonProgress, work: Work, env: EvalEnv, idx = p.step): { work: Work; progress: LessonProgress } {
  const step = ex.steps[idx];
  let st: ActionState = { roles: bindFromWork(ex, work, p.roles, rolesUsed(step.demo ?? [])), answers: { ...p.answers } };
  let w = work;
  let prog = p;
  for (const a of step.demo ?? []) {
    if (a.op === 'record') {
      const r = recordRow(ex, { ...prog, roles: st.roles, answers: st.answers }, w, a.table, env);
      prog = r.progress;
      st = { roles: { ...st.roles, ...prog.roles }, answers: st.answers };
      continue;
    }
    const r = applyAction(w, st, a);
    w = r.work;
    st = r.st;
  }
  // questions answered by the demo
  for (const qid of step.questions ?? []) {
    const q = ex.questions?.find((x) => x.id === qid);
    const v = q ? solvedAnswer(q) : undefined;
    if (v !== undefined && st.answers[qid] === undefined) st.answers[qid] = v;
  }
  return { work: w, progress: { ...prog, roles: st.roles, answers: st.answers } };
}

/** the answer the guide shows for a question (nothing is asked: the solution is part of the step's explanation) */
export function solvedAnswer(q: Question): string | undefined {
  if (q.demo !== undefined) return q.demo;
  switch (q.type) {
    case 'choice':
      return q.correct?.length ? [...q.correct].sort().join(',') : undefined;
    case 'expr':
      return q.expr?.equals;
    case 'number': {
      const e = q.expect;
      const v = e?.value ?? (e?.min !== undefined && e?.max !== undefined ? (e.min + e.max) / 2 : (e?.min ?? e?.max));
      return v === undefined ? undefined : String(v);
    }
    default:
      return q.explain?.mk ?? '✓';
  }
}

/** the step's questions answered with their solutions (an answer already given is kept when it is right) */
export function withSolvedAnswers(ex: Exercise, p: LessonProgress, idx: number): LessonProgress {
  const answers = { ...p.answers };
  let changed = false;
  for (const qid of ex.steps[idx]?.questions ?? []) {
    const q = ex.questions?.find((x) => x.id === qid);
    const v = q ? solvedAnswer(q) : undefined;
    if (q && v !== undefined && !checkAnswer(q, answers[qid]).ok) {
      answers[qid] = v;
      changed = true;
    }
  }
  return changed ? { ...p, answers } : p;
}

/** mark the current step done (when it passes) and move on */
export function completeStep(ex: Exercise, p: LessonProgress, r: StepResult): LessonProgress {
  const attempts = { ...p.attempts, [r.step.id]: (p.attempts[r.step.id] ?? 0) + 1 };
  if (!r.ok) return { ...p, attempts };
  const done = { ...p.done, [r.step.id]: new Date().toISOString() };
  const records = { ...p.records };
  const m = r.outcomes.flatMap((o) => o.measurements)[0];
  if (m) records[r.step.id] = { value: m.value, unit: m.unit, at: new Date().toISOString() };
  return { ...p, attempts, done, records, roles: { ...p.roles, ...r.binding }, step: Math.min(p.step + 1, ex.steps.length) };
}

export function isFinished(ex: Exercise, p: LessonProgress): boolean {
  return ex.steps.every((s) => !s.check || p.done[s.id]);
}

export { logicOf };
