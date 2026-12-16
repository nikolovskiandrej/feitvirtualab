// Journey 8: the authoring workflow from a lab document to a learner session and back out as a file.
// An author attaches the sheet (a PDF and a picture, generated here: no course material is used), inspects them in
// the local preview, pastes the sheet's text and turns its numbered lines into steps, adds a starting circuit,
// roles, a question, deterministic checks and “Show me” actions, self-tests every step, runs the lab in a fresh
// learner session and exports it with the picture only. A second, empty browser profile imports the file and a
// learner completes the lab there. Expected values: 10 V · R2/(R1 + R2) = 5 V, then 7.5 V with R2 = 3 kΩ.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { PartInst } from '../../src/circuit/doc';
import { checkStep, label2d, openHome, pinAt, place2d, select2dPart, setPartParam, waitFresh, watchPage, wire2d, withProps } from './helpers';

const LAB_ID = 'oet-divider-sheet-test';

function tinyPdf(text: string): string {
  const stream = `BT /F1 14 Tf 20 150 Td (${text}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${out}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

/** a small drawing of the divider, rendered by the browser's canvas */
async function pngOfDivider(page: Page): Promise<Uint8Array> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 100;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 160, 100);
    g.strokeStyle = '#000';
    g.strokeRect(20, 20, 30, 12);
    g.strokeRect(90, 40, 12, 30);
    g.beginPath();
    g.moveTo(10, 26);
    g.lineTo(20, 26);
    g.moveTo(50, 26);
    g.lineTo(96, 26);
    g.lineTo(96, 40);
    g.stroke();
    g.fillStyle = '#000';
    g.fillText('MID', 104, 30);
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

const trIn = (page: Page, label: string) => page.locator('.trinput', { has: page.locator('.lbl', { hasText: new RegExp(`^${label}$`) }) });

async function fillTr(page: Page, label: string, mk: string, en: string): Promise<void> {
  const t = trIn(page, label);
  await t.locator('input, textarea').nth(0).fill(mk);
  await t.locator('input, textarea').nth(1).fill(en);
}

async function setJson(page: Page, labelStart: string, value: unknown): Promise<void> {
  const field = page.locator('[data-testid="auth-step"] label.jsonfield', { hasText: labelStart }).first().locator('textarea');
  await field.fill(JSON.stringify(value));
  await field.blur();
}

async function setCheckJson(page: Page, value: unknown): Promise<void> {
  const step = page.getByTestId('auth-step');
  await step.locator('.checkeditor select').first().selectOption('json');
  const field = step.locator('.checkeditor label.jsonfield textarea');
  await field.fill(JSON.stringify(value));
  await field.blur();
}

/** the learner's part of the lab: run, measure, change R2, answer (as a learner, not from the demo) */
async function learnerRun(page: Page, R2: PartInst): Promise<void> {
  const next = () => page.getByTestId('btn-next').click();
  await expect(page.getByTestId('step')).toHaveAttribute('data-step', 's1');
  await next();
  await expect(page.getByTestId('step')).toHaveAttribute('data-step', 'x2');
  let wwn = await checkStep(page);
  await expect(wwn, await wwn.innerText()).toHaveClass(/\bok\b/); // the DC operating point runs by itself
  await next();
  await expect(page.getByTestId('step')).toHaveAttribute('data-step', 'x3');
  wwn = await checkStep(page);
  await expect(wwn).toHaveClass(/\bbad\b/); // R2 is still 1 kΩ
  await select2dPart(page, R2);
  await withProps(page, () => setPartParam(page, 'R', '3k'));
  await waitFresh(page);
  wwn = await checkStep(page);
  await expect(wwn, await wwn.innerText()).toHaveClass(/\bok\b/);
  await next();
  await expect(page.getByTestId('step')).toHaveAttribute('data-step', 'x4');
  // the guide shows the question with its solution (no answer field since 0.3.3); the check answers with it
  const solution = page.getByTestId('step').getByRole('region', { name: 'Решение' });
  await expect(solution).toContainText('Колку изнесува');
  await expect(page.locator('#q-q1')).toHaveCount(0);
  wwn = await checkStep(page);
  await expect(wwn, await wwn.innerText()).toHaveClass(/\bok\b/);
  await expect(page.getByTestId('lab-done')).toBeVisible();
}

test('J8 — author a lab from a document, self-test, run it as a learner, export, import in a fresh profile', async ({ page, browser }) => {
  const w = watchPage(page);
  await openHome(page);
  const png = await pngOfDivider(page);
  const pdf = tinyPdf('Divider test sheet');

  // the starting circuit, built in an ordinary 2D project
  await page.getByTestId('new-2d').click();
  const V1 = await place2d(page, 'vdc', { x: -8, y: 0 }, 0, false, { V: '10' });
  const R1 = await place2d(page, 'resistor', { x: -2, y: -6 });
  const R2 = await place2d(page, 'resistor', { x: 4, y: 0 }, 1);
  const G = await place2d(page, 'ground', { x: -8, y: 6 });
  await wire2d(page, pinAt(V1.part, '+'), pinAt(R1.part, '1'));
  await wire2d(page, pinAt(R1.part, '2'), pinAt(R2.part, '1'));
  await wire2d(page, pinAt(R2.part, '2'), pinAt(V1.part, '-'));
  await wire2d(page, pinAt(V1.part, '-'), pinAt(G.part, 'G'));
  await label2d(page, pinAt(R2.part, '1'), 'MID');
  await waitFresh(page);
  await expect(page.getByText('✓ Зачувано')).toBeVisible();
  await page.getByTestId('btn-home').click();

  // ── authoring ──
  await page.getByTestId('go-authoring').click();
  await page.getByTestId('auth-new').click();
  await page.getByRole('textbox', { name: 'id', exact: true }).fill(LAB_ID);
  await page.getByLabel('Предмет').selectOption('OET');
  await fillTr(page, 'Наслов', 'Делител од лабораториски лист (тест)', 'Divider from a lab sheet (test)');
  await page.getByRole('button', { name: '+ извор' }).click();
  await page.getByPlaceholder('документ (име или патека)').fill('test-sheet.pdf');
  await page.getByPlaceholder('стр./слика').fill('стр. 1');

  // attachments: inspect the sheet locally
  await page.getByTestId('auth-tab-att').click();
  const attach = page.getByTestId('auth-attach-input');
  await attach.setInputFiles({ name: 'test-sheet.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf, 'utf8') });
  await attach.setInputFiles({ name: 'schematic.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  const list = page.locator('[data-testid="auth-attachments"] ul.attlist > li');
  await expect(list).toHaveCount(2);
  await list.filter({ hasText: 'schematic.png' }).locator('button.linkish').click();
  const img = page.locator('[data-testid="auth-preview"] img');
  await expect(img).toBeVisible();
  expect(await img.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(160);
  await list.filter({ hasText: 'test-sheet.pdf' }).locator('button.linkish').click();
  await expect(page.locator('[data-testid="auth-preview"] iframe')).toHaveAttribute('src', /^blob:/);
  await expect(list.filter({ hasText: 'test-sheet.pdf' })).toContainText('application/pdf');
  // an unsupported type is refused with a message, nothing is stored
  await attach.setInputFiles({ name: 'macro.html', mimeType: 'text/html', buffer: Buffer.from('<script>alert(1)</script>', 'utf8') });
  await expect(page.locator('[data-testid="auth-attachments"] p.err')).toContainText('не е дозволен');
  await expect(list).toHaveCount(2);
  // the sheet's text → numbered lines → candidate steps
  const sheet = ['Вежба: делител на напон', '1. Пуштете работна точка и измерете го напонот на MID.', '2. Сменете ја R2 на 3 kΩ и измерете повторно.', '3. Пресметајте го новиот напон на MID.', 'Крај.'].join('\n');
  await page.getByLabel('Залепете текст од упатството').fill(sheet);
  await page.getByRole('button', { name: 'Зачувај го текстот како прилог' }).click();
  await expect(list).toHaveCount(3);
  await list.filter({ hasText: '.txt' }).locator('button.linkish').click();
  await expect(page.locator('[data-testid="auth-preview"] pre')).toContainText('Сменете ја R2');
  await page.getByRole('button', { name: 'Предложи чекори од нумерираните редови' }).click();
  await expect(page.locator('.cands li')).toHaveCount(3);
  await page.getByRole('button', { name: 'Додади ги како чекори' }).click();
  await expect(page.getByTestId('auth-tab-steps')).toHaveText(/\(4\)/);
  // only the picture goes into the export
  await page.getByTestId('auth-tab-att').click();
  await list.filter({ hasText: 'schematic.png' }).getByLabel('вклучи во извоз').check();

  // starting state and roles from the saved project
  await page.getByTestId('auth-tab-setup').click();
  await page.locator('.auth-sec ul.recent-list li').first().getByRole('button', { name: 'како почетна' }).click();
  await expect(page.locator('.auth-sec p').first()).toContainText(/2D — 4 \/ \d+/);
  await page.getByTestId('auth-tab-parts').click();
  await page.getByRole('button', { name: 'Предложи улоги од почетната состојба/референцата' }).click();
  const roleInputs = page.locator('.auth-sec input[size="6"]');
  expect(await roleInputs.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['V1', 'R1', 'R2', 'GND1']);

  // one numeric question
  await page.getByTestId('auth-tab-questions').click();
  await page.getByRole('button', { name: '+ прашање' }).click();
  const q = page.locator('fieldset.qedit').first();
  await q.getByPlaceholder('=', { exact: true }).fill('7.5');
  await q.getByPlaceholder('±rel').fill('0.02');
  await q.getByLabel('одговор за „Покажи ми“').fill('7.5');
  await fillTr(page, 'Прашање', 'Колку изнесува V(MID) со R2 = 3 kΩ?', 'What is V(MID) with R2 = 3 kΩ?');

  // deterministic steps
  await page.getByTestId('auth-tab-steps').click();
  const steps = page.locator('ol.steplist > li button.linkish');
  const kind = page.getByTestId('auth-step').locator('label', { hasText: /^\s*вид/ }).locator('select');
  await steps.nth(1).click();
  await kind.selectOption('measure');
  await setCheckJson(page, { kind: 'measure', q: 'V', at: { signal: 'MID' }, expect: { value: 5, tolRel: 0.01 }, analysis: 'op' });
  await setJson(page, '„Покажи ми“', [{ op: 'analysis', kind: 'op' }]);
  await fillTr(page, 'Зошто \\(објаснување\\)', 'Без товар: 10 V · R2/(R1 + R2).', 'Unloaded: 10 V · R2/(R1 + R2).');
  await steps.nth(2).click();
  await kind.selectOption('set');
  await setCheckJson(page, { kind: 'all', checks: [{ kind: 'param', role: 'R2', key: 'R', cond: { min: 2990, max: 3010 } }, { kind: 'measure', q: 'V', at: { signal: 'MID' }, expect: { value: 7.5, tolRel: 0.01 }, analysis: 'op' }] });
  await setJson(page, '„Покажи ми“', [{ op: 'param', role: 'R2', key: 'R', value: '3k' }]);
  await steps.nth(3).click();
  await kind.selectOption('answer');
  await page.getByTestId('auth-step').locator('label', { hasText: /^\s*Прашања во чекорот/ }).locator('select').selectOption(['q1']);
  await page.getByTestId('auth-step').locator('.checkeditor select').first().selectOption('answer');
  await page.getByTestId('auth-tab-check').click();
  await expect(page.getByTestId('auth-check')).toContainText('Структурата е валидна');

  // self-test: “Show me” and the check of every step against the simulator
  await page.getByTestId('auth-selftest').click();
  const rows = page.locator('[data-testid="auth-selftest-result"] tbody tr');
  await expect(rows).toHaveCount(4, { timeout: 180_000 });
  const verdicts = await rows.evaluateAll((trs) => trs.map((r) => `${r.children[1].textContent} ${r.className} ${r.children[5].textContent}`));
  for (const v of verdicts) expect(v).toMatch(/^\S+ ok /);

  // export (picture included, PDF and pasted text left out) and inspect the file
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('auth-export').click()]);
  const path = (await dl.path())!;
  const text = readFileSync(path, 'utf8');
  const file = JSON.parse(text);
  expect(String(file.format)).toMatch(/^feit-vlab\.exercise/);
  const exported = file.exercise;
  expect(exported.id).toBe(LAB_ID);
  expect(exported.steps.map((s: { id: string; kind: string }) => `${s.id}:${s.kind}`)).toEqual(['s1:info', 'x2:measure', 'x3:set', 'x4:answer']);
  expect(exported.sources[0]).toMatchObject({ doc: 'test-sheet.pdf', kind: 'lab-sheet' });
  expect(file.attachments.map((a: { name: string }) => a.name)).toEqual(['schematic.png']);
  expect(file.attachments[0].sha256).toBe(createHash('sha256').update(png).digest('hex'));

  // a fresh learner session straight from the authoring tool
  await page.getByTestId('auth-run').click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  await learnerRun(page, R2.part);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);

  // ── a second, empty browser profile imports the file ──
  const ctx2 = await browser.newContext({ locale: 'mk-MK', viewport: { width: 1440, height: 900 } });
  const p2 = await ctx2.newPage();
  const w2 = watchPage(p2);
  await openHome(p2);
  await expect(p2.getByTestId(`lesson-${LAB_ID}`)).toHaveCount(0);
  await p2.locator('[data-testid="import"] input[type="file"]').setInputFiles(path);
  const preview = p2.getByTestId('import-preview');
  await expect(preview).toContainText('Делител од лабораториски лист (тест)');
  await expect(preview).toContainText('schematic.png');
  await p2.getByTestId('confirm-import').click();
  await expect(p2.getByTestId(`lesson-${LAB_ID}`)).toBeVisible();
  await p2.getByTestId(`practice-${LAB_ID}`).click();
  await learnerRun(p2, R2.part);
  expect(w2.errors).toEqual([]);
  expect(w2.external).toEqual([]);
  await ctx2.close();
});

test('J8b — writing symbols: the symbol bar inserts at the caret by mouse and by keyboard; formulas, $…$ and `…` are previewed as they will look', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await page.getByTestId('go-authoring').click();
  await page.getByTestId('auth-new').click();
  const bar = page.getByTestId('auth-symbols');
  const title = trIn(page, 'Наслов');
  const mk = title.locator('input, textarea').nth(0);
  const en = title.locator('input, textarea').nth(1);
  // mouse: the field keeps the focus and the symbol goes where the caret is
  await mk.fill('Делител R1 = 1 kΩ');
  await mk.press('End');
  await bar.getByRole('button', { name: / ≈$/ }).click();
  await expect(mk).toHaveValue('Делител R1 = 1 kΩ≈');
  await expect(mk).toBeFocused();
  // keyboard: the focus moves from the field to a symbol button; Enter inserts into the field it came from
  await bar.getByRole('button', { name: / π$/ }).focus();
  await page.keyboard.press('Enter');
  await expect(mk).toHaveValue('Делител R1 = 1 kΩ≈π');
  await expect(mk).toBeFocused();
  // $…$ and `…` wrap a selected placeholder: typing replaces it
  await mk.fill('Делител ');
  await mk.press('End');
  await bar.getByRole('button', { name: '$…$' }).click();
  await page.keyboard.type('\\frac{1}{2}');
  await mk.press('End');
  await page.keyboard.type(' и ');
  await bar.getByRole('button', { name: '`…`' }).click();
  await page.keyboard.type('4.7k');
  await expect(mk).toHaveValue('Делител $\\frac{1}{2}$ и `4.7k`');
  // the preview under the field: KaTeX for the formula, the literal exactly as typed; natural text is typeset too
  await en.fill('Divider R1 = 1 kΩ, fc = 1/(2πRC)');
  const pv = title.getByTestId('auth-texpreview');
  await expect(pv.locator('p').nth(0).locator('.tx')).toHaveAttribute('data-plain', '\\frac{1}{2}');
  await expect(pv.locator('p').nth(0).locator('.tx .katex .mfrac')).toHaveCount(1);
  await expect(pv.locator('p').nth(0).locator('code.lit')).toHaveText('4.7k');
  await expect(pv.locator('p').nth(1).locator('.tx')).toHaveCount(2);
  await expect(pv.locator('p').nth(1).locator('.tx').nth(0)).toHaveAttribute('data-plain', 'R1 = 1 kΩ');
  await expect(pv.locator('p').nth(1).locator('.tx').nth(1)).toHaveAttribute('data-plain', 'fc = 1/(2πRC)');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
