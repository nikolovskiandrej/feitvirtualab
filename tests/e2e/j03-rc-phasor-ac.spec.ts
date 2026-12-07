// Journey 3: phasors and frequency response of the OEK RC low-pass, with the sign and phase convention checked to
// agree across the phasor table, the time-domain waveforms and the Bode plot. Reference values are derived by hand:
// R = 10 kΩ, C = 100 nF, fc = 1/(2πRC) = 159.155 Hz, H(f) = 1/(1 + j f/fc).
import { expect, test } from '@playwright/test';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { completeLesson, plainText, plainTexts, parseShown, plots, plotSpan, readout, runAndWait, scrubPx, setAnalysis, startLesson, watchPage } from './helpers';
import type { Locator, Page } from '@playwright/test';

const R = 10e3;
const C = 100e-9;
const FC = 1 / (2 * Math.PI * R * C);
const phaseDeg = (f: number) => (-Math.atan(f / FC) * 180) / Math.PI;
const magDb = (f: number) => -10 * Math.log10(1 + (f / FC) ** 2);

async function phasorRow(page: Page, name: string): Promise<{ mag: number; ang: number }> {
  const row = page.locator('.phasor table.kv tr', { has: page.locator(`th[data-key="${name}"]`) });
  await expect(row, name).toHaveCount(1);
  const [mag, ang] = await plainTexts(row.locator('td'));
  return { mag: parseShown(mag), ang: parseShown(ang) };
}

/** linear interpolation of the first rising zero crossing in a sampled series */
function risingZero(s: Array<{ t: number; v: number }>): number {
  for (let k = 1; k < s.length; k++) if (s[k - 1].v < 0 && s[k].v >= 0) return s[k - 1].t + ((0 - s[k - 1].v) * (s[k].t - s[k - 1].t)) / (s[k].v - s[k - 1].v);
  throw new Error('no rising zero crossing in the sampled window');
}

async function pxOfLinear(page: Page, plot: Locator, t: number): Promise<number> {
  const { x0, x1 } = await plotSpan(plot);
  const a = await scrubPx(page, plot, x0 + 2);
  const b = await scrubPx(page, plot, x1 - 2);
  return x0 + 2 + ((t - a.x) / (b.x - a.x)) * (x1 - x0 - 4);
}

test('J3 — RC phasors, transient lag and Bode plot agree on fc and on the sign of the phase', async ({ page }) => {
  const w = watchPage(page);
  const ex = LESSON_BY_ID['oek-rc'];
  await startLesson(page, ex.id);
  // build, step response, then sine 1 V at 159.15 Hz with the phasor analysis — all through the UI
  await completeLesson(page, ex);
  await expect(page.getByTestId('lab-done')).toBeVisible();
  await page.getByTestId('tab-plots').click();

  // 1) phasors: RMS by default; reference sin ωt = 0°; currents into pin 1 / +
  const f = 159.15;
  const h = { mag: 1 / Math.hypot(1, f / FC), ang: phaseDeg(f) };
  // I = (V_IN − V_VC)/R = 70.71 µA (peak) at +45° through R1 and into C1; into the source's + terminal it is reversed
  const i = (1 - h.mag * Math.cos((h.ang * Math.PI) / 180)) / R;
  const iq = -(h.mag * Math.sin((h.ang * Math.PI) / 180)) / R;
  const iMag = Math.hypot(i, iq);
  const iAng = (Math.atan2(iq, i) * 180) / Math.PI;
  const table = async (k: number) => {
    const vin = await phasorRow(page, 'V(IN)');
    const vc = await phasorRow(page, 'V(VC)');
    expect(vin.mag).toBeCloseTo(1 * k, 3);
    expect(vin.ang).toBeCloseTo(0, 1);
    expect(vc.mag).toBeCloseTo(h.mag * k, 3); // 0.7071 V peak
    expect(vc.ang).toBeCloseTo(h.ang, 1); // −45.00°: the capacitor voltage lags
    for (const ref of ['I(R1)', 'I(C1)']) {
      const r = await phasorRow(page, ref);
      expect(r.mag / (iMag * k), ref).toBeCloseTo(1, 3);
      expect(r.ang, ref).toBeCloseTo(iAng, 1);
    }
    const iv = await phasorRow(page, 'I(V1)');
    expect(iv.mag / (iMag * k)).toBeCloseTo(1, 3);
    expect(iv.ang).toBeCloseTo(iAng - 180, 1);
  };
  const magHead = page.locator('.phasor table.kv thead th').nth(1);
  await expect(magHead).toHaveText('RMS');
  await table(1 / Math.SQRT2);
  // peak display multiplies every magnitude by √2 and leaves the angles alone
  await setAnalysis(page, 'phasor', { 'phasor.rms': false });
  await runAndWait(page);
  await page.getByTestId('tab-plots').click();
  await expect(magHead).toHaveText('Врвна');
  await table(1);

  // 2) the same sine in the time domain: VC crosses zero T/8 after IN, a lag of 45°
  await setAnalysis(page, 'tran', { 'tran.tstop': '20m', 'tran.tstep': '5u' });
  await runAndWait(page);
  await page.getByTestId('tab-plots').click();
  const tp = plots(page).first();
  const T = 1 / f;
  const pStart = await pxOfLinear(page, tp, 2 * T - 0.4e-3); // steady state: 12.5 time constants in
  const pEnd = await pxOfLinear(page, tp, 2 * T + 1.4e-3);
  const sIn: Array<{ t: number; v: number }> = [];
  const sVc: Array<{ t: number; v: number }> = [];
  for (let px = pStart; px <= pEnd; px += 1.5) {
    const r = await scrubPx(page, tp, px);
    sIn.push({ t: r.x, v: r.values.IN });
    sVc.push({ t: r.x, v: r.values.VC });
  }
  const lagDeg = ((risingZero(sVc) - risingZero(sIn)) / T) * 360;
  expect(lagDeg).toBeGreaterThan(43);
  expect(lagDeg).toBeLessThan(47);

  // 3) frequency response VC/IN from 1 Hz to 100 kHz
  await setAnalysis(page, 'ac', { 'ac.fstart': '1', 'ac.fstop': '100k', 'ac.input': 'IN', 'ac.output': 'VC' });
  await runAndWait(page);
  await page.getByTestId('tab-plots').click();
  const [mag, ph] = [plots(page).nth(0), plots(page).nth(1)];
  const note = page.getByTestId('bode-f3');
  const f3 = parseShown(/f\(−3 dB\) ≈ (.+)$/.exec(await plainText(note))![1]);
  expect(f3 / FC).toBeCloseTo(1, 2); // within 0.5 %
  // cursor at fc on the log axis: both plots share it
  const { x0, x1 } = await plotSpan(ph);
  const pxFc = x0 + ((Math.log10(FC) - 0) / (5 - 0)) * (x1 - x0);
  const r = await scrubPx(page, ph, pxFc);
  expect(Math.abs(Math.log10(r.x / FC))).toBeLessThan(0.02);
  expect(r.values['φ (VC / IN)']).toBeCloseTo(phaseDeg(r.x), 0);
  expect(Math.abs(r.values['φ (VC / IN)'] - phaseDeg(r.x))).toBeLessThan(0.3);
  const rm = await readout(mag);
  expect(rm.x).toBeCloseTo(r.x, 6);
  expect(Math.abs(rm.values['|H| (VC / IN)'] - magDb(r.x))).toBeLessThan(0.05);
  // the same sign at both ends: no shift at low frequency, a quarter period of lag at high frequency
  const lo = await scrubPx(page, ph, x0 + 1);
  const hi = await scrubPx(page, ph, x1 - 1);
  expect(Math.abs(lo.values['φ (VC / IN)'] - phaseDeg(lo.x))).toBeLessThan(0.3);
  expect(Math.abs(hi.values['φ (VC / IN)'] - phaseDeg(hi.x))).toBeLessThan(0.3);
  expect(hi.values['φ (VC / IN)']).toBeLessThan(-89);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
