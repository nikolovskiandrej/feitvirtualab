// Journey 23: the logic and uncertainty tools with input beyond the ordinary: many variables, a map filled from an
// unsuitable expression or by keyboard, a component without a value.
import { expect, test } from '@playwright/test';
import { watchPage } from './helpers';

test('J23a — logic tools: many variables give a message, not a crash or a standstill; the map works by keyboard', async ({ page }) => {
  const w = watchPage(page);
  await page.goto('./#/tools/logic');
  const tool = page.getByTestId('logic-tools');
  const expr = page.getByTestId('lt-expr');
  await expect(tool).toBeVisible();
  await expr.fill('A+B+C+D+E+F+G+H+I+J+K'); // 11 variables: more than the truth table takes
  await expect(tool).toContainText('најмногу 10 променливи');
  await expect(expr).toHaveValue('A+B+C+D+E+F+G+H+I+J+K');
  const t0 = Date.now();
  await expr.fill('A^B^C^D^E^F^G^H^I^J');
  await expect(tool).toContainText('записот е предолг за приказ');
  expect(Date.now() - t0).toBeLessThan(1500); // it took seconds for every typed character
  await expr.fill("(A·B)' + C");
  await expect(page.getByTestId('lt-equiv')).toContainText('✓');

  const fill = page.getByLabel('Израз за пополнување');
  await fill.fill('A·E');
  await page.getByRole('button', { name: 'Пополни од изразот' }).click();
  await expect(tool.getByRole('alert')).toContainText('изразот користи и E');
  await fill.fill('A·B');
  await page.getByRole('button', { name: 'Пополни од изразот' }).click();
  await expect(tool.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('kmap').getByRole('button', { name: 'm12 = 1' })).toBeVisible();
  const cell = page.getByTestId('kmap').getByRole('button', { name: /^m0 = / });
  await cell.focus();
  await page.keyboard.press('Enter');
  await expect(cell).toHaveAttribute('aria-label', 'm0 = 1');
  await page.keyboard.press('Space');
  await expect(cell).toHaveAttribute('aria-label', 'm0 = X');
  expect(w.errors).toEqual([]);
});

test('J23b — uncertainty: a component that cannot be computed is reported, not left out in silence', async ({ page }) => {
  const w = watchPage(page);
  await page.goto('./#/tools/uncertainty');
  await page.getByTestId('unc-readings').fill('5.012, 5.008, 5.015, 5.010'); // commas between the readings are accepted
  await expect(page.getByTestId('unc-typeA')).toContainText('4');
  await expect(page.getByTestId('unc-final')).toBeVisible();
  await page.getByRole('button', { name: /граница/ }).click();
  await expect(page.getByTestId('unc-skipped')).toHaveCount(0);
  const before = await page.getByTestId('unc-final').textContent();
  await page.locator('.brow input').first().fill('abc');
  await expect(page.getByTestId('unc-skipped')).toBeVisible();
  expect(await page.getByTestId('unc-final').textContent()).not.toBe(before);
  expect(w.errors).toEqual([]);
});
