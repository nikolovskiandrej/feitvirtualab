// PDF → exercise on synthetic handouts (tests/fixtures/handouts, made by make-handouts.mjs): a changed value,
// connection or procedure in the handout changes the generated lab; invalid files get their Macedonian error.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runAnalysis } from '../../src/sim/run';
import type { EvalEnv } from '../../src/lessons/session';
import { analyse } from '../../src/handout/analyze';
import { field, proposeSpec } from '../../src/handout/spec';
import { buildBlueprint } from '../../src/handout/build';
import { calibrate } from '../../src/handout/calibrate';
import { selfTest } from '../../src/lessons/selftest';
import { HANDOUT_ERRORS, HandoutError } from '../../src/handout/pdf';
import type { Exercise } from '../../src/lessons/schema';
import { E1_DIR, FIXTURES, LD_DIR, hasMaterials, readHandout, readBytes } from './handoutPdf';

const env: EvalEnv = { sim: (r) => runAnalysis({ reqId: 0, ...r }) };
const FIX = FIXTURES;

async function lab(path: string) {
  const ex = await readHandout(path);
  const a = analyse(ex);
  const spec = proposeSpec(a);
  const b = buildBlueprint(spec, ex.name, 'fixture');
  expect(b.missing.map((m) => m.key)).toEqual([]);
  expect(b.errors).toEqual([]);
  const c = calibrate(b.blueprint!, env);
  expect(c.problems).toEqual([]);
  const st = selfTest(c.exercise, env);
  expect(st.filter((s) => !s.ok).map((s) => `${s.id}: ${s.detail.mk}`)).toEqual([]);
  return { a, spec, ex: c.exercise, values: c.values };
}
const roleR = (ex: Exercise, role: string) => (ex.roles ?? []).find((r) => r.role === role)?.params?.R as { min: number; max: number } | undefined;
const q = (ex: Exercise, suffix: string) => (ex.questions ?? []).find((x) => x.id.endsWith(suffix));

describe('synthetic handouts', () => {
  it('LD variant: the 330 Ω load and F = (A + B)’ from 7400 only reach the lab', async () => {
    const r = await lab(`${FIX}/ld-variant.pdf`);
    expect(r.a.labNo.value).toBe('7');
    expect(r.spec.template).toBe('ld-logic');
    expect(r.ex.board).toBe('ni-elvis-2plus');
    expect(r.a.exprs.map((e) => e.value.chips)).toEqual([['7400']]);
    const load = (r.ex.roles ?? []).find((x) => x.type === 'resistor');
    expect(load?.params?.R).toMatchObject({ min: expect.closeTo(330 * 0.6, 3), max: expect.closeTo(330 * 5, 3) });
    // the function question accepts NOR and the logic-table check expects A NOR B
    const form = q(r.ex, '-form')!;
    expect(form.type).toBe('expr');
    const wire = r.ex.steps.find((s) => s.id.endsWith('-wire'))!;
    expect(JSON.stringify(wire.check)).toContain('logic-table');
    expect(JSON.stringify(wire.check)).toContain(`"expr":{"F":"(A + B)'"}`);
  }, 120000);

  it('E1 variant: other part values give other expectations; the breadboard is chosen from the document', async () => {
    const r = await lab(`${FIX}/e1-variant.pdf`);
    expect(field(r.spec, 'env.board')?.value).toBe('breadboard-830');
    expect(field(r.spec, 'env.board')?.status).toBe('ok');
    expect(field(r.spec, 'q.VBE.formula')?.status).not.toBe('review');
    expect(field(r.spec, 'part.T')?.value).toBe('BC109B');
    expect(roleR(r.ex, 'R1')).toMatchObject({ min: expect.closeTo(47000 * 0.95, 1) });
    expect(roleR(r.ex, 'RC')).toMatchObject({ min: expect.closeTo(2200 * 0.95, 1) });
    expect(r.values.VCC).toBeCloseTo(15, 2);
    expect(r.values.VE).toBeGreaterThan(0.5);
    expect(r.values.VE).toBeLessThan(0.8);
    if (hasMaterials) {
      const orig = await lab(`${E1_DIR}/LV6-E1-Staticki k-ki na tranzistor.pdf`);
      expect(orig.values.VE).toBeLessThan(0.45);
      expect(q(r.ex, '-ic')!.expect).not.toEqual(q(orig.ex, '-ic')!.expect);
    }
  }, 120000);

  it.runIf(hasMaterials)('LD-1 vs LD variant: different labs from different handouts', async () => {
    const a = await lab(`${LD_DIR}/LD2026_LabVezba_br1.pdf`);
    const b = await lab(`${FIX}/ld-variant.pdf`);
    expect(a.ex.steps.length).not.toBe(b.ex.steps.length);
    expect(a.ex.title).not.toEqual(b.ex.title);
  }, 120000);

  it('invalid files are refused with a Macedonian explanation', async () => {
    const code = async (f: string) => {
      try {
        await readBytes(new Uint8Array(readFileSync(`${FIX}/${f}`)), f);
        return 'ok';
      } catch (e) {
        return e instanceof HandoutError ? e.code : `other: ${e instanceof Error ? e.message : e}`;
      }
    };
    expect(await code('not-a-pdf.pdf')).toBe('not-pdf');
    expect(await code('empty.pdf')).toBe('empty-file');
    expect(await code('encrypted.pdf')).toBe('encrypted');
    expect(['damaged', 'unreadable', 'no-text']).toContain(await code('damaged.pdf'));
    // the scanned copy has no text layer: without OCR (Node) it is reported, in the browser OCR reads it
    expect(await code('e1-scanned.pdf')).toBe('no-text');
    for (const c of ['not-pdf', 'empty-file', 'encrypted', 'damaged', 'no-text'] as const) expect(HANDOUT_ERRORS[c].mk).toMatch(/[а-ш]/);
  }, 60000);
});
