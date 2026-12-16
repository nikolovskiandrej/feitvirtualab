// Automatic LaTeX typesetting of course text (src/learn/texify.ts): formulas are found and typeset, prose, part
// numbers, board holes and node labels are left alone, and every produced formula parses in KaTeX's strict mode.
import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { texify, hasMath } from '../../src/learn/texify';
import { LIBRARY } from '../../src/lessons/library';
import { COMPONENTS } from '../../src/catalog/components';
import { FORMULAS } from '../../src/learn/formulas';

/** the text with every formula shown as ⟦LaTeX⟧ */
const show = (s: string) => texify(s).map((x) => ('tex' in x ? `⟦${x.tex}⟧` : x.text)).join('');

const CASES: Array<[string, string]> = [
  // quantities with units, decimal comma, subscripts
  ['R1 = 1 kΩ', '⟦R_{1} = 1\\,\\mathrm{k\\Omega}⟧'],
  ['делител R2 = R3 = 4,7 kΩ кон маса.', 'делител ⟦R_{2} = R_{3} = 4{,}7\\,\\mathrm{k\\Omega}⟧ кон маса.'],
  ['Draw a 12 V source and a divider R1 = R2 = 10 kΩ. Label the middle node A.', 'Draw a ⟦12\\,\\mathrm{V}⟧ source and a divider ⟦R_{1} = R_{2} = 10\\,\\mathrm{k\\Omega}⟧. Label the middle node A.'],
  ['VA = 6 V · 10k/(5k + 10k) = 4 V.', '⟦V_{\\mathrm{A}} = 6\\,\\mathrm{V} \\cdot 10\\,\\mathrm{k}/(5\\,\\mathrm{k} + 10\\,\\mathrm{k}) = 4\\,\\mathrm{V}⟧.'],
  ['Vth²/(4·Rth) = 36/20000 W.', '⟦V_{\\mathrm{th}}^{2}/(4\\cdot R_{\\mathrm{th}}) = 36/20000\\,\\mathrm{W}⟧.'],
  // Greek letters, products, functions, roots
  ['time constant τ = RC, charging', 'time constant ⟦\\tau = R C⟧, charging'],
  ['fc = 1/(2πRC)', '⟦f_{\\mathrm{c}} = 1/(2\\pi R C)⟧'],
  ['ω0 = 1/√(LC)', '⟦\\omega_{0} = 1/\\sqrt{L C}⟧'],
  ['f = 1/(ln 2 · (RA + 2RB) · C)', '⟦f = 1/(\\ln 2 \\cdot (R_{\\mathrm{A}} + 2R_{\\mathrm{B}}) \\cdot C)⟧'],
  ['20·log10(11) = 20.83 dB', '⟦20\\cdot\\log_{10}(11) = 20.83\\,\\mathrm{dB}⟧'],
  ['uA = s/√n', '⟦u_{\\mathrm{A}} = s/\\sqrt{n}⟧'],
  ['∆x = (x − x′)/x′ · 100 %', '⟦\\Delta x = (x - x\')/x\' \\cdot 100\\,\\%⟧'],
  ['At fc |ZC| = 1/(ωC) = R.', 'At ⟦f_{\\mathrm{c}}⟧ ⟦\\lvert Z_{\\mathrm{C}}\\rvert = 1/(\\omega C) = R⟧.'],
  // signs, approximations, brackets, units after brackets, ranges, degrees
  ['(≈ 4,1 V при ≈ 5,5 mA)', '(⟦\\approx 4{,}1\\,\\mathrm{V}⟧ при ⟦\\approx 5{,}5\\,\\mathrm{mA}⟧)'],
  ['(VF ≈ 0,7 V, VZ = 3,3 V)', '⟦(V_{\\mathrm{F}} \\approx 0{,}7\\,\\mathrm{V},\\, V_{\\mathrm{Z}} = 3{,}3\\,\\mathrm{V})⟧'],
  ['x = (4,762 ± 0,012) V, k = 2,87', '⟦x = (4{,}762 \\pm 0{,}012) \\,\\mathrm{V}⟧, ⟦k = 2{,}87⟧'],
  ['R2 (1–3,3 Ω)', '⟦R_{2}⟧ ⟦(1\\text{–}3{,}3\\,\\mathrm{\\Omega})⟧'],
  ['45°, −45.00°', '⟦45\\degree⟧, ⟦-45.00\\degree⟧'],
  ['Vpp 13.11 V · max 4.076 V · min −9.038 V', '⟦V_{\\mathrm{pp}}⟧ ⟦13.11\\,\\mathrm{V}⟧ · max ⟦4.076\\,\\mathrm{V}⟧ · min ⟦-9.038\\,\\mathrm{V}⟧'],
  ['Vpp = (број поделоци) × (V/поделок)', '⟦V_{\\mathrm{pp}} =⟧ (број поделоци) ⟦\\times⟧ (V/поделок)'],
  // node voltages and part currents
  ['V(MID)', '⟦V(\\mathrm{MID})⟧'],
  ['I(R1)', '⟦I(R_{1})⟧'],
  ['f(−3 dB) ≈ 159.2 Hz', '⟦f(-3\\,\\mathrm{dB}) \\approx 159.2\\,\\mathrm{Hz}⟧'],
  ['IR2 = VB/R2', '⟦I_{\\mathrm{R2}} = V_{\\mathrm{B}}/R_{2}⟧'],
  // the collector resistor is R_C, the time constant RC is a product
  ['RC = 1 kΩ од VCC до колекторот, RE = 100 Ω', '⟦R_{\\mathrm{C}} = 1\\,\\mathrm{k\\Omega}⟧ од ⟦V_{\\mathrm{CC}}⟧ до колекторот, ⟦R_{\\mathrm{E}} = 100\\,\\mathrm{\\Omega}⟧'],
  ['the gain is ≈ −RC/(re + RE) ≈ −9.3 (no bypass on the collector side)', 'the gain is ⟦\\approx -R_{\\mathrm{C}}/(r_{\\mathrm{e}} + R_{\\mathrm{E}}) \\approx -9.3⟧ (no bypass on the collector side)'],
  // Boolean algebra and active-low signals
  ['Y = AB+C(A⊕B)', '⟦Y = A B+C(A\\oplus B)⟧'],
  ['F = ((A′)(B′))′ само со 7400', '⟦F = ((A\')(B\'))\'⟧ само со 7400'],
  ['Never — C = Q̅2 is the inverse of B = Q2', 'Never — ⟦C = \\overline{Q}_{2}⟧ is the inverse of ⟦B = Q_{2}⟧'],
  ['LT′ (пин 3) и BI′ (пин 4), излезот 2Y0′', '⟦\\mathrm{LT}\'⟧ (пин 3) и ⟦\\mathrm{BI}\'⟧ (пин 4), излезот ⟦\\mathrm{2Y0}\'⟧'],
  ['10₂ = 2', '⟦10_{2} = 2⟧'],
  // explicit $…$ is kept as written; \$ is a dollar sign
  ['Користи $\\frac{1}{2\\pi RC}$ за R1', 'Користи ⟦\\frac{1}{2\\pi RC}⟧ за ⟦R_{1}⟧'],
  ['цена \\$5', 'цена $5'],
];

const PLAIN = [
  'Постави 74HC00 на плочата и поврзи A:e10 со пин 14.',
  'Диода 1N4148, μA741, CD4071B, 2N3904, 4N25, LM7805.',
  'Label the middle node A. Add a voltmeter between A (+) and ground (−).',
  'Означи го влезот со IN, а јазолот VC остави го.',
  'Without supply the IC does not work.',
  'Ctrl+Z ја враќа последната промена; чекор 3/5; 11:05',
  'NI ELVIS II+, DIO0–DIO2, RC коло, RMS',
  'A first-order circuit: if it is on, pin 14 goes high.',
];

describe('texify — automatic LaTeX for symbols in course text', () => {
  for (const [src, want] of CASES) {
    it(`typesets “${src}”`, () => {
      expect(show(src)).toBe(want);
    });
  }

  for (const src of PLAIN) {
    it(`leaves prose, part numbers and labels alone: “${src}”`, () => {
      expect(hasMath(src)).toBe(false);
      expect(show(src)).toBe(src);
    });
  }

  it('keeps every character of the source: the plain text of a formula is exactly what was written', () => {
    for (const [src] of CASES) {
      if (src.includes('$')) continue;
      expect(texify(src).map((x) => ('tex' in x ? x.plain : x.text)).join('')).toBe(src);
    }
  });

  it('the fixed formulas written in the interface (<Tex tex="…">) parse, with single backslashes', () => {
    const files = (readdirSync('src/ui', { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'));
    let n = 0;
    for (const f of files) {
      const src = readFileSync(join('src/ui', f), 'utf8');
      for (const m of src.matchAll(/\btex="([^"]*)"/g)) {
        n++;
        // a JSX attribute string keeps backslashes as written: \\ would be a line break in TeX
        expect(m[1], `${f}: ${m[1]}`).not.toMatch(/\\\\/);
        expect(() => katex.renderToString(m[1], { throwOnError: true, strict: 'error' }), `${f}: ${m[1]}`).not.toThrow();
      }
    }
    expect(n).toBeGreaterThan(5);
  });

  it('`…` is a literal: a typed value or an example of input is shown exactly as written, never typeset', () => {
    expect(texify('Отпорност: дозволено е > 0 Ω (внесено: `-5k`). Пример: `1k`')).toEqual([
      { text: 'Отпорност: дозволено е ' },
      { tex: '> 0\\,\\mathrm{\\Omega}', plain: '> 0 Ω' },
      { text: ' (внесено: ' },
      { text: '-5k', lit: true },
      { text: '). Пример: ' },
      { text: '1k', lit: true },
    ]);
    // a literal wins over $…$ and over automatic typesetting; a lone backtick is plain text
    expect(texify('`$5` и `R1 = 1 kΩ`')).toEqual([{ text: '$5', lit: true }, { text: ' и ' }, { text: 'R1 = 1 kΩ', lit: true }]);
    expect(texify('a ` b')).toEqual([{ text: 'a ` b' }]);
    expect(hasMath('внеси `2k`')).toBe(false);
  });

  it('random text never throws, loses no character and always yields valid LaTeX (2000 fuzzed strings)', () => {
    const parts = ['R1', 'VA', 'Vout', 'fc', 'τ', 'π', 'Ω', 'kΩ', 'µF', ' ', ' ', ' = ', '≈', '·', '×', '/', '(', ')', '[', ']', '{', '}', '−', '-', '+', '±', '√', '²', '′', "'", '|', '$', '\\', '_', '^', '%', '°', ',', '.', ';', ':', '4,7', '10', '2.2k', '1N4148', 'A:e10', 'MID', 'јазол', 'node', 'и', 'the', 'x̄', 'Q̅', '⊕', '¬', '∥', '⇒', '–', '#', '&', '~', '10₂', 'V(', 'I(R2)', '2RB', 'ln', 'log10', '`'];
    let seed = 12345;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
    for (let k = 0; k < 2000; k++) {
      const s = Array.from({ length: 1 + rnd(14) }, () => parts[rnd(parts.length)]).join('');
      let segs: ReturnType<typeof texify> = [];
      expect(() => (segs = texify(s)), s).not.toThrow();
      if (!s.includes('$') && !s.includes('`')) expect(segs.map((x) => ('tex' in x ? x.plain : x.text)).join(''), s).toBe(s);
      for (const x of segs) {
        if (!('tex' in x) || s.includes('$')) continue;
        expect(() => katex.renderToString(x.tex, { throwOnError: true, strict: 'ignore' }), `${s} → ${x.tex}`).not.toThrow();
      }
    }
  });

  it('every text of the 18 labs, the part catalog and the formula cards typesets to LaTeX that KaTeX parses strictly', () => {
    const texts = new Set<string>();
    const walk = (o: unknown): void => {
      if (typeof o === 'string') {
        if (o.length > 1 && /[\s=≈Ω°%]/.test(o) && !/^[a-z0-9_.:\-/#]+$/i.test(o)) texts.add(o);
        return;
      }
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) if (!['tex', 'id', 'type', 'role', 'kind', 'net', 'pin', 'hole', 'board', 'sym'].includes(k)) walk(v);
    };
    walk(LIBRARY);
    walk(COMPONENTS);
    walk(FORMULAS);
    let formulas = 0;
    for (const t of texts) {
      const segs = texify(t);
      if (!t.includes('$')) expect(segs.map((x) => ('tex' in x ? x.plain : x.text)).join(''), t).toBe(t);
      for (const x of segs) {
        if (!('tex' in x)) continue;
        formulas++;
        expect(() => katex.renderToString(x.tex, { throwOnError: true, strict: 'error' }), `${t} → ${x.tex}`).not.toThrow();
      }
    }
    expect(texts.size).toBeGreaterThan(1500);
    expect(formulas).toBeGreaterThan(1400);
  });

  it('long or hostile texts stay fast: no quadratic or cubic path (10 000-character inputs)', () => {
    const t0 = performance.now();
    for (const s of ['(R'.repeat(5000), '1('.repeat(5000), '√('.repeat(5000), 'V(R'.repeat(3400), '('.repeat(10000), 'R = ('.repeat(2000)]) texify(s);
    // before the linear bracket balancing, '(R' × 5000 alone took over a minute
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  it('every formula parses in KaTeX strict mode (no unknown commands or characters)', () => {
    for (const [src] of CASES) {
      for (const x of texify(src)) if ('tex' in x) expect(() => katex.renderToString(x.tex, { throwOnError: true, strict: 'error' })).not.toThrow();
    }
  });
});
