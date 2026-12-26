// Journey 10: the edges. An empty state, invalid input (fields, analysis settings, imported files with markup and
// unknown actions), a failed and an interrupted simulation, an interrupted autosave (storage failure and a reload
// right after an edit), the minimum supported viewport (360 × 640 with the region tabs), keyboard-only editing and
// the production build's own guarantees (its Content-Security-Policy). Each test starts from an empty browser profile.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { clickHole, completeLesson, label2d, measRow, openHome, parseShown, pinAt, place2d, plainText, runAndWait, select2dPart, setAnalysis, setPartParam, startLesson, waitFresh, watchPage, wire2d, withProps } from './helpers';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { emptyDoc, type AnalysisSettings, type CircuitDoc, type PartInst } from '../../src/circuit/doc';
import { pinPositions } from '../../src/circuit/netlist';
import { COMPONENT_BY_TYPE, defaultParams } from '../../src/catalog/components';

const EVID = 'test-results/evidence';
const SCH = '[data-testid="schematic"]';

async function importText(page: Page, name: string, text: string): Promise<void> {
  await page.locator('[data-testid="import"] input[type="file"]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });
  await expect(page.getByTestId('import-preview')).toBeVisible();
}

const closePreview = (page: Page) => page.getByTestId('import-preview').getByRole('button', { name: /Затвори|Откажи/ }).click();

/** a project file (plain data) whose parts are joined by net labels at their pins; ground is the net “0” */
function projectFile(title: string, specs: Array<{ type: string; ref: string; params?: Record<string, string>; pins: Record<string, string>; slot?: number }>, analysis?: Partial<AnalysisSettings>): string {
  const doc: CircuitDoc = emptyDoc(title);
  specs.forEach((s, k) => {
    const n = s.slot ?? k; // grid slot (25 per row); positions do not matter electrically, the labels connect
    const part: PartInst = { id: `p_${s.ref}`, type: s.type, ref: s.ref, x: 8 * (n % 25), y: 10 * Math.floor(n / 25), rot: 0, flip: false, params: { ...defaultParams(COMPONENT_BY_TYPE[s.type]), ...(s.params ?? {}) } };
    doc.parts.push(part);
    for (const { def, at } of pinPositions(part)) if (s.pins[def.id] !== undefined) doc.labels.push({ id: `l_${s.ref}_${def.id}`, at, name: s.pins[def.id] });
  });
  if (analysis) doc.analysis = { ...doc.analysis, ...analysis };
  const now = new Date().toISOString();
  return JSON.stringify({ format: 'feit-vlab.project', version: 1, id: 'prj_import', title, createdAt: now, updatedAt: now, doc, bench: null, view: '2d' });
}

/** import a project file through the home screen and open it */
async function importProjectFile(page: Page, name: string, text: string): Promise<void> {
  await importText(page, name, text);
  await page.getByTestId('confirm-import').click();
  await expect(page.getByTestId('statusbar')).toBeVisible();
}

const RUN = '[data-testid="run-status"]';
/** the internal codes the page carries (data-code) are never part of what a student reads */
async function expectNoCodesShown(page: Page): Promise<void> {
  const { text, codes } = await page.evaluate(() => ({ text: document.body.innerText, codes: [...document.querySelectorAll('[data-code]')].map((e) => e.getAttribute('data-code') ?? '') }));
  const shown = [...new Set(codes.filter(Boolean))].filter((c) => text.includes(c));
  expect(codes.filter(Boolean).length, 'the page carries diagnostic codes').toBeGreaterThan(0);
  expect(shown, 'diagnostic codes in the visible text').toEqual([]);
}
const docRev = async (page: Page) => Number(await page.getByTestId('revisions').getAttribute('data-doc'));
/** visible text of the whole page (what a student can read) */
const visibleText = (page: Page) => page.evaluate(() => document.body.innerText);

/** a minimal valid exercise (data only) */
function exercise(id: string, title: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 'feit-vlab.exercise',
    version: 1,
    id,
    lang: 'mk',
    subject: 'OET',
    title: { mk: title, en: title },
    summary: { mk: '', en: '' },
    objectives: [],
    prerequisites: [],
    topics: [],
    sources: [],
    sourceBacked: false,
    workspace: '2d',
    instruments: [],
    inventory: [],
    roles: [],
    setup: {},
    steps: [{ id: 's1', kind: 'info', text: { mk: 'Чекор.', en: 'Step.' } }],
    ...extra,
  };
}

test('J10a — empty state: no projects, an empty canvas, nothing claimed as a result, an emptied circuit drops its result', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  // only the two solved labs, not started
  await expect(page.locator('.recent-list li')).toHaveCount(2);
  await expect(page.getByTestId('solved-ld6')).toContainText('чекори со „Покажи ми“');
  await expect(page.getByTestId('solved-restart')).toHaveCount(0);
  await expect(page.getByTestId('recovered')).toHaveCount(0);
  await page.getByTestId('new-2d').click();
  await expect(page.locator('.empty-hint')).toHaveText(/^Празно коло\./);
  await expect(page.getByTestId('save-state')).toHaveText(''); // nothing stored before the first edit
  const status = page.locator(RUN);
  const revs = page.getByTestId('revisions');
  await expect(revs).toContainText('резултат —');
  for (const start of [() => page.keyboard.press('F5'), () => page.getByTestId('btn-run').click()]) {
    await start();
    await expect(status).toHaveText('Празно коло — нема што да се пресмета. Поставете делови од библиотеката.');
    await expect(revs).toHaveAttribute('data-status', 'idle');
    await expect(revs).toContainText('резултат —');
  }
  await expect(status).not.toContainText('Резултат');
  await page.getByTestId('tab-plots').click();
  await expect(page.locator('.results .tabbody')).toContainText('Нема резултат');
  await page.getByTestId('tab-diag').click();
  await expect(page.locator('.results article.finding.error')).toHaveCount(0);

  // a working circuit, then the same project emptied: the earlier result is not kept as the current one
  const V1 = await place2d(page, 'vdc', { x: -8, y: 0 }, 0, false, { V: '10' });
  const R1 = await place2d(page, 'resistor', { x: 0, y: 0 }, 1);
  const G = await place2d(page, 'ground', { x: -8, y: 6 });
  await wire2d(page, pinAt(V1.part, '+'), pinAt(R1.part, '1'));
  await wire2d(page, pinAt(R1.part, '2'), pinAt(V1.part, '-'));
  await wire2d(page, pinAt(V1.part, '-'), pinAt(G.part, 'G'));
  await runAndWait(page);
  await expect(status).toHaveText('Резултат: Работна точка (DC)');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect(page.locator(`${SCH} g[data-ref]`)).toHaveCount(0);
  await expect(status).toHaveText(/^Празно коло — нема што да се пресмета/);
  await expect(revs).toContainText('резултат —');
  await page.getByTestId('tab-meas').click();
  await expect(page.locator('.results .tabbody')).toContainText('Нема резултат');
  await page.getByTestId('tab-plots').click();
  await expect(page.locator('.results .tabbody')).toContainText('Нема резултат');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J10b — invalid input: fields, analysis settings and imported files', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  // imported files: not JSON, an unknown format, an exercise with an action that does not exist
  await importText(page, 'notes.json', 'this is not JSON');
  await expect(page.getByTestId('import-preview')).toHaveClass(/\bbad\b/);
  await expect(page.getByTestId('import-preview')).toContainText('Ниеден зачуван проект не е променет.');
  console.log(`J10b not-json: ${await page.getByTestId('import-preview').innerText()}`);
  await closePreview(page);
  await importText(page, 'other.json', JSON.stringify({ format: 'something-else', version: 1 }));
  await expect(page.getByTestId('import-preview')).toHaveClass(/\bbad\b/);
  console.log(`J10b other-format: ${await page.getByTestId('import-preview').innerText()}`);
  await closePreview(page);
  const bad = exercise('x-exec', 'Exec', { steps: [{ id: 's1', kind: 'set', text: { mk: 'т', en: 't' }, demo: [{ op: 'exec', cmd: 'rm -rf ~' }] }] });
  await importText(page, 'exec.feitex.json', JSON.stringify(bad));
  await expect(page.getByTestId('import-preview')).toHaveClass(/\bbad\b/);
  await expect(page.getByTestId('import-preview').locator('li.err').first()).toContainText('demo[0]');
  console.log(`J10b exec: ${await page.getByTestId('import-preview').innerText()}`);
  await closePreview(page);
  // markup in imported text stays text: nothing is parsed into elements, nothing runs
  const markup = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>';
  await importText(page, 'markup.feitex.json', JSON.stringify(exercise('x-markup', `Делител ${markup}`)));
  await expect(page.getByTestId('import-preview')).toContainText(markup);
  await page.getByTestId('confirm-import').click();
  await expect(page.getByTestId('lesson-x-markup')).toContainText(markup);
  await page.getByTestId('practice-x-markup').click();
  await expect(page.getByTestId('lesson-panel')).toContainText(markup);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await page.locator('img[src="x"]').count()).toBe(0);
  await page.getByTestId('btn-home').click();

  // a field (the reported case: −5k for a resistor): refused with a message, the part keeps its value
  await page.getByTestId('new-2d').click();
  await place2d(page, 'resistor', { x: 0, y: 0 }, 1);
  const rVal = page.locator(`${SCH} g[data-ref="R1"] .valtext`);
  await expect(rVal).toHaveText('1k');
  await withProps(page, async () => {
    const f = page.locator('#p_R');
    const err = page.locator('#p_R_e');
    await f.fill('abc');
    await f.press('Enter');
    await expect(err).toContainText('Невалидна вредност');
    await expect(f).toHaveAttribute('aria-invalid', 'true');
    await f.press('Escape'); // reverts the unfinished entry and leaves the field
    await expect(f).toHaveValue('1k');
    await expect(f).not.toBeFocused();
    await expect(err).toHaveCount(0);
    for (const bad of ['-5k', '0', '-0.001']) {
      await f.fill(bad);
      await f.press('Enter');
      await expect.poll(() => plainText(err)).toContain(`Отпорност: дозволено е > 0 Ω (внесено: ${bad}).`);
      await expect(err.locator('code.lit').first(), 'the typed value is quoted exactly as typed').toHaveText(bad);
      await expect(f).toHaveAttribute('aria-invalid', 'true');
      await expect(rVal).toHaveText('1k');
    }
    await expect.poll(() => plainText(err)).toContain('Пасивен елемент нема негативна вредност; за краток спој користете жица. Пример: 1k');
    console.log(`J10b R=-0.001: ${await err.innerText()}`);
    // SI suffix and precision are kept as typed
    await f.fill('4.7k');
    await f.press('Enter');
    await expect(err).toHaveCount(0);
    await expect(f).toHaveAttribute('aria-invalid', 'false');
    await expect(rVal).toHaveText('4.7k');
  });
  // a signed source value is valid and reaches the simulator with its sign
  const V1 = await place2d(page, 'vdc', { x: -8, y: 0 }, 0, false, { V: '-5' });
  await expect(page.locator('#p_V_e')).toHaveCount(0);
  await expect(page.locator(`${SCH} g[data-ref="V1"] .valtext`)).toHaveText('-5V');
  const G = await place2d(page, 'ground', { x: -8, y: 6 });
  const R1 = { type: 'resistor', ref: 'R1', x: 0, y: 0, rot: 1 as const, flip: false, id: 'R1', params: {} };
  await wire2d(page, pinAt(V1.part, '+'), pinAt(R1, '1'));
  await wire2d(page, pinAt(R1, '2'), pinAt(V1.part, '-'));
  await wire2d(page, pinAt(V1.part, '-'), pinAt(G.part, 'G'));
  await label2d(page, pinAt(V1.part, '+'), 'A');
  await runAndWait(page);
  await expect(page.locator(RUN)).toHaveText('Резултат: Работна точка (DC)');
  expect(parseShown(await measRow(page, 'V(A)'))).toBeCloseTo(-5, 6);
  await page.getByTestId('btn-home').click();

  // an imported file with the same invalid value: the run fails, points to “Дијагноза”, and claims no result
  await importProjectFile(
    page,
    'negative-r.feitlab.json',
    projectFile('Негативен отпорник', [
      { type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'A', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '-5k' }, pins: { '1': 'A', '2': '0' } },
    ]),
  );
  await page.getByTestId('btn-run').click();
  const status = page.locator(RUN);
  await expect(status).toHaveText('Симулацијата не успеа: причината е во „Дијагноза“', { timeout: 30_000 });
  await expect(status).toHaveAttribute('data-code', 'PARAM_RANGE');
  await expect(page.getByTestId('revisions')).toHaveAttribute('data-status', 'error');
  await status.click(); // opens “Дијагноза”
  await expect(page.getByTestId('tab-diag')).toHaveAttribute('aria-selected', 'true');
  const finding = page.locator('.results article.finding[data-code="PARAM_RANGE"]');
  await expect.poll(() => plainText(finding)).toContain('R1: Отпорност = -5k е надвор од дозволениот опсег (> 0 Ω). Колото не е пресметано.');
  await expect.poll(() => plainText(finding)).toContain('Внесете позитивна вредност во инспекторот');
  console.log(`J10b imported R=-5k finding: ${(await finding.innerText()).replace(/\s+/g, ' ')}`);
  await page.getByTestId('tab-plots').click();
  await expect(page.getByTestId('plots-failed')).toHaveText(/^Симулацијата не успеа: причината е во „Дијагноза“\./);
  await expectNoCodesShown(page);
  expect(await visibleText(page)).not.toContain('Резултат:');
  // corrected in the inspector: the same project simulates
  await select2dPart(page, { id: 'p_R1', type: 'resistor', ref: 'R1', x: 8, y: 0, rot: 0, flip: false, params: {} });
  await withProps(page, async () => {
    await expect(page.locator('#p_R')).toHaveValue('-5k');
    await setPartParam(page, 'R', '5k');
    await expect(page.locator('#p_R_e')).toHaveCount(0);
  });
  await runAndWait(page);
  await expect(status).toHaveText('Резултат: Работна точка (DC)');
  expect(parseShown(await measRow(page, 'V(A)'))).toBeCloseTo(10, 6);

  // analysis settings: an invalid value is marked, explained and not applied; a valid one is applied exactly
  await setAnalysis(page, 'tran');
  await withProps(page, async () => {
    const stop = page.getByTestId('an-tran.tstop');
    const stopErr = page.getByTestId('an-tran.tstop-err');
    const before = await stop.inputValue();
    for (const [bad, why] of [
      ['abc', /^Невалидна вредност/],
      ['-1', /^Дозволено: > 0 s и ≤ 100 s \(внесено: -1\)\. Поставката не е променета\.$/],
      ['0', /^Дозволено: > 0 s и ≤ 100 s \(внесено: 0\)\. Поставката не е променета\.$/],
      ['1k', /^Дозволено: > 0 s и ≤ 100 s \(внесено: 1k\)\. Поставката не е променета\.$/],
    ] as const) {
      await stop.fill(bad);
      await stop.press('Enter');
      await expect(stop).toHaveAttribute('aria-invalid', 'true');
      await expect.poll(() => plainText(stopErr)).toMatch(why);
    }
    await stop.press('Escape');
    await expect(stop).toHaveValue(before);
    await expect(stop).toHaveAttribute('aria-invalid', 'false');
    await stop.fill('2.5m');
    await stop.press('Enter');
    await expect(stop).toHaveAttribute('aria-invalid', 'false');
    await expect(stop).toHaveValue('2.5m');
    // a signed sweep bound is valid
    await page.getByTestId('analysis-kind').selectOption('dcsweep');
    const from = page.getByTestId('an-dc.start');
    await from.fill('-5');
    await from.press('Enter');
    await expect(from).toHaveAttribute('aria-invalid', 'false');
    await expect(from).toHaveValue('−5'); // shown with the typographic minus …
    await from.fill('−2,5'); // … which, like a decimal comma, is accepted when typed back
    await from.press('Enter');
    await expect(from).toHaveAttribute('aria-invalid', 'false');
    await expect(from).toHaveValue('−2.5');
    const pts = page.getByTestId('an-dc.points');
    await pts.fill('2.5');
    await pts.press('Enter');
    await expect.poll(() => plainText(page.getByTestId('an-dc.points-err'))).toContain('цел број');
    await pts.press('Escape');
    await page.getByTestId('analysis-kind').selectOption('tran');
  });
  // the settings are stored as applied: after a reload the project opens with them
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');
  await page.reload();
  await page.getByTestId('recent-item').first().locator('button.linkish').click();
  await expect(page.getByTestId('analysis-kind')).toHaveValue('tran');
  await expect(page.getByTestId('an-tran.tstop')).toHaveValue('2.5m');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J10c — a failed simulation is reported at its cause: no internal code, no earlier result shown as current', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await page.getByTestId('new-2d').click();
  const status = page.locator(RUN);
  // a working circuit first: 5 V across R1
  const V1 = await place2d(page, 'vdc', { x: -8, y: 0 }, 0, false, { V: '5' });
  const R1 = await place2d(page, 'resistor', { x: 8, y: 0 }, 1);
  const G = await place2d(page, 'ground', { x: -8, y: 6 });
  await wire2d(page, pinAt(V1.part, '+'), pinAt(R1.part, '1'));
  await wire2d(page, pinAt(R1.part, '2'), pinAt(V1.part, '-'));
  await wire2d(page, pinAt(V1.part, '-'), pinAt(G.part, 'G'));
  await label2d(page, pinAt(V1.part, '+'), 'A');
  await runAndWait(page);
  await expect(status).toHaveText('Резултат: Работна точка (DC)');
  expect(parseShown(await measRow(page, 'V(A)'))).toBeCloseTo(5, 6);
  // a second ideal source across the same two nets (its pins land on both wires): 5 V and 3 V cannot both hold
  const V2 = await place2d(page, 'vdc', { x: 2, y: 0 }, 0, false, { V: '3' });
  await waitFresh(page);
  await expect(status).toHaveText('Симулацијата не успеа: причината е во „Дијагноза“');
  await expect(status).toHaveAttribute('data-code', 'VSOURCE_LOOP');
  await expect(page.getByTestId('revisions')).toHaveAttribute('data-status', 'error');
  // the earlier (valid) result is not presented as the current one
  await page.getByTestId('tab-meas').click();
  await expect(page.locator('.results .tabbody')).toContainText('Нема резултат');
  await expect(page.locator('.results table.kv')).toHaveCount(0);
  await page.getByTestId('tab-plots').click();
  await expect(page.getByTestId('plots-failed')).toBeVisible();
  // the status leads to the cause
  await status.click();
  await expect(page.getByTestId('tab-diag')).toHaveAttribute('aria-selected', 'true');
  const f = page.locator('.results article.finding[data-code="VSOURCE_LOOP"]');
  await expect(f).toContainText('Јамка од идеални напонски извори');
  await expect(f).toContainText('Идеален извор и краток спој не можат да постојат истовремено');
  console.log(`J10c finding: ${(await f.innerText()).replace(/\s+/g, ' ')}`);
  await expectNoCodesShown(page);
  expect(await visibleText(page)).not.toContain('Резултат:');
  // removing the conflict gives a result again
  await select2dPart(page, V2.part);
  await page.keyboard.press('Delete');
  await waitFresh(page);
  await expect(status).toHaveText('Резултат: Работна точка (DC)');
  expect(parseShown(await measRow(page, 'V(A)'))).toBeCloseTo(5, 6);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J10c — a long simulation: the editor stays responsive, Stop ends it at once, a replaced run never shows, a rerun succeeds', async ({ page }) => {
  test.setTimeout(180_000);
  const w = watchPage(page);
  await openHome(page);
  // 300 RC sections driven by a 100 kHz sine: a transient of 2 ms takes the solver many seconds
  const N = 300;
  const specs: Parameters<typeof projectFile>[1] = [{ type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '1', freq: '100k' }, pins: { '+': 'N0', '-': '0' } }];
  for (let k = 1; k <= N; k++) {
    specs.push({ type: 'resistor', ref: `R${k}`, params: { R: '1k' }, pins: { '1': `N${k - 1}`, '2': `N${k}` } });
    specs.push({ type: 'capacitor', ref: `C${k}`, params: { C: '1n' }, pins: { '1': `N${k}`, '2': '0' } });
  }
  const MID = 12 * 25 + 12; // the centre slot of the 25 × 25 layout
  specs[1].slot = MID; // R1 there (shown after the fit on open) …
  specs[MID].slot = 1; // … and the part from the centre in R1's place
  const tran = { ...emptyDoc('x').analysis.tran, tstop: 2e-3, tstep: 1e-6 };
  await importProjectFile(page, 'rc-ladder.feitlab.json', projectFile('RC-скала', specs, { kind: 'tran', tran }));
  await expect(page.locator(`${SCH} g[data-ref]`)).toHaveCount(2 * N + 1);
  const status = page.locator(RUN);
  const revs = page.getByTestId('revisions');
  // every run-status text shown from here on, in order
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __runTexts: string[] }).__runTexts = seen;
    const bar = document.querySelector('[data-testid="statusbar"]')!;
    let last = document.querySelector('[data-testid="run-status"]')?.textContent ?? '';
    const note = () => {
      const t = document.querySelector('[data-testid="run-status"]')?.textContent ?? '';
      if (t !== last) seen.push((last = t));
    };
    new MutationObserver(note).observe(bar, { subtree: true, childList: true, characterData: true });
  });
  const runTexts = () => page.evaluate(() => (window as unknown as { __runTexts: string[] }).__runTexts.splice(0));

  // 1. a long run; the page keeps answering while the solver works in its worker
  const started = Date.now();
  await page.getByTestId('btn-run').click();
  await expect(status).toHaveText('Се пресметува…');
  await expect(page.getByTestId('btn-stop')).toBeVisible();
  const lags = await page.evaluate(async () => {
    const out: number[] = [];
    for (let k = 0; k < 20; k++) {
      const t = performance.now();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      out.push(performance.now() - t);
    }
    return out;
  });
  console.log(`J10c frame intervals during the run (ms): max ${Math.max(...lags).toFixed(1)}`);
  expect(Math.max(...lags)).toBeLessThan(250);
  const rev0 = await docRev(page);
  await select2dPart(page, { id: 'p_R1', type: 'resistor', ref: 'R1', x: 8 * 12, y: 10 * 12, rot: 0, flip: false, params: {} });
  await withProps(page, async () => {
    await setPartParam(page, 'R', '2k');
    await expect(page.locator('#p_R_e')).toHaveCount(0);
  });
  await expect(page.locator(`${SCH} g[data-ref="R1"] .valtext`)).toHaveText('2k');
  expect(await docRev(page)).toBeGreaterThan(rev0);
  await expect(status).toHaveText('Се пресметува…'); // the edit did not disturb the run
  console.log(`J10c edited during the run after ${Date.now() - started} ms`);

  // 2. Stop: ends at once, nothing of the stopped run is shown
  const t0 = Date.now();
  await page.getByTestId('btn-stop').click();
  await expect(status).toHaveText('Прекинато');
  const stopMs = Date.now() - t0;
  console.log(`J10c stopped in ${stopMs} ms`);
  expect(stopMs).toBeLessThan(1500);
  await expect(revs).toHaveAttribute('data-status', 'cancelled');
  await expect(revs).toContainText('резултат —');
  await expect(page.getByTestId('btn-run')).toBeVisible();
  expect(await runTexts()).toEqual(['Се пресметува…', 'Прекинато']);
  await page.waitForTimeout(2000); // a stopped run sends nothing later
  expect(await runTexts()).toEqual([]);

  // 3. a rerun with a shorter time succeeds
  await setAnalysis(page, 'tran', { 'tran.tstop': '20u' });
  await runAndWait(page);
  await expect(status).toHaveText('Резултат: Временски одзив');
  expect(await runTexts()).toEqual(['Се пресметува…', 'Резултат: Временски одзив']);

  // 4. a long run replaced by a newer one (F5 after an edit): the replaced run's outcome never shows
  await setAnalysis(page, 'tran', { 'tran.tstop': '2m' });
  await runTexts();
  await page.getByTestId('btn-run').click();
  await expect(status).toHaveText('Се пресметува…');
  await page.waitForTimeout(1000);
  await setAnalysis(page, 'tran', { 'tran.tstop': '20u' });
  await page.keyboard.press('F5');
  await waitFresh(page);
  await expect(status).toHaveText('Резултат: Временски одзив');
  await expect(revs).toHaveAttribute('data-stale', 'false');
  expect(await runTexts()).toEqual(['Се пресметува…', 'Резултат: Временски одзив']);
  await page.waitForTimeout(3000);
  expect(await runTexts()).toEqual([]);
  await expect(status).toHaveText('Резултат: Временски одзив');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

/** the open project's full id, as the status bar carries it */
const projectId = async (page: Page) => (await page.getByTestId('project-id').getAttribute('data-id'))!;
/** designators of the parts on the schematic */
const partRefs = (page: Page) => page.locator(`${SCH} g[data-ref]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-ref')));
/** crash-journal keys left in this browser profile */
const journalKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('feit-vlab:journal')));

/**
 * Hold the projects store from a second IndexedDB connection with a read/write transaction that never ends (a chain
 * of reads), so no autosave can commit from now on: the state of a page that goes away before IndexedDB finishes.
 * Returns the designators in the stored copy at that moment.
 */
async function holdProjectStore(page: Page, id: string): Promise<string[]> {
  return page.evaluate(
    (pid) =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('feit-virtual-lab');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const st = open.result.transaction('projects', 'readwrite').objectStore('projects');
          const first = st.get(pid);
          first.onerror = () => reject(first.error);
          first.onsuccess = () => {
            const rec = first.result as { doc: { parts: Array<{ ref: string }> } } | undefined;
            resolve(rec ? rec.doc.parts.map((x) => x.ref) : []);
            const spin = () => {
              st.get(pid).onsuccess = spin;
            };
            spin();
          };
        };
      }),
    id,
  );
}

test('J10d — interrupted autosave (storage failure): the failure is shown, the work stays, a retry saves it', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await page.getByTestId('new-2d').click();
  await place2d(page, 'resistor', { x: 0, y: 0 });
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');
  const id = await projectId(page);
  // the storage refuses writes (as when the disk quota is exhausted)
  await page.evaluate(() => {
    const w = window as unknown as { __put?: typeof IDBObjectStore.prototype.put };
    w.__put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Simulated quota exhaustion', 'QuotaExceededError');
    };
  });
  await place2d(page, 'capacitor', { x: 0, y: 8 });
  await expect(page.getByTestId('save-state')).toContainText('Зачувувањето не успеа', { timeout: 10_000 });
  await expect(page.getByTestId('save-state')).toContainText('Simulated quota exhaustion');
  await expect(page.locator(`${SCH} g[data-ref="C1"]`)).toHaveCount(1); // the work is still on screen
  expect(await journalKeys(page)).toEqual([`feit-vlab:journal:${id}`]); // and in the crash journal
  await page.evaluate(() => {
    const w = window as unknown as { __put?: typeof IDBObjectStore.prototype.put };
    IDBObjectStore.prototype.put = w.__put!;
  });
  await page.getByRole('button', { name: 'Обиди се повторно' }).click();
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');
  expect(await journalKeys(page)).toEqual([]); // the committed save covers the journal entry
  // an ordinary reload after a completed save: the stored project, no recovery notice
  await page.reload();
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page.getByTestId('recovered')).toHaveCount(0);
  await page.getByTestId('recent-item').first().locator('button.linkish').click();
  expect(await projectId(page)).toBe(id);
  expect(await partRefs(page)).toEqual(['R1', 'C1']);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J10d — interrupted autosave (reload while unsaved): the last edit is restored to its project, once', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await expect(page.getByTestId('recovered')).toHaveCount(0); // a normal launch shows no recovery notice
  await page.getByTestId('new-2d').click();
  await place2d(page, 'resistor', { x: 0, y: 0 });
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');
  const id = await projectId(page);
  // from here on no autosave can commit; the stored copy holds R1 only
  expect(await holdProjectStore(page, id)).toEqual(['R1']);
  await place2d(page, 'inductor', { x: 10, y: 0 }, 0, false, { L: '33m' });
  await expect(page.locator(`${SCH} g[data-ref="L1"] .valtext`)).toHaveText('33m');
  // the autosave has started and cannot finish: the edit is pending when the page reloads
  await expect(page.getByTestId('save-state')).toHaveText('Се зачувува…');
  await page.reload();
  await expect(page.getByTestId('home')).toBeVisible();
  const note = page.getByTestId('recovered');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Вратени се незачуваните промени');
  await expect(note).toContainText('„Ново 2D коло“');
  console.log(`J10d recovery notice: ${(await note.innerText()).replace(/\s+/g, ' ')}`);
  expect(await journalKeys(page)).toEqual([]); // applied and committed before the first render
  await page.getByTestId(`recovered-open-${id}`).click();
  expect(await projectId(page)).toBe(id);
  expect(await partRefs(page)).toEqual(['R1', 'L1']);
  await expect(page.locator(`${SCH} g[data-ref="L1"] .valtext`)).toHaveText('33m');
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');
  // the recovered state is durable and the recovery is not applied twice
  await page.reload();
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page.getByTestId('recovered')).toHaveCount(0);
  await expect(page.getByTestId('recent-item')).toHaveCount(1);
  await page.getByTestId('recent-item').first().locator('button.linkish').click();
  expect(await projectId(page)).toBe(id);
  expect(await partRefs(page)).toEqual(['R1', 'L1']);
  expect(await journalKeys(page)).toEqual([]);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

/** visible controls cut off by the viewport, or by an ancestor that clips them and cannot be scrolled to them */
async function cutOffControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const name = (el: Element) => `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''} “${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24)}”`;
    const out: string[] = [];
    for (const el of document.querySelectorAll('button, input:not([type=file]), select, textarea, a[href], [role="tab"], summary')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === 'hidden') continue;
      let reason = '';
      let reachable = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const st = getComputedStyle(p);
        if ((/(auto|scroll)/.test(st.overflowX) && p.scrollWidth > p.clientWidth + 1) || (/(auto|scroll)/.test(st.overflowY) && p.scrollHeight > p.clientHeight + 1)) {
          reachable = true; // that container scrolls to it
          break;
        }
        const pr = p.getBoundingClientRect();
        if ((st.overflowX !== 'visible' || st.overflowY !== 'visible') && (r.left < pr.left - 1 || r.right > pr.right + 1 || r.top < pr.top - 1 || r.bottom > pr.bottom + 1)) {
          reason = `cut off by ${name(p)}`;
          break;
        }
      }
      if (!reason && !reachable && (r.left < -1 || r.right > vw + 1)) reason = 'outside the viewport';
      if (reason) out.push(`${name(el)}: ${reason}`);
    }
    return out;
  });
}
const pageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** a first-order RC low-pass with an AC analysis (Bode plot of OUT / IN) */
const lowPass = () =>
  projectFile(
    'RC нископропусен',
    [
      { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '1', freq: '1k', acmag: '1' }, pins: { '+': 'IN', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'IN', '2': 'OUT' } },
      { type: 'capacitor', ref: 'C1', params: { C: '100n' }, pins: { '1': 'OUT', '2': '0' } },
    ],
    { kind: 'ac', ac: { ...emptyDoc('x').analysis.ac, output: 'OUT', input: 'IN' } },
  );

/** the run status and the save state are on screen (the status bar does not cut them off) */
async function expectStatusOnScreen(page: Page): Promise<void> {
  const vw = page.viewportSize()!.width;
  for (const id of ['run-status', 'save-state']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b, id).not.toBeNull();
    expect(b.x, `${id} left`).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, `${id} right`).toBeLessThanOrEqual(vw + 0.5);
  }
}

/** run the Bode analysis and check that the plots and every x-axis label fit their canvas */
async function expectBode(page: Page, mobile: boolean): Promise<void> {
  const vw = page.viewportSize()!.width;
  const run = page.getByTestId('btn-run');
  const rb = (await run.boundingBox())!;
  expect(rb.x, 'Run on screen without scrolling the toolbar').toBeGreaterThanOrEqual(0);
  expect(rb.x + rb.width).toBeLessThanOrEqual(vw + 0.5);
  if (mobile) await run.tap();
  else await run.click();
  await waitFresh(page);
  await expect(page.locator(RUN)).toHaveText('Резултат: Фреквенциски одзив');
  await expectStatusOnScreen(page);
  if (mobile) await page.getByTestId('mtab-bottom').tap();
  await page.getByTestId('tab-plots').click();
  await expect.poll(() => plainText(page.getByTestId('bode-f3'))).toBe('f(−3 dB) ≈ 1.591 kHz'); // 1/(2π · 1 kΩ · 100 nF)
  const plotsInfo = await page.locator('.bode canvas').evaluateAll((els) => els.map((e) => ({ left: e.getBoundingClientRect().left, w: e.getBoundingClientRect().width, labels: JSON.parse((e as HTMLElement).dataset.xlabels ?? '[]') as Array<{ text: string; left: number; right: number }> })));
  expect(plotsInfo).toHaveLength(2);
  for (const p of plotsInfo) {
    expect(p.left).toBeGreaterThanOrEqual(0);
    expect(p.left + p.w).toBeLessThanOrEqual(vw + 0.5);
    expect(p.labels.length).toBeGreaterThanOrEqual(4);
    expect(p.labels[p.labels.length - 1].text).toBe('1.0 MHz');
    for (const l of p.labels) {
      expect(l.left, `${l.text} left`).toBeGreaterThanOrEqual(0);
      expect(l.right, `${l.text} right`).toBeLessThanOrEqual(p.w);
    }
  }
  console.log(`J10e ${vw}px Bode x labels: ${plotsInfo[0].labels.map((l) => `${l.text}@${l.left}–${l.right}`).join(' ')} (canvas ${Math.round(plotsInfo[0].w)})`);
}

/** the board view's hint and the BNC cable panel do not cover each other */
async function expectBoardOverlays(page: Page): Promise<void> {
  const hud = (await page.locator('.board-wrap .canvas-hud.top').boundingBox())!;
  const cab = (await page.locator('.board-wrap details.cables').boundingBox())!;
  const apart = hud.x + hud.width <= cab.x || cab.x + cab.width <= hud.x || hud.y + hud.height <= cab.y || cab.y + cab.height <= hud.y;
  expect(apart, `hint ${JSON.stringify(hud)} and cable panel ${JSON.stringify(cab)} do not overlap`).toBe(true);
}

test('J10e — the minimum supported viewport (360 × 640): nothing cut off; quiz, import card, Bode, 2D board, region tabs, focus', async ({ browser }) => {
  mkdirSync(EVID, { recursive: true });
  const ctx = await browser.newContext({ locale: 'mk-MK', viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const w = watchPage(page);
  await openHome(page);
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  expect(await cutOffControls(page)).toEqual([]);
  // the import card: the keyboard reaches its file input and the whole card shows the focus ring
  const file = page.locator('[data-testid="import"] input[type="file"]');
  for (let k = 0; k < 80 && !(await file.evaluate((e) => e === document.activeElement)); k++) await page.keyboard.press('Tab');
  await expect(file).toBeFocused();
  const card = page.getByTestId('import');
  expect(await card.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
  const cb = (await card.boundingBox())!;
  expect(cb.x).toBeGreaterThanOrEqual(0);
  expect(cb.x + cb.width).toBeLessThanOrEqual(360);
  await page.screenshot({ path: `${EVID}/j10-360-home-import.png` });

  // “Краток вовед”: each quiz choice is a full-width target, chosen by touch and changed with the arrow keys
  await page.getByTestId('go-intro').tap();
  const q = page.locator('.intro fieldset.question');
  const choices = q.locator('label');
  await expect(choices).toHaveCount(2);
  const qb = (await q.boundingBox())!;
  for (const c of await choices.all()) {
    const b = (await c.boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.width).toBeGreaterThan(qb.width * 0.8);
  }
  await choices.nth(0).tap();
  await expect(q.locator('.verdict')).toHaveText('Не баш — прочитајте го текстот погоре повторно.');
  await page.keyboard.press('ArrowDown');
  await expect(q.locator('input[type="radio"]').nth(1)).toBeChecked();
  await expect(q.locator('.verdict')).toHaveText('✓ Точно.');
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  expect(await cutOffControls(page)).toEqual([]);
  await page.screenshot({ path: `${EVID}/j10-360-intro.png` });

  // a 2D project: Run stays on screen, the status bar keeps the run and save state, the Bode plots fit
  await page.getByTestId('btn-home').tap();
  await importProjectFile(page, 'rc.feitlab.json', lowPass());
  await expectBode(page, true);
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  expect(await cutOffControls(page)).toEqual([]);
  await page.screenshot({ path: `${EVID}/j10-360-bode.png` });
  for (const k of ['canvas', 'right', 'bottom', 'left']) {
    await page.getByTestId(`mtab-${k}`).tap();
    await expect(page.getByTestId(`mtab-${k}`)).toHaveAttribute('aria-pressed', 'true');
    expect(await pageOverflow(page), `overflow on ${k}`).toBeLessThanOrEqual(0);
    expect(await cutOffControls(page), `cut-off controls on ${k}`).toEqual([]);
    await expectStatusOnScreen(page);
    await page.screenshot({ path: `${EVID}/j10-360-${k}.png` });
  }
  // keyboard focus: every stop is on screen and visibly marked
  await page.getByTestId('mtab-canvas').tap();
  const stops: string[] = [];
  for (let k = 0; k < 30; k++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        name: `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}`,
        onScreen: r.width > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight,
        ring: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none',
      };
    });
    if (!f) continue;
    stops.push(f.name);
    expect(f.onScreen, `${f.name} on screen when focused`).toBe(true);
    expect(f.ring, `${f.name} shows a focus ring`).toBe(true);
  }
  expect(stops).toContain('button[btn-run]');
  console.log(`J10e 360px focus stops: ${stops.join(' → ')}`);

  // the 2D board of the NI ELVIS II+ bench: its toolbar scrolls to the view switch; hint and cable panel apart
  await page.goto('./');
  await page.getByTestId('new-ni').tap();
  await page.getByTestId('view-board').click(); // scrolled into view inside the toolbar
  await expect(page.getByTestId('board-view')).toBeVisible();
  await expectBoardOverlays(page);
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  expect(await cutOffControls(page)).toEqual([]);
  await expectStatusOnScreen(page);
  await page.screenshot({ path: `${EVID}/j10-360-board.png` });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
  await ctx.close();
});

test('J10e — desktop width (1280 × 800): the same screens, nothing cut off or overlapping', async ({ page }) => {
  mkdirSync(EVID, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  const w = watchPage(page);
  await openHome(page);
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  expect(await cutOffControls(page)).toEqual([]);
  await page.getByTestId('go-intro').click();
  for (const c of await page.locator('.intro fieldset.question label').all()) expect((await c.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await cutOffControls(page)).toEqual([]);
  await page.getByTestId('btn-home').click();
  await importProjectFile(page, 'rc.feitlab.json', lowPass());
  await expectBode(page, false);
  expect(await cutOffControls(page)).toEqual([]);
  await page.screenshot({ path: `${EVID}/j10-1280-bode.png` });
  await page.getByTestId('btn-home').click();
  await page.getByTestId('new-ni').click();
  await page.getByTestId('view-board').click();
  await expect(page.getByTestId('board-view')).toBeVisible();
  await expectBoardOverlays(page);
  expect(await cutOffControls(page)).toEqual([]);
  await expectStatusOnScreen(page);
  // a progress note drawn over the board neither takes the next click nor stays there (it used to cover the
  // classic bench's “Напојување +” terminal and the top rail, so the wire could not be finished: J11 E1 labs)
  await page.getByTestId('btool-wire').click();
  await clickHole(page, 'ni-elvis-2plus', 'A:e10');
  const note = page.locator('.board-wrap .canvas-hud.msg');
  await expect(note).toHaveText(/^Почеток: A:e10\./);
  expect(await note.evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
  await clickHole(page, 'ni-elvis-2plus', 'A:e12');
  await expect(page.locator('[data-testid="board-view"] g.bwire[data-a="A:e10"][data-b="A:e12"]')).toHaveCount(1);
  await expect(note).toBeHidden({ timeout: 5000 });
  // the instrument panel scrolls to every instrument
  const vps = page.getByTestId('vps-vpos');
  await vps.scrollIntoViewIfNeeded();
  const vb = (await vps.boundingBox())!;
  expect(vb.y + vb.height).toBeLessThanOrEqual(800);
  await page.screenshot({ path: `${EVID}/j10-1280-board.png` });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J10f — keyboard only: pick, place, move, rotate, undo/redo, delete, save, reopen; fields keep their own keys', async ({ page }) => {
  const w = watchPage(page);
  await openHome(page);
  await page.getByTestId('new-2d').click();
  const id = await projectId(page);
  await page.getByTestId('lib-resistor').focus();
  await page.keyboard.press('Enter'); // pick
  await page.keyboard.press('Enter'); // place at the centre of the view, selected
  const part = page.locator(`${SCH} g[data-ref="R1"]`);
  await expect(part).toHaveAttribute('data-selected', 'true');
  const [x0, y0, r0] = (await part.getAttribute('data-at'))!.split(',').map(Number);
  expect(r0).toBe(0);
  const at = (dx: number, dy: number, rot: number) => `${x0 + dx},${y0 + dy},${rot}`;
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(part).toHaveAttribute('data-at', at(2, 1, 0));
  await page.keyboard.press('r');
  await expect(part).toHaveAttribute('data-at', at(2, 1, 1));
  await page.keyboard.press('Control+z');
  await expect(part).toHaveAttribute('data-at', at(2, 1, 0));
  await page.keyboard.press('Control+y');
  await expect(part).toHaveAttribute('data-at', at(2, 1, 1));
  await expect(part).toHaveAttribute('data-selected', 'true'); // undo/redo keep the selection: editing goes on
  await page.keyboard.press('Delete');
  await expect(part).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(part).toHaveAttribute('data-at', at(2, 1, 1));
  await page.keyboard.press('Control+a');
  await expect(part).toHaveAttribute('data-selected', 'true');
  // inside a field the keys edit text: the caret moves, letters are typed, Delete removes a character — the part
  // neither moves, rotates nor disappears
  const f = page.locator('#p_R');
  await f.focus();
  await expect(f).toHaveValue('1k');
  await f.press('End');
  await f.press('ArrowLeft');
  expect(await f.evaluate((e) => (e as HTMLInputElement).selectionStart)).toBe(1);
  await f.press('5'); // 15k
  await f.press('Delete'); // 15
  await f.press('k'); // 15k
  await f.press('r');
  await f.press('Backspace');
  await f.press('ArrowUp');
  await expect(f).toHaveValue('15k');
  await expect(part).toHaveAttribute('data-at', at(2, 1, 1));
  await expect(part).toHaveCount(1);
  await f.press('Enter');
  await expect(part.locator('.valtext')).toHaveText('15k');
  // Escape leaves the field, Ctrl+S saves, the project reopens from the home screen by keyboard as it was left
  await f.press('Escape');
  await expect(f).not.toBeFocused();
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');
  await page.reload();
  const open = page.getByTestId('recent-item').first().locator('button.linkish');
  await open.focus();
  await page.keyboard.press('Enter');
  expect(await projectId(page)).toBe(id);
  await expect(part).toHaveAttribute('data-at', at(2, 1, 1));
  await expect(part.locator('.valtext')).toHaveText('15k');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('J10g — production build: fresh, served with its Content-Security-Policy (enforced), assets and workers load, analog, digital and guided work with the internet blocked', async ({ page }) => {
  test.setTimeout(240_000);
  // the build being served is the current source (not a stale dist)
  const root = process.cwd();
  const newest = (dir: string): number =>
    readdirSync(dir, { withFileTypes: true }).reduce((m, d) => Math.max(m, d.isDirectory() ? newest(join(dir, d.name)) : statSync(join(dir, d.name)).mtimeMs), 0);
  const srcTime = Math.max(newest(join(root, 'src')), statSync(join(root, 'index.html')).mtimeMs, statSync(join(root, 'vite.config.ts')).mtimeMs);
  const distHtml = join(root, 'dist', 'index.html');
  expect(statSync(distHtml).mtimeMs, 'dist/index.html is newer than every source file').toBeGreaterThanOrEqual(srcTime);
  const res = await page.request.get('./');
  const served = await res.text();
  expect(served, 'the server serves this dist').toBe(readFileSync(distHtml, 'utf8'));
  // the policy, from what the server actually sends
  const header = res.headers()['content-security-policy'];
  const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(served)?.[1];
  expect(meta, 'CSP meta element').toBeTruthy();
  const dirs = Object.fromEntries(meta!.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]));
  expect(dirs).toEqual({
    'default-src': "'self'",
    'script-src': "'self'",
    'style-src': "'self' 'unsafe-inline'",
    'img-src': "'self' data: blob:",
    'font-src': "'self' data:",
    'worker-src': "'self' blob:",
    'connect-src': "'self'",
    'frame-src': "'self' blob:",
    'object-src': "'self' blob:",
    'base-uri': "'none'",
    'form-action': "'none'",
  });
  console.log(`J10g served by: ${res.headers()['server'] ?? 'vite preview'}; CSP header: ${header ?? '(none — the policy is the <meta> element of index.html)'}`);

  // everything off this machine is blocked for the rest of the test; every request is recorded
  const blocked: string[] = [];
  const requests: Array<{ url: string; type: string }> = [];
  const failed: string[] = [];
  const bad: string[] = [];
  const isLocal = (u: string) => {
    const x = new URL(u);
    return !/^(https?|wss?):$/.test(x.protocol) || ['127.0.0.1', 'localhost', '[::1]'].includes(x.hostname);
  };
  await page.context().route('**/*', (r) => {
    if (isLocal(r.request().url())) return r.continue();
    blocked.push(r.request().url());
    return r.abort('internetdisconnected');
  });
  page.context().on('request', (r) => requests.push({ url: r.url(), type: r.resourceType() }));
  page.context().on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.context().on('response', (r) => {
    if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
  });
  const w = watchPage(page);
  await openHome(page);

  // the policy is enforced: inline script, eval and a request to another origin are refused
  const enforced = await page.evaluate(async () => {
    const v: string[] = [];
    document.addEventListener('securitypolicyviolation', (e) => v.push(e.violatedDirective));
    const s = document.createElement('script');
    s.textContent = 'window.__inline = 1';
    document.head.appendChild(s);
    let fetchBlocked = false;
    try {
      await fetch('http://127.0.0.2:9/x');
    } catch {
      fetchBlocked = true;
    }
    await new Promise((r) => setTimeout(r, 200));
    return { inline: (window as unknown as { __inline?: number }).__inline ?? null, fetchBlocked, violations: v };
  });
  // (eval cannot be probed from here: code run through the DevTools protocol is exempt from the eval check; the
  // directive list above has no 'unsafe-eval')
  expect(enforced.inline).toBeNull();
  expect(enforced.fetchBlocked).toBe(true);
  expect(enforced.violations).toEqual(expect.arrayContaining([expect.stringMatching(/^script-src/), expect.stringMatching(/^connect-src/)]));
  console.log(`J10g CSP violations reported: ${enforced.violations.join(', ')}`);
  // the browser reports those refusals as console errors: expected here, nothing else may appear
  expect(w.errors.every((e) => /Content Security Policy|unsafe-eval|Failed to fetch|127\.0\.0\.2/.test(e)), w.errors.join('\n')).toBe(true);
  w.errors.length = 0;

  // analog: an imported divider is simulated in the worker
  await importProjectFile(
    page,
    'divider.feitlab.json',
    projectFile('Делител', [
      { type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'TOP', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'TOP', '2': 'MID' } },
      { type: 'resistor', ref: 'R2', params: { R: '1k' }, pins: { '1': 'MID', '2': '0' } },
    ]),
  );
  await runAndWait(page);
  await expect(page.locator(RUN)).toHaveText('Резултат: Работна точка (DC)');
  expect(parseShown(await measRow(page, 'V(MID)'))).toBeCloseTo(5, 9);
  // digital: a gate-level 2:1 multiplexer, simulated and tabulated
  await page.getByTestId('btn-home').click();
  await importProjectFile(
    page,
    'mux.feitlab.json',
    projectFile(
      'MUX 2:1',
      [
        { type: 'logic.in', ref: 'I1', params: { name: 'A', value: '0' }, pins: { Y: 'a' } },
        { type: 'logic.in', ref: 'I2', params: { name: 'B', value: '1' }, pins: { Y: 'b' } },
        { type: 'logic.in', ref: 'I3', params: { name: 'S', value: '1' }, pins: { Y: 's' } },
        { type: 'gate.not', ref: 'G1', pins: { A: 's', Y: 'sn' } },
        { type: 'gate.and2', ref: 'G2', pins: { A: 'sn', B: 'a', Y: 'p' } },
        { type: 'gate.and2', ref: 'G3', pins: { A: 's', B: 'b', Y: 'q' } },
        { type: 'gate.or2', ref: 'G4', pins: { A: 'p', B: 'q', Y: 'y' } },
        { type: 'logic.probe', ref: 'O1', params: { name: 'Y' }, pins: { A: 'y' } },
      ],
      { kind: 'digital' },
    ),
  );
  await runAndWait(page);
  await expect(page.locator(RUN)).toHaveText('Резултат: Логичка симулација');
  await page.getByTestId('tab-truth').click();
  const rows = await page.locator('.results table.truth tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim() ?? '')));
  expect(rows).toHaveLength(8);
  for (const [a, b, sel, y] of rows) expect(y, `A=${a} B=${b} S=${sel}`).toBe(sel === '1' ? b : a);
  // guided: a complete lab from the library, with its checks
  const ex = LESSON_BY_ID['oet-divider'];
  await startLesson(page, ex.id);
  await completeLesson(page, ex);
  await expect(page.getByTestId('lab-done')).toBeVisible();

  // what was requested: this server only; scripts, styles, both workers and the lazily loaded parts all arrived
  expect(blocked, 'requests to other hosts').toEqual([]);
  expect(w.external).toEqual([]);
  expect(failed, 'failed requests').toEqual([]);
  expect(bad, 'HTTP errors').toEqual([]);
  const paths = [...new Set(requests.filter((r) => /^https?:/.test(r.url)).map((r) => `${r.type} ${new URL(r.url).pathname.replace(/^.*\/assets\//, 'assets/')}`))].sort();
  console.log(`J10g requests (${requests.length}, all to ${new URL(page.url()).host}):\n  ${paths.join('\n  ')}`);
  expect(paths.some((p) => /assets\/sim\.worker-.*\.js$/.test(p))).toBe(true);
  expect(paths.some((p) => /assets\/lesson\.worker-.*\.js$/.test(p))).toBe(true);
  expect(paths.some((p) => /assets\/index-.*\.js$/.test(p))).toBe(true);
  expect(paths.some((p) => /assets\/index-.*\.css$/.test(p))).toBe(true);
  expect(requests.every((r) => isLocal(r.url))).toBe(true);
  expect(w.errors).toEqual([]);
});

test('J10h — a part of the program that cannot be loaded gives a message and a way on, not an empty page', async ({ page }) => {
  await page.route(/assets\/Bench3D-.*\.js/, (r) => r.abort());
  await openHome(page);
  await page.getByTestId('new-ni').click();
  const failed = page.getByTestId('screen-error');
  await expect(failed).toBeVisible();
  await expect(failed).toContainText('3D приказот не може да се прикаже');
  await expect(failed.getByRole('button', { name: 'Вчитај повторно' })).toBeVisible();
  // the project stays usable: the flat view needs no 3D
  await failed.getByRole('button', { name: 'Отвори рамен приказ' }).click();
  await expect(page.getByTestId('board-view')).toBeVisible();
  await expect(failed).toHaveCount(0);
  // the connection is back: a reload opens the 3D view again
  await page.unroute(/assets\/Bench3D-.*\.js/);
  await page.reload();
  await page.getByTestId('recent-item').first().locator('button.linkish').click();
  await page.getByTestId('view-3d').click();
  await expect(page.getByTestId('bench3d-canvas')).toBeVisible();
});
