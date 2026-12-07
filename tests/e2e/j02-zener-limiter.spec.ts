// Journey 2: the specified Zener limiter (E1 course evidence) assembled from library parts with real pointer input,
// two probes, both waveforms, scrubbing, diode states at the cursor, one diode reversed and compared with the
// previous run. Reference values are derived by hand: while D1 blocks, X = Vin·(R2 + R3)/(R1 + R2 + R3), and
// OUT = X/2 at every instant because R2 = R3 and nothing loads OUT.
import { expect, test } from '@playwright/test';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { clickDoc, completeLesson, legend, measRow, parseShown, pinAt, plots, plotSpan, runAndWait, scrubPx, select2dPart, startLesson, watchPage, withProps } from './helpers';

const SCH = '[data-testid="schematic"]';
/** a “key value” pair from a measurement row such as “Vpp 13.11 V · max 4.076 V · min −9.038 V · …” */
const stat = (row: string, key: string): number => {
  const m = new RegExp(`\\b${key}\\s+([^·]+)`).exec(row);
  if (!m) throw new Error(`${key} missing in “${row}”`);
  return parseShown(m[1]);
};

test('J2 — Zener limiter: two probes, scrubbing, diode states, a reversed diode compared with the previous run', async ({ page }) => {
  const w = watchPage(page);
  const ex = LESSON_BY_ID['e1-limiter-zd3r'];
  const runIdx = ex.steps.findIndex((s) => s.id === 'ez-run');
  await startLesson(page, ex.id);
  // build (place + wire every part through the library and the wire tool), derive, run the transient
  const ctx = await completeLesson(page, ex, { to: runIdx + 1 });
  const R1 = ctx.parts2d.get('R1')!;
  const R2 = ctx.parts2d.get('R2')!;
  const D1 = ctx.parts2d.get('D1')!;
  const DZ = ctx.roles.get('DZ')!; // the designator the editor gave the Zener diode (DZ1)
  const xNeg = (-10 * (4.7 + 4.7)) / (1 + 4.7 + 4.7); // −9.0385 V: 10 V triangle peak, D1 blocking

  // 1) the labelled nets as measured from the transient
  const x = await measRow(page, 'X');
  const xMax = stat(x, 'max');
  expect(stat(x, 'min')).toBeCloseTo(xNeg, 2);
  expect(xMax).toBeGreaterThan(3.85); // ≈ 3.3 V Zener + one silicon diode drop
  expect(xMax).toBeLessThan(4.35);
  const out = await measRow(page, 'OUT');
  expect(stat(out, 'min')).toBeCloseTo(xNeg / 2, 2);
  expect(stat(out, 'max')).toBeCloseTo(xMax / 2, 2);

  // 2) two probes with the probe tool: P1 on X (R1 pin 2), P2 on OUT (R2 pin 2)
  await page.getByTestId('tool-probe').click();
  await clickDoc(page, pinAt(R1, '2'));
  await clickDoc(page, pinAt(R2, '2'));
  await page.keyboard.press('Escape');
  await expect(page.locator(`${SCH} g.probe[data-probe]`)).toHaveCount(2);
  await runAndWait(page);
  await page.getByTestId('tab-plots').click();
  const plot = plots(page).first();
  // the run before the probes were added is the same circuit: it is offered for comparison (dashed)
  expect(await legend(plot)).toEqual(['P1', 'P2', 'P1 (претходно)', 'P2 (претходно)']);

  // 3) scrub across the record: times grow left to right, P2 = P1/2 at every instant, and the repeated run of the
  //    unchanged circuit reproduces the previous one exactly
  const { x0, x1 } = await plotSpan(plot);
  const samples: Array<{ px: number; t: number; p1: number; p2: number; prev: number }> = [];
  for (let k = 0; k <= 48; k++) {
    const px = x0 + 2 + ((x1 - x0 - 4) * k) / 48;
    const r = await scrubPx(page, plot, px);
    samples.push({ px, t: r.x, p1: r.values.P1, p2: r.values.P2, prev: r.values['P1 (претходно)'] });
  }
  for (let k = 1; k < samples.length; k++) expect(samples[k].t).toBeGreaterThan(samples[k - 1].t);
  for (const s of samples) {
    expect(Math.abs(s.p2 - s.p1 / 2), `t = ${s.t}`).toBeLessThan(0.01 + Math.abs(s.p1) * 0.003);
    expect(s.prev, `t = ${s.t}`).toBeCloseTo(s.p1, 3);
  }
  const hi = samples.reduce((a, b) => (b.p1 > a.p1 ? b : a));
  const lo = samples.reduce((a, b) => (b.p1 < a.p1 ? b : a));
  expect(hi.p1).toBeGreaterThan(3.8);
  expect(hi.p1).toBeLessThanOrEqual(xMax + 0.001);
  expect(lo.p1).toBeLessThan(-8.5);

  // 4) diode states and node voltages on the schematic follow the cursor
  const tag = (ref: string) => page.locator(`${SCH} text.statetag[data-ref="${ref}"]`);
  const vX = page.locator(`${SCH} g.vtag[data-net="X"]`);
  await scrubPx(page, plot, hi.px);
  await expect(tag('D1')).toHaveAttribute('data-state', 'forward');
  await expect(tag('D1')).toHaveText('проводи');
  await expect(tag(DZ)).toHaveAttribute('data-state', 'breakdown');
  await expect(tag(DZ)).toHaveText('пробој');
  expect(parseShown((await vX.textContent()) ?? "")).toBeCloseTo(hi.p1, 1);
  await scrubPx(page, plot, lo.px);
  await expect(tag('D1')).toHaveAttribute('data-state', /^(reverse|off)$/);
  await expect(tag('D1')).toHaveText('не проводи');
  expect(parseShown((await vX.textContent()) ?? "")).toBeCloseTo(lo.p1, 1);

  // 5) a selected diode marks its conduction intervals on the plot
  await select2dPart(page, D1);
  await expect(page.locator('.plot-tools', { hasText: 'Жолто' })).toBeVisible();

  // 6) reverse D1 (terminals swap, wires stay), run again and compare with the previous run
  const wiresBefore = await page.locator(`${SCH} [data-wire]`).count();
  await withProps(page, async () => {
    await page.getByTestId('btn-reverse').click();
  });
  expect(await page.locator(`${SCH} [data-wire]`).count()).toBe(wiresBefore);
  await runAndWait(page);
  await page.getByTestId('tab-plots').click();
  expect(await legend(plot)).toEqual(['P1', 'P2', 'P1 (претходно)', 'P2 (претходно)']);
  const cmp = page.locator('.plot-tools input[type="checkbox"]');
  await expect(cmp).toBeChecked();
  expect(await plot.locator('canvas').getAttribute('aria-label')).toContain('P1 (претходно)');
  const p1 = await measRow(page, 'P1');
  // D1 now blocks the positive half (X = +9.0385 V); on the negative half DZ conducts forward in series with D1
  expect(stat(p1, 'max')).toBeCloseTo(-xNeg, 2);
  expect(stat(p1, 'min')).toBeGreaterThan(-1.9);
  expect(stat(p1, 'min')).toBeLessThan(-1.0);
  // the comparison can be switched off
  await page.getByTestId('tab-plots').click();
  await cmp.uncheck();
  expect(await legend(plot)).toEqual(['P1', 'P2']);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
