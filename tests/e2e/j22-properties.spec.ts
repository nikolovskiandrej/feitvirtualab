// Journey 22: a value typed into the properties belongs to the part it was typed for, also when it is left by clicking
// straight on another part (no Enter first).
import { expect, test } from '@playwright/test';
import { clickDoc, openHome, place2d, select2dPart, watchPage } from './helpers';

test('J22 — a typed value goes to its own part when another one is clicked', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await page.getByTestId('new-2d').click();
  const R1 = await place2d(page, 'resistor', { x: -4, y: -4 });
  const R2 = await place2d(page, 'resistor', { x: 4, y: 4 }); // the same value as R1
  const C1 = await place2d(page, 'capacitor', { x: -4, y: 6 });
  const R = page.locator('#p_R');

  await select2dPart(page, R1.part);
  await R.fill('4.7k');
  await clickDoc(page, { x: R2.part.x, y: R2.part.y });
  await expect(page.locator('.refedit')).toHaveValue(R2.part.ref);
  await expect(R).toHaveValue(String(R2.part.params.R));
  await select2dPart(page, R1.part);
  await expect(R).toHaveValue('4.7k');

  // a refused text and its message stay with their part, too
  await R.fill('abc');
  await clickDoc(page, { x: R2.part.x, y: R2.part.y });
  await expect(page.locator('.refedit')).toHaveValue(R2.part.ref);
  await expect(R).toHaveValue(String(R2.part.params.R));
  await expect(page.locator('#p_R_e')).toHaveCount(0);

  // to a part of another kind, and to the empty canvas
  await R.fill('330');
  await clickDoc(page, { x: C1.part.x, y: C1.part.y });
  await expect(page.locator('.refedit')).toHaveValue(C1.part.ref);
  await select2dPart(page, R2.part);
  await expect(R).toHaveValue('330');
  await R.fill('560');
  await clickDoc(page, { x: 12, y: -8 });
  await expect(page.locator('.refedit')).toHaveCount(0);
  await select2dPart(page, R2.part);
  await expect(R).toHaveValue('560');

  // running and saving from the keyboard use the value just typed; the cursor stays in the field
  await R.fill('820');
  await page.keyboard.press('F5');
  await expect(R).toBeFocused();
  await R.press('Escape'); // reverts what is not applied: the value is
  await expect(R).toHaveValue('820');

  // the name of a part is kept in the same way
  await page.locator('.refedit').fill('Rx');
  await clickDoc(page, { x: C1.part.x, y: C1.part.y });
  await expect(page.locator('.refedit')).toHaveValue(C1.part.ref);
  await clickDoc(page, { x: R2.part.x, y: R2.part.y });
  await expect(page.locator('.refedit')).toHaveValue('Rx');
  expect(w.errors).toEqual([]);
});
