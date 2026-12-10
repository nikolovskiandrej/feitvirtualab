// Journey 19: the solved LD-6 walkthrough is pinned first in the dashboard's project list. It opens in “Покажи ми”
// mode with no questions; pressing “Покажи ми” on every step performs it and the simulator accepts it, up to the
// end of the lab; back on the dashboard the same pinned entry resumes the saved attempt (no duplicate in the list).
// It is the author's own: listed only in a browser unlocked with the private link (owner.ts; here the flag is set).
import { expect, test } from '@playwright/test';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { expectStep, openHome, watchPage } from './helpers';

const ex = LESSON_BY_ID['ld-6-resena'];

test('J19 — solved LD-6: pinned first among the projects, followed step by step with “Покажи ми”', async ({ page }) => {
  test.setTimeout(300_000);
  const w = watchPage(page);
  await page.addInitScript(() => localStorage.setItem('fvl.owner', '1'));
  await openHome(page);
  const pinned = page.getByTestId('solved-ld6');
  await expect(pinned).toContainText('Решена ЛВ 6');
  await expect(page.locator('.recent-list').last().locator('li').first()).toHaveAttribute('data-testid', 'solved-ld6');
  await pinned.getByRole('button').first().click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  await expect(page.getByTestId('mode-demo')).toHaveAttribute('aria-pressed', 'true');

  for (let i = 0; i < ex.steps.length; i++) {
    const step = ex.steps[i];
    await expectStep(page, step);
    await expect(page.locator('[data-testid="step"] .question, [data-testid^="q-"], [data-testid^="sol-"]')).toHaveCount(0);
    if (step.demo?.length) {
      await page.getByTestId('btn-demo').click();
      if (i === ex.steps.length - 1) break;
      await expect(page.getByTestId('btn-next')).toBeEnabled({ timeout: 90_000 });
    }
    await page.getByTestId('btn-next').click();
  }
  await expect(page.getByTestId('lab-done')).toBeVisible({ timeout: 90_000 });

  await page.getByTestId('btn-home').click();
  await expect(pinned).toContainText(`${ex.steps.length}/${ex.steps.length}`);
  await expect(page.getByTestId('recent-item')).toHaveCount(0);

  // „Од почеток“: a finished lab goes back to step 1 with nothing done (it asks once before it clears the work)
  await pinned.getByRole('button').first().click();
  const restart = page.getByTestId('lab-done').getByTestId('btn-restart');
  await restart.click();
  await expect(restart).toContainText('Сигурно');
  await restart.click();
  await expect(page.getByTestId('lab-done')).toHaveCount(0);
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  await expectStep(page, ex.steps[0]);
  await page.getByTestId('btn-home').click();
  await expect(pinned).not.toContainText(`${ex.steps.length}/${ex.steps.length}`);
  await expect(page.getByTestId('recent-item')).toHaveCount(0);
  expect(w.errors).toEqual([]);
});
