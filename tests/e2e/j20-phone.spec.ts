// Journey 20: a phone. A first visit shows the two solved labs, without any link or account. A shared link to one opens
// it, in “Покажи ми”, with the step buttons above the steps and “Следен чекор” free (the step is performed on the way).
// The list comes first on the dashboard, and a lab opens on its guide with the bench above it (m-split), readable
// without sideways scrolling; the Circuit tab shows the whole bench.
import { expect, test } from '@playwright/test';
import { openHome, watchPage } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('J20 — phone: the solved labs are listed; a lab reads as its guide under the bench', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await expect(page.getByTestId('solved-ld6')).toContainText('Решена ЛВ 6');
  await expect(page.getByTestId('solved-ld7')).toContainText('Решена ЛВ 7');
  await expect(page.getByTestId('recent-item')).toHaveCount(0);
  await page.goto('/#/lab/ld-6-resena');
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  await expect(page.getByTestId('mode-demo')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('btn-copy-link')).toHaveAttribute('data-link', /#\/lab\/ld-6-resena$/);
  const actions = (await page.locator('.lesson-actions').boundingBox())!;
  const steps = (await page.locator('ol.steps').boundingBox())!;
  const article = (await page.getByTestId('step').boundingBox())!;
  expect(actions.y).toBeLessThan(steps.y);
  expect(steps.y).toBeLessThan(article.y);
  for (let k = 2; k <= 4; k++) {
    await expect(page.getByTestId('btn-next')).toBeEnabled({ timeout: 90_000 });
    await page.getByTestId('btn-next').click();
    await expect(page.getByTestId('step')).toContainText(`${k}/`, { timeout: 90_000 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.goto('/');
  const pinned = page.getByTestId('solved-ld6');
  await expect(pinned).toBeVisible();
  const listTop = (await page.locator('.card.recent').boundingBox())!.y;
  const pdfTop = (await page.locator('.pdf-import').boundingBox())!.y;
  expect(listTop).toBeLessThan(pdfTop);

  await pinned.getByRole('button').first().click();
  const wb = page.locator('.workbench');
  await expect(wb).toHaveClass(/m-split/);
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  const bench = (await page.locator('.workbench .center').boundingBox())!;
  const guide = (await page.locator('.workbench .right').boundingBox())!;
  expect(bench.height).toBeGreaterThan(200);
  expect(guide.y).toBeGreaterThanOrEqual(bench.y + bench.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // the attempt opened from the link above is resumed (step 4); „Следен чекор“ goes on to step 5
  await expect(page.getByTestId('step')).toContainText('4/');
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('step')).toContainText('5/', { timeout: 90_000 });

  await page.getByTestId('mtab-canvas').click();
  await expect(wb).not.toHaveClass(/m-split/);
  await expect(page.getByTestId('view-reset')).toBeVisible();
  await page.getByTestId('mtab-right').click();
  await expect(wb).toHaveClass(/m-split/);
  expect(w.errors).toEqual([]);
});
