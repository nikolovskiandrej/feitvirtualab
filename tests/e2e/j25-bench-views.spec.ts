// Journey 25: what the bench views show and take. The 7-segment display of the LD-4 counter counts in the 3D view as
// it does on the flat board; a touch the system takes over does not block the next tap; a potentiometer at an end
// stop is drawn there.
import { expect, test, type Page } from '@playwright/test';
import { BOARDS, type BoardId } from '../../src/bench/boards';
import { emptyBench, type BenchDoc } from '../../src/bench/benchdoc';
import * as B from '../../src/ui/bench/benchEdit';
import { LESSON_BY_ID } from '../../src/lessons/library';
import { demoStep, newProgress, startWork, type EvalEnv } from '../../src/lessons/session';
import { runAnalysis } from '../../src/sim/run';
import { exportProject, newProject } from '../../src/storage/project';
import { holeXY, openHome, sleep, svgToScreen, waitFresh, watchPage } from './helpers';

async function openBench(page: Page, title: string, bench: BenchDoc): Promise<void> {
  const p = { ...newProject(title, '3d'), bench };
  await openHome(page);
  await page.locator('[data-testid="import"] input[type="file"]').setInputFiles({ name: 'bench.feitlab.json', mimeType: 'application/json', buffer: Buffer.from(await exportProject(p, 'test'), 'utf8') });
  await page.getByTestId('confirm-import').click();
  await expect(page.getByTestId('statusbar')).toBeVisible();
}

/** the bench of LD-4 as its own “Show me” builds it, up to the counter clocked at 4 Hz */
function counterBench(): BenchDoc {
  const ex = LESSON_BY_ID['ld-4'];
  const env: EvalEnv = { sim: (r) => runAnalysis({ reqId: 0, ...r }) };
  let work = startWork(ex);
  let progress = newProgress(ex, 'demo');
  for (let i = 0; i < ex.steps.length; i++) {
    ({ work, progress } = demoStep(ex, { ...progress, step: i }, work, env, i));
    if (ex.steps[i].id === 'ld4-up') return work.bench!;
  }
  throw new Error('ld4-up not found');
}

test('J25a — the LD-4 counter counts on the 3D display while the run is replayed', async ({ page }) => {
  test.setTimeout(180_000);
  const w = watchPage(page);
  await openBench(page, 'Бројач', counterBench());
  await page.getByTestId('view-3d').click();
  await expect(page.getByTestId('play-chip')).toBeVisible({ timeout: 90_000 });
  await page.getByTestId('view-top').click();
  // the middle of the canvas, clear of the read-outs over its edges: nothing there moves but the display
  const box = (await page.getByTestId('bench3d-canvas').boundingBox())!;
  const clip = { x: box.x + 10, y: box.y + box.height * 0.2, width: box.width - 20, height: box.height * 0.6 };
  await page.mouse.move(2, 2);
  await sleep(500);
  const seen = new Set<string>();
  for (let k = 0; k < 12; k++) {
    seen.add((await page.screenshot({ clip })).toString('base64'));
    await sleep(200);
  }
  expect(seen.size, 'different digits seen in 2.4 s of a 4 Hz count').toBeGreaterThanOrEqual(4);
  expect(w.errors).toEqual([]);
});

test('J25b — flat board: a cancelled touch leaves the next tap a tap; the knob of a potentiometer at 0 % and 100 %', async ({ page }) => {
  const BOARD: BoardId = 'breadboard-830';
  let bench = emptyBench(BOARD);
  const cols = [5, 15].map((r) => ({ '1': `M:a${r}`, W: `M:a${r + 2}`, '2': `M:a${r + 4}` }));
  for (const [k, pos] of ['0', '100'].entries()) {
    const r = B.placePart(bench, 'pot', cols[k], { pos });
    if (!r.ok) throw new Error(JSON.stringify(r));
    bench = r.bench;
  }
  const w = watchPage(page);
  await openBench(page, 'Потенциометри', bench);
  await page.getByTestId('view-board').click();
  await waitFresh(page);
  const knob = (ref: string) => page.locator(`[data-testid="board-view"] [data-ref="${ref}"] g.bpart > line`).first().evaluate((l) => [Number(l.getAttribute('x2')) - Number(l.getAttribute('x1')), Number(l.getAttribute('y2')) - Number(l.getAttribute('y1'))]);
  const s = 2.6 * Math.SQRT1_2;
  const [a, b] = [await knob(bench.parts[0].ref), await knob(bench.parts[1].ref)];
  for (const [got, want] of [[a[0], -s], [a[1], s], [b[0], s], [b[1], s]]) expect(got).toBeCloseTo(want, 6); // both end stops point down, left and right

  // a finger the system takes away (pointercancel), then a tap on an empty hole
  const hole = BOARDS[BOARD].holes.find((h) => h.id === 'M:j40')!.id;
  const svg = page.locator('[data-testid="board-view"] svg.board');
  const at = await svgToScreen(svg.locator('> g').first(), holeXY(BOARD, hole));
  await svg.evaluate((el, p) => {
    const fire = (type: string, id: number, x: number, y: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, button: 0, bubbles: true }));
    fire('pointerdown', 11, p.x - 60, p.y - 40);
    fire('pointercancel', 11, p.x - 60, p.y - 40);
    fire('pointerdown', 12, p.x, p.y);
    fire('pointerup', 12, p.x, p.y);
  }, at);
  await expect(page.locator('.inspector')).toContainText(hole);
  expect(w.errors).toEqual([]);
});
