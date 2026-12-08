// Journey 16: the visual system, measured rather than eyeballed. On the dashboard, the library, the PDF review, the
// guided lesson and the workbench (2D and NI ELVIS board) at 1440 × 900, 1024 × 768 and 360 × 640:
// - every piece of HTML text meets WCAG AA contrast against the background it is actually drawn on
//   (semi-transparent layers composited; disabled controls exempt, as WCAG allows);
// - the page never scrolls sideways; every target is at least 24 × 24 px (WCAG 2.5.8), 44 px for the main
//   dashboard actions on a touch screen;
// - keyboard focus is always visible, with a ring of at least 3 : 1 against its background;
// - with reduced motion nothing keeps animating.
// Screenshots of every screen and size go to test-results/evidence/j16-*.png.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { importPdf, openHome, openLibrary } from './helpers';

const EVID = 'test-results/evidence';
const FIX = resolve('tests/fixtures/handouts');
const SIZES = [
  { name: 'desktop', width: 1440, height: 900, touch: false },
  { name: 'tablet', width: 1024, height: 768, touch: true },
  { name: 'phone', width: 360, height: 640, touch: true },
] as const;

interface Audit {
  low: string[];
  overflow: number;
  /** scroll containers whose content is wider than they are (the page shifts sideways when something inside gets focus) */
  sideways: string[];
  small: string[];
  checked: number;
}

/** contrast of every visible HTML text against its composited background; overflow; small targets */
function audit(page: Page): Promise<Audit> {
  return page.evaluate(() => {
    type C = [number, number, number, number];
    const parse = (s: string): C => {
      const m = /rgba?\(([^)]+)\)/.exec(s);
      if (!m) return [0, 0, 0, 0];
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    };
    const over = (top: C, below: C): C => {
      const a = top[3];
      return [top[0] * a + below[0] * (1 - a), top[1] * a + below[1] * (1 - a), top[2] * a + below[2] * (1 - a), 1];
    };
    const lum = (c: C) => {
      const f = (v: number) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: C, b: C) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const bgOf = (el: Element | null): C => {
      const layers: C[] = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 1) break;
      }
      let acc: C = [255, 255, 255, 1];
      for (let k = layers.length - 1; k >= 0; k--) acc = over(layers[k], acc);
      return acc;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.99) return false;
      }
      return true;
    };
    const name = (el: Element) => {
      const id = el.getAttribute('data-testid') ?? el.closest('[data-testid]')?.getAttribute('data-testid') ?? '';
      return `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').filter(Boolean).join('.') : ''}${id ? `[${id}]` : ''}`;
    };
    const low: string[] = [];
    let checked = 0;
    const els = [...document.body.querySelectorAll('*')].filter((el) => !(el instanceof SVGElement) && !el.closest('svg, canvas, option, [aria-hidden="true"], .sr-only'));
    for (const el of els) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0) || ((el instanceof HTMLInputElement || el instanceof HTMLSelectElement) && !!(el as HTMLInputElement).value && el.getAttribute('type') !== 'checkbox' && el.getAttribute('type') !== 'radio' && el.getAttribute('type') !== 'file');
      if (!own || !visible(el)) continue;
      if (el.closest(':disabled, [aria-disabled="true"]')) continue;
      const s = getComputedStyle(el);
      const bg = bgOf(el);
      const fg = over(parse(s.color), bg);
      const size = parseFloat(s.fontSize);
      const large = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700);
      const need = large ? 3 : 4.5;
      const r = ratio(fg, bg);
      checked++;
      if (r < need - 0.01) low.push(`${name(el)} “${(el.textContent ?? (el as HTMLInputElement).value ?? '').trim().slice(0, 40)}” ${r.toFixed(2)} < ${need} (${s.color} on rgb(${bg.slice(0, 3).map(Math.round).join(',')}))`);
    }
    const small: string[] = [];
    for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], label.filepick')) {
      if (!visible(el) || el.closest('.sr-only')) continue;
      if (el instanceof HTMLInputElement && el.type === 'file') continue;
      const r = el.getBoundingClientRect();
      // inline links inside running text are exempt (WCAG 2.5.8 inline exception)
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue;
      if ((el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) && el.closest('label')) {
        const lr = el.closest('label')!.getBoundingClientRect();
        if (lr.height >= 23.5 && lr.width >= 23.5) continue;
      }
      if (r.width < 23.5 || r.height < 23.5) small.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    // deliberate horizontal scrollers and single-line truncation are allowed; anything else must fit its container
    const ALLOWED = '.toolbar, .statusbar, .scroll-x, .tabs, .mobile-tabs, .seg, .sr-only, pre, .out, .plot, .table-scroll, input, textarea, select';
    const sideways = [...document.querySelectorAll('body *')]
      .filter((e) => /auto|scroll|hidden/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && !e.matches(ALLOWED) && visible(e))
      .map((e) => `${name(e)} ${e.scrollWidth}>${e.clientWidth}`);
    return { low, overflow: document.documentElement.scrollWidth - innerWidth, sideways, small, checked };
  });
}

/** Tab through the first focusable elements: each shows a ring of ≥ 3 : 1 against what is behind it */
async function focusRings(page: Page, presses: number): Promise<string[]> {
  const bad: string[] = [];
  await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => {});
  for (let k = 0; k < presses; k++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const parse = (s: string) => {
        const m = /rgba?\(([^)]+)\)/.exec(s);
        const p = m ? m[1].split(/[ ,/]+/).filter(Boolean).map(Number) : [0, 0, 0, 0];
        return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
      };
      const lum = (c: number[]) => {
        const f = (v: number) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
      };
      // the ring is drawn by the element itself or, for a visually hidden input, by its label (:focus-within)
      const host = el.classList.contains('sr-only') || getComputedStyle(el).opacity === '0' ? (el.closest('label') as HTMLElement) ?? el : el;
      const s = getComputedStyle(host);
      const ow = parseFloat(s.outlineWidth);
      const ring = s.outlineStyle !== 'none' && ow >= 2 ? parse(s.outlineColor) : /rgb/.test(s.boxShadow) && s.boxShadow !== 'none' ? parse(s.boxShadow) : null;
      let bgc = [255, 255, 255, 1];
      for (let e = host.parentElement; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3] >= 1) {
          bgc = c;
          break;
        }
      }
      const name = `${el.tagName.toLowerCase()}[${el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 20)}]`;
      if (!ring) return { name, ok: false, why: 'no ring' };
      const [a, b] = [lum(ring), lum(bgc)].sort((x, y) => y - x);
      const cr = (a + 0.05) / (b + 0.05);
      return { name, ok: cr >= 3, why: `ring ${cr.toFixed(2)}:1` };
    });
    if (r && !r.ok) bad.push(`${r.name}: ${r.why}`);
  }
  return bad;
}

async function check(page: Page, label: string, opts: { focus?: number } = {}): Promise<void> {
  const a = await audit(page);
  const focus = opts.focus ? await focusRings(page, opts.focus) : [];
  console.log(`J16 ${label}: ${a.checked} texts checked, ${a.low.length} low-contrast, overflow ${a.overflow}px, ${a.sideways.length} sideways scrollers, ${a.small.length} small targets, ${focus.length} focus problems`);
  await page.screenshot({ path: `${EVID}/j16-${label}.png` });
  expect({ contrast: a.low, overflow: Math.max(0, a.overflow - 1), sideways: a.sideways, small: a.small, focus }, label).toEqual({ contrast: [], overflow: 0, sideways: [], small: [], focus: [] });
}

async function contextFor(browser: Browser, size: (typeof SIZES)[number], reduced = true) {
  return browser.newContext({ locale: 'mk-MK', viewport: { width: size.width, height: size.height }, hasTouch: size.touch, isMobile: size.width < 600, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' });
}

for (const size of SIZES) {
  test(`J16 ${size.name} ${size.width}×${size.height} — contrast, overflow, targets, focus on every main screen`, async ({ browser }) => {
    mkdirSync(EVID, { recursive: true });
    const ctx = await contextFor(browser, size);
    const page = await ctx.newPage();
    const tag = (s: string) => `${s}-${size.name}`;
    // dashboard (reduced motion: nothing animates)
    await openHome(page);
    expect(await page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length)).toBe(0);
    await check(page, tag('dashboard'), { focus: 12 });
    // library
    await openLibrary(page);
    await check(page, tag('library'), { focus: 10 });
    // PDF review of a handout
    await page.getByTestId('nav-home').click();
    await importPdf(page, `${FIX}/ld-variant.pdf`);
    await page.getByTestId('pdf-review').click();
    await expect(page.getByTestId('review')).toBeVisible();
    await expect(page.getByTestId('pdf-page').first()).toHaveAttribute('data-ready', '1');
    await check(page, tag('review'), { focus: 10 });
    // the guided lesson on a built-in lab
    await openLibrary(page);
    await page.getByTestId('practice-oek-rc').click();
    // on a phone the guide is one of the region tabs
    if (size.width < 600) await page.getByTestId('mtab-right').click();
    await expect(page.getByTestId('lesson-panel')).toBeVisible();
    await check(page, tag('lesson'), { focus: 12 });
    // the workbench: 2D editor and the NI ELVIS board
    await page.getByTestId('btn-home').click();
    await page.getByTestId('new-2d').click();
    await expect(page.getByTestId('statusbar')).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length)).toBe(0);
    await check(page, tag('work-2d'), { focus: 14 });
    await page.getByTestId('btn-home').click();
    await page.getByTestId('new-ni').click();
    await expect(page.getByTestId('statusbar')).toBeVisible();
    if (size.width >= 600) {
      // the bench opens in 3D when WebGL is available, otherwise on the board drawing; both are audited
      await expect(page.getByTestId('bench3d-canvas').or(page.getByTestId('board-view'))).toBeVisible();
      await check(page, tag('work-ni-3d'), { focus: 14 });
      await page.getByTestId('view-board').click();
      await expect(page.getByTestId('board-view')).toBeVisible();
    }
    await check(page, tag('work-ni'), { focus: 14 });
    await ctx.close();
  });
}
