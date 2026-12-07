// Automatic typesetting of symbols in course text. Lesson steps, checks, diagnoses and tools write plain sentences
// such as “R1 = 1 kΩ, fc = 1/(2πRC)”; texify() finds the mathematical parts (quantity symbols, numbers with units,
// operators, formulas) and returns them as LaTeX for KaTeX, leaving the prose (Macedonian or English) as text.
// Authors can also mark math explicitly between $…$ (\$ is a literal dollar sign); the rest is typeset automatically.
//
// The rules are deliberately conservative: a part number (74HC00, 1N4148, μA741), a board hole (A:e10), a node
// label written alone (VC, MID) or an English word is never turned into math. Ambiguous two-letter symbols (VC, RL,
// IC …) and single letters become math only inside a formula, i.e. next to “=”, “≈”, “·”, a unit and the like.

/** prose, a typeset formula, or a literal (text an author wrapped in `…`: shown exactly as written, never typeset) */
export type Seg = { text: string; lit?: true } | { tex: string; plain: string };

type Kind = 'sp' | 'num' | 'word' | 'greek' | 'sup' | 'op' | 'open' | 'close' | 'punct' | 'cyr';
interface Tok {
  k: Kind;
  s: string;
}

const LEX: Array<[Kind, RegExp]> = [
  ['sp', /\s+/y],
  ['num', /\d+(?:[.,]\d+)*/y],
  ['word', /[µμ][A-Za-z]+\d[A-Za-z\d]*/y],
  ['word', /[kMGTmµμnp]Ω|[µμ](?:Hz|V|A|W|s|F|H|S)(?![A-Za-z\d])/y],
  ['word', /[A-Za-z](?:[A-Za-z\d′]|\p{M})*/uy],
  ['greek', /[Ͱ-Ͽµ∆](?:[\d′]|\p{M})*/uy],
  ['cyr', /[Ѐ-ӿ](?:[Ѐ-ӿ\-]|\p{M})*/uy],
  ['sup', /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+|[₀₁₂₃₄₅₆₇₈₉]+/y],
  ['op', /[=≈≠≤≥<>±∓·×÷/+−\-∥⇒√∠∞⊕¬′]/y],
  ['open', /[([{]/y],
  ['close', /[)\]}]/y],
  ['punct', /[^]/uy],
];

function lex(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    for (const [k, re] of LEX) {
      re.lastIndex = i;
      const m = re.exec(s);
      if (m && m[0].length) {
        out.push({ k, s: m[0] });
        i += m[0].length;
        break;
      }
    }
  }
  return out;
}

// ───────────── vocabulary ─────────────

const GREEK: Record<string, string> = {
  α: '\\alpha', β: '\\beta', γ: '\\gamma', δ: '\\delta', ε: '\\varepsilon', η: '\\eta', θ: '\\theta', κ: '\\kappa',
  λ: '\\lambda', μ: '\\mu', µ: '\\mu', ν: '\\nu', ξ: '\\xi', π: '\\pi', ρ: '\\rho', σ: '\\sigma', τ: '\\tau',
  φ: '\\varphi', ϕ: '\\varphi', χ: '\\chi', ψ: '\\psi', ω: '\\omega', Γ: '\\Gamma', Δ: '\\Delta', '∆': '\\Delta',
  Θ: '\\Theta', Λ: '\\Lambda', Π: '\\Pi', Σ: '\\Sigma', Φ: '\\Phi', Ψ: '\\Psi', Ω: '\\Omega',
};

/** units written after a number; the prefix is optional */
const UNIT_RE = /^(?:([kMGTmµμnpf]?)(Ω|V|A|W|Hz|s|F|H|S|VA|Vpp|Vp|Vrms|Wh|Ah)|dB|dBV|dBm|%|°|°C|K|div)$/;
/** units that may be glued to the number (“10kΩ”, “100Hz”, “45°”); one-letter ones may not (“1A” is a pin name) */
const GLUED_OK = (u: string) => u.length > 1 || u === 'Ω' || u === '%' || u === '°' || u === 'V' || u === 'W';
const PREFIX_ONLY = /^[kMGmµμnpu]$|^Meg$/;

/** the longest formula, in items; real ones are far shorter (keeps long or hostile texts fast) */
const MAX_ITEMS = 400;
const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
/** add a sub- or superscript; a base that already carries one of that kind is grouped first (R_{1} → {R_{1}}_{2}) */
function attach(base: string, scr: string): string {
  return endsWithScript(base, scr[0]) ? `{${base}}${scr}` : base + scr;
}

/** does the LaTeX end with a subscript (kind “_”) or superscript (“^”, a prime counts) — R_{\mathrm{R1}}, x^{2}, x' */
function endsWithScript(base: string, kind: string): boolean {
  const s = base.replace(/'+$/, '');
  if (kind === '^' && s.length !== base.length) return true;
  if (s.endsWith('}')) {
    let d = 0;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === '}' && s[i - 1] !== '\\') d++;
      else if (s[i] === '{' && s[i - 1] !== '\\') {
        d--;
        if (d === 0) return s[i - 1] === kind;
      }
    }
    return false;
  }
  return s.length >= 2 && s[s.length - 2] === kind;
}
/** ^{…} for superscripts, _{…} for subscript digits */
const script = (s: string) => (SUB_DIGITS.includes(s[0]) ? `_{${[...s].map((c) => SUB_DIGITS.indexOf(c)).join('')}}` : `^{${[...s].map((c) => SUP[c]).join('')}}`);
const SUP: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };

const OPS: Record<string, string> = {
  '=': '=', '≈': '\\approx', '≠': '\\neq', '≤': '\\le', '≥': '\\ge', '<': '<', '>': '>', '±': '\\pm', '∓': '\\mp',
  '·': '\\cdot', '×': '\\times', '÷': '\\div', '/': '/', '+': '+', '−': '-', '-': '-', '∥': '\\parallel',
   '⇒': '\\Rightarrow', '∠': '\\angle', '∞': '\\infty', '⊕': '\\oplus', '¬': '\\lnot ',
};
/** operators that make a formula on their own; the others only continue one */
/** operators that may open a formula: ≈ 4 V, ≤ 5 %, −10 V */
const PREFIX_OPS = new Set(['≈', '≤', '≥', '<', '>', '±', '∓', '−', '+', '¬', '√', '∠']);
const STRONG_OPS = new Set(['=', '≈', '≠', '≤', '≥', '±', '∓', '·', '×', '÷', '∥', '⇒', '∠', '√', '⊕', '¬', '∞']);

const FUNCS: Record<string, string> = { ln: '\\ln', log: '\\log', log10: '\\log_{10}', sin: '\\sin', cos: '\\cos', tan: '\\tan', exp: '\\exp', arctan: '\\arctan' };

/** subscripts a quantity letter may carry: lowercase words, uppercase letters */
const LOWER_SUB: Record<string, string[]> = {
  V: ['in', 'out', 'pp', 'p', 'th', 'max', 'min', 'ref', 'rms', 'avg', 'm', 'o', 'i', 's', 'd', 'r', 'sat', 'cc', 'be', 'ce', 'z', 'f', 'x'],
  I: ['in', 'out', 'max', 'min', 'pp', 'rms', 'avg', 'sat', 'o', 'z', 'x'],
  R: ['in', 'out', 'th', 'x', 'i', 'o', 's', 'b', 'c', 'd', 'g', 'z', 'eq', 'p', 'max', 'min'],
  Z: ['in', 'out', 'th', 'x', 'c', 'l', 'eq'],
  P: ['max', 'min', 'd', 'tot', 'avg'],
  C: ['x', 'eq', 'in', 'out'],
  L: ['x', 'eq'],
  f: ['c', 's', 'o', 'r', 'm', 'max', 'min', 'H', 'L', 'T', 'pp'],
  t: ['r', 'f', 'd', 'on', 'off', 'pd', 'p', 's', 'h', 'w'],
  T: ['s', 'p', 'on', 'off', 'H', 'L'],
  u: ['A', 'B', 'c', 'r'],
  h: ['FE', 'fe', 'ie', 'oe', 're'],
  U: ['A', 'B', 'C', 'R'],
  A: ['v', 'i', 'u', 'cl', 'ol', 'OL', 'CL'],
  G: ['v', 'm'],
  E: ['g'],
  Q: ['n', 'p'],
  v: ['o', 'i', 'in', 'out', 'c', 'be', 'ce', 'gs', 'ds'],
  i: ['b', 'c', 'in', 'out'],
  r: ['e', 'd', 'o', 'be', 'ds', 'i', 'z'],
};
const UPPER_SUB: Record<string, RegExp> = {
  V: /^(?:A|B|C|D|E|F|G|I|O|S|Z|T|H|L|X|Y|R|CC|DD|EE|SS|BE|CE|CB|GS|DS|OH|OL|IH|IL|TH|BR|REF|CEQ|BEQ|GSQ|DSQ)$/,
  I: /^(?:B|C|E|D|S|Z|L|F|G|A|R|CC|DD|OH|OL|IH|IL|CQ|BQ|EQ|DQ)$/,
  Z: /^(?:C|L|R)$/,
  R: /^(?:A|B|C|E|F|L|D|G|S|X|T|E1|E2|C1|C2)$/,
  P: /^(?:D|L|R)$/,
  u: /^(?:A|B)$/,
  C: /^(?:E|B|C|L|X)$/,
};
/** two-letter words that are products in a formula (τ = RC, ω = 1/√(LC)) unless they are being assigned (RC = 1 kΩ) */
const PRODUCTS = new Set(['RC', 'LC']);
/** labels and abbreviations that are never a symbol with a subscript */
const NOT_SYMBOLS = new Set(['IN', 'OUT', 'MID', 'COM', 'GND', 'CLK', 'EN', 'NI', 'PC', 'DC', 'AC', 'RMS', 'LED', 'VPS', 'DMM', 'FGEN', 'DIO', 'AI', 'AO', 'PWM', 'BJT', 'TTL', 'CMOS', 'GBW', 'OK', 'ID', 'IR', 'VS', 'PS', 'IO']);

/** after these words a name is a label to type, not a quantity: “јазол VC”, “the IC” */
const LITERAL_AFTER = new Set(['јазол', 'јазолот', 'јазелот', 'node', 'net', 'мрежа', 'мрежата', 'label', 'ознака', 'the', 'an', 'this', 'each', 'its']);

const esc = (s: string) => s.replace(/\p{M}/gu, '').replace(/[\\{}$&#^_%~]/g, (c) => (c === '\\' ? '\\backslash ' : c === '~' ? '\\sim ' : c === '^' ? '\\wedge ' : `\\${c}`));
const sub = (s: string) => (/^\d+$/.test(s) ? `_{${s}}` : `_{\\mathrm{${esc(s)}}}`);

interface Atom {
  /** LaTeX of the token */
  tex: string;
  /** typeset even when it stands alone in a sentence */
  strong: boolean;
}

/** a Latin word as a symbol, or null for prose and identifiers */
let productContext = true;

function symbolOf(w: string, assigned: boolean): Atom | null {
  const marks = /[̄̅]/.test(w);
  const bare = w.replace(/[̄̅]/g, '');
  const primes = (bare.match(/′+$/)?.[0] ?? '').replace(/′/g, "'");
  const core = bare.replace(/′+$/, '');
  if (marks) {
    // x̄ (mean), Q̅ / Q̅2 (complement): the mark sits on the first letter
    const m = /^([A-Za-z])(\d*)$/.exec(core);
    if (!m) return null;
    const over = /̄/.test(w) ? `\\bar{${m[1]}}` : `\\overline{${m[1]}}`;
    return { tex: over + (m[2] ? `_{${m[2]}}` : '') + primes, strong: true };
  }
  if (FUNCS[core]) return { tex: FUNCS[core], strong: false };
  if (core.length === 1) return { tex: core + primes, strong: primes.length > 0 };
  if (NOT_SYMBOLS.has(core)) return null;
  if (PRODUCTS.has(core) && !assigned && productContext) return { tex: core.split('').join(' ') + primes, strong: false };
  if (PRODUCTS.has(core) && !assigned) return { tex: core[0] + sub(core[1]) + primes, strong: false };
  const part = /^([VIP])([RCLDQZ]\d+)$/.exec(core);
  if (part) return { tex: `${part[1]}_{\\mathrm{${part[2]}}}${primes}`, strong: true };
  const m = /^([A-Za-z])([A-Za-z]+|\d+)$/.exec(core) ?? /^([A-Za-z])([A-Z]\d)$/.exec(core);
  if (!m) return null;
  const [, base, rest] = m;
  if (/^\d+$/.test(rest)) return { tex: base + sub(rest) + primes, strong: 'RCLVID'.includes(base) };
  if (LOWER_SUB[base]?.includes(rest)) return { tex: base + sub(rest) + primes, strong: true };
  if (UPPER_SUB[base]?.test(rest)) return { tex: base + sub(rest) + primes, strong: core !== 'IC' };
  return null;
}

// ───────────── formulas in a sentence ─────────────

interface Item {
  /** token index range [a, b) */
  a: number;
  b: number;
  tex: string;
  /** what can be part of a formula: value, operator or bracket */
  role: 'atom' | 'op' | 'open' | 'close' | 'sp' | 'none';
  strong: boolean;
  /** an operator that needs a value on its left or right (=, ·, /) */
  binary?: boolean;
  /** a postfix operator (the prime of a complement) */
  postfix?: boolean;
}

function numTex(s: string): string {
  return s.replace(/,/g, '{,}');
}

function unitTex(u: string): string | null {
  const m = UNIT_RE.exec(u);
  if (!m) return null;
  if (m[2]) {
    const p = m[1] === 'µ' || m[1] === 'μ' ? '\\mu ' : m[1];
    const body = m[2] === 'Ω' ? '\\Omega' : m[2] === 'Vpp' ? 'V_{pp}' : m[2] === 'Vrms' ? 'V_{rms}' : m[2] === 'Vp' ? 'V_{p}' : m[2];
    return `\\mathrm{${p}${body}}`;
  }
  if (u === '%') return '\\%';
  if (u === '°') return '\\degree';
  if (u === '°C') return '\\degree\\mathrm{C}';
  return `\\mathrm{${u}}`;
}

/** classify the tokens into items: numbers with units become one atom, words become symbols or prose */
function items(toks: Tok[]): Item[] {
  const out: Item[] = [];
  const next = (j: number) => {
    let n = j;
    while (n < toks.length && toks[n].k === 'sp') n++;
    return n;
  };
  for (let i = 0; i < toks.length; ) {
    const t = toks[i];
    if (t.k === 'sp') {
      out.push({ a: i, b: i + 1, tex: ' ', role: 'sp', strong: false });
      i++;
      continue;
    }
    if (t.k === 'num') {
      // a part number or a name such as 74HC00, 1N4148, 2N3904, 4N25: digits glued to letters that are no unit
      const g = toks[i + 1];
      let tex = numTex(t.s);
      let j = i + 1;
      let strong = false;
      let glued = false;
      if (g && (g.k === 'word' || g.k === 'greek' || g.k === 'punct') && /^[A-Za-zΩµμ°%]/.test(g.s)) {
        const u = g.s;
        const ut = unitTex(u);
        if (ut && GLUED_OK(u)) {
          tex += u === '°' ? ut : u === '%' ? `\\,${ut}` : `\\,${ut}`;
          j = i + 2;
          strong = true;
          glued = true;
        } else if (PREFIX_ONLY.test(u)) {
          tex += `\\,\\mathrm{${u === 'µ' || u === 'μ' || u === 'u' ? '\\mu' : u === 'Meg' ? 'M' : u}}`;
          j = i + 2;
          strong = true;
          glued = true;
        } else if (g.k === 'word' && !/\d/.test(g.s) && g.s.replace(/′+$/, '').length >= 2 && symbolOf(g.s, false)) {
          // 2RB: an implicit product, joined in runs()
        } else {
          // swallow the whole identifier as prose; with a prime it is an active-low signal (2Y0′, 1EN′)
          let e = i + 1;
          while (e < toks.length && toks[e].k !== 'sp' && toks[e].k !== 'punct' && toks[e].k !== 'op' && toks[e].k !== 'close' && toks[e].k !== 'open') e++;
          const id = toks.slice(i, e).map((x) => x.s).join('');
          if (id.endsWith('′')) out.push({ a: i, b: e, tex: `\\mathrm{${esc(id.replace(/′+$/, ''))}}${"'".repeat(id.length - id.replace(/′+$/, '').length)}`, role: 'atom', strong: true });
          else out.push({ a: i, b: e, tex: '', role: 'none', strong: false });
          i = e;
          continue;
        }
      }
      if (!glued) {
        // a number followed by a unit word (“12 V”, “4,7 kΩ”, “5 %”)
        const n = next(i + 1);
        const u = toks[n];
        const ut = u && (u.k === 'word' || u.k === 'greek' || u.k === 'punct') ? unitTex(u.s) : null;
        const after = toks[n + 1];
        const endsWord = !after || after.k === 'sp' || after.k === 'punct' || after.k === 'op' || after.k === 'close' || after.k === 'sup';
        if (ut && endsWord && n - i <= 2) {
          tex += u.s === '°' ? ut : `\\,${ut}`;
          j = n + 1;
          strong = true;
        }
      }
      // superscripts on the number (10²) or its unit (m²)
      if (toks[j]?.k === 'sup') {
        tex = attach(tex, script(toks[j].s));
        j++;
        strong = true;
      }
      out.push({ a: i, b: j, tex, role: 'atom', strong });
      i = j;
      continue;
    }
    if (t.k === 'word' || t.k === 'greek') {
      let atom: Atom | null = null;
      if (t.k === 'greek') {
        const ch = t.s[0];
        const rest = t.s.slice(1).replace(/′/g, "'");
        if (GREEK[ch]) {
          const d = /^(\d+)(.*)$/.exec(rest);
          atom = { tex: GREEK[ch] + (d ? `_{${d[1]}}${d[2]}` : rest), strong: true };
          // Δt, ΔV, ∆x: the increment binds to the next symbol
          if ((ch === 'Δ' || ch === '∆') && !rest && toks[i + 1]?.k === 'word') {
            const s2 = symbolOf(toks[i + 1].s, false);
            if (s2) {
              out.push({ a: i, b: i + 2, tex: `\\Delta ${s2.tex}`, role: 'atom', strong: true });
              i += 2;
              continue;
            }
          }
        }
      } else {
        const n = next(i + 1);
        const assigned = toks[n]?.k === 'op' && toks[n].s === '=';
        let p = i - 1;
        while (p >= 0 && toks[p].k === 'sp') p--;
        const before = p >= 0 ? toks[p].s.toLowerCase() : '';
        if (LITERAL_AFTER.has(before) && !assigned) {
          out.push({ a: i, b: i + 1, tex: '', role: 'none', strong: false });
          i++;
          continue;
        }
        atom = symbolOf(t.s, assigned);
        // V(MID), I(R1): the voltage of a node or the current of a part
        if (!atom && /^[VIP]$/.test(t.s)) atom = { tex: t.s, strong: false };
        if (atom && /^[VI]$/.test(t.s) && toks[i + 1]?.k === 'open' && toks[i + 1].s === '(') {
          const close = toks.findIndex((x, k) => k > i + 1 && x.k === 'close');
          const inner = close > 0 ? toks.slice(i + 2, close).map((x) => x.s).join('') : '';
          if (close > 0 && /^[A-Za-z][\w:+.\-]*$/.test(inner) && !/^\d/.test(inner)) {
            const innerSym = symbolOf(inner, false);
            const it = innerSym && /^[A-Z]\d+$/.test(inner) ? innerSym.tex : `\\mathrm{${esc(inner)}}`;
            out.push({ a: i, b: close + 1, tex: `${t.s}(${it})`, role: 'atom', strong: true });
            i = close + 1;
            continue;
          }
        }
        // AB, ABC in a Boolean formula: products of one-letter variables
        if (!atom && !NOT_SYMBOLS.has(t.s.replace(/′+$/, '')) && /^[A-D]{2,3}′*$/.test(t.s)) atom = { tex: t.s.replace(/′/g, "'").replace(/^([A-D]+)/, (x) => x.split('').join(' ')), strong: t.s.includes('′') };
        if (!atom && /^[A-Z]{2,}\d*′*$/.test(t.s)) {
          // an identifier: MID, OUT, GBW — math only inside a formula; LOAD′, LT′ (active-low) always
          const pr = t.s.length - t.s.replace(/′+$/, '').length;
          out.push({ a: i, b: i + 1, tex: `\\mathrm{${esc(t.s.slice(0, t.s.length - pr))}}${"'".repeat(pr)}`, role: 'atom', strong: pr > 0 });
          i++;
          continue;
        }
        // a unit on its own: kΩ, µF anywhere; V, Hz only in brackets ([V], [Hz])
        const ut = atom ? null : unitTex(t.s);
        if (ut && (/[Ωµμ]/.test(t.s) || (toks[i - 1]?.s === '[' && toks[i + 1]?.s === ']'))) atom = { tex: ut, strong: true };
      }
      if (atom) {
        let j = i + 1;
        let tex = atom.tex;
        if (toks[j]?.k === 'sup') {
          tex = attach(tex, script(toks[j].s));
          j++;
        }
        out.push({ a: i, b: j, tex, role: 'atom', strong: atom.strong || j > i + 1 });
        i = j;
        continue;
      }
      out.push({ a: i, b: i + 1, tex: '', role: 'none', strong: false });
      i++;
      continue;
    }
    if (t.k === 'op') {
      if (t.s === '√') {
        // √n, √2, √(LC)
        const nx = toks[i + 1];
        const inner = !nx ? null : nx.k === 'num' ? numTex(nx.s) : nx.k === 'greek' ? (GREEK[nx.s[0]] ?? null) : nx.k === 'word' ? (symbolOf(nx.s, false)?.tex ?? null) : null;
        if (inner !== null) {
          out.push({ a: i, b: i + 2, tex: `\\sqrt{${inner}}`, role: 'atom', strong: true });
          i += 2;
          continue;
        }
        if (nx?.k === 'open') {
          // the first closing bracket after it, looked for within a formula's length
          let close = -1;
          for (let k = i + 2; k < toks.length && k < i + 2 + MAX_ITEMS; k++) {
            if (toks[k].k === 'close') {
              close = k;
              break;
            }
          }
          if (close > 0) {
            const inner = innerTex(toks.slice(i + 2, close));
            if (inner !== null) {
              out.push({ a: i, b: close + 1, tex: `\\sqrt{${inner}}`, role: 'atom', strong: true });
              i = close + 1;
              continue;
            }
          }
        }
      }
      if (t.s === '′') {
        out.push({ a: i, b: i + 1, tex: "'", role: 'op', strong: true, binary: false, postfix: true });
        i++;
        continue;
      }
      // a sign before a number (−10 V, ±5 %)
      const sign = (t.s === '−' || t.s === '±' || t.s === '-' || t.s === '+') && toks[i + 1]?.k === 'num';
      const binary = !sign && ['=', '≈', '≠', '≤', '≥', '<', '>', '·', '×', '÷', '/', '∥', '⇒', '⊕', '+', '−', '-'].includes(t.s);
      // a hyphen between words (first-order, NAND-порти) is prose
      if (t.s === '-' && i > 0 && toks[i - 1].k !== 'sp' && toks[i + 1] && toks[i + 1].k !== 'sp' && toks[i + 1].k !== 'num') {
        out.push({ a: i, b: i + 1, tex: '', role: 'none', strong: false });
        i++;
        continue;
      }
      out.push({ a: i, b: i + 1, tex: OPS[t.s] ?? esc(t.s), role: 'op', strong: STRONG_OPS.has(t.s), binary });
      i++;
      continue;
    }
    if (t.k === 'open' || t.k === 'close') {
      out.push({ a: i, b: i + 1, tex: t.s === '{' ? '\\{' : t.s === '}' ? '\\}' : t.s, role: t.k, strong: false });
      i++;
      continue;
    }
    if (t.k === 'sup') {
      out.push({ a: i, b: i + 1, tex: script(t.s), role: 'op', strong: true });
      i++;
      continue;
    }
    if (t.s === '|' && (toks[i + 1]?.k === 'word' || toks[i + 1]?.k === 'greek') && toks[i + 2]?.s === '|') {
      const w = toks[i + 1];
      const inner = w.k === 'greek' ? GREEK[w.s[0]] ?? w.s : symbolOf(w.s, false)?.tex ?? `\\mathrm{${esc(w.s)}}`;
      out.push({ a: i, b: i + 3, tex: `\\lvert ${inner}\\rvert`, role: 'atom', strong: true });
      i += 3;
      continue;
    }
    if (t.s === '–' && toks[i - 1]?.k === 'num' && toks[i + 1]?.k === 'num') {
      out.push({ a: i, b: i + 1, tex: '\\text{–}', role: 'op', strong: false, binary: true });
      i++;
      continue;
    }
    // punctuation: a comma inside brackets may belong to a formula: t(95 %, 4)
    out.push({ a: i, b: i + 1, tex: t.s === ',' ? ',\\,' : '', role: 'none', strong: false });
    i++;
  }
  return out;
}

/**
 * Split the sentence into prose and formulas. A formula is a stretch of values, operators and brackets that holds
 * at least one strong item (a number with a unit, a Greek letter, a symbol such as fc, or an operator such as =).
 */
function runs(toks: Tok[], its: Item[]): Seg[] {
  const segs: Seg[] = [];
  const pushText = (s: string) => {
    if (!s) return;
    const last = segs[segs.length - 1];
    if (last && 'text' in last) last.text += s;
    else segs.push({ text: s });
  };
  const srcOf = (a: number, b: number) => toks.slice(a, b).map((x) => x.s).join('');
  let i = 0;
  while (i < its.length) {
    const it = its[i];
    const opS = it.role === 'op' ? toks[it.a].s : '';
    const starts = it.role === 'atom' || it.role === 'open' || (it.role === 'op' && (!it.binary || PREFIX_OPS.has(opS)));
    if (!starts) {
      if (it.role === 'op' && it.strong && opS !== '·') segs.push({ tex: it.tex.trim(), plain: opS });
      else pushText(srcOf(it.a, it.b));
      i++;
      continue;
    }
    // grow a candidate formula from i: atoms joined by operators, brackets, or a function and its argument
    let j = i;
    let depth = 0;
    let lastValue = -1;
    let k = i;
    let expectValue = true;
    while (k < its.length && k - i < MAX_ITEMS) {
      const x = its[k];
      if (x.role === 'sp') {
        k++;
        continue;
      }
      // a unit after a closing bracket: (4,762 ± 0,012) V
      if (!expectValue && its[lastValue]?.role === 'close' && (x.role === 'atom' || x.role === 'none') && x.b === x.a + 1 && unitTex(toks[x.a].s)) {
        x.tex = `\\,${unitTex(toks[x.a].s)}`;
        x.role = 'atom';
        x.strong = true;
        lastValue = k;
        k++;
        continue;
      }
      if (x.role === 'atom') {
        // two values side by side need an operator between them, except a function and its argument (ln 2)
        if (!expectValue && !/^\\(ln|log|sin|cos|tan|exp|arctan)/.test(its[lastValue]?.tex ?? '')) {
          // implicit product only when glued: 2πRC, 2RB
          if (x.a !== its[lastValue].b) break;
        }
        lastValue = k;
        expectValue = false;
        k++;
        continue;
      }
      if (x.role === 'op') {
        if (x.postfix) {
          if (expectValue) break;
          lastValue = k;
          k++;
          continue;
        }
        if (x.tex.startsWith('^') || x.tex.startsWith('_')) {
          lastValue = k;
          k++;
          continue;
        }
        lastValue = expectValue && !x.binary ? k : lastValue;
        expectValue = true;
        k++;
        continue;
      }
      if (x.role === 'open') {
        if (!expectValue && lastValue >= 0 && x.a !== its[lastValue].b) break;
        depth++;
        expectValue = true;
        k++;
        continue;
      }
      if (x.role === 'close') {
        if (depth === 0) break;
        depth--;
        lastValue = k;
        expectValue = false;
        k++;
        continue;
      }
      // a comma inside brackets: t(95 %, 4)
      if (depth > 0 && toks[x.a].s === ',') {
        expectValue = true;
        k++;
        continue;
      }
      break;
    }
    // the formula ends at its last value or closing bracket; trailing operators and spaces go back to the prose,
    // except a relation that introduces a worded right-hand side (Vpp = (број поделоци) × …)
    let end = lastValue;
    {
      let q = end + 1;
      while (q < its.length && its[q].role === 'sp') q++;
      if (end >= i && its[q]?.role === 'op' && (toks[its[q].a].s === '=' || toks[its[q].a].s === '≈') && its[end].role === 'atom') {
        let r = q + 1;
        while (r < its.length && its[r].role === 'sp') r++;
        const nxt = its[r];
        let r2 = r + 1;
        while (r2 < its.length && its[r2].role === 'sp') r2++;
        if (!nxt || nxt.role === 'none' || (nxt.role === 'open' && its[r2]?.role === 'none')) end = q;
      }
    }
    // balance the brackets of [start, end]: drop leading opening brackets, then items from the end, until it balances.
    // A window balances when its depth never falls below the depth before it and ends there. D holds the depth after
    // each item, so every check is O(1) (suffix minima while the start moves, prefix minima while the end moves).
    let start = i;
    if (end >= i) {
      const n = end - i + 1;
      const D: number[] = new Array(n);
      for (let q = 0, d = 0; q < n; q++) {
        const r = its[i + q].role;
        d += r === 'open' ? 1 : r === 'close' ? -1 : 0;
        D[q] = d;
      }
      const base = (s: number) => (s > i ? D[s - 1 - i] : 0);
      const sufMin: number[] = new Array(n);
      for (let q = n - 1, m = Infinity; q >= 0; q--) sufMin[q] = m = Math.min(m, D[q]);
      const balToEnd = (s: number) => s <= end && sufMin[s - i] >= base(s) && D[n - 1] === base(s);
      while (start <= end && !balToEnd(start) && its[start].role === 'open') {
        start++;
        if (!balToEnd(start)) while (start <= end && its[start].role === 'sp') start++;
      }
      if (start <= end && !balToEnd(start)) {
        const b0 = base(start);
        const preMin: number[] = [];
        for (let q = start, m = Infinity; q <= end; q++) preMin.push((m = Math.min(m, D[q - i])));
        const bal = (e: number) => preMin[e - start] >= b0 && D[e - i] === b0;
        while (end >= start && !bal(end)) {
          end--;
          while (end >= start && (its[end].role === 'sp' || (its[end].role === 'op' && its[end].binary))) end--;
        }
      }
    }
    const keepRel = end > start && its[end].role === 'op' && (its[end].tex === '=' || its[end].tex === '\\approx');
    while (!keepRel && end >= start && (its[end].role === 'sp' || (its[end].role === 'op' && its[end].binary))) end--;
    j = end;
    if (j < start) {
      pushText(srcOf(its[i].a, its[i].b));
      i++;
      continue;
    }
    // print the prose before a dropped leading bracket
    for (let q = i; q < start; q++) pushText(srcOf(its[q].a, its[q].b));
    const span = its.slice(start, j + 1);
    const strong = span.some((x) => x.strong) && span.some((x) => x.role === 'atom' || (x.role === 'op' && !x.binary));
    if (!strong) {
      // not a formula: the first item is prose, continue after it
      pushText(srcOf(its[start].a, its[start].b));
      i = start + 1;
      continue;
    }
    const texSrc = joinTex(span.map((x) => x.tex));
    segs.push({ tex: texSrc, plain: srcOf(its[start].a, its[j].b) });
    i = j + 1;
  }
  return segs;
}

/** LaTeX of the tokens inside brackets (√(LC)), or null when they hold prose */
function innerTex(toks: Tok[]): string | null {
  const its = items(toks);
  if (its.some((x) => x.role === 'none')) return null;
  return joinTex(its.map((x) => x.tex));
}

/** join LaTeX pieces so that a control word never runs into the next letter (\\cdot R, not \\cdotR) */
function joinTex(parts: string[]): string {
  let out = '';
  for (const p of parts) {
    if (p.startsWith('_') || p.startsWith('^')) {
      out = attach(out, p);
      continue;
    }
    if (/\\[A-Za-z]+$/.test(out) && /^[A-Za-z0-9]/.test(p)) out += ' ';
    out += p;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** prose and formulas of a plain sentence */
export function autoSegments(text: string): Seg[] {
  productContext = /[τπω]|\bLC\b/.test(text) || !/\b(?:RE|RB|VCC|IC|BJT|hie|hfe)\b|колектор|collector/.test(text);
  const toks = lex(text);
  return runs(toks, items(toks));
}

/**
 * Text to display: explicit $…$ math is kept as written, everything else is typeset automatically.
 * Returns the text as a single text segment when it holds no math.
 */
export function texify(text: string): Seg[] {
  if (!text) return [];
  const out: Seg[] = [];
  const add = (s: Seg) => {
    const last = out[out.length - 1];
    if ('text' in s && !s.lit && last && 'text' in last && !last.lit) last.text += s.text;
    else out.push(s);
  };
  // literals `…` (typed values, examples of input) and explicit math $…$ with \$ as an escaped dollar
  const re = /`([^`\n]+)`|(?<!\\)\$([^$]+?)(?<!\\)\$/g;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    for (const s of autoSegments(text.slice(at, m.index).replace(/\\\$/g, '$'))) add(s);
    if (m[1] !== undefined) out.push({ text: m[1], lit: true });
    else add({ tex: m[2], plain: m[2] });
    at = m.index + m[0].length;
  }
  for (const s of autoSegments(text.slice(at).replace(/\\\$/g, '$'))) add(s);
  return out;
}

/** LaTeX of a unit as written in the catalog or a question (“kΩ”, “µF”, “V”, “%”) */
export function unitLatex(u: string): string {
  return unitTex(u) ?? `\\mathrm{${esc(u)}}`;
}

/** true when the text would show at least one formula */
export function hasMath(text: string): boolean {
  return texify(text).some((s) => 'tex' in s);
}
