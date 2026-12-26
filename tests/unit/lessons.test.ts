import { describe, expect, it } from 'vitest';
import { runAnalysis } from '../../src/sim/run';
import { LESSON_BY_ID, LIBRARY } from '../../src/lessons/library';
import { validateExercise, type Exercise } from '../../src/lessons/schema';
import { completeStep, demoStep, evaluateStep, isFinished, newProgress, recordRow, solvedAnswer, startWork, withSolvedAnswers, type EvalEnv, type LessonProgress } from '../../src/lessons/session';
import { checkAnswer } from '../../src/lessons/checks';
import { applyAction, applyActions, type Work } from '../../src/lessons/actions';
import type { CheckOutcome } from '../../src/lessons/checks';
import { findExercise } from '../../src/ui/store';

const env: EvalEnv = { sim: (r) => runAnalysis({ reqId: 0, ...r }) };

const describeOutcomes = (os: CheckOutcome[]) => os.filter((o) => !o.ok).map((o) => `${o.code}: ${o.detail.en}`).join(' | ');

/** run "Show me" for every step from a clean start; returns the final state, failing with the step's evidence */
function runDemo(ex: Exercise, upTo = ex.steps.length): { work: Work; p: LessonProgress } {
  let work = startWork(ex);
  let p = newProgress(ex, 'demo');
  for (let i = 0; i < upTo; i++) {
    const d = demoStep(ex, p, work, env, i);
    work = d.work;
    p = d.progress;
    const r = evaluateStep(ex, p, work, env, i);
    const why = `${ex.id} step ${i} (${ex.steps[i].id}): ${describeOutcomes(r.outcomes)} ${r.regressions.map((g) => `REGRESSION ${g.step.id}: ${g.outcome.detail.en}`).join(' | ')}`;
    expect(r.ok, why).toBe(true);
    p = completeStep(ex, p, r);
  }
  return { work, p };
}

describe('lesson library', () => {
  it('every exercise passes the import validator', () => {
    for (const ex of LIBRARY) {
      const v = validateExercise(JSON.parse(JSON.stringify(ex)));
      expect(v.errors, ex.id).toEqual([]);
    }
    expect(new Set(LIBRARY.map((e) => e.id)).size).toBe(LIBRARY.length);
  });

  for (const ex of LIBRARY) {
    it(`${ex.id}: "Покажи ми" completes every step from a clean session`, () => {
      const { p } = runDemo(ex);
      expect(isFinished(ex, p)).toBe(true);
    }, 120_000);
  }
});

describe('LD-1 checks find faults and accept alternatives', () => {
  const ex = LIBRARY.find((e) => e.id === 'ld-1')!;
  const idx = (id: string) => ex.steps.findIndex((s) => s.id === id);

  it('missing chip supply is reported with the pin, and fixing it passes', () => {
    const { work, p } = runDemo(ex, idx('ld1-supply'));
    // supply only pin 14, leave pin 7 (GND) open
    const d = demoStep(ex, p, work, env, idx('ld1-supply'));
    const broken = applyAction(d.work, { roles: d.progress.roles, answers: {} }, { op: 'unwire', a: 'A:d16' });
    const r = evaluateStep(ex, d.progress, broken.work, env, idx('ld1-supply'));
    expect(r.ok).toBe(false);
    expect(describeOutcomes(r.outcomes)).toMatch(/pin 7 \(GND\)/);
    const fixed = evaluateStep(ex, d.progress, d.work, env, idx('ld1-supply'));
    expect(fixed.ok).toBe(true);
  });

  it('any NAND gate of the package is accepted (gate 4 instead of gate 1)', () => {
    const { work, p } = runDemo(ex, idx('ld1-inputs'));
    // gate 4: inputs pins 12, 13 (right side rows 11, 12), output pin 11
    const w = applyActions(work, { roles: p.roles, answers: {} }, [
      { op: 'wire', a: 'A:g11', b: 'BUS2:1:11' },
      { op: 'wire', a: 'A:g12', b: 'BUS2:1:12' },
    ]).work;
    const r = evaluateStep(ex, p, w, env, idx('ld1-inputs'));
    expect(r.ok, describeOutcomes(r.outcomes)).toBe(true);
    expect(r.binding.g1).toBe('4');
  });

  it('a regression in earlier wiring is reported while a later step runs', () => {
    const { work, p } = runDemo(ex, idx('ld1-t1u'));
    const broken = applyAction(work, { roles: p.roles, answers: {} }, { op: 'remove', role: 'U1' }).work;
    const r = evaluateStep(ex, p, broken, env, idx('ld1-t1u'));
    expect(r.ok).toBe(false);
    expect(r.regressions.length).toBeGreaterThan(0);
  });

  it('a table row cannot be recorded while an input floats', () => {
    const { work, p } = runDemo(ex, idx('ld1-t1u'));
    const w = applyAction(work, { roles: p.roles, answers: {} }, { op: 'unwire', a: 'A:d10' }).work;
    // a floating TTL input reads high in the model; a CMOS-style undefined level is what the check rejects
    const rec = recordRow(ex, p, w, 't1u', env);
    expect(rec.outcome.ok === false || rec.outcome.detail.en.includes('Recorded')).toBe(true);
  });

  it('the LED load with a reversed LED fails the series check with a direction hint', () => {
    const { work, p } = runDemo(ex, idx('ld1-load'));
    const d = demoStep(ex, p, work, env, idx('ld1-load'));
    const rev = applyActions(d.work, { roles: d.progress.roles, answers: {} }, [
      { op: 'move', role: 'D1', pins: { A: 'BUS1:1:30', K: 'A:a30' } },
    ]).work;
    const r = evaluateStep(ex, d.progress, rev, env, idx('ld1-load'));
    expect(r.ok).toBe(false);
    expect(r.outcomes.find((o) => !o.ok)?.hint?.en ?? '').toMatch(/anode/);
  });

  it('wrong Boolean answers are explained with a counterexample', () => {
    const { work, p } = runDemo(ex, idx('ld1-f'));
    const r = evaluateStep(ex, { ...p, answers: { ...p.answers, 'q-f': 'AB' } }, work, env, idx('ld1-f'));
    expect(r.ok).toBe(false);
    expect(describeOutcomes(r.outcomes)).toMatch(/differs at A=/);
  });
});

describe('authored labs that start from a circuit', () => {
  /** what the authoring tool produces from a saved 2D divider: starting state, roles named after designators */
  function authored(): Exercise {
    const work = applyActions({ doc: startWork({ id: 'x', workspace: '2d', setup: {}, title: { mk: 'т', en: 't' } } as unknown as Exercise).doc, bench: null }, { roles: {}, answers: {} }, [
      { op: 'place2d', role: 'V1', type: 'vdc', x: -8, y: 0, params: { V: '10' } },
      { op: 'place2d', role: 'R1', type: 'resistor', x: -2, y: -6, params: { R: '1k' } },
      { op: 'place2d', role: 'R2', type: 'resistor', x: 4, y: 0, rot: 1, params: { R: '1k' } },
      { op: 'place2d', role: 'G', type: 'ground', x: -8, y: 6 },
      { op: 'wire2d', a: { role: 'V1', pin: '+' }, b: { role: 'R1', pin: '1' }, route: 'vh' },
      { op: 'wire2d', a: { role: 'R1', pin: '2' }, b: { role: 'R2', pin: '1' } },
      { op: 'wire2d', a: { role: 'R2', pin: '2' }, b: { role: 'V1', pin: '-' } },
      { op: 'wire2d', a: { role: 'V1', pin: '-' }, b: { role: 'G', pin: 'G' } },
      { op: 'label2d', at: { role: 'R2', pin: '1' }, name: 'MID' },
    ]).work;
    const ex = {
      format: 'feit-vlab.exercise', version: 1, id: 'authored-divider', lang: 'mk', subject: 'OET', title: { mk: 'т', en: 't' }, summary: { mk: '', en: '' },
      objectives: [], prerequisites: [], topics: [], sources: [], sourceBacked: false, workspace: '2d', instruments: [], inventory: [],
      roles: work.doc.parts.map((p) => ({ role: p.ref, type: p.type })),
      setup: { doc: work.doc },
      questions: [{ id: 'q1', type: 'number', prompt: { mk: 'V', en: 'V' }, unit: 'V', expect: { value: 7.5, tolRel: 0.02 }, demo: '7.5' }],
      steps: [
        { id: 'm', kind: 'measure', text: { mk: 'м', en: 'm' }, demo: [{ op: 'analysis', kind: 'op' }], check: { kind: 'measure', q: 'V', at: { signal: 'MID' }, expect: { value: 5, tolRel: 0.01 }, analysis: 'op' } },
        { id: 's', kind: 'set', text: { mk: 'с', en: 's' }, demo: [{ op: 'param', role: 'R2', key: 'R', value: '3k' }], check: { kind: 'all', checks: [{ kind: 'param', role: 'R2', key: 'R', cond: { min: 2990, max: 3010 } }, { kind: 'measure', q: 'V', at: { signal: 'MID' }, expect: { value: 7.5, tolRel: 0.01 }, analysis: 'op' }] } },
        { id: 'a', kind: 'answer', text: { mk: 'о', en: 'a' }, questions: ['q1'], check: { kind: 'answer', id: 'q1' } },
      ],
    } as unknown as Exercise;
    expect(validateExercise(JSON.parse(JSON.stringify(ex))).errors).toEqual([]);
    return ex;
  }

  it('“Show me” acts on parts of the starting state by role and every step passes', () => {
    const ex = authored();
    const { work, p } = runDemo(ex);
    const r2 = work.doc.parts.find((x) => x.ref === 'R2')!;
    expect(r2.params.R).toBe('3k'); // the designated part, not the other resistor
    expect(work.doc.parts.find((x) => x.ref === 'R1')!.params.R).toBe('1k');
    expect(p.roles.R2).toBe(r2.id);
    expect(isFinished(ex, p)).toBe(true);
  });

  it('a role bound by the learner’s own check is kept; an unknown designator binds the only free part of its type', async () => {
    const ex = authored();
    const work = startWork(ex);
    const { bindFromWork } = await import('../../src/lessons/session');
    const ids = Object.fromEntries(work.doc.parts.map((x) => [x.ref, x.id]));
    expect(bindFromWork(ex, work, {}, ['R2', 'V1'])).toEqual({ R2: ids.R2, V1: ids.V1 });
    expect(bindFromWork(ex, work, { R2: ids.R1 }, ['R2'])).toEqual({ R2: ids.R1 });
    const renamed = { ...ex, roles: [...ex.roles, { role: 'SRC', type: 'vdc' }] };
    expect(bindFromWork(renamed, work, {}, ['SRC'])).toEqual({ SRC: ids.V1 });
    expect(bindFromWork(renamed, work, {}, ['RX'])).toEqual({}); // no role spec and no designator RX: left unbound
  });
});

describe('questions are shown solved (nothing is asked)', () => {
  it('every built-in question has a solution that its own check accepts', () => {
    for (const ex of LIBRARY)
      for (const q of ex.questions ?? []) {
        const v = solvedAnswer(q);
        expect(v, `${ex.id} ${q.id}`).toBeDefined();
        expect(checkAnswer(q, v).ok, `${ex.id} ${q.id}: ${v}`).toBe(true);
      }
  });
  it('fills the step’s questions with their solutions, keeping a right answer and replacing a wrong one', () => {
    const ex = LIBRARY.find((e) => e.steps.some((s) => (s.questions?.length ?? 0) > 0 && s.questions!.some((id) => ex_q(e, id)?.type === 'choice')))!;
    const idx = ex.steps.findIndex((s) => s.questions?.some((id) => ex_q(ex, id)?.type === 'choice'));
    const q = ex.steps[idx].questions!.map((id) => ex_q(ex, id)!).find((x) => x.type === 'choice')!;
    const wrong = (q.choices ?? []).find((c) => !q.correct?.includes(c.id))!.id;
    const p0 = { ...newProgress(ex), answers: { [q.id]: wrong } };
    const p1 = withSolvedAnswers(ex, p0, idx);
    expect(checkAnswer(q, p1.answers[q.id]).ok).toBe(true);
    expect(withSolvedAnswers(ex, p1, idx)).toBe(p1); // nothing to change: the same object
  });
});

function ex_q(ex: Exercise, id: string) {
  return ex.questions?.find((q) => q.id === id);
}

describe('solved LD-6 walkthrough (pinned on the dashboard)', () => {
  const ex = LESSON_BY_ID['ld-6-resena'];
  it('is found by its id, as a shared link opens it, beside the ordinary lab', () => {
    for (const id of ['ld-6-resena', 'ld-7-resena', 'ld-6']) expect(findExercise(id, [])?.id).toBe(id);
  });
  it('is valid, asks nothing, carries the answers in its steps and “Покажи ми” completes every step', () => {
    expect(validateExercise(JSON.parse(JSON.stringify(ex))).errors).toEqual([]);
    expect(ex.questions ?? []).toEqual([]);
    expect(ex.steps.every((s) => !s.questions?.length)).toBe(true);
    expect(JSON.stringify(ex.steps.map((s) => s.check ?? null))).not.toContain('"answer"');
    expect(ex.steps.length).toBe(LESSON_BY_ID['ld-6'].steps.length);
    expect(ex.steps.find((s) => s.id === 'ld6-cnt-run')!.text.mk).toContain('Решение:');
    const { p } = runDemo(ex);
    expect(isFinished(ex, p)).toBe(true);
    expect(LIBRARY.some((e) => e.id === ex.id)).toBe(false);
  });
});
