// Journey 5: the same LD-1 guide with deliberate wiring faults. A missing ground connection of the 7400 and a wire
// in the wrong hole must each produce a localized failure naming the pin; correcting the wiring (adding the wire,
// then moving the wrong end with the wire handle) must pass.
import { expect, test } from '@playwright/test';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { benchSelectTool, checkStep, clickHole, clickOwnPoint, completeLesson, expectStep, newReplay, startLesson, svgToScreen, uiAction, holeXY, watchPage } from './helpers';

test('J5 — missing rail connection and wrong pin are diagnosed, the corrections pass', async ({ page }) => {
  const w = watchPage(page);
  const ex = LESSON_BY_ID['ld-1'];
  const idx = ex.steps.findIndex((s) => s.id === 'ld1-supply');
  await startLesson(page, 'ld-1');
  const ctx = await completeLesson(page, ex, { to: idx });
  // completeLesson used its own role map; continue with a fresh one for the remaining actions
  const c2 = newReplay(ex);
  for (const [k, v] of ctx.roles) c2.roles.set(k, v);
  const step = ex.steps[idx];
  await expectStep(page, step);
  const [vcc, gnd] = step.demo as Array<{ op: 'wire'; a: string; b: string }>;
  expect(gnd.a).toBe('A:d16'); // pin 7 of a DIP-14 whose pin 1 is in e10

  // 1) only VCC wired: the ground connection of pin 7 is missing
  await uiAction(page, c2, vcc);
  let wwn = await checkStep(page);
  await expect(wwn).toHaveClass(/\bbad\b/);
  const missing = await wwn.innerText();
  expect(missing).toMatch(/7/);
  expect(missing).toMatch(/GND|маса/);
  // the pin is also marked on the board
  await expect(page.locator('[data-testid="board-view"] circle.target').first()).toBeVisible();

  // 2) wrong pin: ground wire into d15 (pin 6) instead of d16 (pin 7)
  await uiAction(page, c2, { op: 'wire', a: 'A:d15', b: gnd.b });
  wwn = await checkStep(page);
  await expect(wwn).toHaveClass(/\bbad\b/);
  const wrong = await wwn.innerText();
  expect(wrong).toMatch(/7/);

  // 3) correction: select the wrong wire, grab its d15 end with the handle and drop it into d16
  await benchSelectTool(page);
  const wire = page.locator('[data-testid="board-view"] g.bwire[data-a="A:d15"]');
  await clickOwnPoint(page, wire, '.win');
  await expect(wire).toHaveClass(/sel/);
  const handle = await svgToScreen(page.locator('[data-testid="board-view"] path.holes'), holeXY('ni-elvis-2plus', 'A:d15'));
  await page.mouse.click(handle.x, handle.y);
  await clickHole(page, 'ni-elvis-2plus', 'A:d16');
  await expect(page.locator('[data-testid="board-view"] g.bwire[data-a="A:d16"]')).toHaveCount(1);
  wwn = await checkStep(page);
  await expect(wwn, await wwn.innerText()).toHaveClass(/\bok\b/);

  test.info().annotations.push({ type: 'missing-ground message', description: missing.replace(/\s+/g, ' ').slice(0, 300) }, { type: 'wrong-pin message', description: wrong.replace(/\s+/g, ' ').slice(0, 300) });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
