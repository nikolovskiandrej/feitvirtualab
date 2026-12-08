// Shared browser-test helpers. Everything here drives the application through real pointer and keyboard input:
// library clicks, clicks on board holes and schematic grid points (converted from model coordinates with the SVG
// screen transform), Inspector fields, instrument controls and the lesson panel buttons. No store or worker is
// called directly from a test.
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { BOARDS, holeIndex, type BoardId } from '../../src/bench/boards';
import { terminalsOf } from '../../src/bench/benchdoc';
import { pinOrder } from '../../src/ui/bench/benchEdit';
import { pinPositions } from '../../src/circuit/netlist';
import { COMPONENT_BY_TYPE, defaultParams } from '../../src/catalog/components';
import type { Action, Check, Exercise, Step } from '../../src/lessons/schema';
import type { PartInst } from '../../src/circuit/doc';

export type Pt = { x: number; y: number };

// ───────────── generic ─────────────

/** collect console errors, page errors and any request that leaves the local origin */
export function watchPage(page: Page): { errors: string[]; external: string[] } {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('request', (r) => {
    // network requests only: the browser's own pages (chrome://, chrome-extension:// of the built-in PDF viewer),
    // data: and blob: URLs never leave the machine
    const u = new URL(r.url());
    if (/^(https?|wss?|ftp):$/.test(u.protocol) && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) external.push(r.url());
  });
  // the same for the page's workers and frames is covered by the context: a service worker would show up here
  page.context().on('request', (r) => {
    let own = false;
    try {
      own = r.frame().page() === page;
    } catch {
      own = false; // service-worker requests have no frame
    }
    const u = new URL(r.url());
    if (!own && /^(https?|wss?|ftp):$/.test(u.protocol) && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) external.push(r.url());
  });
  return { errors, external };
}

export async function openHome(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByTestId('home')).toBeVisible();
}

/** screen (viewport) coordinates of a point given in the user space of an SVG element */
export async function svgToScreen(el: Locator, p: Pt): Promise<Pt> {
  return el.evaluate((node, q) => {
    const m = (node as unknown as SVGGraphicsElement).getScreenCTM();
    if (!m) throw new Error('no CTM');
    return { x: q.x * m.a + q.y * m.c + m.e, y: q.x * m.b + q.y * m.d + m.f };
  }, p);
}

async function inside(page: Page, container: string, s: Pt, margin = 12): Promise<boolean> {
  const box = await page.locator(container).boundingBox();
  if (!box) return false;
  return s.x > box.x + margin && s.x < box.x + box.width - margin && s.y > box.y + margin && s.y < box.y + box.height - margin;
}

/** click a point of an element where the element itself (not something drawn over it) receives the pointer */
export async function clickOwnPoint(page: Page, el: Locator, pathSel?: string): Promise<void> {
  const pt = await el.evaluate((node, sub) => {
    const target = (sub ? node.querySelector(sub) : node) as SVGGraphicsElement | null;
    if (!target) return null;
    const cands: Array<{ x: number; y: number }> = [];
    if (sub && 'getTotalLength' in target) {
      const path = target as unknown as SVGPathElement;
      const L = path.getTotalLength();
      const m = path.getScreenCTM()!;
      for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88]) {
        const p = path.getPointAtLength(L * t);
        cands.push({ x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f });
      }
    } else {
      const r = node.getBoundingClientRect();
      for (const fy of [0.5, 0.35, 0.65, 0.2, 0.8]) for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) cands.push({ x: r.left + r.width * fx, y: r.top + r.height * fy });
    }
    for (const c of cands) {
      const hit = document.elementFromPoint(c.x, c.y);
      if (hit && node.contains(hit)) return c;
    }
    return null;
  }, pathSel ?? null);
  if (!pt) throw new Error('no unobstructed point on the element');
  await page.mouse.click(pt.x, pt.y);
}

// ───────────── bench (board view) ─────────────

const BOARD_SVG = '[data-testid="board-view"]';

export function holeXY(board: BoardId, id: string): Pt {
  const h = holeIndex(BOARDS[board]).get(id);
  if (h) return { x: h.x, y: h.y };
  if (id.startsWith('T:')) {
    const t = terminalsOf(BOARDS[board]).find((x) => x.id === id);
    if (t) return { x: t.x, y: t.y };
  }
  throw new Error(`unknown hole ${id} on ${board}`);
}


export async function clickHole(page: Page, board: BoardId, id: string): Promise<void> {
  const s = await svgToScreen(page.locator(`${BOARD_SVG} path.holes`), holeXY(board, id));
  if (!(await inside(page, BOARD_SVG, s, 4))) throw new Error(`hole ${id} is outside the visible board`);
  await page.mouse.click(s.x, s.y);
}

export async function benchSelectTool(page: Page): Promise<void> {
  await page.getByTestId('btool-select').click();
  await page.keyboard.press('Escape');
}

export async function setPartParam(page: Page, key: string, value: string | number | boolean): Promise<void> {
  const el = page.locator(`#p_${key}`);
  await expect(el, `parameter field ${key}`).toBeVisible();
  const kind = await el.evaluate((e) => `${e.tagName}:${(e as HTMLInputElement).type ?? ''}`);
  if (kind.startsWith('SELECT')) await el.selectOption(String(value));
  else if (kind === 'INPUT:checkbox') await el.setChecked(value === true || value === 'true');
  else {
    await el.fill(String(value));
    await el.press('Enter');
  }
}

async function withProps<T>(page: Page, fn: () => Promise<T>): Promise<T> {
  const props = page.getByTestId('rtab-props');
  const guide = page.getByTestId('rtab-guide');
  const lesson = (await guide.count()) > 0 && (await guide.getAttribute('aria-selected')) === 'true';
  if (lesson) await props.click();
  try {
    return await fn();
  } finally {
    if (lesson) await guide.click();
  }
}

async function setToggle(page: Page, id: string, on: boolean): Promise<void> {
  const b = page.getByTestId(id);
  if (((await b.getAttribute('aria-pressed')) === 'true') !== on) await b.click();
  await expect(b).toHaveAttribute('aria-pressed', String(on));
}

/** instrument setting by model path, through the visible instrument panel */
export async function setInstrument(page: Page, path: string, value: string | number | boolean): Promise<void> {
  if (!(await page.getByTestId('inst-power').or(page.getByTestId('inst-ps')).first().isVisible())) await page.getByTestId('tab-instr').click();
  const knob = /^(vps\.(vpos|vneg)|fgen\.(freq|vpp|offset|duty)|ps\.(vpos|vneg))$/.exec(path);
  if (knob) {
    const el = page.getByTestId(path.replace('.', '-'));
    await el.fill(String(value));
    await el.press('Enter');
    return;
  }
  const tog = /^(vps|fgen|ps)\.on$/.exec(path);
  if (tog) return setToggle(page, `${tog[1]}-on`, value === true || value === 'true');
  if (path === 'fgen.shape') return void (await page.getByTestId(`fgen-shape-${value}`).click());
  if (path === 'fgen.route') return void (await page.getByTestId('fgen-route').selectOption(String(value)));
  if (path === 'dmm.mode') return void (await page.getByTestId(`dmm-mode-${value}`).click());
  let m = /^dio\.dir\.(\d)$/.exec(path);
  if (m) {
    const b = page.getByTestId(`dio-dir-${m[1]}`);
    if ((await b.getAttribute('data-dir')) !== String(value)) await b.click();
    await expect(b).toHaveAttribute('data-dir', String(value));
    return;
  }
  m = /^dio\.out\.(\d)$/.exec(path);
  if (m) return setToggle(page, `dio-${m[1]}`, Number(value) === 1);
  m = /^scope\.(v1|v2|tdiv|mode|cpl1|cpl2|src1|src2)$/.exec(path);
  if (m) return void (await page.getByTestId(`scope-${m[1]}`).selectOption(String(value)));
  m = /^scope\.on([12])$/.exec(path);
  if (m) return void (await page.getByTestId(`scope-on${m[1]}`).setChecked(value === true));
  throw new Error(`no UI mapping for instrument path ${path}`);
}

// ───────────── 2D schematic ─────────────

const SCH = '[data-testid="schematic"]';

export async function docToScreen(page: Page, p: Pt): Promise<Pt> {
  const g = page.locator(`${SCH} > g`).first();
  for (let k = 0; k < 5; k++) {
    const s = await svgToScreen(g, p);
    if (await inside(page, SCH, s, 24)) return s;
    await page.keyboard.press('-'); // zoom out around the centre until the point is visible
  }
  throw new Error(`doc point ${p.x},${p.y} is not visible`);
}

export async function clickDoc(page: Page, p: Pt, opts?: { shift?: boolean }): Promise<void> {
  const s = await docToScreen(page, p);
  if (opts?.shift) await page.keyboard.down('Shift');
  await page.mouse.click(s.x, s.y);
  if (opts?.shift) await page.keyboard.up('Shift');
}

export interface Placed2D {
  ref: string;
  part: PartInst;
}

/** place a part from the library at a grid point; returns its designator */
export async function place2d(page: Page, type: string, at: Pt, rot = 0, flip = false, params?: Record<string, string | number | boolean>): Promise<Placed2D> {
  await page.keyboard.press('Escape');
  await page.getByTestId(`lib-${type}`).click();
  for (let k = 0; k < rot; k++) await page.keyboard.press('r');
  if (flip) await page.keyboard.press('m');
  await clickDoc(page, at);
  await page.keyboard.press('Escape');
  const g = page.locator(`${SCH} g[data-selected="true"][data-ref]`);
  await expect(g).toHaveCount(1);
  const ref = (await g.getAttribute('data-ref'))!;
  const def = COMPONENT_BY_TYPE[type];
  const part: PartInst = { id: ref, type, ref, x: at.x, y: at.y, rot: (rot % 4) as PartInst['rot'], flip, params: { ...defaultParams(def), ...(params ?? {}) } };
  if (params) await withProps(page, async () => {
    for (const [k, v] of Object.entries(params)) await setPartParam(page, k, v);
  });
  return { ref, part };
}

export function pinAt(p: PartInst, pin: string): Pt {
  const q = pinPositions(p).find((x) => x.def.id === pin);
  if (!q) throw new Error(`${p.type} has no pin ${pin}`);
  return q.at;
}

let routeMode: 'hv' | 'vh' = 'hv';
export function resetRoute(): void {
  routeMode = 'hv';
}

/** draw one wire between two grid points / pins with the wire tool */
export async function wire2d(page: Page, a: Pt, b: Pt, route: 'hv' | 'vh' = 'hv'): Promise<void> {
  await page.getByTestId('tool-wire').click();
  if (route !== routeMode) {
    await page.keyboard.press('/');
    routeMode = route;
  }
  await clickDoc(page, a);
  await clickDoc(page, b);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

export async function label2d(page: Page, at: Pt, name: string): Promise<void> {
  await page.getByTestId('tool-label').click();
  await clickDoc(page, at);
  const inp = page.locator('.label-input');
  await inp.fill(name);
  await inp.press('Enter');
  await page.keyboard.press('Escape');
}

export async function select2dPart(page: Page, p: PartInst): Promise<void> {
  await page.getByTestId('tool-select').click();
  const g = page.locator(`${SCH} g[data-ref="${p.ref}"]`);
  for (const d of [
    { x: 0, y: 0 },
    { x: 0, y: -0.5 },
    { x: 0.5, y: 0 },
    { x: -0.5, y: 0.4 },
  ]) {
    await clickDoc(page, { x: p.x + d.x, y: p.y + d.y });
    if ((await g.getAttribute('data-selected')) === 'true') return;
  }
  throw new Error(`could not select ${p.ref}`);
}

export async function setAnalysis(page: Page, kind: string, settings: Record<string, string | number | boolean> = {}): Promise<void> {
  await withProps(page, async () => {
    // the analysis settings are shown while nothing is selected. The keyboard path to them: Escape leaves an
    // Inspector field (reverting an unfinished entry), Escape on the canvas ends a tool or clears the selection.
    const kindSel = page.getByTestId('analysis-kind');
    for (let k = 0; k < 4 && !(await kindSel.isVisible()); k++) await page.keyboard.press('Escape');
    await expect(kindSel, 'analysis settings (nothing selected)').toBeVisible();
    await kindSel.selectOption(kind);
    for (const [k, v] of Object.entries(settings)) {
      const el = page.getByTestId(`an-${k}`);
      if ((await el.count()) === 0) {
        const cb = page.locator(`#ph-rms`);
        if (k === 'phasor.rms') await cb.setChecked(v === true);
        continue;
      }
      if ((await el.evaluate((e) => e.tagName)) === 'SELECT') await el.selectOption(String(v));
      else {
        await el.fill(String(v));
        await el.press('Enter');
      }
    }
  });
}

export { withProps };

/** run the selected analysis and wait for a fresh result for the current document revision */
export async function runAndWait(page: Page, timeout = 90_000): Promise<void> {
  await page.getByTestId('btn-run').click();
  await waitFresh(page, timeout);
}

export async function waitFresh(page: Page, timeout = 90_000): Promise<void> {
  const rev = page.getByTestId('revisions');
  await expect
    .poll(
      async () => {
        const [d, r, s] = await Promise.all([rev.getAttribute('data-doc'), rev.getAttribute('data-result'), rev.getAttribute('data-status')]);
        return s !== 'running' && d === r ? 'fresh' : `${s} doc ${d} result ${r}`;
      },
      { timeout },
    )
    .toBe('fresh');
}

// ───────────── lessons ─────────────

/** the lab library (built-in and imported labs), reached from the dashboard navigation */
export async function openLibrary(page: Page): Promise<void> {
  await openHome(page);
  await page.getByTestId('nav-library').click();
  await expect(page.getByTestId('library')).toBeVisible();
}

export async function startLesson(page: Page, id: string, mode: 'practice' | 'demo' = 'practice'): Promise<void> {
  await openLibrary(page);
  await page.getByTestId(`${mode}-${id}`).click();
  await expect(page.getByTestId('lesson-panel')).toBeVisible();
  resetRoute();
}

export interface ReplayCtx {
  ex: Exercise;
  roles: Map<string, string>;
  parts2d: Map<string, PartInst>;
  board?: BoardId;
}

export function newReplay(ex: Exercise): ReplayCtx {
  return { ex, roles: new Map(), parts2d: new Map(), board: ex.workspace === 'bench' ? (ex.board ?? 'ni-elvis-2plus') : undefined };
}

function point2d(ctx: ReplayCtx, p: { role: string; pin: string } | Pt): Pt {
  if ('role' in p) {
    const part = ctx.parts2d.get(p.role);
    if (!part) throw new Error(`role ${p.role} not placed`);
    return pinAt(part, p.pin);
  }
  return p;
}

async function answerQuestion(page: Page, ex: Exercise, id: string, value?: string): Promise<void> {
  const q = ex.questions?.find((x) => x.id === id);
  if (!q) throw new Error(`no question ${id}`);
  const v = value ?? q.demo;
  if (v === undefined) throw new Error(`question ${id} has no demo answer`);
  const box = page.getByTestId(`q-${id}`);
  if (q.type === 'choice') {
    const ids = v.split(',').map((x) => x.trim());
    for (const c of q.choices ?? []) {
      const inp = box.locator(`input[value="${c.id}"]`);
      if ((await inp.getAttribute('type')) === 'radio') {
        if (ids.includes(c.id)) await inp.check();
      } else await inp.setChecked(ids.includes(c.id));
    }
  } else await box.locator('input, textarea').first().fill(v);
}

/** perform one demo action through the UI */
export async function uiAction(page: Page, ctx: ReplayCtx, a: Action): Promise<void> {
  const board = ctx.board!;
  switch (a.op) {
    case 'clear': {
      // as a learner clears the board for the next task: every wire not between kept rails, then every part, one by one
      await benchSelectTool(page);
      const keep = a.keep ?? [];
      const kept = (h: string | null) => !!h && keep.some((k) => h.startsWith(k));
      // by id: positional locators would shift as wires are deleted
      const wires = await page.locator(`${BOARD_SVG} g.bwire`).evaluateAll((gs) => gs.map((g) => ({ id: g.getAttribute('data-wire')!, a: g.getAttribute('data-a'), b: g.getAttribute('data-b') })));
      for (const { id, a: ea, b: eb } of wires) {
        if (kept(ea) && kept(eb)) continue;
        await clickOwnPoint(page, page.locator(`${BOARD_SVG} g.bwire[data-wire="${id}"]`), '.win');
        await expect(page.locator(`${BOARD_SVG} g.bwire[data-wire="${id}"]`)).toHaveClass(/sel/);
        await page.keyboard.press('Delete');
        await expect(page.locator(`${BOARD_SVG} g.bwire[data-wire="${id}"]`)).toHaveCount(0);
      }
      for (const ref of await page.locator(`${BOARD_SVG} g[data-ref]`).evaluateAll((gs) => gs.map((g) => g.getAttribute('data-ref')!))) {
        const g = page.locator(`${BOARD_SVG} g[data-ref="${ref}"]`);
        await clickOwnPoint(page, g);
        await expect(g).toHaveAttribute('data-selected', 'true');
        await page.keyboard.press('Delete');
        await expect(g).toHaveCount(0);
      }
      ctx.roles.clear();
      return;
    }
    case 'place': {
      await benchSelectTool(page);
      await page.getByTestId(`lib-${a.type}`).click();
      if (a.dip) await clickHole(page, board, a.dip);
      else for (const pd of pinOrder(a.type, a.params)) await clickHole(page, board, a.pins![pd.id]);
      const g = page.locator(`${BOARD_SVG} g[data-selected="true"][data-ref]`);
      await expect(g, `placed ${a.type}`).toHaveCount(1);
      ctx.roles.set(a.role, (await g.getAttribute('data-ref'))!);
      if (a.params) await withProps(page, async () => {
        for (const [k, v] of Object.entries(a.params!)) if ((await page.locator(`#p_${k}`).count()) > 0) await setPartParam(page, k, v);
      });
      await page.keyboard.press('Escape');
      return;
    }
    case 'wire': {
      await page.getByTestId('btool-wire').click();
      await clickHole(page, board, a.a);
      await clickHole(page, board, a.b);
      await expect(page.locator(`${BOARD_SVG} g.bwire[data-a="${a.a}"][data-b="${a.b}"]`), `wire ${a.a} → ${a.b}`).toHaveCount(1);
      return;
    }
    case 'unwire': {
      await benchSelectTool(page);
      const sel = a.b ? `g.bwire[data-a="${a.a}"][data-b="${a.b}"], ${BOARD_SVG} g.bwire[data-a="${a.b}"][data-b="${a.a}"]` : `g.bwire[data-a="${a.a}"], ${BOARD_SVG} g.bwire[data-b="${a.a}"]`;
      const w = page.locator(`${BOARD_SVG} ${sel}`).first();
      const id = await w.getAttribute('data-wire');
      await clickOwnPoint(page, w, '.win');
      await expect(page.locator(`${BOARD_SVG} g.bwire[data-wire="${id}"]`)).toHaveClass(/sel/);
      await page.keyboard.press('Delete');
      await expect(page.locator(`${BOARD_SVG} g.bwire[data-wire="${id}"]`)).toHaveCount(0);
      return;
    }
    case 'remove': {
      await benchSelectTool(page);
      const ref = ctx.roles.get(a.role);
      if (!ref) throw new Error(`role ${a.role} not placed`);
      const g = page.locator(`${BOARD_SVG} g[data-ref="${ref}"]`);
      await clickOwnPoint(page, g);
      await expect(g).toHaveAttribute('data-selected', 'true');
      await page.keyboard.press('Delete');
      await expect(g).toHaveCount(0);
      ctx.roles.delete(a.role);
      return;
    }
    case 'power':
      if (!(await page.getByTestId('inst-power').isVisible())) await page.getByTestId('tab-instr').click();
      if (a.workstation !== undefined) await setToggle(page, 'pw-ws', a.workstation);
      if (a.board !== undefined) await setToggle(page, 'pw-board', a.board);
      return;
    case 'set':
      return setInstrument(page, a.path, a.value);
    case 'param': {
      if (ctx.board) {
        const ref = ctx.roles.get(a.role)!;
        await benchSelectTool(page);
        await clickOwnPoint(page, page.locator(`${BOARD_SVG} g[data-ref="${ref}"]`));
      } else await select2dPart(page, ctx.parts2d.get(a.role)!);
      await withProps(page, () => setPartParam(page, a.key, a.value));
      if (!ctx.board) {
        const p = ctx.parts2d.get(a.role)!;
        p.params = { ...p.params, [a.key]: a.value };
      }
      return;
    }
    case 'cable': {
      const det = page.locator('details.cables');
      if (!(await det.getAttribute('open'))) await det.locator('summary').click();
      await page.getByTestId(`cable-${a.from}`).selectOption(a.to ?? '');
      return;
    }
    case 'record': {
      const tbl = page.getByTestId(`table-${a.table}`);
      const filled = tbl.locator('tbody tr.ok, tbody tr.bad');
      const note = tbl.locator('p.verdict');
      const n0 = await filled.count();
      const t0 = (await note.count()) ? await note.innerText() : '';
      await tbl.getByTestId('record-row').click();
      await expect
        .poll(async () => (await filled.count()) !== n0 || ((await note.count()) > 0 && (await note.innerText()) !== t0), { timeout: 60_000 })
        .toBe(true);
      await expect(note, `record ${a.table}`).toHaveClass(/\bok\b/);
      return;
    }
    case 'answer':
      return answerQuestion(page, ctx.ex, a.id, a.value);
    case 'place2d': {
      const r = await place2d(page, a.type, { x: a.x, y: a.y }, a.rot ?? 0, a.flip ?? false, a.params as Record<string, string> | undefined);
      ctx.roles.set(a.role, r.ref);
      ctx.parts2d.set(a.role, r.part);
      return;
    }
    case 'wire2d':
      return wire2d(page, point2d(ctx, a.a), point2d(ctx, a.b), a.route ?? 'hv');
    case 'label2d':
      return label2d(page, point2d(ctx, a.at), a.name);
    case 'analysis':
      return setAnalysis(page, a.kind, (a.settings ?? {}) as Record<string, string | number | boolean>);
    default:
      throw new Error(`no UI replay for action ${a.op}`);
  }
}

export function ranKind(c: Check | undefined): string | null {
  if (!c) return null;
  if (c.kind === 'ran') return c.analysis;
  if (c.kind === 'all' || c.kind === 'any') {
    for (const x of c.checks) {
      const k = ranKind(x);
      if (k) return k;
    }
  }
  return null;
}

/** perform a step's demonstration actions and answers through the UI (as a learner would) */
export async function doStep(page: Page, ctx: ReplayCtx, step: Step, skip: (a: Action, i: number) => boolean = () => false): Promise<void> {
  const acts = step.demo ?? [];
  for (let i = 0; i < acts.length; i++) if (!skip(acts[i], i)) await uiAction(page, ctx, acts[i]);
  const answered = new Set(acts.filter((a) => a.op === 'answer').map((a) => (a as { id: string }).id));
  for (const q of step.questions ?? []) if (!answered.has(q)) await answerQuestion(page, ctx.ex, q);
  // a learner who sets up an analysis presses “Симулирај” to see it, even where the check simulates on its own
  if (ranKind(step.check) || step.kind === 'run' || acts.some((a) => a.op === 'analysis')) await runAndWait(page);
}

/** press “Провери” and return the What/Why/Next card */
export async function checkStep(page: Page): Promise<Locator> {
  const btn = page.getByTestId('btn-check');
  await btn.click();
  const wwn = page.getByTestId('wwn');
  await expect(wwn).toBeVisible({ timeout: 90_000 });
  await expect(btn).toBeEnabled({ timeout: 90_000 });
  return wwn;
}

export async function expectStep(page: Page, step: Step): Promise<void> {
  await expect(page.getByTestId('step')).toHaveAttribute('data-step', step.id);
}

/** complete a whole lesson in “Пробај сам” through UI actions; returns per-step evidence */
export async function completeLesson(page: Page, ex: Exercise, opts: { from?: number; to?: number; onStep?: (i: number, step: Step) => Promise<void> } = {}): Promise<ReplayCtx> {
  const ctx = newReplay(ex);
  if (ctx.board) {
    await page.getByTestId('view-board').click();
    await expect(page.getByTestId('board-view')).toBeVisible();
    await page.getByTestId('btn-fit').click();
  }
  const to = opts.to ?? ex.steps.length;
  for (let i = opts.from ?? 0; i < to; i++) {
    const step = ex.steps[i];
    await expectStep(page, step);
    await doStep(page, ctx, step);
    if (step.check) {
      const wwn = await checkStep(page);
      await expect(wwn, `${ex.id} ${step.id}: ${await wwn.innerText()}`).toHaveClass(/\bok\b/);
    }
    if (opts.onStep) await opts.onStep(i, step);
    if (i < ex.steps.length - 1) await page.getByTestId('btn-next').click();
  }
  return ctx;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ───────────── reading displayed numbers ─────────────

const PREFIX: Record<string, number> = { T: 1e12, G: 1e9, M: 1e6, k: 1e3, '': 1, m: 1e-3, µ: 1e-6, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };

/** parse an engineering-notation value as displayed (“−4.519 V”, “3,52 V”, “159.2 Hz”, “10 MΩ”) */
export function parseShown(text: string): number {
  const t = text.replace(/−/g, '-').replace(/,/g, '.').trim();
  const m = /(-?\d+(?:\.\d+)?(?:e-?\d+)?)\s*([TGMkmµunpf]?)(?=[A-Za-zΩ°%]|\s|$)/.exec(t);
  if (!m) throw new Error(`no number in “${text}”`);
  return Number(m[1]) * (PREFIX[m[2]] ?? 1);
}

// ───────────── typeset text ─────────────
// Symbols are typeset in LaTeX (KaTeX) by <Rich>/<Tex> (src/ui/Rich.tsx); each formula keeps the wording it was
// typeset from in data-plain. These read a region as that wording, e.g. “V(MID) = 4.998 V”.

/** the text of an element with every typeset formula replaced by its original wording, spaces collapsed */
export async function plainText(loc: Locator): Promise<string> {
  return loc.evaluate((el) => {
    const c = el.cloneNode(true) as HTMLElement;
    c.querySelectorAll<HTMLElement>('.tx').forEach((m) => m.replaceWith(m.dataset.plain ?? ''));
    return (c.textContent ?? '').replace(/\s+/g, ' ').trim();
  });
}

/** plainText() of every element a locator matches */
export async function plainTexts(loc: Locator): Promise<string[]> {
  return loc.evaluateAll((els) =>
    els.map((el) => {
      const c = el.cloneNode(true) as HTMLElement;
      c.querySelectorAll<HTMLElement>('.tx').forEach((m) => m.replaceWith(m.dataset.plain ?? ''));
      return (c.textContent ?? '').replace(/\s+/g, ' ').trim();
    }),
  );
}

/** value cell of a row in the Measurements tab, by its first-column label (as written, e.g. “V(MID)”) */
export async function measRow(page: Page, label: string): Promise<string> {
  await page.getByTestId('tab-meas').click();
  const row = page.locator('.results table.kv tr', { has: page.locator(`th[data-key="${label.replace(/["\\]/g, '\\$&')}"]`) }).first();
  await expect(row, `measurement row ${label}`).toBeVisible();
  return plainText(row.locator('td').first());
}

// ───────────── plots ─────────────

export interface Readout {
  /** the cursor position as displayed (s or Hz) */
  x: number;
  values: Record<string, number>;
}

/** the plot wrappers in the Plots tab (one for a transient, magnitude + phase for a Bode plot) */
export function plots(page: Page): Locator {
  return page.locator('.results .plot');
}

export async function legend(plot: Locator): Promise<string[]> {
  return plainTexts(plot.locator('.plot-legend .leg'));
}

/** the cursor read-out under a plot, parsed */
export async function readout(plot: Locator): Promise<Readout> {
  const ro = plot.locator('.readout');
  await expect(ro).toBeVisible();
  const text = await plainText(ro);
  const head = /^@\s*([^:]+):/.exec(text.trim());
  if (!head) throw new Error(`unexpected read-out “${text}”`);
  const values: Record<string, number> = {};
  for (const b of await plainTexts(ro.locator('b'))) {
    const k = b.indexOf(' = ');
    if (k > 0) values[b.slice(0, k).trim()] = parseShown(b.slice(k + 3));
  }
  return { x: parseShown(head[1]), values };
}

/** move the cursor by clicking the plot at a pixel offset from the canvas' left edge */
export async function scrubPx(page: Page, plot: Locator, px: number): Promise<Readout> {
  const cv = plot.locator('canvas');
  await cv.scrollIntoViewIfNeeded();
  const box = (await cv.boundingBox())!;
  await page.mouse.click(box.x + px, box.y + box.height / 2);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return readout(plot);
}

/** drawing width of a plot canvas: the margins are fixed (62 px left, 12 px right) */
export async function plotSpan(plot: Locator): Promise<{ x0: number; x1: number }> {
  const box = (await plot.locator('canvas').boundingBox())!;
  return { x0: 62, x1: box.width - 12 };
}

// ───────────── handout PDFs ─────────────

/** every request that would leave this machine fails (and is recorded by watchPage) */
export async function offline(ctx: BrowserContext): Promise<void> {
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    return /^https?:$/.test(u.protocol) && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ? r.abort('internetdisconnected') : r.continue();
  });
}

export async function storedExercises(page: Page): Promise<Exercise[]> {
  return page.evaluate(
    () =>
      new Promise<Exercise[]>((res, rej) => {
        const r = indexedDB.open('feit-virtual-lab');
        r.onsuccess = () => {
          const g = r.result.transaction('exercises').objectStore('exercises').getAll();
          g.onsuccess = () => res(g.result as Exercise[]);
          g.onerror = () => rej(g.error);
        };
        r.onerror = () => rej(r.error);
      }),
  );
}

export async function importPdf(page: Page, path: string): Promise<void> {
  await page.getByTestId('pdf-input').setInputFiles(path);
  await expect(page.getByTestId('pdf-done').or(page.getByTestId('pdf-error'))).toBeVisible({ timeout: 120_000 });
}

