// Journey 7: an industrial-electronics timing case (DIE: NE555 astable) and an Electronics 2 case (non-inverting
// μA741 stage: closed-loop gain and bandwidth). Both are original lessons tied to the public syllabi (no DIE or E2
// lab sheets were supplied, see docs/sources/conflicts.md C-15). Reference values are derived by hand:
// 555: f = 1/(ln 2 · (RA + 2RB) · C), D = (RA + RB)/(RA + 2RB), thresholds VCC/3 and 2VCC/3;
// op-amp: A = 1 + RF/R1 = 11, f(−3 dB) = GBW/A with GBW ≈ 1 MHz, −20 dB/decade above it.
import { expect, test } from '@playwright/test';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { completeLesson, plainText, plainTexts, measRow, parseShown, plots, plotSpan, readout, runAndWait, scrubPx, setAnalysis, startLesson, watchPage } from './helpers';
import type { Page } from '@playwright/test';

const stat = (row: string, key: string): number => {
  const m = new RegExp(`(?:^|·)\\s*${key}\\s+([^·]+)`).exec(row);
  if (!m) throw new Error(`${key} missing in “${row}”`);
  return parseShown(m[1]);
};

async function phasorRow(page: Page, name: string): Promise<{ mag: number; ang: number }> {
  const row = page.locator('.phasor table.kv tr', { has: page.locator(`th[data-key="${name}"]`) });
  await expect(row, name).toHaveCount(1);
  const [mag, ang] = await plainTexts(row.locator('td'));
  return { mag: parseShown(mag), ang: parseShown(ang) };
}

test('J7a — DIE: NE555 astable frequency, duty cycle and thresholds with the explanation', async ({ page }) => {
  const w = watchPage(page);
  const ex = LESSON_BY_ID['die-555'];
  const [RA, RB, C, VCC] = [1e3, 10e3, 100e-9, 5];
  const f = 1 / (Math.LN2 * (RA + 2 * RB) * C); // 687.0 Hz
  const D = ((RA + RB) / (RA + 2 * RB)) * 100; // 52.38 %
  await startLesson(page, ex.id);
  await completeLesson(page, ex, {
    onStep: async (_i, step) => {
      if (step.id !== 'die-run') return;
      // the step's explanation: What/Why/Next and the formula card with the derivation
      await expect(page.getByTestId('wwn')).toContainText('Зошто?');
      await expect(page.getByTestId('formula-555-astable').locator('.katex').first()).toBeVisible();
    },
  });
  await expect(page.getByTestId('lab-done')).toBeVisible();

  // readings computed from the simulated waveform (Measurements tab)
  const out = await measRow(page, 'OUT');
  expect(Math.abs(stat(out, 'f') / f - 1)).toBeLessThan(0.03); // the formula ignores the 555's internal drops
  expect(Math.abs(stat(out, 'D') - D)).toBeLessThan(1.5);
  expect(stat(out, 'max')).toBeGreaterThan(VCC - 1.7); // bipolar NE555 output high ≈ VCC − 1.4 V
  // the timing capacitor swings between VCC/3 and 2VCC/3 once running: scrub the second half of the record
  await page.getByTestId('tab-plots').click();
  const plot = plots(page).first();
  const { x0, x1 } = await plotSpan(plot);
  let lo = Infinity;
  let hi = -Infinity;
  for (let px = (x0 + x1) / 2; px < x1 - 1; px += 1) {
    const r = await scrubPx(page, plot, px);
    lo = Math.min(lo, r.values.TH);
    hi = Math.max(hi, r.values.TH);
  }
  expect(Math.abs(hi - (2 * VCC) / 3)).toBeLessThan(0.08);
  expect(Math.abs(lo - VCC / 3)).toBeLessThan(0.08);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J7b — E2: non-inverting μA741 stage, gain 11 and closed-loop bandwidth GBW/11', async ({ page }) => {
  const w = watchPage(page);
  const ex = LESSON_BY_ID['e2-opamp-bw'];
  const A = 1 + 10e3 / 1e3;
  const GBW = 1e6;
  const f3 = GBW / A; // 90.909 kHz
  await startLesson(page, ex.id);
  await completeLesson(page, ex, {
    onStep: async (_i, step) => {
      if (step.id === 'e2-mid') {
        await page.getByTestId('tab-plots').click();
        const vin = await phasorRow(page, 'V(IN)');
        const vout = await phasorRow(page, 'V(OUT)');
        expect(vout.mag / vin.mag).toBeCloseTo(A, 1); // 11 at 1 kHz (A0 = 2·10⁵ costs 0.006 %)
        expect(Math.abs(vout.ang - vin.ang)).toBeLessThan(1); // in phase: non-inverting
        await expect(page.getByTestId('formula-opamp-noninverting')).toBeVisible();
      }
      if (step.id === 'e2-f3') {
        await page.getByTestId('tab-plots').click();
        const vin = await phasorRow(page, 'V(IN)');
        const vout = await phasorRow(page, 'V(OUT)');
        expect(Math.abs(vout.mag / vin.mag / (A / Math.SQRT2) - 1)).toBeLessThan(0.02); // 7.78 at f3
        expect(Math.abs(vout.ang - vin.ang + 45)).toBeLessThan(1.5); // lags by 45°
        await expect(page.getByTestId('formula-gbw')).toBeVisible();
      }
    },
  });
  await expect(page.getByTestId('lab-done')).toBeVisible();

  // the Bode plot of the same stage: −3 dB at GBW/11 and −20 dB/decade above it
  await setAnalysis(page, 'ac', { 'ac.fstart': '10', 'ac.fstop': '10Meg', 'ac.input': 'IN', 'ac.output': 'OUT' });
  await runAndWait(page);
  await page.getByTestId('tab-plots').click();
  const note = page.getByTestId('bode-f3');
  const f3s = parseShown(/f\(−3 dB\) ≈ (.+)$/.exec(await plainText(note))![1]);
  expect(Math.abs(f3s / f3 - 1)).toBeLessThan(0.03);
  const mag = plots(page).nth(0);
  const { x0, x1 } = await plotSpan(mag);
  const pxOf = (fq: number) => x0 + ((Math.log10(fq) - 1) / (7 - 1)) * (x1 - x0);
  await scrubPx(page, mag, pxOf(20 * f3));
  const a = await readout(mag);
  await scrubPx(page, mag, pxOf(200 * f3) > x1 - 1 ? x1 - 1 : pxOf(60 * f3));
  const b = await readout(mag);
  const slope = (b.values['|H| (OUT / IN)'] - a.values['|H| (OUT / IN)']) / Math.log10(b.x / a.x);
  expect(slope).toBeGreaterThan(-22);
  expect(slope).toBeLessThan(-18);
  // low-frequency gain 20·log10(11) = 20.83 dB
  const c = await scrubPx(page, mag, x0 + 2);
  expect(c.values['|H| (OUT / IN)']).toBeCloseTo(20 * Math.log10(A), 1);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
