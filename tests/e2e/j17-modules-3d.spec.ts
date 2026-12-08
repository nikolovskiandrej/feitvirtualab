// Journey 17: an Arduino Uno and a Raspberry Pi Pico on the bench, in the 3D view. The redrawn models must not move
// what the learner aims at: every header socket of the Uno, every hole beside the Pico, rails and instrument
// terminals are hovered and clicked at hit targets computed here from the camera the view reports (a pinhole
// projection, independent of three.js) at the height where the model draws them:
// - the generic 830 board stands 8.5 mm on the table; the Uno lies on the table on 1.5 mm feet, PCB 1.6 mm, female
//   headers 8.5 mm → its sockets are 1.5 + 1.6 + 8.5 − 8.5 = 3.1 mm above the breadboard's surface;
// - on the NI ELVIS II+ the Uno lies on the workstation deck and the prototyping board's surface is 1.6 mm above the
//   deck → its sockets are 11.6 − 1.6 = 10.0 mm above the board's surface.
// The wires drawn in 3D keep exactly those endpoints (seen in the flat board view and after reopening), and the
// circuit conducts there: Uno 5V → row 20 reads 5.000 V; the Pico's 3V3(OUT) and VBUS pins, standing in the holes
// h34 and h30, put 3.300 V and 5.000 V on their rows.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { BOARDS, MODULES, type BoardId } from '../../src/bench/boards';
import { benchSelectTool, clickHole, holeXY, openHome, waitFresh, watchPage } from './helpers';

const EVID = 'test-results/evidence';
type Pt = { x: number; y: number };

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

/** screen point of board point (x, y) at height h above the board's surface, through the camera the view drew with */
async function screenOf(page: Page, p: Pt, h = 0): Promise<Pt> {
  const cam = JSON.parse((await page.getByTestId('bench3d').getAttribute('data-camera'))!) as Cam;
  const box = (await page.getByTestId('bench3d-canvas').boundingBox())!;
  const zc = unit(sub(cam.p, cam.t));
  const xc = unit(cross(cam.up, zc));
  const yc = cross(zc, xc);
  const v = sub([p.x, cam.surface + h, p.y], cam.p);
  const depth = -dot(v, zc);
  const f = box.height / 2 / Math.tan((cam.fov * Math.PI) / 360);
  return { x: box.x + box.width / 2 + (dot(v, xc) / depth) * f, y: box.y + box.height / 2 - (dot(v, yc) / depth) * f };
}
const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** the Uno lies 14 mm right of the board's edge, 8 mm from its top (pins per the Uno R3 drawing in MODULES) */
function unoPin(board: BoardId, pin: string): Pt {
  const p = MODULES['arduino-uno-r3'].pins.find((x) => x.id === pin);
  if (!p) throw new Error(`no Uno pin ${pin}`);
  return { x: BOARDS[board].w + 14 + p.x, y: 8 + p.y };
}

/** endpoint id → its board point and height above the board's surface */
function target(board: BoardId, id: string, unoH: number): { at: Pt; h: number } {
  const m = /^M:uno1:(.+)$/.exec(id);
  return m ? { at: unoPin(board, m[1]), h: unoH } : { at: holeXY(board, id), h: 0 };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function aim(page: Page, board: BoardId, id: string, unoH: number): Promise<Pt> {
  const t = target(board, id, unoH);
  return screenOf(page, t.at, t.h);
}

test('J17 — Uno and Pico in 3D: sockets picked, wired and conducting where drawn, in two views and after reopening', async ({ page }) => {
  test.setTimeout(240_000);
  const w = watchPage(page);
  mkdirSync(EVID, { recursive: true });
  const BOARD: BoardId = 'breadboard-830';
  const UNO_H = 3.1;
  await openHome(page);
  await page.getByTestId('new-classic').click();
  await page.getByTestId('view-board').click();
  // the Uno: module tool, then any click on the board; the Pico: pin 1 in column c (it straddles the channel)
  await page.getByTestId('lib-module-arduino-uno-r3').click();
  await clickHole(page, BOARD, 'M:a5');
  await expect(page.locator('[data-testid="board-view"] g.module[data-module="uno1"]')).toHaveCount(1);
  await page.getByTestId('lib-module-pico').click();
  await clickHole(page, BOARD, 'M:c30');
  await expect(page.locator('[data-testid="board-view"] g.module[data-module="pico1"]')).toHaveCount(1);

  await page.getByTestId('view-3d').click();
  await expect(page.getByTestId('bench3d-canvas')).toBeVisible();
  await frames(page);
  const hud = page.locator('[data-testid="bench3d"] .canvas-hud.bottom');
  const hover = async (id: string) => {
    const s = await aim(page, BOARD, id, UNO_H);
    await page.mouse.move(s.x, s.y);
    await expect(hud, `hover ${id}`).toHaveText(new RegExp(`^${esc(id)} · `));
  };
  // Uno sockets on both headers (digital, power, analog), board holes on both sides of the Pico, rails, a terminal
  const SPOTS = ['M:uno1:H6', 'M:uno1:D0', 'M:uno1:D7', 'M:uno1:PWR5', 'M:uno1:PWR6', 'M:uno1:A0', 'M:uno1:A5', 'M:a20', 'M:b30', 'M:i34', 'M:j63', 'P1:1:1', 'P2:0:50'];
  for (const view of ['f', 't'] as const) {
    await page.keyboard.press(view);
    await frames(page);
    for (const id of SPOTS) await hover(id);
  }
  await page.keyboard.press('f');
  await frames(page);

  // two wires drawn in 3D: Uno 5V → M:a20, Uno GND → the top − rail
  await page.getByTestId('btool-wire').click();
  for (const [a, b] of [
    ['M:uno1:PWR5', 'M:a20'],
    ['M:uno1:PWR6', 'P1:0:3'],
  ]) {
    const s = await aim(page, BOARD, a, UNO_H);
    await page.mouse.click(s.x, s.y);
    const e = await aim(page, BOARD, b, UNO_H);
    await page.mouse.click(e.x, e.y);
  }
  await benchSelectTool(page);
  await waitFresh(page);
  // the circuit conducts where the parts are drawn: the Uno's 5 V on row 20, the Pico's supplies on their rows
  const reads = async () => {
    for (const [id, v] of [
      ['M:e20', '5.000 V'],
      ['M:j34', '3.300 V'], // Pico pin 36 = 3V3(OUT) in M:h34
      ['M:j30', '5.000 V'], // Pico pin 40 = VBUS in M:h30
    ]) {
      const s = await aim(page, BOARD, id, UNO_H);
      await page.mouse.move(s.x, s.y);
      await expect(hud, `reading at ${id}`).toHaveText(new RegExp(`^${esc(id)} · .* · ${esc(v)}$`));
    }
  };
  await reads();
  await page.mouse.move(5, 5);
  await frames(page);
  await page.getByTestId('bench3d').screenshot({ path: `${EVID}/j17-830-uno-pico-3d.png` });

  // the same endpoints in the flat board view
  await page.getByTestId('view-board').click();
  const wire = (a: string, b: string) => page.locator(`[data-testid="board-view"] g.bwire[data-a="${a}"][data-b="${b}"]`);
  await expect(wire('M:uno1:PWR5', 'M:a20')).toHaveCount(1);
  await expect(wire('M:uno1:PWR6', 'P1:0:3')).toHaveCount(1);
  await page.getByTestId('view-3d').click();
  await expect(page.getByTestId('bench3d-canvas')).toBeVisible();
  await expect(page.getByTestId('save-state')).toHaveText('✓ Зачувано');

  // reopened from the recent list: the 3D view, the same wires, the same picking and readings
  await page.getByTestId('btn-home').click();
  await page.getByTestId('recent-item').first().locator('button.linkish').click();
  await expect(page.getByTestId('bench3d-canvas')).toBeVisible();
  await waitFresh(page);
  await frames(page);
  for (const id of ['M:uno1:PWR5', 'M:uno1:H6', 'M:a20']) await hover(id);
  await reads();
  await page.getByTestId('view-board').click();
  await expect(wire('M:uno1:PWR5', 'M:a20')).toHaveCount(1);
  await expect(wire('M:uno1:PWR6', 'P1:0:3')).toHaveCount(1);

  // NI ELVIS II+: the Uno on the deck, its sockets 10 mm above the prototyping board
  const NI: BoardId = 'ni-elvis-2plus';
  await page.getByTestId('btn-home').click();
  await page.getByTestId('new-ni').click();
  await page.getByTestId('view-board').click();
  await page.getByTestId('lib-module-arduino-uno-r3').click();
  await clickHole(page, NI, 'A:a5');
  await page.getByTestId('view-3d').click();
  await expect(page.getByTestId('bench3d-canvas')).toBeVisible();
  await frames(page);
  for (const view of ['f', 't'] as const) {
    await page.keyboard.press(view);
    await frames(page);
    for (const id of ['M:uno1:H6', 'M:uno1:PWR5', 'M:uno1:A0', 'A:a20', 'B:j54', 'sig:+5V:1', 'T:DMM_V']) {
      const s = await aim(page, NI, id, 10.0);
      await page.mouse.move(s.x, s.y);
      await expect(hud, `NI hover ${id}`).toHaveText(new RegExp(`^${esc(id)} · `));
    }
  }
  await page.keyboard.press('f');
  await frames(page);
  await page.getByTestId('btool-wire').click();
  for (const id of ['M:uno1:PWR5', 'A:a20']) {
    const s = await aim(page, NI, id, 10.0);
    await page.mouse.click(s.x, s.y);
  }
  await benchSelectTool(page);
  await waitFresh(page);
  const s = await aim(page, NI, 'A:e20', 10.0);
  await page.mouse.move(s.x, s.y);
  await expect(hud).toHaveText(/^A:e20 · .* · 5\.000 V$/);
  await page.mouse.move(5, 5);
  await frames(page);
  await page.getByTestId('bench3d').screenshot({ path: `${EVID}/j17-ni-uno-3d.png` });
  await page.getByTestId('view-board').click();
  await expect(page.locator('[data-testid="board-view"] g.bwire[data-a="M:uno1:PWR5"][data-b="A:a20"]')).toHaveCount(1);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
