// Journey 20: a phone. Other visitors see only their own projects: the author's solved LD-6 is not listed, a wrong
// `?kluc=` does not unlock it (and leaves the address), and its direct link is refused. In the author's browser the
// list comes first on the dashboard, and a lab opens on its guide with the bench above it (m-split), readable
// without sideways scrolling; the Circuit tab shows the whole bench.
import { expect, test } from '@playwright/test';
import { openHome, watchPage } from './helpers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('J20 — phone: only your own projects; a lab reads as its guide under the bench', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await expect(page.getByTestId('empty-recent')).toBeVisible();
  await expect(page.getByTestId('solved-ld6')).toHaveCount(0);
  await page.goto('/?kluc=wrong-key');
  await expect(page.getByTestId('home')).toBeVisible();
  expect(page.url()).not.toContain('kluc');
  await expect(page.getByTestId('solved-ld6')).toHaveCount(0);
  await page.goto('/#/lab/ld-6-resena');
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page.locator('.workbench')).toHaveCount(0);

  await page.evaluate(() => localStorage.setItem('fvl.owner', '1'));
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
  await page.getByTestId('btn-next').click();
  await expect(page.getByTestId('step')).toContainText('2/');

  await page.getByTestId('mtab-canvas').click();
  await expect(wb).not.toHaveClass(/m-split/);
  await expect(page.getByTestId('view-reset')).toBeVisible();
  await page.getByTestId('mtab-right').click();
  await expect(wb).toHaveClass(/m-split/);
  expect(w.errors).toEqual([]);
});
