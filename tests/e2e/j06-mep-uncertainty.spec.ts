// Journey 6: a Measurements lab (MEP) end to end. The DMM is configured and placed, its loading error read and
// recorded, the ideal meter compared, then the learner works the uncertainty in the Uncertainty tool and enters the
// results in the lab. Reference values are computed here independently: loaded divider, sample statistics, type B
// from the specification, Welch–Satterthwaite and a Student-t coverage factor from the incomplete beta function.
import { expect, test } from '@playwright/test';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { checkStep, completeLesson, expectStep, measRow, parseShown, plainText, startLesson, watchPage } from './helpers';
import type { Page } from '@playwright/test';

// ── independent statistics ──
function lgamma(x: number): number {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function betacf(a: number, b: number, x: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < tiny ? tiny : d);
  let h = d;
  for (let m = 1; m <= 300; m++) {
    for (const aa of [(m * (b - m) * x) / ((a - 1 + 2 * m) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 1 + 2 * m))]) {
      d = 1 + aa * d;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + aa / c;
      if (Math.abs(c) < tiny) c = tiny;
      h *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return h;
}
function ibeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}
/** t such that P(|T_ν| ≤ t) = p */
function tQuantile(p: number, nu: number): number {
  let lo = 0;
  let hi = 200;
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2;
    if (1 - ibeta(nu / 2, 0.5, nu / (nu + m * m)) < p) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
/** uncertainty rounded up to two significant digits, value to the same decimal place */
function gumResult(x: number, U: number): string {
  const e = Math.floor(Math.log10(U));
  const dec = Math.max(0, 1 - e);
  const Ur = Math.ceil(U / 10 ** (e - 1) - 1e-9) * 10 ** (e - 1);
  return `${x.toFixed(dec)} ± ${Ur.toFixed(dec)}`.replace(/\./g, ',');
}
const dd = (page: Page, term: string) => page.locator(`[data-testid="uncertainty"] dt[data-key="${term}"] + dd`).first();

test('J6 — MEP: loaded and ideal DMM readings, recorded results, uncertainty worked in the tool and entered', async ({ page }) => {
  const w = watchPage(page);
  // sanity of the independent t quantile against JCGM 100 Table G.2 (p = 95.45 %)
  expect(tQuantile(0.9545, 4)).toBeCloseTo(2.87, 2);
  expect(tQuantile(0.9545, 9)).toBeCloseTo(2.32, 2);

  const ex = LESSON_BY_ID['mep-loading'];
  const uncIdx = ex.steps.findIndex((s) => s.id === 'mep-unc');
  const rPar = (1e6 * 10e6) / (1e6 + 10e6); // R2 ∥ 10 MΩ
  const vLoaded = (10 * rPar) / (1e6 + rPar); // 4.7619 V
  const lcd = page.locator('[data-testid="schematic"] g.lcd[data-meter] text');
  await startLesson(page, ex.id);
  await completeLesson(page, ex, {
    to: uncIdx,
    onStep: async (_i, step) => {
      if (step.id === 'mep-read') {
        // on the meter symbol, once the background recalculation after the last change has been drawn
        await expect.poll(async () => parseShown((await lcd.textContent()) ?? '')).toBeCloseTo(vLoaded, 3);
        await page.getByTestId('tab-meas').click();
        const meter = (await page.locator('.results table.kv th', { hasText: /\(DCV\)$/ }).first().innerText()).trim();
        const row = await measRow(page, meter);
        expect(parseShown(row)).toBeCloseTo(vLoaded, 4); // 4.7619 V in the measurements table
      }
      // the check simulates on its own; the meter symbol follows when the automatic recalculation arrives
      if (step.id === 'mep-ideal') await expect.poll(async () => parseShown((await lcd.textContent()) ?? '')).toBeCloseTo(5, 3);
    },
  });
  const step = ex.steps[uncIdx];
  await expectStep(page, step);
  const reads = (/:\s*([\d.;\s]+)\s*V\./.exec(step.text.en) ?? [])[1].split(/[;\s]+/).filter(Boolean).map(Number);
  expect(reads).toEqual([4.761, 4.763, 4.76, 4.764, 4.762]);

  // the learner leaves the lab for the Uncertainty tool
  await page.getByTestId('btn-home').click();
  await page.getByTestId('go-uncertainty').click();
  await page.getByTestId('unc-readings').fill(reads.map((x) => String(x).replace('.', ',')).join(' '));
  const n = reads.length;
  const mean = reads.reduce((a, b) => a + b, 0) / n;
  const s = Math.sqrt(reads.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const uA = s / Math.sqrt(n);
  expect(parseShown(await plainText(dd(page, 'x̄')))).toBeCloseTo(mean, 6);
  expect(parseShown(await plainText(dd(page, 'uA = s/√n'))) / uA).toBeCloseTo(1, 3);
  // type A alone: ν = n − 1 = 4, k = t(95.45 %, 4)
  const k4 = tQuantile(0.9545, n - 1);
  expect(Math.abs(parseShown(await plainText(dd(page, 'k'))) - k4)).toBeLessThan(0.01);
  await expect.poll(() => plainText(page.getByTestId('unc-final'))).toBe(`x = (${gumResult(mean, k4 * uA)}) V, k = 2,87`);

  // type B: the 3½-digit DMM specification ±(0.5 % of reading + 2 counts), resolution 0.01 V, rectangular
  await page.getByRole('button', { name: '+ спецификација' }).click();
  const row = page.locator('[data-testid="uncertainty"] fieldset.brow').first();
  const inputs = row.locator('input');
  await inputs.nth(0).fill('0,5');
  await inputs.nth(1).fill('2');
  await inputs.nth(2).fill('0,01');
  const uB = (0.005 * mean + 2 * 0.01) / Math.sqrt(3);
  await expect.poll(() => plainText(row.locator('span.small'))).toContain(`uB = ${String(Number(uB.toPrecision(4))).replace('.', ',')}`);
  const uc = Math.hypot(uA, uB);
  const nuEff = uc ** 4 / (uA ** 4 / (n - 1));
  expect(nuEff).toBeGreaterThan(100); // the specification dominates: k → 2
  expect(parseShown(await plainText(dd(page, 'uc'))) / uc).toBeCloseTo(1, 3);
  expect(parseShown(await plainText(dd(page, 'k')))).toBeCloseTo(tQuantile(0.9545, nuEff), 2);
  await expect.poll(() => plainText(page.getByTestId('unc-final'))).toBe(`x = (${gumResult(mean, 2 * uc)}) V, k = 2`);

  // back to the lab through “recent projects”: progress and the current step are restored
  await page.getByTestId('btn-home').click();
  await page.getByTestId('recent-item').first().locator('button.linkish').click();
  await expectStep(page, step);
  const answers: Record<string, string> = { 'mep-mean': mean.toFixed(4), 'mep-ua': uA.toExponential(2), 'mep-ub': uB.toFixed(4) };
  for (const [id, v] of Object.entries(answers)) await page.locator(`#q-${id}`).fill(v.replace('.', ','));
  await page.locator('[data-testid="q-mep-acc"] input[value="bias"]').check();
  const wwn = await checkStep(page);
  await expect(wwn, await wwn.innerText()).toHaveClass(/\bok\b/);
  await expect(page.getByTestId('lab-done')).toBeVisible();

  // review mode shows the recorded measurement of the loaded meter
  await page.getByTestId('mode-review').click();
  await page.locator('ol.steps li button').nth(ex.steps.findIndex((s) => s.id === 'mep-read')).click();
  await expect.poll(() => plainText(page.locator('.review .mono'))).toMatch(/4[.,]762 V/);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
