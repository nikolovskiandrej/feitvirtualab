// Journey 24: editing in the authoring tool. What the author types belongs to the row it was typed in, nothing typed
// is lost in silence, and a malformed check in the JSON field does not take the editor down.
import { expect, test, type Page } from '@playwright/test';
import { openHome, watchPage } from './helpers';

async function newLab(page: Page): Promise<void> {
  await openHome(page);
  await page.getByTestId('go-authoring').click();
  await page.getByTestId('auth-new').click();
}

test('J24a — lists: commas can be typed, a deleted row leaves nothing behind, new ids are free', async ({ page }) => {
  const w = watchPage(page);
  await newLab(page);

  // two parts; the first is deleted: the remaining row shows (and keeps) its own value
  await page.getByTestId('auth-tab-parts').click();
  const add = page.getByRole('button', { name: '+ дел' });
  const params = page.getByPlaceholder('R=1k');
  await add.click();
  await add.click();
  await params.nth(0).fill('R=1k');
  await params.nth(1).fill('R=2k');
  await params.nth(1).blur();
  await page.locator('.auth-sec').getByRole('button', { name: '×' }).first().click();
  await expect(params).toHaveCount(1);
  await expect(params).toHaveValue('R=2k');
  const role = page.getByRole('button', { name: '+ улога' });
  await role.click();
  await role.click();
  await page.locator('.auth-sec').getByRole('button', { name: '×' }).nth(1).click();
  await role.click();

  // choices with several correct answers, typed as they are
  await page.getByTestId('auth-tab-questions').click();
  const q = page.locator('.qedit');
  await page.getByRole('button', { name: '+ прашање' }).click();
  await q.locator('select').first().selectOption('choice');
  await q.locator('textarea').first().fill('a: Прво\nb: Второ\nc: Трето');
  const correct = q.locator('label', { hasText: 'Точни' }).locator('input');
  await correct.click();
  await page.keyboard.type('a, c');
  await expect(correct).toHaveValue('a, c');
  await correct.blur();
  // variables of an expression
  await page.getByRole('button', { name: '+ прашање' }).click();
  await q.nth(1).locator('select').first().selectOption('expr');
  const vars = q.nth(1).locator('label', { hasText: 'vars' }).locator('input');
  await vars.click();
  await page.keyboard.type('A,B');
  await expect(vars).toHaveValue('A,B');
  await q.nth(1).locator('input.mono').fill('A·B');
  // the first question goes; a new one gets an id of its own
  await q.first().getByRole('button', { name: '×' }).click();
  await page.getByRole('button', { name: '+ прашање' }).click();
  await expect(q).toHaveCount(2);

  // hints belong to their step also after the step before them is deleted
  await page.getByTestId('auth-tab-steps').click();
  await page.getByRole('button', { name: '+ чекор' }).click();
  const hints = page.getByTestId('auth-step').locator('.trinput', { hasText: 'Совети' }).locator('textarea');
  await hints.nth(0).fill('совет на вториот');
  await page.locator('.steplist button').first().click();
  await hints.nth(0).fill('совет на првиот');
  await page.getByRole('button', { name: 'Избриши чекор' }).click();
  await expect(hints.nth(0)).toHaveValue('совет на вториот');

  await page.getByTestId('auth-tab-check').click();
  await expect(page.getByTestId('auth-check')).not.toContainText('duplicate');
  expect(w.errors).toEqual([]);
});

test('J24b — a check without its fields stays in the JSON editor instead of breaking the page', async ({ page }) => {
  const w = watchPage(page);
  await newLab(page);
  await page.getByTestId('auth-tab-steps').click();
  const editor = page.locator('.checkeditor');
  for (const bad of ['{"kind":"param","role":"R1"}', '{"kind":"measure","q":"V"}', '{"kind":"connected"}', '{"kind":"connected","a":5,"b":null}', '[1]', '7']) {
    await editor.locator('select').first().selectOption('json');
    await editor.locator('textarea').fill(bad);
    await editor.locator('textarea').blur();
    await expect(page.getByTestId('auth-step')).toBeVisible();
    await expect(editor.locator('textarea')).toBeVisible();
  }
  await page.getByTestId('auth-tab-check').click();
  await expect(page.getByTestId('auth-selftest')).toBeDisabled();
  expect(w.errors).toEqual([]);
});

test('J24c — unsaved work in a lab: asked before it is dropped, kept over a reload and a visit to another screen', async ({ page }) => {
  const w = watchPage(page);
  await newLab(page);
  const title = page.locator('.trinput', { has: page.locator('.lbl', { hasText: /^Наслов$/ }) }).locator('input').first();
  const back = page.getByRole('button', { name: '← Мои вежби' });
  await title.fill('Недовршена вежба');
  await page.reload();
  await expect(title).toHaveValue('Недовршена вежба');
  await page.getByTestId('btn-home').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('go-authoring').click();
  await expect(title).toHaveValue('Недовршена вежба');
  // leaving asks; staying keeps, dropping drops
  await back.click();
  await page.getByRole('button', { name: 'Продолжи со уредување' }).click();
  await expect(title).toHaveValue('Недовршена вежба');
  await back.click();
  await page.getByRole('button', { name: 'Отфрли ги промените' }).click();
  await expect(page.getByTestId('auth-new')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('auth-new')).toBeVisible();
  // a saved lab is left without a question
  await page.getByTestId('auth-new').click();
  await title.fill('Готова вежба');
  await page.getByTestId('auth-save').click();
  await expect(page.getByRole('status').filter({ hasText: 'Зачувано' })).toBeVisible();
  await back.click();
  await expect(page.getByTestId('authoring')).toContainText('Готова вежба');
  // another lab does not take its place through the same id
  await page.getByRole('button', { name: 'Уреди' }).click();
  const id = await page.locator('.auth-sec input').first().inputValue();
  await back.click();
  await page.getByTestId('auth-new').click();
  await title.fill('Друга вежба');
  await page.locator('.auth-sec input').first().fill(id);
  await page.getByTestId('auth-save').click();
  await expect(page.getByRole('status').filter({ hasText: 'веќе го користи' })).toBeVisible();
  expect(w.errors).toEqual([]);
});
