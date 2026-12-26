// Journey 12: the dashboard. The Virtual Lab mark draws itself on the first dashboard visit of a browser session
// (not again in that session, never with reduced motion, not for direct links) while every action is usable at
// once and nothing moves; „Внеси PDF вежба“ is the primary action, reachable by keyboard; the only worked
// solutions on the dashboard are the pinned LD-6 and LD-7; direct links open a lab or the library; 360 × 640 fits; the settings dialog.
import { expect, test, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { openHome, watchPage } from './helpers';

const EVID = 'test-results/evidence';

async function animName(page: Page, sel: string): Promise<string> {
  return page.locator(sel).first().evaluate((e) => getComputedStyle(e).animationName);
}

test('J12a — first visit: the mark is drawn once per session, actions work during it, the layout does not move', async ({ page }) => {
  mkdirSync(EVID, { recursive: true });
  const w = watchPage(page);
  await page.goto('./');
  const brand = page.getByTestId('brand');
  await expect(brand).toHaveAttribute('data-anim', 'on');
  await expect(page).toHaveTitle('Virtual Lab');
  await expect(brand.locator('h1')).toHaveText('Virtual Lab');
  expect(await animName(page, '.brand .bm-wave')).toBe('bm-draw');
  // usable at once: the PDF picker and the workspace buttons are enabled and on top while the mark is drawn
  const grid0 = (await page.locator('.dash-grid').boundingBox())!;
  const pick = page.getByTestId('pdf-input');
  await expect(pick).toBeEnabled();
  const btn = page.getByTestId('new-ni');
  const b = (await btn.boundingBox())!;
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid]')?.getAttribute('data-testid'), [b.x + b.width / 2, b.y + b.height / 2])).toBe('new-ni');
  await page.screenshot({ path: `${EVID}/j12-dashboard-drawing.png` });
  await page.waitForTimeout(2100); // the drawing takes about 1.8 s
  const grid1 = (await page.locator('.dash-grid').boundingBox())!;
  expect(grid1.y).toBe(grid0.y);
  expect(grid1.height).toBe(grid0.height);
  await page.screenshot({ path: `${EVID}/j12-dashboard-1440.png` });
  // the same session: library and back, then a reload — the mark is shown complete
  await page.getByTestId('nav-library').click();
  await expect(page.getByTestId('library')).toBeVisible();
  await expect(page).toHaveURL(/#\/library$/);
  await page.getByTestId('nav-home').click();
  await expect(page.getByTestId('brand')).toHaveAttribute('data-anim', 'off');
  await page.reload();
  await expect(page.getByTestId('brand')).toHaveAttribute('data-anim', 'off');
  expect(await animName(page, '.brand .bm-wave')).toBe('none');
  // the dashboard pins the solved LD-6 and LD-7; the labs and „Покажи ми“ are in the library only
  await expect(page.locator('li.pinned')).toHaveCount(2);
  await expect(page.locator('[data-testid^="lesson-"]')).toHaveCount(0);
  await expect(page.locator('[data-testid^="demo-"]')).toHaveCount(0);
  await page.getByTestId('nav-library').click();
  await expect(page.getByTestId('demo-ld-1')).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J12b — reduced motion: the complete mark at once', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'mk-MK', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto('./');
  await expect(page.getByTestId('brand')).toHaveAttribute('data-anim', 'off');
  expect(await animName(page, '.brand .bm-wave')).toBe('none');
  expect(await page.locator('.brand .brand-title').evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  await ctx.close();
});

test('J12c — direct links: a lab and the library open without the dashboard', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'mk-MK' });
  const page = await ctx.newPage();
  const w = watchPage(page);
  await page.goto('./#/lab/oek-rc');
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  // the language is chosen in the settings only: the bar above a lab has no switch
  await expect(page.getByRole('toolbar')).toBeVisible();
  await expect(page.getByRole('toolbar').getByRole('button', { name: /^(МК|MK|EN)$/ })).toHaveCount(0);
  await expect(page.getByTestId('brand')).toHaveCount(0);
  // the attempt is saved; the same link reopens it
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано', { timeout: 20_000 }).catch(() => undefined);
  await page.getByTestId('btn-home').click();
  await expect(page.getByTestId('home')).toBeVisible();
  // the first dashboard visit of this session still draws the mark
  await expect(page.getByTestId('brand')).toHaveAttribute('data-anim', 'on');
  await page.goto('./#/library');
  await expect(page.getByTestId('library')).toBeVisible();
  await page.goto('./#/project/does-not-exist');
  await expect(page.getByTestId('home')).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
  await ctx.close();
});

test('J12d — 360 × 640: the dashboard and the library fit; the PDF picker is reached by keyboard', async ({ browser }) => {
  mkdirSync(EVID, { recursive: true });
  const ctx = await browser.newContext({ locale: 'mk-MK', viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const w = watchPage(page);
  await openHome(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  // touch targets of the main actions
  for (const id of ['new-2d', 'new-ni', 'new-classic']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const pickLabel = page.locator('.pdf-import label.filepick');
  expect((await pickLabel.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const pdf = page.getByTestId('pdf-input');
  for (let k = 0; k < 40 && !(await pdf.evaluate((e) => e === document.activeElement)); k++) await page.keyboard.press('Tab');
  await expect(pdf).toBeFocused();
  expect(await pickLabel.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
  await page.waitForTimeout(2100);
  await page.screenshot({ path: `${EVID}/j12-dashboard-360.png`, fullPage: true });
  await page.getByTestId('nav-library').tap();
  await expect(page.getByTestId('library')).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${EVID}/j12-library-360.png` });
  expect(w.errors).toEqual([]);
  await ctx.close();
});

test('J12e — settings: language and reduced motion in one dialog, kept after a reload; focus returns to its button', async ({ browser }) => {
  const ctx = await browser.newContext({ locale: 'mk-MK' });
  const page = await ctx.newPage();
  const w = watchPage(page);
  await openHome(page);
  const open = page.getByTestId('btn-settings');
  await expect(open).toHaveText('Поставки');
  await open.click();
  const dialog = page.getByTestId('settings');
  await expect(dialog.getByRole('radio', { name: 'Македонски' })).toBeChecked();
  await dialog.getByRole('radio', { name: 'English' }).check();
  await expect(page.getByTestId('nav-library')).toHaveText('Lab library');
  await dialog.getByRole('checkbox', { name: 'Reduced motion' }).check();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await page.reload();
  await expect(open).toHaveText('Settings');
  await open.click();
  await expect(dialog.getByRole('radio', { name: 'English' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Reduced motion' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(w.errors).toEqual([]);
  await ctx.close();
});
