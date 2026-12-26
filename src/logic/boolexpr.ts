// Boolean expressions: parsing, evaluation, truth tables, equivalence, Quine–McCluskey minimisation
// (with don't-cares and all minimal covers), Karnaugh-map geometry and De Morgan transformations.
//
// Syntax (case-sensitive variables = a letter followed by optional digits, e.g. A, B1, x0):
//   NOT: ¬A, !A, ~A, A' (postfix), NOT A          AND: A·B, A*B, A&B, A∧B, AB (juxtaposition), A AND B
//   OR:  A+B, A|B, A∨B, A OR B                     XOR: A⊕B, A^B, A XOR B      XNOR: A⊙B, A XNOR B
//   NAND: A↑B, A NAND B                            NOR: A↓B, A NOR B           constants 0 1, parentheses
// Precedence (high → low): NOT, AND/NAND, XOR/XNOR, OR/NOR.

export type Expr =
  | { k: 'const'; v: 0 | 1 }
  | { k: 'var'; name: string }
  | { k: 'not'; a: Expr }
  | { k: 'and' | 'or' | 'nand' | 'nor'; xs: Expr[] }
  | { k: 'xor' | 'xnor'; a: Expr; b: Expr };

export class ParseError extends Error {
  constructor(
    message: string,
    public pos: number,
  ) {
    super(message);
  }
}

type Tok = { t: 'var' | 'const' | 'op' | 'lp' | 'rp' | 'post' | 'end'; v: string; pos: number };

const OPS: Array<[RegExp, string]> = [
  [/^(¬|!|~|NOT\b)/, 'not'],
  [/^(·|\*|&|∧|AND\b)/, 'and'],
  [/^(\+|\||∨|OR\b)/, 'or'],
  [/^(⊕|\^|XOR\b)/, 'xor'],
  [/^(⊙|XNOR\b)/, 'xnor'],
  [/^(↑|NAND\b)/, 'nand'],
  [/^(↓|NOR\b)/, 'nor'],
];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const ws = /^\s+/.exec(rest);
    if (ws) {
      i += ws[0].length;
      continue;
    }
    if (rest[0] === '(') {
      out.push({ t: 'lp', v: '(', pos: i++ });
      continue;
    }
    if (rest[0] === ')') {
      out.push({ t: 'rp', v: ')', pos: i++ });
      continue;
    }
    if (rest[0] === "'" || rest[0] === '’') {
      out.push({ t: 'post', v: "'", pos: i++ });
      continue;
    }
    // keyword operators must be checked before variables (NOT, AND, …)
    let matched = false;
    // word operators (NOT, AND, …) only start a token after a non-identifier character ("BAND" = B·A·N·D)
    const wordOk = i === 0 || !/[A-Za-z0-9]/.test(src[i - 1]);
    for (const [re, op] of OPS) {
      const m = re.exec(rest);
      if (m && (wordOk || !/^[A-Z]/.test(m[0]))) {
        out.push({ t: 'op', v: op, pos: i });
        i += m[0].length;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const c = /^[01](?![0-9])/.exec(rest);
    if (c) {
      out.push({ t: 'const', v: c[0], pos: i });
      i += 1;
      continue;
    }
    const v = /^[A-Za-z][0-9]*/.exec(rest);
    if (v) {
      out.push({ t: 'var', v: v[0], pos: i });
      i += v[0].length;
      continue;
    }
    throw new ParseError(`Непознат знак „${rest[0]}“`, i);
  }
  out.push({ t: 'end', v: '', pos: src.length });
  return out;
}

export function parse(src: string): Expr {
  if (src.length > 2000) throw new ParseError('Изразот е предолг', 0);
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const startsPrimary = (t: Tok) => t.t === 'var' || t.t === 'const' || t.t === 'lp' || (t.t === 'op' && t.v === 'not');

  function primary(): Expr {
    const t = next();
    let e: Expr;
    if (t.t === 'op' && t.v === 'not') e = { k: 'not', a: primary() };
    else if (t.t === 'var') e = { k: 'var', name: t.v };
    else if (t.t === 'const') e = { k: 'const', v: t.v === '1' ? 1 : 0 };
    else if (t.t === 'lp') {
      e = orLevel();
      const r = next();
      if (r.t !== 'rp') throw new ParseError('Недостасува „)“', r.pos);
    } else throw new ParseError(t.t === 'end' ? 'Изразот завршува прерано' : `Неочекувано „${t.v}“`, t.pos);
    while (peek().t === 'post') {
      next();
      e = { k: 'not', a: e };
    }
    return e;
  }
  function andLevel(): Expr {
    let e = primary();
    for (;;) {
      const t = peek();
      if (t.t === 'op' && (t.v === 'and' || t.v === 'nand')) {
        next();
        const r = primary();
        e = t.v === 'and' ? flat('and', e, r) : { k: 'nand', xs: [e, r] };
      } else if (startsPrimary(t)) e = flat('and', e, primary()); // juxtaposition
      else return e;
    }
  }
  function xorLevel(): Expr {
    let e = andLevel();
    for (;;) {
      const t = peek();
      if (t.t === 'op' && (t.v === 'xor' || t.v === 'xnor')) {
        next();
        e = { k: t.v, a: e, b: andLevel() };
      } else return e;
    }
  }
  function orLevel(): Expr {
    let e = xorLevel();
    for (;;) {
      const t = peek();
      if (t.t === 'op' && (t.v === 'or' || t.v === 'nor')) {
        next();
        const r = xorLevel();
        e = t.v === 'or' ? flat('or', e, r) : { k: 'nor', xs: [e, r] };
      } else return e;
    }
  }
  const e = orLevel();
  const t = peek();
  if (t.t !== 'end') throw new ParseError(`Неочекувано „${t.v}“`, t.pos);
  return e;
}

function flat(k: 'and' | 'or', a: Expr, b: Expr): Expr {
  const xs: Expr[] = [];
  for (const e of [a, b]) if (e.k === k) xs.push(...e.xs);
  else xs.push(e);
  return { k, xs };
}

export function variables(e: Expr, acc = new Set<string>()): string[] {
  switch (e.k) {
    case 'var':
      acc.add(e.name);
      break;
    case 'not':
      variables(e.a, acc);
      break;
    case 'and':
    case 'or':
    case 'nand':
    case 'nor':
      e.xs.forEach((x) => variables(x, acc));
      break;
    case 'xor':
    case 'xnor':
      variables(e.a, acc);
      variables(e.b, acc);
      break;
  }
  return [...acc].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export function evaluate(e: Expr, env: Record<string, 0 | 1>): 0 | 1 {
  switch (e.k) {
    case 'const':
      return e.v;
    case 'var': {
      const v = env[e.name];
      if (v === undefined) throw new Error(`unbound ${e.name}`);
      return v;
    }
    case 'not':
      return evaluate(e.a, env) ? 0 : 1;
    case 'and':
      return e.xs.every((x) => evaluate(x, env) === 1) ? 1 : 0;
    case 'or':
      return e.xs.some((x) => evaluate(x, env) === 1) ? 1 : 0;
    case 'nand':
      return e.xs.every((x) => evaluate(x, env) === 1) ? 0 : 1;
    case 'nor':
      return e.xs.some((x) => evaluate(x, env) === 1) ? 0 : 1;
    case 'xor':
      return (evaluate(e.a, env) ^ evaluate(e.b, env)) as 0 | 1;
    case 'xnor':
      return (1 ^ evaluate(e.a, env) ^ evaluate(e.b, env)) as 0 | 1;
  }
}

export const MAX_TT_VARS = 10;

/** Truth table: row index r uses MSB-first variable order (first variable = MSB), as in textbooks. */
export function truthTable(e: Expr, vars = variables(e)): { vars: string[]; out: Array<0 | 1> } {
  if (vars.length > MAX_TT_VARS) throw new Error(`Табелата на вистинитост е ограничена на ${MAX_TT_VARS} променливи (2^${vars.length} редови).`);
  const n = vars.length;
  const out: Array<0 | 1> = [];
  for (let r = 0; r < 1 << n; r++) {
    const env: Record<string, 0 | 1> = {};
    vars.forEach((v, i) => (env[v] = ((r >> (n - 1 - i)) & 1) as 0 | 1));
    out.push(evaluate(e, env));
  }
  return { vars, out };
}

/** Equivalence on all rows (optionally ignoring don't-care rows). Returns the first counterexample. */
export function equivalent(a: Expr, b: Expr, dontCare: number[] = []): { equal: boolean; vars: string[]; counterexample?: number } {
  const vars = [...new Set([...variables(a), ...variables(b)])].sort((x, y) => x.localeCompare(y, 'en', { numeric: true }));
  const ta = truthTable(a, vars).out;
  const tb = truthTable(b, vars).out;
  const dc = new Set(dontCare);
  for (let r = 0; r < ta.length; r++) if (!dc.has(r) && ta[r] !== tb[r]) return { equal: false, vars, counterexample: r };
  return { equal: true, vars };
}

// ─────────────────────────── printing ───────────────────────────

const PREC: Record<Expr['k'], number> = { const: 9, var: 9, not: 8, and: 6, nand: 6, xor: 4, xnor: 4, or: 2, nor: 2 };

export function toText(e: Expr, style: 'dot' | 'plain' = 'dot'): string {
  const AND = style === 'dot' ? '·' : '';
  const wrap = (x: Expr, parent: number) => {
    const s = toText(x, style);
    return PREC[x.k] < parent ? `(${s})` : s;
  };
  switch (e.k) {
    case 'const':
      return String(e.v);
    case 'var':
      return e.name;
    case 'not':
      return e.a.k === 'var' || e.a.k === 'const' ? `¬${toText(e.a, style)}` : `¬(${toText(e.a, style)})`;
    case 'and':
      return e.xs.map((x) => wrap(x, 6)).join(AND || '·');
    case 'or':
      return e.xs.map((x) => wrap(x, 2)).join(' + ');
    case 'nand':
      return `¬(${e.xs.map((x) => wrap(x, 6)).join('·')})`;
    case 'nor':
      return `¬(${e.xs.map((x) => wrap(x, 2)).join(' + ')})`;
    case 'xor':
      return `${wrap(e.a, 5)} ⊕ ${wrap(e.b, 5)}`;
    case 'xnor':
      return `${wrap(e.a, 5)} ⊙ ${wrap(e.b, 5)}`;
  }
}

/** LaTeX with overbars (KaTeX) */
export function toLatex(e: Expr): string {
  const wrap = (x: Expr, parent: number) => {
    const s = toLatex(x);
    return PREC[x.k] < parent ? `\\left(${s}\\right)` : s;
  };
  switch (e.k) {
    case 'const':
      return String(e.v);
    case 'var':
      return e.name.replace(/^([A-Za-z])(\d+)$/, '$1_{$2}');
    case 'not':
      return `\\overline{${toLatex(e.a)}}`;
    case 'and':
      return e.xs.map((x) => wrap(x, 6)).join(' \\cdot ');
    case 'or':
      return e.xs.map((x) => wrap(x, 2)).join(' + ');
    case 'nand':
      return `\\overline{${e.xs.map((x) => wrap(x, 6)).join(' \\cdot ')}}`;
    case 'nor':
      return `\\overline{${e.xs.map((x) => wrap(x, 2)).join(' + ')}}`;
    case 'xor':
      return `${wrap(e.a, 5)} \\oplus ${wrap(e.b, 5)}`;
    case 'xnor':
      return `${wrap(e.a, 5)} \\odot ${wrap(e.b, 5)}`;
  }
}

// ─────────────────────────── Quine–McCluskey ───────────────────────────

/** An implicant: `value` bits where `mask` bit = 1 means "don't care position" (dash). MSB = vars[0]. */
export interface Implicant {
  value: number;
  mask: number;
  covers: number[];
}

export function implicantText(imp: Implicant, vars: string[], kind: 'sop' | 'pos' = 'sop'): string {
  const n = vars.length;
  const lits: string[] = [];
  for (let i = 0; i < n; i++) {
    const bit = 1 << (n - 1 - i);
    if (imp.mask & bit) continue;
    const one = (imp.value & bit) !== 0;
    if (kind === 'sop') lits.push(one ? vars[i] : `¬${vars[i]}`);
    else lits.push(one ? `¬${vars[i]}` : vars[i]);
  }
  if (lits.length === 0) return kind === 'sop' ? '1' : '0';
  return kind === 'sop' ? lits.join('·') : lits.length > 1 ? `(${lits.join(' + ')})` : lits[0];
}

export function implicantExpr(imp: Implicant, vars: string[], kind: 'sop' | 'pos'): Expr {
  const n = vars.length;
  const lits: Expr[] = [];
  for (let i = 0; i < n; i++) {
    const bit = 1 << (n - 1 - i);
    if (imp.mask & bit) continue;
    const one = (imp.value & bit) !== 0;
    const v: Expr = { k: 'var', name: vars[i] };
    lits.push(kind === 'sop' ? (one ? v : { k: 'not', a: v }) : one ? { k: 'not', a: v } : v);
  }
  if (lits.length === 0) return { k: 'const', v: kind === 'sop' ? 1 : 0 };
  if (lits.length === 1) return lits[0];
  return { k: kind === 'sop' ? 'and' : 'or', xs: lits };
}

const popcount = (x: number) => {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
};

/** all prime implicants of the on-set ∪ dc-set */
export function primeImplicants(n: number, ones: number[], dcs: number[]): Implicant[] {
  let current = new Map<string, Implicant>();
  for (const m of [...new Set([...ones, ...dcs])]) current.set(`${m}/0`, { value: m, mask: 0, covers: [m] });
  const primes: Implicant[] = [];
  while (current.size) {
    const next = new Map<string, Implicant>();
    const used = new Set<string>();
    const list = [...current.entries()];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [ka, a] = list[i];
        const [kb, b] = list[j];
        if (a.mask !== b.mask) continue;
        const diff = a.value ^ b.value;
        if (popcount(diff) !== 1) continue;
        const value = a.value & ~diff;
        const mask = a.mask | diff;
        const key = `${value}/${mask}`;
        if (!next.has(key)) next.set(key, { value, mask, covers: [...new Set([...a.covers, ...b.covers])].sort((x, y) => x - y) });
        used.add(ka);
        used.add(kb);
      }
    for (const [k, imp] of current) if (!used.has(k)) primes.push(imp);
    current = next;
  }
  void n;
  return primes.sort((a, b) => popcount(b.mask) - popcount(a.mask) || a.value - b.value);
}

export interface MinResult {
  vars: string[];
  kind: 'sop' | 'pos';
  primes: Implicant[];
  essential: Implicant[];
  /** all minimal covers (fewest terms, then fewest literals), capped */
  solutions: Implicant[][];
  text: string;
  expr: Expr;
}

const literals = (imp: Implicant, n: number) => n - popcount(imp.mask);

/**
 * Minimise a function given by on-set minterms (SOP) or off-set maxterms (POS), with don't-cares.
 * Exact (Petrick's method) for the sizes used in the course (≤ 6 variables recommended, ≤ 8 allowed).
 */
export function minimize(vars: string[], ones: number[], dcs: number[] = [], kind: 'sop' | 'pos' = 'sop', maxSolutions = 8): MinResult {
  const n = vars.length;
  if (n > 8) throw new Error('Минимизацијата е ограничена на 8 променливи.');
  const N = 1 << n;
  const dcSet = new Set(dcs);
  // for POS minimise the zeros as a SOP of the complement
  const target = kind === 'sop' ? ones.filter((m) => !dcSet.has(m)) : [...Array(N).keys()].filter((m) => !ones.includes(m) && !dcSet.has(m));
  if (target.length === 0) {
    const e: Expr = { k: 'const', v: kind === 'sop' ? 0 : 1 };
    return { vars, kind, primes: [], essential: [], solutions: [[]], text: kind === 'sop' ? '0' : '1', expr: e };
  }
  const primes = primeImplicants(n, target, dcs);
  // essential primes
  const coverers = new Map<number, Implicant[]>();
  for (const m of target) coverers.set(m, primes.filter((p) => p.covers.includes(m)));
  const essential: Implicant[] = [];
  for (const [, ps] of coverers) if (ps.length === 1 && !essential.includes(ps[0])) essential.push(ps[0]);
  const covered = new Set(essential.flatMap((p) => p.covers));
  const remaining = target.filter((m) => !covered.has(m));
  // Petrick: product of sums of prime choices for each remaining minterm → minimal products
  const cand = primes.filter((p) => !essential.includes(p));
  let products: Array<Set<number>> = [new Set()];
  for (const m of remaining) {
    const opts = cand.map((p, i) => (p.covers.includes(m) ? i : -1)).filter((i) => i >= 0);
    const nextP: Array<Set<number>> = [];
    for (const prod of products) {
      if ([...prod].some((i) => cand[i].covers.includes(m))) {
        nextP.push(prod);
        continue;
      }
      for (const i of opts) nextP.push(new Set([...prod, i]));
    }
    // absorption + keep the smallest few to bound growth
    nextP.sort((a, b) => a.size - b.size);
    const kept: Array<Set<number>> = [];
    for (const p of nextP) if (!kept.some((q) => [...q].every((i) => p.has(i)))) kept.push(p);
    products = kept.slice(0, 2000);
  }
  const cost = (s: Set<number>) => [s.size, [...s].reduce((a, i) => a + literals(cand[i], n), 0)] as const;
  products.sort((a, b) => cost(a)[0] - cost(b)[0] || cost(a)[1] - cost(b)[1]);
  const best = cost(products[0]);
  const sols = products
    .filter((p) => cost(p)[0] === best[0] && cost(p)[1] === best[1])
    .slice(0, maxSolutions)
    .map((p) => [...essential, ...[...p].map((i) => cand[i])].sort((a, b) => a.value - b.value || a.mask - b.mask));
  const terms = sols[0];
  const text = terms.length === 0 ? (kind === 'sop' ? '0' : '1') : terms.map((t) => implicantText(t, vars, kind)).join(kind === 'sop' ? ' + ' : '·');
  const parts = terms.map((t) => implicantExpr(t, vars, kind));
  const expr: Expr = parts.length === 1 ? parts[0] : { k: kind === 'sop' ? 'or' : 'and', xs: parts };
  return { vars, kind, primes, essential, solutions: sols, text, expr };
}

/** minterm list of an expression (MSB-first variable order) */
export function minterms(e: Expr, vars = variables(e)): number[] {
  const tt = truthTable(e, vars).out;
  return tt.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
}

// ─────────────────────────── Karnaugh maps ───────────────────────────

export const GRAY: Record<number, number[]> = { 1: [0, 1], 2: [0, 1, 3, 2] };

export interface KMapLayout {
  rows: number;
  cols: number;
  rowVars: string[];
  colVars: string[];
  rowCodes: number[];
  colCodes: number[];
  /** minterm at (r, c) */
  cell(r: number, c: number): number;
  /** (r, c) of a minterm */
  pos(m: number): [number, number];
}

/** 2–4 variable K-map (rows = first ⌊n/2⌋ vars, columns = the rest), Gray-coded */
export function kmapLayout(vars: string[]): KMapLayout {
  const n = vars.length;
  if (n < 2 || n > 4) throw new Error('Карноова карта: 2 до 4 променливи');
  const nr = Math.floor(n / 2);
  const nc = n - nr;
  const rowCodes = GRAY[nr];
  const colCodes = GRAY[nc];
  const cell = (r: number, c: number) => (rowCodes[r] << nc) | colCodes[c];
  const pos = (m: number): [number, number] => [rowCodes.indexOf(m >> nc), colCodes.indexOf(m & ((1 << nc) - 1))];
  return { rows: rowCodes.length, cols: colCodes.length, rowVars: vars.slice(0, nr), colVars: vars.slice(nr), rowCodes, colCodes, cell, pos };
}

/**
 * Rectangles (possibly wrapping) that draw an implicant on a K-map: list of [r0, c0, h, w] boxes.
 * A wrapped group is split into its visible pieces.
 */
export function implicantRects(imp: Implicant, L: KMapLayout): Array<[number, number, number, number]> {
  const cells = imp.covers.map((m) => L.pos(m));
  const rowsSet = [...new Set(cells.map(([r]) => r))].sort((a, b) => a - b);
  const colsSet = [...new Set(cells.map(([, c]) => c))].sort((a, b) => a - b);
  const runs = (xs: number[], size: number): Array<[number, number]> => {
    // contiguous runs on a cycle
    const out: Array<[number, number]> = [];
    let start = xs[0];
    let prev = xs[0];
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] === prev + 1) prev = xs[i];
      else {
        out.push([start, prev - start + 1]);
        start = prev = xs[i];
      }
    }
    out.push([start, prev - start + 1]);
    void size;
    return out;
  };
  const rr = runs(rowsSet, L.rows);
  const cc = runs(colsSet, L.cols);
  const rects: Array<[number, number, number, number]> = [];
  for (const [r0, h] of rr) for (const [c0, w] of cc) rects.push([r0, c0, h, w]);
  return rects;
}

/** is a set of cells a valid K-map group (power-of-two rectangle with wrap-around)? */
export function isValidGroup(cells: number[], n: number): boolean {
  const k = cells.length;
  if (k === 0 || (k & (k - 1)) !== 0) return false;
  const and = cells.reduce((a, m) => a & m, (1 << n) - 1);
  const or = cells.reduce((a, m) => a | m, 0);
  const varying = popcount(or ^ and);
  if (1 << varying !== k) return false;
  // every combination of the varying bits must be present
  const set = new Set(cells);
  for (const m of cells) if ((m & ~(or ^ and)) !== and) return false;
  return set.size === k;
}

// ─────────────────────────── De Morgan / push the bubble ───────────────────────────

export interface RewriteStep {
  rule: { mk: string; en: string };
  before: Expr;
  after: Expr;
}

const not = (a: Expr): Expr => ({ k: 'not', a });

/** push all negations down to literals (negation normal form) recording each De Morgan step */
export function pushNegations(e: Expr, steps: RewriteStep[] = []): Expr {
  const rec = (x: Expr): Expr => {
    switch (x.k) {
      case 'not': {
        const a = x.a;
        if (a.k === 'not') {
          steps.push({ rule: { mk: 'Двојна негација: ¬¬X = X', en: 'Double negation: ¬¬X = X' }, before: x, after: a.a });
          return rec(a.a);
        }
        if (a.k === 'and') {
          const after: Expr = { k: 'or', xs: a.xs.map(not) };
          steps.push({ rule: { mk: 'Де Морган: ¬(X·Y) = ¬X + ¬Y', en: 'De Morgan: ¬(X·Y) = ¬X + ¬Y' }, before: x, after });
          return rec(after);
        }
        if (a.k === 'or') {
          const after: Expr = { k: 'and', xs: a.xs.map(not) };
          steps.push({ rule: { mk: 'Де Морган: ¬(X+Y) = ¬X·¬Y', en: 'De Morgan: ¬(X+Y) = ¬X·¬Y' }, before: x, after });
          return rec(after);
        }
        if (a.k === 'nand') return rec({ k: 'and', xs: a.xs });
        if (a.k === 'nor') return rec({ k: 'or', xs: a.xs });
        if (a.k === 'const') return { k: 'const', v: a.v ? 0 : 1 };
        if (a.k === 'xor') return { k: 'xnor', a: rec(a.a), b: rec(a.b) };
        if (a.k === 'xnor') return { k: 'xor', a: rec(a.a), b: rec(a.b) };
        return x;
      }
      case 'nand':
        return rec(not({ k: 'and', xs: x.xs }));
      case 'nor':
        return rec(not({ k: 'or', xs: x.xs }));
      case 'and':
      case 'or':
        return { k: x.k, xs: x.xs.map(rec) };
      case 'xor':
      case 'xnor':
        return { k: x.k, a: rec(x.a), b: rec(x.b) };
      default:
        return x;
    }
  };
  return rec(e);
}

/** implement with NAND gates only (inverters as single-input NAND) */
export function toNandOnly(e: Expr): Expr {
  const N = (...xs: Expr[]): Expr => ({ k: 'nand', xs });
  const inv = (a: Expr): Expr => N(a);
  const rec = (x: Expr): Expr => {
    switch (x.k) {
      case 'const':
      case 'var':
        return x;
      case 'not':
        return inv(rec(x.a));
      case 'and':
        return inv(N(...x.xs.map(rec)));
      case 'nand':
        return N(...x.xs.map(rec));
      case 'or':
        // A + B = ¬(¬A·¬B)
        return N(...x.xs.map((y) => inv(rec(y))));
      case 'nor':
        return inv(N(...x.xs.map((y) => inv(rec(y)))));
      case 'xor': {
        const a = rec(x.a);
        const b = rec(x.b);
        const m = N(a, b);
        return N(N(a, m), N(b, m));
      }
      case 'xnor': {
        const a = rec(x.a);
        const b = rec(x.b);
        const m = N(a, b);
        return inv(N(N(a, m), N(b, m)));
      }
    }
  };
  return rec(e);
}

/** implement with NOR gates only */
export function toNorOnly(e: Expr): Expr {
  const R = (...xs: Expr[]): Expr => ({ k: 'nor', xs });
  const inv = (a: Expr): Expr => R(a);
  const rec = (x: Expr): Expr => {
    switch (x.k) {
      case 'const':
      case 'var':
        return x;
      case 'not':
        return inv(rec(x.a));
      case 'or':
        return inv(R(...x.xs.map(rec)));
      case 'nor':
        return R(...x.xs.map(rec));
      case 'and':
        // A·B = ¬(¬A + ¬B)
        return R(...x.xs.map((y) => inv(rec(y))));
      case 'nand':
        return inv(R(...x.xs.map((y) => inv(rec(y)))));
      case 'xor':
      case 'xnor': {
        // XNOR = ¬(A + M) + ¬(B + M) structure with M = NOR(A,B)
        const a = rec(x.a);
        const b = rec(x.b);
        const m = R(a, b);
        const xnor = R(R(a, m), R(b, m));
        return x.k === 'xnor' ? xnor : inv(xnor);
      }
    }
  };
  return rec(e);
}

/**
 * "Push the bubble" on one gate: an AND with an output bubble (NAND) equals an OR with bubbles on all
 * inputs, and vice versa. Returns the alternative symbol for the gate at the root of `e`, keeping the
 * function identical (verified by the caller with `equivalent`).
 */
export function bubblePush(e: Expr): { after: Expr; rule: { mk: string; en: string } } | null {
  switch (e.k) {
    case 'nand':
      return {
        after: { k: 'or', xs: e.xs.map(not) },
        rule: { mk: 'NAND = ИЛИ со инвертирани влезови (¬(A·B) = ¬A + ¬B)', en: 'NAND = OR with inverted inputs (¬(A·B) = ¬A + ¬B)' },
      };
    case 'nor':
      return {
        after: { k: 'and', xs: e.xs.map(not) },
        rule: { mk: 'NOR = И со инвертирани влезови (¬(A+B) = ¬A·¬B)', en: 'NOR = AND with inverted inputs (¬(A+B) = ¬A·¬B)' },
      };
    case 'and':
      return {
        after: { k: 'nor', xs: e.xs.map(not) },
        rule: { mk: 'И = NOR со инвертирани влезови (A·B = ¬(¬A + ¬B))', en: 'AND = NOR with inverted inputs (A·B = ¬(¬A + ¬B))' },
      };
    case 'or':
      return {
        after: { k: 'nand', xs: e.xs.map(not) },
        rule: { mk: 'ИЛИ = NAND со инвертирани влезови (A+B = ¬(¬A·¬B))', en: 'OR = NAND with inverted inputs (A+B = ¬(¬A·¬B))' },
      };
    case 'not': {
      const a = e.a;
      if (a.k === 'and') return { after: { k: 'nand', xs: a.xs }, rule: { mk: 'Инвертор по И = NAND', en: 'Inverter after AND = NAND' } };
      if (a.k === 'or') return { after: { k: 'nor', xs: a.xs }, rule: { mk: 'Инвертор по ИЛИ = NOR', en: 'Inverter after OR = NOR' } };
      return null;
    }
    default:
      return null;
  }
}

/** simplify double negations introduced by transformations (¬¬X → X) */
export function cancelDoubleNot(e: Expr): Expr {
  switch (e.k) {
    case 'not':
      return e.a.k === 'not' ? cancelDoubleNot(e.a.a) : { k: 'not', a: cancelDoubleNot(e.a) };
    case 'and':
    case 'or':
    case 'nand':
    case 'nor':
      return { k: e.k, xs: e.xs.map(cancelDoubleNot) };
    case 'xor':
    case 'xnor':
      return { k: e.k, a: cancelDoubleNot(e.a), b: cancelDoubleNot(e.b) };
    default:
      return e;
  }
}

/** count gates by type (for comparing implementations) */
/** operators, variables and constants of an expression as written out. Shared parts (an XOR made of NAND gates uses its
 *  inputs twice) count every time they are printed, but are visited once, so this is quick where printing would not be. */
export function writtenSize(e: Expr, seen = new Map<Expr, number>()): number {
  const known = seen.get(e);
  if (known !== undefined) return known;
  const sub = 'xs' in e ? e.xs : 'b' in e ? [e.a, e.b] : 'a' in e ? [e.a] : [];
  const n = 1 + sub.reduce((t, x) => t + writtenSize(x, seen), 0);
  seen.set(e, n);
  return n;
}

export function gateCount(e: Expr, acc: Record<string, number> = {}): Record<string, number> {
  switch (e.k) {
    case 'not':
      acc.not = (acc.not ?? 0) + 1;
      gateCount(e.a, acc);
      break;
    case 'and':
    case 'or':
    case 'nand':
    case 'nor':
      acc[e.k] = (acc[e.k] ?? 0) + 1;
      e.xs.forEach((x) => gateCount(x, acc));
      break;
    case 'xor':
    case 'xnor':
      acc[e.k] = (acc[e.k] ?? 0) + 1;
      gateCount(e.a, acc);
      gateCount(e.b, acc);
      break;
  }
  return acc;
}
