// Journey 13: a Logic Design handout PDF becomes a guided NI ELVIS II+ lab, with the internet blocked.
// Invalid files are refused in Macedonian; the real handout (LD-1, read-only) is read in the browser; the review
// shows sources on the page and keeps its edits across a reload; the generated lab is completed through the
// interface (with a wrong connection reported and corrected), resumed after a reload, exported as JSON with the
// PDF and imported into an empty browser profile, where the page references still open the handout.
import { expect, test } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkStep, completeLesson, doStep, expectStep, importPdf, newReplay, offline, openHome, storedExercises, uiAction, watchPage } from './helpers';

const EVID = 'test-results/evidence';
const LD1 = resolve('../materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br1.pdf');
const FIX = resolve('tests/fixtures/handouts');

test.skip(!existsSync(LD1), 'course handouts (../materijali) are not available');

test('J13 — LD-1 handout → reviewed draft → NI ELVIS lab completed, resumed, exported and imported elsewhere', async ({ page, browser }) => {
  test.setTimeout(600_000);
  mkdirSync(EVID, { recursive: true });
  await offline(page.context());
  const w = watchPage(page);
  await openHome(page);

  // ── invalid files: refused with a reason and a way on
  for (const [file, code, text] of [
    ['not-a-pdf.pdf', 'not-pdf', 'не е PDF'],
    ['empty.pdf', 'empty-file', 'празна'],
    ['encrypted.pdf', 'encrypted', 'лозинка'],
  ] as const) {
    await importPdf(page, `${FIX}/${file}`);
    const err = page.getByTestId('pdf-error');
    await expect(err).toHaveAttribute('data-code', code);
    await expect(err).toContainText(text);
    console.log(`J13 ${file}: ${(await err.innerText()).replace(/\s+/g, ' ')}`);
  }
  await page.screenshot({ path: `${EVID}/j13-invalid-pdf.png` });

  // ── the real handout
  await importPdf(page, LD1);
  await expect(page.getByTestId('pdf-done')).toBeVisible();
  await expect(page.getByTestId('pdf-status')).toContainText('за проверка');
  await page.getByTestId('pdf-review').click();
  await expect(page.getByTestId('review')).toBeVisible();
  await expect(page).toHaveURL(/#\/draft\//);
  await expect(page.getByTestId('review-title')).toHaveText('Имплементација на булови изрази со основните логички порти');
  // the CD4071 description conflict is listed first, with its page; the source passage is highlighted
  await expect(page.getByTestId('attention')).toContainText('CD4071');
  await expect(page.getByTestId('row-chip.1')).toHaveAttribute('data-status', 'review');
  await page.getByTestId('src-chip.1').first().click();
  await expect(page.locator('[data-testid="pdf-page"][data-ready="1"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('src-highlight')).toBeVisible();
  await page.screenshot({ path: `${EVID}/j13-review-source.png` });
  await page.getByTestId('confirm-chip.1').click();
  await expect(page.getByTestId('row-chip.1')).toHaveAttribute('data-status', 'confirmed');
  await expect(page.getByTestId('draft-save')).toHaveText('✓ Нацртот е зачуван');
  // the draft survives a reload, with the confirmation
  await page.reload();
  await expect(page.getByTestId('review')).toBeVisible();
  await expect(page.getByTestId('row-chip.1')).toHaveAttribute('data-status', 'confirmed');
  await page.getByTestId('nav-home').click();
  await expect(page.getByTestId('draft-item')).toContainText('Имплементација на булови изрази');
  await page.getByTestId('draft-item').locator('button.linkish').click();
  await expect(page.getByTestId('review')).toBeVisible();

  // ── open the lab: expectations simulated, every demonstration checked first
  await page.getByTestId('draft-open').click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible({ timeout: 120_000 });
  const ex = (await storedExercises(page)).find((e) => e.origin?.kind === 'pdf-import')!;
  expect(ex.board).toBe('ni-elvis-2plus');
  expect(ex.steps.length).toBeGreaterThan(15);
  // the guide links each step to its page in the handout
  await expect(page.getByTestId('step-ref').first()).toBeVisible();
  await page.getByTestId('step-ref').first().click();
  await expect(page.locator('[data-testid="src-dialog"] [data-testid="pdf-page"][data-ready="1"]')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `${EVID}/j13-guide-source.png` });
  await page.getByTestId('src-close').click();

  // first steps through the interface, with two classic mistakes reported and corrected
  const vps = ex.steps.findIndex((s) => s.id.endsWith('-vps'));
  const chip = ex.steps.findIndex((s) => s.id.endsWith('-chip'));
  expect(vps).toBeGreaterThan(0);
  expect(chip).toBeGreaterThan(vps);
  await completeLesson(page, ex, { to: vps });
  await expectStep(page, ex.steps[vps]);
  const ctx = newReplay(ex);
  type W = { op: 'wire'; a: string; b: string };
  // (1) SUPPLY+ and GROUND on the same bus column: a short circuit
  const rails = (ex.steps[vps].demo ?? []).filter((a) => a.op === 'wire') as W[];
  const plus = rails.find((x) => x.a.startsWith('sig:SUPPLY+'))!;
  const minus = rails.find((x) => x.a.startsWith('sig:GROUND'))!;
  await uiAction(page, ctx, { op: 'wire', a: plus.a, b: plus.b });
  await uiAction(page, ctx, { op: 'wire', a: minus.a, b: plus.b.replace(/:(\d+)$/, (_m, r) => `:${Number(r) + 2}`) });
  const short = await checkStep(page);
  await expect(short).not.toHaveClass(/\bok\b/);
  console.log(`J13 short circuit: ${(await short.innerText()).replace(/\s+/g, ' ')}`);
  await page.screenshot({ path: `${EVID}/j13-wrong-short.png` });
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await doStep(page, ctx, ex.steps[vps]);
  await expect(await checkStep(page)).toHaveClass(/\bok\b/);
  await page.getByTestId('btn-next').click();
  await completeLesson(page, ex, { from: vps + 1, to: chip });
  // (2) the chip supply reversed: pin 14 to ground, pin 7 to +5 V
  await expectStep(page, ex.steps[chip]);
  const acts = ex.steps[chip].demo ?? [];
  const sup = acts.filter((a) => a.op === 'wire' && (/^BUS/.test((a as W).b) || /^BUS/.test((a as W).a))) as W[];
  expect(sup.length).toBe(2);
  for (const a of acts) {
    if (a === sup[0]) await uiAction(page, ctx, { op: 'wire', a: sup[0].a, b: sup[1].b });
    else if (a === sup[1]) await uiAction(page, ctx, { op: 'wire', a: sup[1].a, b: sup[0].b });
    else await uiAction(page, ctx, a);
  }
  const rev = await checkStep(page);
  await expect(rev).not.toHaveClass(/\bok\b/);
  console.log(`J13 reversed chip supply: ${(await rev.innerText()).replace(/\s+/g, ' ')}`);
  await page.screenshot({ path: `${EVID}/j13-wrong-wiring.png` });
  // correction: undo the two wires, connect as the handout says (pin 7 to ground, pin 14 to 5 V)
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await uiAction(page, ctx, sup[0]);
  await uiAction(page, ctx, sup[1]);
  await expect(await checkStep(page)).toHaveClass(/\bok\b/);
  await page.getByTestId('btn-next').click();
  const stop = chip + 3;
  // completeLesson moves on after each step: this leaves the attempt open at step `stop`
  await completeLesson(page, ex, { from: chip + 1, to: stop });
  await expectStep(page, ex.steps[stop]);

  // ── leave, reload: the attempt is offered on the dashboard and resumes at the same step
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано', { timeout: 20_000 });
  await page.getByTestId('btn-home').click();
  await page.reload();
  await expect(page.getByTestId('resume-card')).toContainText('Имплементација на булови изрази');
  await page.getByTestId('resume-last').click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  await expectStep(page, ex.steps[stop]);
  // the board as it was left: finish the lab from here
  await completeLesson(page, ex, { from: stop });
  await expect(page.getByTestId('lab-done')).toBeVisible();
  await page.screenshot({ path: `${EVID}/j13-lab-done.png` });

  // ── export as JSON (with the PDF) and import into an empty profile
  await page.getByTestId('btn-home').click();
  await page.getByTestId('draft-item').locator('button.linkish').click();
  await expect(page.getByTestId('draft-created')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('draft-export').click()]);
  const file = `${EVID}/j13-${dl.suggestedFilename()}`;
  await dl.saveAs(file);
  expect(dl.suggestedFilename()).toMatch(/\.feitex\.json$/);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);

  const ctx2 = await browser.newContext({ locale: 'mk-MK', viewport: { width: 1440, height: 900 } });
  await offline(ctx2);
  const p2 = await ctx2.newPage();
  const w2 = watchPage(p2);
  await openHome(p2);
  await p2.locator('[data-testid="import"] input[type="file"]').setInputFiles(file);
  await expect(p2.getByTestId('import-preview')).toContainText('Имплементација на булови изрази');
  await expect(p2.getByTestId('import-preview')).toContainText('LD2026_LabVezba_br1.pdf');
  await p2.getByTestId('confirm-import').click();
  await expect(p2.getByTestId(`lesson-${ex.id}`)).toBeVisible();
  await p2.getByTestId(`practice-${ex.id}`).click();
  await expect(p2.getByTestId('lesson-panel')).toBeVisible();
  await p2.getByTestId('step-ref').first().click();
  await expect(p2.locator('[data-testid="src-dialog"] [data-testid="pdf-page"][data-ready="1"]')).toBeVisible({ timeout: 30_000 });
  await p2.getByTestId('src-close').click();
  // the imported lab is the same lab: its first steps pass through the interface
  const ex2 = (await storedExercises(p2)).find((e) => e.id === ex.id)!;
  expect(ex2.steps.map((s) => s.id)).toEqual(ex.steps.map((s) => s.id));
  await completeLesson(p2, ex2, { to: chip + 1 });
  expect(w2.errors).toEqual([]);
  expect(w2.external).toEqual([]);
  await ctx2.close();
});
