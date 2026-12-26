// Journey 14: Electronics 1 handouts. LV6 (real, read-only) becomes a breadboard lab whose DMM readings are the
// simulated circuit's; a variant handout with other values gives other readings; a scanned (image-only) copy is
// read by local OCR, with every recognised value marked for review against its page; OCR can be cancelled and
// retried. The internet is blocked throughout.
import { expect, test, Page } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { completeLesson, importPdf, offline, openHome, parseShown, storedExercises, watchPage } from './helpers';

const EVID = 'test-results/evidence';
const LV6 = resolve('../materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV6-E1-Staticki k-ki na tranzistor.pdf');
const FIX = resolve('tests/fixtures/handouts');

async function dmm(page: Page): Promise<number> {
  if (!(await page.getByTestId('inst-dmm').isVisible())) await page.getByTestId('tab-instr').click();
  return parseShown((await page.getByTestId('dmm-reading').innerText()).trim());
}

async function openFromReview(page: Page): Promise<void> {
  await page.getByTestId('pdf-review').click();
  await expect(page.getByTestId('review')).toBeVisible();
}

test('J14a — LV6 → breadboard lab: DMM readings from the simulated circuit, calculations from the handout formulas', async ({ page }) => {
  test.skip(!existsSync(LV6), 'course handouts (../materijali) are not available');
  test.setTimeout(420_000);
  mkdirSync(EVID, { recursive: true });
  await offline(page.context());
  const w = watchPage(page);
  await openHome(page);
  await importPdf(page, LV6);
  await openFromReview(page);
  // the environment is a suggestion (the handout names no board): to be confirmed; the VBE typo is flagged
  await expect(page.getByTestId('row-env.board')).toHaveAttribute('data-status', 'review');
  await expect(page.getByTestId('row-q.VBE.formula')).toHaveAttribute('data-status', 'review');
  await expect(page.getByTestId('row-q.VBE.formula')).toContainText('VB − VE');
  await page.getByTestId('confirm-env.board').click();
  await page.getByTestId('confirm-q.VBE.formula').click();
  await page.screenshot({ path: `${EVID}/j14-lv6-review.png` });
  await page.getByTestId('draft-open').click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible({ timeout: 120_000 });
  const ex = (await storedExercises(page)).find((e) => e.origin?.kind === 'pdf-import')!;
  expect(ex.board).toBe('breadboard-830');
  const readings: Record<string, number> = {};
  await completeLesson(page, ex, {
    onStep: async (_i, s) => {
      const m = /-dmm-(\w+)$/.exec(s.id);
      if (m) readings[m[1]] = await dmm(page);
    },
  });
  await expect(page.getByTestId('lab-done')).toBeVisible();
  console.log(`J14a DMM readings: ${JSON.stringify(readings)}`);
  expect(readings.vcc).toBeCloseTo(12, 2);
  expect(readings.vc).toBeGreaterThan(7.5);
  expect(readings.vc).toBeLessThan(8.6);
  expect(readings.ve).toBeGreaterThan(0.3);
  expect(readings.ve).toBeLessThan(0.5);
  await page.screenshot({ path: `${EVID}/j14-lv6-done.png` });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J14b — a handout with other values gives other readings; the breadboard is chosen from the document', async ({ page }) => {
  test.setTimeout(300_000);
  await offline(page.context());
  const w = watchPage(page);
  await openHome(page);
  await importPdf(page, `${FIX}/e1-variant.pdf`);
  await openFromReview(page);
  await expect(page.getByTestId('row-env.board')).toHaveAttribute('data-status', 'ok');
  await expect(page.getByTestId('field-part.R1')).toHaveValue('47k');
  // a value changed in the review changes the lab: RE 220 Ω → 330 Ω
  await page.getByTestId('field-part.RE').fill('330');
  await page.getByTestId('field-part.RE').press('Enter');
  await expect(page.getByTestId('row-part.RE')).toHaveAttribute('data-status', 'edited');
  await page.getByTestId('draft-open').click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible({ timeout: 120_000 });
  const ex = (await storedExercises(page)).find((e) => e.origin?.kind === 'pdf-import')!;
  expect(JSON.stringify(ex.roles)).toContain('"role":"RE"');
  expect((ex.roles ?? []).find((r) => r.role === 'RE')!.params!.R).toMatchObject({ min: 313.5, max: 346.5 });
  expect(ex.origin?.reviewed).toMatchObject({ 'part.RE': 330 });
  const readings: Record<string, number> = {};
  await completeLesson(page, ex, {
    onStep: async (_i, s) => {
      const m = /-dmm-(\w+)$/.exec(s.id);
      if (m) readings[m[1]] = await dmm(page);
    },
  });
  console.log(`J14b DMM readings: ${JSON.stringify(readings)}`);
  expect(readings.vcc).toBeCloseTo(15, 2);
  expect(readings.ve).toBeGreaterThan(0.5);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J14c — a scanned handout: local OCR (cancel, retry), every recognised value to check against its page', async ({ page }) => {
  test.setTimeout(300_000);
  mkdirSync(EVID, { recursive: true });
  await offline(page.context());
  const w = watchPage(page);
  await openHome(page);
  // cancel while the page is being recognised
  await page.getByTestId('pdf-input').setInputFiles(`${FIX}/e1-scanned.pdf`);
  await expect(page.getByTestId('pdf-stage')).toHaveAttribute('data-stage', 'ocr', { timeout: 60_000 });
  await page.screenshot({ path: `${EVID}/j14-ocr-progress.png` });
  await page.getByTestId('pdf-cancel').click();
  await expect(page.getByTestId('pdf-import')).toHaveAttribute('data-phase', 'idle');
  // and again, to the end
  await importPdf(page, `${FIX}/e1-scanned.pdf`);
  await expect(page.getByTestId('pdf-done')).toContainText('OCR');
  await openFromReview(page);
  await expect(page.locator('.review-source .banner.warn')).toContainText('OCR');
  const r1 = page.getByTestId('row-part.R1');
  await expect(r1).toHaveAttribute('data-status', /review|missing/);
  await expect(page.getByTestId('attention')).toContainText('OCR');
  await page.screenshot({ path: `${EVID}/j14-ocr-review.png`, fullPage: true });
  const vals = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid^="field-part."]')].map((e) => [e.getAttribute('data-testid'), (e as HTMLInputElement).value])));
  console.log(`J14c OCR values: ${JSON.stringify(vals)}`);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J14d — OCR cancelled in the middle of a page gives the picker back; a closed review keeps no PDF open', async ({ page }) => {
  test.setTimeout(200_000);
  const w = watchPage(page);
  await openHome(page);
  const card = page.getByTestId('pdf-import');
  await page.getByTestId('pdf-input').setInputFiles(`${FIX}/e1-scanned.pdf`);
  await expect(page.getByTestId('pdf-stage')).toHaveAttribute('data-stage', 'ocr', { timeout: 60_000 });
  // the recogniser is at work once its worker has loaded the language models
  await expect.poll(() => page.workers().some((x) => x.url().includes('/ocr/'))).toBe(true);
  await page.waitForTimeout(1200);
  await page.getByTestId('pdf-cancel').click();
  await expect(card).toHaveAttribute('data-phase', 'idle', { timeout: 3000 });
  await expect(page.getByTestId('pdf-input')).toBeEnabled();

  await importPdf(page, `${FIX}/ld-variant.pdf`);
  await openFromReview(page);
  for (let k = 0; k < 3; k++) {
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home')).toBeVisible();
    await expect.poll(() => page.workers().filter((x) => x.url().includes('pdf.worker')).length).toBe(0);
    await page.getByTestId('draft-item').getByRole('button').first().click();
    await expect(page.getByTestId('pdf-page')).toHaveAttribute('data-ready', '1', { timeout: 30_000 });
  }
  expect(w.errors).toEqual([]);
});
