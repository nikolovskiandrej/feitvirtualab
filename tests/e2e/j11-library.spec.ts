// J11 — the whole course library through the interface. Every built-in exercise (the 12 labs converted from the
// supplied FEIT sheets and the 6 original lessons) is started from the home screen and completed step by step as a
// learner would: parts placed and wired on the board or in the 2D editor, instruments set, analyses run, readings
// recorded and questions answered; “Провери” must accept every checked step and the lab must end as completed.
// The actions are the exercise's own demonstration data, performed through the UI (tests/e2e/helpers.ts uiAction).
import { expect, test } from '@playwright/test';
import { LIBRARY } from '../../src/lessons/library';
import { checkStep, completeLesson, doStep, expectStep, sleep, startLesson, watchPage } from './helpers';

for (const ex of LIBRARY) {
  test(`J11 — ${ex.id} (${ex.subject} ${ex.number ?? ''}): completed through the interface, every checked step accepted`, async ({ page }) => {
    test.setTimeout(600_000);
    const w = watchPage(page);
    await startLesson(page, ex.id);
    await completeLesson(page, ex);
    await expect(page.getByTestId('lab-done')).toBeVisible();
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}

// Regression (found in the final check): the re-check that the last edit schedules 650 ms ahead also ran after
// “Провери” had accepted the step, and while it ran it disabled the lesson buttons, so a click on “Следен чекор” in
// that moment was lost. Now “Провери” cancels it, and a background re-check never disables a button.
test('J11b — after “Провери” accepts a wiring step, no background re-check disables “Следен чекор”', async ({ page }) => {
  test.setTimeout(180_000);
  const ex = LIBRARY.find((e) => e.id === 'oet-divider')!;
  const k = ex.steps.findIndex((s) => !!s.check && ['place', 'connect', 'power', 'set'].includes(s.kind));
  expect(k).toBeGreaterThanOrEqual(0);
  const w = watchPage(page);
  await startLesson(page, ex.id);
  const ctx = await completeLesson(page, ex, { to: k });
  await expectStep(page, ex.steps[k]);
  await doStep(page, ctx, ex.steps[k]);
  await expect(await checkStep(page)).toHaveClass(/\bok\b/);
  // from now on, note every moment “Следен чекор” or “Провери” is disabled
  await page.evaluate(() => {
    const g = globalThis as unknown as { __disabled: string[] };
    g.__disabled = [];
    const panel = document.querySelector('[data-testid="lesson-panel"]')!;
    new MutationObserver(() => {
      for (const id of ['btn-next', 'btn-check']) if (panel.querySelector(`[data-testid="${id}"][disabled]`)) g.__disabled.push(id);
    }).observe(panel, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
  });
  await sleep(1500);
  expect(await page.evaluate(() => (globalThis as unknown as { __disabled: string[] }).__disabled)).toEqual([]);
  await page.getByTestId('btn-next').click();
  await expectStep(page, ex.steps[k + 1]);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
