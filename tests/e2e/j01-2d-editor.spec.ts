// Journey 1: a new 2D schematic drawn from library parts with real pointer input, measured, edited, undone and
// exported. Expected values are derived by hand (voltage divider), not taken from the application.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { label2d, measRow, parseShown, pinAt, place2d, select2dPart, setPartParam, waitFresh, watchPage, wire2d, openHome } from './helpers';

test('J1 — draw, measure, change, undo and export a 2D circuit', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await page.getByTestId('new-2d').click();
  await expect(page.locator('.empty-hint')).toBeVisible(); // empty state explains what to do

  // search the library
  await page.getByTestId('lib-search').fill('отпор');
  await expect(page.getByTestId('lib-resistor')).toBeVisible();
  await expect(page.getByTestId('lib-vdc')).toHaveCount(0);
  await page.getByTestId('lib-search').fill('');

  // 10 V source, R1 = R2 = 1 kΩ divider
  const V1 = await place2d(page, 'vdc', { x: -8, y: 0 }, 0, false, { V: '10' });
  const R1 = await place2d(page, 'resistor', { x: -2, y: -6 });
  const R2 = await place2d(page, 'resistor', { x: 4, y: 0 }, 1);
  const G = await place2d(page, 'ground', { x: -8, y: 6 });
  await wire2d(page, pinAt(V1.part, '+'), pinAt(R1.part, '1'));
  await wire2d(page, pinAt(R1.part, '2'), pinAt(R2.part, '1'));
  await wire2d(page, pinAt(R2.part, '2'), pinAt(V1.part, '-'));
  await wire2d(page, pinAt(V1.part, '-'), pinAt(G.part, 'G'));
  await label2d(page, pinAt(R2.part, '1'), 'MID');
  await expect(page.locator('.empty-hint')).toHaveCount(0);

  // automatic DC operating point: 10 V · 1k / (1k + 1k) = 5 V
  await waitFresh(page);
  expect(parseShown(await measRow(page, 'V(MID)'))).toBeCloseTo(5, 4);
  // the node voltage is also drawn on the schematic
  await expect(page.locator('[data-testid="schematic"] g.vtag:not(.stale)', { hasText: /^\s*5\.00\s*V\s*$/ }).first()).toBeVisible();

  // R3 = 1 kΩ across R2: 10 · 500 / 1500 = 3.3333 V
  const R3 = await place2d(page, 'resistor', { x: 8, y: 0 }, 1);
  await wire2d(page, pinAt(R2.part, '1'), pinAt(R3.part, '1'));
  await wire2d(page, pinAt(R2.part, '2'), pinAt(R3.part, '2'));
  await waitFresh(page);
  expect(parseShown(await measRow(page, 'V(MID)'))).toBeCloseTo(10 / 3, 3);

  // parameter change: R1 = 2 kΩ → 10 · 500 / 2500 = 2 V
  await select2dPart(page, R1.part);
  await setPartParam(page, 'R', '2k');
  await waitFresh(page);
  expect(parseShown(await measRow(page, 'V(MID)'))).toBeCloseTo(2, 4);

  // invalid input is rejected without changing the circuit
  await setPartParam(page, 'R', 'abc');
  await expect(page.locator('#p_R_e')).toBeVisible();
  await page.locator('#p_R').press('Escape');

  // undo the parameter change → back to 3.3333 V
  await page.getByTestId('btn-undo').click();
  await waitFresh(page);
  expect(parseShown(await measRow(page, 'V(MID)'))).toBeCloseTo(10 / 3, 3);
  await page.getByTestId('btn-redo').click();
  await waitFresh(page);
  expect(parseShown(await measRow(page, 'V(MID)'))).toBeCloseTo(2, 4);

  // export the project file and inspect it
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('btn-export').click()]);
  const file = JSON.parse(readFileSync((await dl.path())!, 'utf8'));
  expect(file.format).toBe('feit-vlab.project-file');
  const doc = file.project.doc;
  expect(doc.parts.map((p: { type: string }) => p.type).sort()).toEqual(['ground', 'resistor', 'resistor', 'resistor', 'vdc']);
  expect(doc.parts.find((p: { ref: string }) => p.ref === R1.ref).params.R).toBe('2k');
  expect(doc.labels.map((l: { name: string }) => l.name)).toEqual(['MID']);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
