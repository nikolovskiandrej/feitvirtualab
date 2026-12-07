// Journey 4: a Logic Design bench lab completed from an unpowered NI ELVIS II+ board through real UI input:
// supply rails, DIP orientation and pin 1, chip supply, inputs, power, DMM, LED with resistor, recorded tables,
// FGEN/scope and the CMOS stage — every step checked by the lesson engine.
import { expect, test } from '@playwright/test';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { completeLesson, startLesson, watchPage } from './helpers';

test('J4 — LD-1 completed on the NI ELVIS II+ board from an unpowered start', async ({ page }) => {
  const w = watchPage(page);
  const ex = LESSON_BY_ID['ld-1'];
  await startLesson(page, 'ld-1');
  // the board starts unpowered
  await page.getByTestId('view-board').click();
  await expect(page.locator('.canvas-hud .pill.off')).toBeVisible();
  await completeLesson(page, ex);
  await expect(page.getByTestId('lab-done')).toBeVisible();
  expect(w.external, 'no external requests').toEqual([]);
  expect(w.errors, 'no console errors').toEqual([]);
});
