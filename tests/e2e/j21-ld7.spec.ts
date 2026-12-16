// Journey 21: LD-7 (3×3 LED matrix with two CD4017 counters). The solved walkthrough is pinned for the owner after the
// solved LD-6; „Покажи ми“ performs every step and the simulator accepts each one: the matrix lights in the sheet's
// order (the board replays the 3 Hz run in real time), the timing diagram's observed lanes match the expected ones,
// the scope reads f/3 and f/9. On a phone the shared lab link opens the guide with the bench above it, and the timing
// diagram fits the screen.
import { expect, test } from '@playwright/test';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { checkStep, expectStep, openHome, watchPage } from './helpers';

const ex = LESSON_BY_ID['ld-7-resena'];

test('J21 — solved LD-7: pinned after LD-6, every step performed with “Покажи ми”, timing diagram matches', async ({ page }) => {
  test.setTimeout(400_000);
  const w = watchPage(page);
  await page.addInitScript(() => localStorage.setItem('fvl.owner', '1'));
  await openHome(page);
  const pinned = page.getByTestId('solved-ld7');
  await expect(pinned).toContainText('Решена ЛВ 7');
  const pins = page.locator('.recent-list').last().locator('li.pinned');
  await expect(pins.nth(0)).toHaveAttribute('data-testid', 'solved-ld6');
  await expect(pins.nth(1)).toHaveAttribute('data-testid', 'solved-ld7');
  await pinned.getByRole('button').first().click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  await expect(page.getByTestId('mode-demo')).toHaveAttribute('aria-pressed', 'true');

  for (let i = 0; i < ex.steps.length; i++) {
    const step = ex.steps[i];
    await expectStep(page, step);
    if (step.timing) await expect(page.getByTestId('timing')).toBeVisible();
    if (step.demo?.length) {
      await page.getByTestId('btn-demo').click();
      if (i < ex.steps.length - 1) await expect(page.getByTestId('btn-next')).toBeEnabled({ timeout: 120_000 });
    }
    if (i === ex.steps.length - 1) break;
    if (step.id === 'ld7-run') {
      // the 3 Hz run is replayed in real time: the read-out advances and the lit LED moves along the matrix
      const chip = page.getByTestId('play-chip');
      await expect(chip).toBeVisible({ timeout: 60_000 });
      const a = await chip.textContent();
      await page.waitForTimeout(700);
      expect(await chip.textContent()).not.toBe(a);
    }
    if (step.id === 'ld7-timing') {
      // „Провери“ simulates the circuit and draws the observed lanes over the expected ones
      await checkStep(page);
      await expect(page.getByTestId('timing')).toHaveAttribute('data-match', 'true', { timeout: 60_000 });
      await expect(page.getByTestId('timing')).toContainText('се совпаѓаат со листот');
    }
    await page.getByTestId('btn-next').click();
  }
  await expect(page.getByTestId('lab-done')).toBeVisible({ timeout: 120_000 });
  expect(w.errors).toEqual([]);
});

test('J21 — LD-7 on a phone: the shared link opens the guide, the timing diagram fits', async ({ browser }) => {
  test.setTimeout(240_000);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'mk-MK', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const w = watchPage(page);
  await page.goto('/#/lab/ld-7-resena');
  await expect(page.getByTestId('lesson-panel')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.workbench')).toHaveClass(/m-split/);
  const k = ex.steps.findIndex((s) => s.id === 'ld7-plan');
  for (let i = 0; i < k; i++) {
    await expectStep(page, ex.steps[i]);
    if (ex.steps[i].demo?.length) await page.getByTestId('btn-demo').click();
    await expect(page.getByTestId('btn-next')).toBeEnabled({ timeout: 60_000 });
    await page.getByTestId('btn-next').click();
  }
  await expectStep(page, ex.steps[k]);
  const fig = page.getByTestId('timing');
  await expect(fig).toBeVisible();
  const box = (await fig.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(w.errors).toEqual([]);
  await ctx.close();
});
