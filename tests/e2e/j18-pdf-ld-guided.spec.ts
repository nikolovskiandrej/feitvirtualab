// Journey 18: the Logic Design handouts that the library already guides (here LD-5 flip-flops and LD-6 shift
// registers, read-only) become guided NI ELVIS II+ labs when imported as PDFs: nothing is left missing in the review,
// “Отвори вежба” passes the self-test, the steps link to the handout's pages, and the imported LD-6 lab is completed
// through the interface with every checked step accepted.
import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { completeLesson, importPdf, offline, openHome, storedExercises, watchPage } from './helpers';

const DIR = resolve('../materijali/Лабораториски вежби-практикум-20261206');
const LD5 = `${DIR}/LD2026_LabVezba_br5.pdf`;
const LD6 = `${DIR}/LD2026_LabVezba_br6.pdf`;

test.skip(!existsSync(LD5) || !existsSync(LD6), 'course handouts (../materijali) are not available');

async function openFromPdf(page: import('@playwright/test').Page, file: string, title: string) {
  await openHome(page);
  await importPdf(page, file);
  await expect(page.getByTestId('pdf-done')).toBeVisible();
  await page.getByTestId('pdf-review').click();
  await expect(page.getByTestId('review')).toBeVisible();
  await expect(page.getByTestId('review-title')).toHaveText(title);
  await expect(page.getByTestId('row-guided.lesson')).toBeVisible();
  await expect(page.getByTestId('draft-missing')).toHaveCount(0);
  await page.getByTestId('draft-open').click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId('draft-errors')).toHaveCount(0);
}

test('J18 — LD-5 and LD-6 handouts → guided labs; the imported LD-6 lab is completed through the interface', async ({ page }) => {
  test.setTimeout(600_000);
  await offline(page.context());
  const w = watchPage(page);

  await openFromPdf(page, LD5, 'D- флипфлоп и ЈК-флипфлоп');
  await expect(page.getByTestId('step')).toHaveAttribute('data-step', 'ld5-intro');
  await expect(page.getByTestId('step-ref').first()).toContainText('1');

  await openFromPdf(page, LD6, 'Поместувачки регистри (SHIFT REGISTERS)');
  const ex = (await storedExercises(page)).find((e) => /^pdf-ld-6-/.test(e.id))!;
  expect(ex.steps.length).toBe(14);
  expect(ex.sources[0]).toMatchObject({ kind: 'lab-sheet', attachment: 'LD2026_LabVezba_br6.pdf' });
  await completeLesson(page, ex);
  await expect(page.getByTestId('lab-done')).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
