// Journey 15: the phasor diagram draws what the phasor table says. For an RC low-pass at its corner frequency and a
// resistive divider: each arrow's on-screen direction (Im up, equal axes) is the table's angle, its length over the
// circle is the table's magnitude over the stated full scale, peak/RMS changes lengths and readouts but no angle,
// the schematic tags say which one they show, arrowheads belong to their own arrows, labels neither overlap nor get
// cut off — at 1440 × 900 and again at 360 × 640.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { emptyDoc, type AnalysisSettings, type CircuitDoc, type PartInst } from '../../src/circuit/doc';
import { pinPositions } from '../../src/circuit/netlist';
import { COMPONENT_BY_TYPE, defaultParams } from '../../src/catalog/components';
import { openHome, parseShown, plainText, plainTexts, runAndWait, setAnalysis, watchPage } from './helpers';

const EVID = 'test-results/evidence';
const FC = 1000;
// C = 1/(2π·1 kΩ·1 kHz) = 159.1549 nF, written as a student would
const C = '159.1549n';

function projectFile(title: string, specs: Array<{ type: string; ref: string; params?: Record<string, string>; pins: Record<string, string> }>, analysis: Partial<AnalysisSettings>): string {
  const doc: CircuitDoc = emptyDoc(title);
  specs.forEach((s, k) => {
    const part: PartInst = { id: `p_${s.ref}`, type: s.type, ref: s.ref, x: 8 * k, y: 0, rot: 0, flip: false, params: { ...defaultParams(COMPONENT_BY_TYPE[s.type]), ...(s.params ?? {}) } };
    doc.parts.push(part);
    for (const { def, at } of pinPositions(part)) if (s.pins[def.id] !== undefined) doc.labels.push({ id: `l_${s.ref}_${def.id}`, at, name: s.pins[def.id] });
  });
  doc.analysis = { ...doc.analysis, ...analysis };
  const now = new Date().toISOString();
  return JSON.stringify({ format: 'feit-vlab.project', version: 1, id: `prj_${title.length}`, title, createdAt: now, updatedAt: now, doc, bench: null, view: '2d' });
}
const src = { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '1', freq: String(FC), phase: '0' }, pins: { '+': 'IN', '-': '0' } };
const rc = projectFile('RC на fc', [src, { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'IN', '2': 'OUT' } }, { type: 'capacitor', ref: 'C1', params: { C }, pins: { '1': 'OUT', '2': '0' } }], { kind: 'phasor', phasor: { freq: FC, rms: true } });
const div = projectFile('Делител', [src, { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'IN', '2': 'OUT' } }, { type: 'resistor', ref: 'R2', params: { R: '1k' }, pins: { '1': 'OUT', '2': '0' } }], { kind: 'phasor', phasor: { freq: FC, rms: true } });

async function open(page: Page, name: string, text: string): Promise<void> {
  await openHome(page);
  await page.locator('[data-testid="import"] input[type="file"]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });
  await page.getByTestId('confirm-import').click();
  await expect(page.getByTestId('statusbar')).toBeVisible();
  await runAndWait(page);
}

interface Drawn {
  q: string;
  deg: number;
  mag: number;
  screenDeg: number;
  screenLen: number;
  zero: boolean;
  markerOk: boolean;
}

/** each drawn vector: its data, its on-screen direction and length, and whether its arrowhead is its own */
async function drawn(page: Page): Promise<{ vectors: Drawn[]; radiusPx: number; square: number; labelsOverlap: string[]; labelsOutside: string[] }> {
  return page.locator('[data-testid="phasor"] svg.phasor-svg').evaluate((svg) => {
    const m = (svg as SVGGraphicsElement).getScreenCTM()!;
    const scr = (x: number, y: number) => ({ x: x * m.a + y * m.c + m.e, y: x * m.b + y * m.d + m.f });
    const o = scr(0, 0);
    const R = Number(svg.getAttribute('data-radius'));
    const rp = scr(R, 0);
    const vectors = [...svg.querySelectorAll('g[data-q]')].map((g) => {
      const x = Number(g.getAttribute('data-x'));
      const y = Number(g.getAttribute('data-y'));
      const p = scr(x, y);
      const line = g.querySelector('line');
      let markerOk = true;
      if (line) {
        const id = /url\(#([^)]+)\)/.exec(line.getAttribute('marker-end') ?? '')?.[1];
        const mk = id ? svg.querySelector(`marker#${CSS.escape(id)} path`) : null;
        markerOk = !!mk && mk.getAttribute('fill') === line.getAttribute('stroke');
      }
      return { q: g.getAttribute('data-q')!, deg: Number(g.getAttribute('data-deg')), mag: Number(g.getAttribute('data-mag')), screenDeg: (Math.atan2(-(p.y - o.y), p.x - o.x) * 180) / Math.PI, screenLen: Math.hypot(p.x - o.x, p.y - o.y), zero: g.getAttribute('data-zero') === '1', markerOk };
    });
    const box = svg.getBoundingClientRect();
    const labels = [...svg.querySelectorAll('.ph-label, .ph-axis')].map((t) => ({ t: t.textContent ?? '', r: t.getBoundingClientRect() }));
    const labelsOverlap: string[] = [];
    for (let i = 0; i < labels.length; i++)
      for (let j = 0; j < i; j++) {
        const a = labels[i].r;
        const b = labels[j].r;
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) labelsOverlap.push(`${labels[i].t} × ${labels[j].t}`);
      }
    // nothing outside the viewport or outside the panel that holds the diagram
    let clip: Element | null = svg.parentElement;
    while (clip && getComputedStyle(clip).overflow === 'visible') clip = clip.parentElement;
    const cr = clip ? clip.getBoundingClientRect() : { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
    const labelsOutside = labels.filter(({ r }) => r.left < Math.max(0, cr.left) - 1 || r.right > Math.min(innerWidth, cr.right) + 1).map((l) => l.t);
    return { vectors, radiusPx: Math.hypot(rp.x - o.x, rp.y - o.y), square: box.width / box.height, labelsOverlap, labelsOutside };
  });
}

async function tableRow(page: Page, key: string): Promise<{ mag: number; ang: number }> {
  const row = page.locator('[data-testid="phasor"] table.kv tr', { has: page.locator(`th[data-key="${key}"]`) });
  const [m, a] = await plainTexts(row.locator('td'));
  return { mag: parseShown(m), ang: parseShown(a) };
}

async function expectCoherent(page: Page, label: string): Promise<Drawn[]> {
  const d = await drawn(page);
  const vs = Number(await page.locator('[data-testid="phasor"] svg').getAttribute('data-vscale'));
  const is = Number(await page.locator('[data-testid="phasor"] svg').getAttribute('data-iscale'));
  expect(d.square, `${label}: equal axes`).toBeCloseTo(1, 2);
  expect(d.labelsOverlap, `${label}: overlapping labels`).toEqual([]);
  expect(d.labelsOutside, `${label}: labels cut off`).toEqual([]);
  for (const v of d.vectors) {
    const row = await tableRow(page, v.q);
    expect(row.mag / v.mag, `${label} ${v.q} magnitude`).toBeCloseTo(1, 3);
    if (v.zero) continue;
    expect(Math.abs(row.ang - v.deg), `${label} ${v.q} angle`).toBeLessThan(0.01);
    expect(Math.abs(((v.screenDeg - v.deg + 540) % 360) - 180), `${label} ${v.q} on-screen direction`).toBeLessThan(0.5); // 180° and −180° are one direction
    const scale = v.q.startsWith('I(') ? is : vs;
    expect(v.screenLen / d.radiusPx, `${label} ${v.q} length`).toBeCloseTo(v.mag / scale, 2);
    expect(v.markerOk, `${label} ${v.q} arrowhead`).toBe(true);
  }
  return d.vectors;
}

test('J15 — RC at fc and a resistive divider: the diagram, the table and the schematic tags agree, also at 360 px', async ({ page, browser }) => {
  mkdirSync(EVID, { recursive: true });
  const w = watchPage(page);
  await open(page, 'rc.feitlab.json', rc);
  await page.getByTestId('tab-plots').click();
  await expect(page.getByTestId('phasor')).toBeVisible();
  let v = await expectCoherent(page, 'RC RMS');
  const out = v.find((x) => x.q === 'V(OUT)')!;
  const vin = v.find((x) => x.q === 'V(IN)')!;
  expect(vin.deg).toBe(0);
  expect(out.deg).toBeCloseTo(-45, 3);
  expect(out.mag / vin.mag).toBeCloseTo(Math.SQRT1_2, 5);
  expect(out.screenDeg).toBeLessThan(0); // below the Re axis: fourth quadrant
  expect(v.find((x) => x.q === 'I(R1)')!.deg).toBeCloseTo(45, 4);
  await expect(page.getByTestId('phasor-scale')).toContainText('RMS');
  // the schematic tags show the same RMS magnitudes and say so (1 V peak → 707 mV RMS; 0.707 V peak → 500 mV RMS)
  await expect(page.locator('g.vtag[data-net="IN"] text')).toHaveText(/^707 mV RMS∠0\.0°$/);
  await expect(page.locator('g.vtag[data-net="OUT"] text')).toHaveText(/^500 mV RMS∠-45\.0°$/);
  await page.locator('[data-testid="phasor"]').screenshot({ path: `${EVID}/j15-phasor-rc-rms.png` });

  // peak: every length and readout × √2, no angle changes, and the tags say so
  await setAnalysis(page, 'phasor', { 'phasor.rms': false });
  await runAndWait(page);
  await page.getByTestId('tab-plots').click();
  const pk = await expectCoherent(page, 'RC peak');
  for (const p of pk) {
    const r = v.find((x) => x.q === p.q)!;
    expect(p.deg).toBe(r.deg);
    expect(p.mag / r.mag).toBeCloseTo(Math.SQRT2, 6);
  }
  await expect(page.getByTestId('phasor-scale')).toContainText('врвна вредност');
  await expect(page.locator('g.vtag[data-net="OUT"] text')).toHaveText(/^707 mV врв\.∠-45\.0°$/);
  await expect(page.locator('g.vtag[data-net="IN"] text')).toHaveText(/^1\.00 V врв\.∠0\.0°$/);

  // the frequency response says the same at fc: −3 dB
  await setAnalysis(page, 'ac', { 'ac.fstart': '10', 'ac.fstop': '100k', 'ac.input': 'IN', 'ac.output': 'OUT' });
  await runAndWait(page);
  await page.getByTestId('tab-plots').click();
  const f3 = parseShown(/f\(−3 dB\) ≈ (.+)$/.exec(await plainText(page.getByTestId('bode-f3')))![1]);
  expect(f3 / FC).toBeCloseTo(1, 2);

  // a resistive divider: both voltages in phase on the Re axis, OUT half of IN; labels apart
  await page.getByTestId('btn-home').click();
  await open(page, 'div.feitlab.json', div);
  await page.getByTestId('tab-plots').click();
  v = await expectCoherent(page, 'divider');
  const a = v.find((x) => x.q === 'V(IN)')!;
  const b = v.find((x) => x.q === 'V(OUT)')!;
  expect([a.deg, b.deg]).toEqual([0, 0]);
  expect(Math.abs(b.screenDeg)).toBeLessThan(0.5);
  expect(b.screenLen / a.screenLen).toBeCloseTo(0.5, 2);
  await page.locator('[data-testid="phasor"]').screenshot({ path: `${EVID}/j15-phasor-divider.png` });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);

  // the same drawing on a 360 × 640 screen
  const ctx = await browser.newContext({ locale: 'mk-MK', viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p2 = await ctx.newPage();
  await open(p2, 'rc.feitlab.json', rc);
  await p2.getByTestId('mtab-bottom').tap();
  await p2.getByTestId('tab-plots').tap();
  await expect(p2.getByTestId('phasor')).toBeVisible();
  await p2.getByTestId('phasor').scrollIntoViewIfNeeded();
  const small = await expectCoherent(p2, 'RC 360');
  expect(small.find((x) => x.q === 'V(OUT)')!.screenDeg).toBeCloseTo(-45, 0);
  await p2.screenshot({ path: `${EVID}/j15-phasor-360.png` });
  await ctx.close();
});
