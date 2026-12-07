// Journey 9: a saved NI ELVIS II+ bench, reopened. The status bar names the project and the revisions of the document
// and of the shown result; the exact endpoints of a wire are inspected in the flat board view and in the 3D view
// (hover and click at hit targets computed here from the camera geometry, not read from the app); the DMM reading
// follows the circuit; the view the learner left is restored on reopening, also after a reload.
// Reference values by hand: +5 V rail, R1 = 10 kΩ over R2, DMM VΩ–COM across R2 with 10 MΩ input resistance:
// V = 5 V · (R2 ∥ 10 MΩ)/(R1 + R2 ∥ 10 MΩ) → 1.5981 V with R2 = 4.7 kΩ, 3.4351 V with R2 = 22 kΩ.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { BOARDS } from '../../src/bench/boards';
import type { Action, Exercise } from '../../src/lessons/schema';
import { benchSelectTool, clickOwnPoint, holeXY, newReplay, openHome, parseShown, plainText, uiAction, waitFresh, watchPage, withProps } from './helpers';

const BOARD = 'ni-elvis-2plus' as const;
const par = (a: number, b: number) => (a * b) / (a + b);
const vMid = (r1: number, r2: number) => (5 * par(r2, 10e6)) / (r1 + par(r2, 10e6));
const EVID = 'test-results/evidence';

const BUILD: Action[] = [
  { op: 'place', role: 'R1', type: 'resistor', params: { R: '10k' }, pins: { '1': 'A:b10', '2': 'A:b14' } },
  { op: 'place', role: 'R2', type: 'resistor', params: { R: '4.7k' }, pins: { '1': 'A:c14', '2': 'A:c18' } },
  { op: 'wire', a: 'sig:+5V:1', b: 'A:a10' },
  { op: 'wire', a: 'A:a18', b: 'sig:GROUND:1' },
  { op: 'wire', a: 'T:DMM_V', b: 'A:d14' },
  { op: 'wire', a: 'T:DMM_COM', b: 'A:d18' },
  { op: 'power', workstation: true, board: true },
  { op: 'set', path: 'dmm.mode', value: 'DCV' },
];

async function dmm(page: Page): Promise<number> {
  if (!(await page.getByTestId('inst-dmm').isVisible())) await page.getByTestId('tab-instr').click();
  const txt = (await page.getByTestId('dmm-reading').innerText()).trim();
  expect(txt).toMatch(/^\d\.\d{4} V$/); // five significant digits
  return parseShown(txt);
}

/** the Inspector's value for a row heading (“Почеток”, “Крај”) */
const inspRow = (page: Page, k: string): Locator => page.locator('.panel-sec table.kv tr', { has: page.locator('th', { hasText: new RegExp(`^${k}$`) }) }).locator('td');

async function identity(page: Page): Promise<{ id: string; doc: number; result: number; stale: string }> {
  const idSpan = page.getByTestId('statusbar').locator('span[title]').first();
  const id = (await idSpan.getAttribute('title'))!;
  await expect(idSpan).toHaveText(`${id.slice(0, 12)} · NI ELVIS II+ (плоча за прототипови)`);
  const rev = page.getByTestId('revisions');
  const doc = Number(await rev.getAttribute('data-doc'));
  const result = Number(await rev.getAttribute('data-result'));
  const stale = (await rev.getAttribute('data-stale'))!;
  await expect(rev).toHaveText(new RegExp(`^документ ревизија ${doc} · резултат ${result >= 0 ? `ревизија ${result}` : '—'}`));
  return { id, doc, result, stale };
}

interface Cam {
  p: number[];
  t: number[];
  up: number[];
  fov: number;
  surface: number;
}
const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: number[]) => a.map((v) => v / Math.hypot(...a));

/** screen point of a board point (x, y) at height h above the board surface: a pinhole projection of the camera the
 *  3D view reports it drew with (position, target, up, vertical field of view), computed independently of three.js */
async function screenOf(page: Page, p: { x: number; y: number }, h = 0): Promise<{ x: number; y: number }> {
  const cam = JSON.parse((await page.getByTestId('bench3d').getAttribute('data-camera'))!) as Cam;
  const box = (await page.getByTestId('bench3d-canvas').boundingBox())!;
  const zc = unit(sub(cam.p, cam.t)); // camera looks along −zc
  const xc = unit(cross(cam.up, zc));
  const yc = cross(zc, xc);
  const v = sub([p.x, cam.surface + h, p.y], cam.p);
  const depth = -dot(v, zc);
  const f = box.height / 2 / Math.tan((cam.fov * Math.PI) / 360);
  return { x: box.x + box.width / 2 + (dot(v, xc) / depth) * f, y: box.y + box.height / 2 - (dot(v, yc) / depth) * f };
}

/** the top of a board-to-board wire's arc: its middle control point, 2.5 + 0.12·L above the board (at most 16) */
function apexOf(a: string, b: string): { at: { x: number; y: number }; h: number } {
  const p = holeXY(BOARD, a);
  const q = holeXY(BOARD, b);
  return { at: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, h: Math.min(16, 2.5 + 0.12 * Math.hypot(q.x - p.x, q.y - p.y)) };
}

const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

test('J9 — reopen a saved 3D bench: identity and revisions, exact wire endpoints in both views, DMM reading', async ({ page }) => {
  const w = watchPage(page);
  mkdirSync(EVID, { recursive: true });
  await openHome(page);
  await page.getByTestId('new-ni').click();
  await page.getByTestId('view-board').click();
  const ctx = newReplay({ workspace: 'bench', board: BOARD } as unknown as Exercise);
  for (const a of BUILD) await uiAction(page, ctx, a);
  await waitFresh(page);
  const v1 = vMid(10e3, 4.7e3);
  expect(Math.abs((await dmm(page)) - v1)).toBeLessThan(1e-4);
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');

  // identity and revisions: the shown result belongs to the current document revision
  const id0 = await identity(page);
  expect(id0.result).toBe(id0.doc);
  expect(id0.stale).toBe('false');

  // the exact endpoints of the DMM lead in the flat board view
  const bd = BOARDS[BOARD];
  const lead = page.locator('[data-testid="board-view"] g.bwire[data-a="T:DMM_V"][data-b="A:d14"]');
  await benchSelectTool(page);
  await clickOwnPoint(page, lead, '.win');
  await expect(lead).toHaveClass(/\bsel\b/);
  const midLabel = bd.groups['A:14L'].label; // “A 14a–e”: the five holes a–e of row 14 in block A
  const v3 = v1.toPrecision(3);
  await withProps(page, async () => {
    await expect.poll(() => plainText(inspRow(page, 'Почеток'))).toMatch(/^T:DMM_V · /);
    await expect.poll(() => plainText(inspRow(page, 'Крај'))).toMatch(new RegExp(`^A:d14 · ${midLabel} · \\S+ · ${v3} V$`));
  });
  await page.getByTestId('board-view').screenshot({ path: `${EVID}/j09-board-wire-selected.png` });

  // ── the 3D view: the same selection, hover and click at computed hit targets ──
  await page.getByTestId('view-3d').click();
  await expect(page.getByTestId('bench3d-canvas')).toBeVisible();
  await withProps(page, () => expect.poll(() => plainText(inspRow(page, 'Крај'))).toMatch(new RegExp(`^A:d14 · ${midLabel}`)));
  await page.keyboard.press('t'); // top view (keyboard)
  await frames(page);
  const hud = page.locator('[data-testid="bench3d"] .canvas-hud.bottom');
  const hoverHole = async (hole: string) => {
    const s = await screenOf(page, holeXY(BOARD, hole));
    await page.mouse.move(s.x, s.y);
  };
  // the whole board is in the free band between the toolbars: corner holes are reachable
  for (const hole of ['A:d14', 'sig:+5V:1', 'B:j54', 'A:a1', 'sig:AI0+:1']) {
    await hoverHole(hole);
    await expect(hud, `hover ${hole}`).toHaveText(new RegExp(`^${hole.replace(/[+]/g, '\\$&')} · `));
  }
  // hovering the mid node reads its voltage (four digits) and names the parts in the row
  await hoverHole('A:e14');
  await expect(hud).toHaveText(new RegExp(`^A:e14 · ${midLabel} · .*${v1.toPrecision(4)} V$`));
  // click the top of the +5 V wire's arc
  const a5 = apexOf('sig:+5V:1', 'A:a10');
  const apex = await screenOf(page, a5.at, a5.h);
  await page.mouse.click(apex.x, apex.y);
  await withProps(page, async () => {
    await expect.poll(() => plainText(inspRow(page, 'Почеток'))).toMatch(/^sig:\+5V:1 · \+5V · \S+ · 5\.00 V$/);
    await expect.poll(() => plainText(inspRow(page, 'Крај'))).toMatch(/^A:a10 · A 10a–e · \S+ · 5\.00 V$/);
  });
  await frames(page);
  const top = await page.getByTestId('bench3d').screenshot({ path: `${EVID}/j09-3d-top-wire-selected.png` });
  await page.keyboard.press('f'); // the default perspective
  await frames(page);
  // the same hit targets in the oblique view: a hole, then the ground wire's arc
  await hoverHole('A:d18');
  await expect(hud).toHaveText(/^A:d18 · A 18a–e · /);
  const ag = apexOf('A:a18', 'sig:GROUND:1');
  const gp = await screenOf(page, ag.at, ag.h);
  await page.mouse.click(gp.x, gp.y);
  await withProps(page, async () => {
    await expect.poll(() => plainText(inspRow(page, 'Почеток'))).toMatch(/^A:a18 · A 18a–e · маса · 0 V$/); // the reference node is 0 exactly
    await expect.poll(() => plainText(inspRow(page, 'Крај'))).toMatch(/^sig:GROUND:1 · GROUND · маса · 0 V$/);
  });
  await page.mouse.move(5, 5);
  await frames(page);
  const persp = await page.getByTestId('bench3d').screenshot({ path: `${EVID}/j09-3d-perspective.png` });
  // a rendered bench, not an empty canvas, and the camera did move
  expect(top.length).toBeGreaterThan(40_000);
  expect(persp.length).toBeGreaterThan(40_000);
  expect(top.equals(persp)).toBe(false);
  expect(Math.abs((await dmm(page)) - v1)).toBeLessThan(1e-4);

  // ── leave and reopen from the recent list: same project, same revision, 3D restored, result recomputed ──
  await page.getByTestId('btn-home').click();
  const recent = page.getByTestId('recent-item').first();
  await expect(recent).toContainText('NI ELVIS II+');
  await recent.locator('button.linkish').click();
  await expect(page.getByTestId('bench3d-canvas')).toBeVisible();
  await expect(page.getByTestId('view-3d')).toHaveAttribute('aria-pressed', 'true');
  await waitFresh(page);
  const id1 = await identity(page);
  expect(id1.id).toBe(id0.id);
  expect(id1.doc).toBe(id0.doc);
  expect(id1.result).toBe(id1.doc);
  expect(Math.abs((await dmm(page)) - v1)).toBeLessThan(1e-4);

  // change R2 in the board view: a new document revision, a fresh result for it, a new reading
  await page.getByTestId('view-board').click();
  await uiAction(page, ctx, { op: 'param', role: 'R2', key: 'R', value: '22k' });
  await waitFresh(page);
  const id2 = await identity(page);
  expect(id2.doc).toBeGreaterThan(id1.doc);
  expect(id2.result).toBe(id2.doc);
  expect(id2.stale).toBe('false');
  const v2 = vMid(10e3, 22e3);
  expect(Math.abs((await dmm(page)) - v2)).toBeLessThan(1e-4);
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');

  // a reload: the board view the learner left, the same identity and revision, the same reading
  await page.reload();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('recent-item').first().locator('button.linkish').click();
  await expect(page.getByTestId('board-view')).toBeVisible();
  await expect(page.getByTestId('view-board')).toHaveAttribute('aria-pressed', 'true');
  await waitFresh(page);
  const id3 = await identity(page);
  expect(id3.id).toBe(id0.id);
  expect(id3.doc).toBe(id2.doc);
  expect(Math.abs((await dmm(page)) - v2)).toBeLessThan(1e-4);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
