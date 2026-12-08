// PDF → analysis → reviewed fields → exercise → simulated expectations → self-test, on the real handouts.
import { describe, expect, it } from 'vitest';
import { runAnalysis } from '../../src/sim/run';
import type { EvalEnv } from '../../src/lessons/session';
import { analyse } from '../../src/handout/analyze';
import { proposeSpec, setField } from '../../src/handout/spec';
import { buildBlueprint } from '../../src/handout/build';
import { calibrate } from '../../src/handout/calibrate';
import { selfTest } from '../../src/lessons/selftest';
import { validateExercise } from '../../src/lessons/schema';
import { E1_DIR, LD_DIR, hasMaterials, readHandout } from './handoutPdf';

const env: EvalEnv = { sim: (r) => runAnalysis({ reqId: 0, ...r }) };

async function make(path: string, edit?: (s: ReturnType<typeof proposeSpec>) => ReturnType<typeof proposeSpec>) {
  const ex = await readHandout(path);
  let spec = proposeSpec(analyse(ex));
  if (edit) spec = edit(spec);
  const b = buildBlueprint(spec, ex.name, 'test-draft');
  expect(b.missing, JSON.stringify(b.missing)).toEqual([]);
  expect(b.errors).toEqual([]);
  const c = calibrate(b.blueprint!, env);
  expect(c.problems).toEqual([]);
  const v = validateExercise(JSON.parse(JSON.stringify(c.exercise)));
  expect(v.errors).toEqual([]);
  const st = selfTest(c.exercise, env);
  return { spec, bp: b.blueprint!, ex: c.exercise, values: c.values, st };
}

describe.runIf(hasMaterials)('handout → exercise (real PDFs)', () => {
  it('LD-1 becomes an NI ELVIS lesson whose every demonstration passes its check', async () => {
    const r = await make(`${LD_DIR}/LD2026_LabVezba_br1.pdf`, (s) => setField(s, 'chip.1', 'ic.CD4071B'));
    expect(r.ex.board).toBe('ni-elvis-2plus');
    const bad = r.st.filter((s) => !s.ok);
    expect(bad.map((s) => `${s.id}: ${s.detail.mk}`)).toEqual([]);
    expect(r.st.length).toBe(r.ex.steps.length);
  }, 240000);

  it('E1 LV6 becomes a breadboard lesson with DMM expectations from the simulator', async () => {
    const r = await make(`${E1_DIR}/LV6-E1-Staticki k-ki na tranzistor.pdf`, (s) => setField(s, 'env.board', 'breadboard-830'));
    expect(r.ex.board).toBe('breadboard-830');
    expect(r.values.VC).toBeGreaterThan(7.5);
    expect(r.values.VC).toBeLessThan(8.6);
    const bad = r.st.filter((s) => !s.ok);
    expect(bad.map((s) => `${s.id}: ${s.detail.mk}`)).toEqual([]);
  }, 240000);
});
