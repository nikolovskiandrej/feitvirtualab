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
import { LESSON_BY_ID } from '../../src/lessons/library';
import { GUIDED_NOTES } from '../../src/handout/spec';
import { readdirSync } from 'node:fs';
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

  it('LD-2 … LD-7 become the guided labs: every “Show me” step passes its check and links to the handout page', async () => {
    const files = readdirSync(LD_DIR) as string[];
    for (const n of [2, 3, 4, 5, 6, 7]) {
      const file = files.find((f) => f.endsWith(`_br${n}.pdf`))!;
      const r = await make(`${LD_DIR}/${file}`);
      expect(r.spec.template, file).toBe('ld-guided');
      expect(r.ex.id).toMatch(new RegExp(`^pdf-ld-${n}-`));
      expect(r.ex.board).toBe('ni-elvis-2plus');
      expect(r.st.filter((s) => !s.ok).map((s) => `${file} ${s.id}: ${s.detail.mk}`)).toEqual([]);
      expect(r.st.length).toBe(LESSON_BY_ID[`ld-${n}`].steps.length);
      expect(r.ex.sources[0]).toMatchObject({ kind: 'lab-sheet', doc: file, attachment: file });
      expect(r.ex.steps.every((s) => s.refs?.[0]?.src === r.ex.sources[0].id && s.refs[0].page >= 1)).toBe(true);
      expect(r.ex.steps.some((s) => s.demo?.length)).toBe(true);
    }
  }, 600000);

  it('LD-5 (flip-flops) and LD-6 (shift registers): tasks point at their own pages; nothing is left missing', async () => {
    const r5 = await make(`${LD_DIR}/LD2026_LabVezba_br5.pdf`);
    expect(r5.spec.fields.some((f) => f.key.endsWith('.vpp'))).toBe(false);
    const page5 = (id: string) => r5.ex.steps.find((s) => s.id === id)!.refs![0].page;
    expect([page5('ld5-chips'), page5('ld5-t2'), page5('ld5-jk')]).toEqual([1, 3, 4]);
    const r6 = await make(`${LD_DIR}/LD2026_LabVezba_br6.pdf`);
    const page6 = (id: string) => r6.ex.steps.find((s) => s.id === id)!.refs![0].page;
    expect([page6('ld6-home'), page6('ld6-ring'), page6('ld6-cnt')]).toEqual([1, 2, 3]);
    expect(r6.ex.title.mk).toBe('Поместувачки регистри (SHIFT REGISTERS)');
  }, 240000);

  it('“only the handout text” builds text steps with unique ids (LD-4 numbers home and lab tasks from 1 each)', async () => {
    const r = await make(`${LD_DIR}/LD2026_LabVezba_br4.pdf`, (s) => setField(s, 'guided.lesson', GUIDED_NOTES));
    const ids = r.ex.steps.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.ex.steps.every((s) => s.kind === 'info')).toBe(true);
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
