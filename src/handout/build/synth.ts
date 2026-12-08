// Gate-level realisation of a Boolean function with the ICs a handout allows (e.g. "only the 7400" → NAND
// only; "CD4071 and CD4069" → OR + NOT), and its placement on the NI ELVIS II+ prototyping board: chips across
// the centre gap, supplies to the bus strips, inputs from DIO lines, wires through free holes of each pin's
// strip row. The result is a list of bench actions for “Покажи ми”; the checks never depend on this layout.
import { CHIPS } from '../../catalog/chips';
import type { Expr } from '../../logic/boolexpr';
import { cancelDoubleNot, toNandOnly, toNorOnly, variables } from '../../logic/boolexpr';
import type { Action } from '../../lessons/schema';

export type GateFn = 'nand' | 'nor' | 'and' | 'or' | 'xor' | 'xnor' | 'not';
export type Src = { v: string } | { g: number } | { c: 0 | 1 };
export interface Gate {
  fn: GateFn;
  ins: Src[];
}
export interface Network {
  gates: Gate[];
  out: Src;
  vars: string[];
  /** the expression in the chosen basis (shown as the demo answer) */
  form: string;
  basis: 'nand' | 'nor' | 'or-not' | 'and-not' | 'direct';
}

const not = (a: Expr): Expr => ({ k: 'not', a });

/** OR + NOT only: A·B = (A′ + B′)′ */
function toOrNot(e: Expr): Expr {
  const r = (x: Expr): Expr => {
    switch (x.k) {
      case 'const':
      case 'var':
        return x;
      case 'not':
        return not(r(x.a));
      case 'or':
        return { k: 'or', xs: x.xs.map(r) };
      case 'nor':
        return not({ k: 'or', xs: x.xs.map(r) });
      case 'and':
        return not({ k: 'or', xs: x.xs.map((y) => not(r(y))) });
      case 'nand':
        return { k: 'or', xs: x.xs.map((y) => not(r(y))) };
      case 'xor': {
        const a = r(x.a);
        const b = r(x.b);
        return { k: 'or', xs: [not({ k: 'or', xs: [not(a), b] }), not({ k: 'or', xs: [a, not(b)] })] };
      }
      case 'xnor':
        return not(r({ k: 'xor', a: x.a, b: x.b }));
    }
  };
  return cancelDoubleNot(r(e));
}

/** AND + NOT only: A + B = (A′·B′)′ */
function toAndNot(e: Expr): Expr {
  const r = (x: Expr): Expr => {
    switch (x.k) {
      case 'const':
      case 'var':
        return x;
      case 'not':
        return not(r(x.a));
      case 'and':
        return { k: 'and', xs: x.xs.map(r) };
      case 'nand':
        return not({ k: 'and', xs: x.xs.map(r) });
      case 'or':
        return not({ k: 'and', xs: x.xs.map((y) => not(r(y))) });
      case 'nor':
        return { k: 'and', xs: x.xs.map((y) => not(r(y))) };
      case 'xor': {
        const a = r(x.a);
        const b = r(x.b);
        return not({ k: 'and', xs: [not({ k: 'and', xs: [a, not(b)] }), not({ k: 'and', xs: [not(a), b] })] });
      }
      case 'xnor':
        return not(r({ k: 'xor', a: x.a, b: x.b }));
    }
  };
  return cancelDoubleNot(r(e));
}

function opsOf(e: Expr, acc = new Set<string>()): Set<string> {
  switch (e.k) {
    case 'const':
    case 'var':
      break;
    case 'not':
      acc.add('not');
      opsOf(e.a, acc);
      break;
    case 'xor':
    case 'xnor':
      acc.add(e.k);
      opsOf(e.a, acc);
      opsOf(e.b, acc);
      break;
    default:
      acc.add(e.k);
      e.xs.forEach((x) => opsOf(x, acc));
  }
  return acc;
}

/** choose the basis the allowed gate functions support and rewrite the expression into it */
export function rewrite(e: Expr, fns: Set<string>): { e: Expr; basis: Network['basis'] } | null {
  const inv = fns.has('not') || fns.has('nand') || fns.has('nor');
  const direct = [...opsOf(e)].every((op) => (op === 'not' ? inv : fns.has(op) || ((op === 'nand' || op === 'nor') && fns.has(op.slice(1)) && inv)));
  if (direct) return { e, basis: 'direct' };
  if (fns.has('or') && inv) return { e: toOrNot(e), basis: 'or-not' };
  if (fns.has('and') && inv) return { e: toAndNot(e), basis: 'and-not' };
  if (fns.has('nand')) return { e: toNandOnly(e), basis: 'nand' };
  if (fns.has('nor')) return { e: toNorOnly(e), basis: 'nor' };
  return null;
}

/** expression tree → network of 2-input gates and inverters (shared subexpressions are built once) */
export function toNetwork(e: Expr, fns: Set<string>): Network | null {
  const rw = rewrite(e, fns);
  if (!rw) return null;
  const gates: Gate[] = [];
  const memo = new Map<string, Src>();
  const key = (fn: string, ins: Src[]) => `${fn}(${ins.map((s) => ('v' in s ? s.v : 'g' in s ? `#${s.g}` : `c${s.c}`)).join(',')})`;
  const mk = (fn: GateFn, ins: Src[]): Src => {
    const k = key(fn, ins);
    const hit = memo.get(k);
    if (hit) return hit;
    gates.push({ fn, ins });
    const s: Src = { g: gates.length - 1 };
    memo.set(k, s);
    return s;
  };
  const isInv = (g: Gate) => g.fn === 'not' || ((g.fn === 'nand' || g.fn === 'nor') && g.ins.length === 2 && keyOf(g.ins[0]) === keyOf(g.ins[1]));
  const keyOf = (s: Src) => ('v' in s ? `v:${s.v}` : 'g' in s ? `g:${s.g}` : `c:${s.c}`);
  // an inverter of an inverter output is the original signal (NAND-only rewrites produce such pairs)
  const inverter = (a: Src): Src => ('g' in a && isInv(gates[a.g]) ? gates[a.g].ins[0] : fns.has('not') ? mk('not', [a]) : fns.has('nand') ? mk('nand', [a, a]) : mk('nor', [a, a]));
  const build = (x: Expr): Src => {
    switch (x.k) {
      case 'const':
        return { c: x.v };
      case 'var':
        return { v: x.name };
      case 'not':
        return inverter(build(x.a));
      case 'xor':
      case 'xnor':
        return mk(x.k, [build(x.a), build(x.b)]);
      case 'and':
      case 'or': {
        let acc = build(x.xs[0]);
        for (let k = 1; k < x.xs.length; k++) acc = mk(x.k, [acc, build(x.xs[k])]);
        return acc;
      }
      case 'nand':
      case 'nor': {
        if (x.xs.length === 1) return inverter(build(x.xs[0]));
        // n-input NAND/NOR from 2-input gates: combine all but the last with AND/OR (an inverted NAND/NOR)
        const base = x.k === 'nand' ? 'and' : 'or';
        let acc = build(x.xs[0]);
        for (let k = 1; k < x.xs.length - 1; k++) acc = fns.has(base) ? mk(base, [acc, build(x.xs[k])]) : inverter(mk(x.k, [acc, build(x.xs[k])]));
        return mk(x.k, [acc, build(x.xs[x.xs.length - 1])]);
      }
    }
  };
  const out = build(rw.e);
  // drop gates no longer used after the double-inversion shortcut, renumbering the rest
  const used = new Set<number>();
  const mark = (s: Src) => {
    if (!('g' in s) || used.has(s.g)) return;
    used.add(s.g);
    gates[s.g].ins.forEach(mark);
  };
  mark(out);
  const order = [...used].sort((a, b) => a - b);
  const remap = new Map(order.map((g, k) => [g, k]));
  const re = (s: Src): Src => ('g' in s ? { g: remap.get(s.g)! } : s);
  const kept = order.map((g) => ({ fn: gates[g].fn, ins: gates[g].ins.map(re) }));
  const net: Network = { gates: kept, out: re(out), vars: variables(e).sort(), form: '', basis: rw.basis };
  net.form = formOf(net, net.out);
  return net;
}

/** the network as an expression with primes: NAND(x, y) → (x·y)′, inverter → x′ */
export function formOf(net: Network, s: Src, top = true): string {
  if ('v' in s) return s.v;
  if ('c' in s) return String(s.c);
  const g = net.gates[s.g];
  const a = formOf(net, g.ins[0], false);
  const tied = g.ins.length === 2 && JSON.stringify(g.ins[0]) === JSON.stringify(g.ins[1]);
  const atom = (x: string) => (/^[A-Za-z0-9]+'*$/.test(x) || /^\(.*\)'*$/.test(x) ? x : `(${x})`);
  const wrap = (x: string) => (top ? x : `(${x})`);
  switch (g.fn) {
    case 'not':
      return `${atom(a)}'`;
    case 'nand':
      return tied ? `(${atom(a)}·${atom(a)})'` : `(${atom(a)}·${atom(formOf(net, g.ins[1], false))})'`;
    case 'nor':
      return tied ? `(${a} + ${a})'` : `(${a} + ${formOf(net, g.ins[1], false)})'`;
    case 'and':
      return wrap(`${atom(a)}·${atom(formOf(net, g.ins[1], false))}`);
    case 'or':
      return wrap(`${a} + ${formOf(net, g.ins[1], false)}`);
    case 'xor':
      return wrap(`${atom(a)} ⊕ ${atom(formOf(net, g.ins[1], false))}`);
    case 'xnor':
      return `(${atom(a)} ⊕ ${atom(formOf(net, g.ins[1], false))})'`;
  }
}

// ───────────── placement on the NI board ─────────────

/** gate slots of a catalog chip: pins named kA, kB, kY (2-input) or kA, kY (inverters) */
export function slotsOf(type: string): Array<{ k: number; a: number; b?: number; y: number }> {
  const c = CHIPS.find((x) => `ic.${x.id}` === type);
  if (!c) return [];
  const num = (n: string) => c.pins.find((p) => p.name === n)?.num;
  const out: Array<{ k: number; a: number; b?: number; y: number }> = [];
  for (let k = 1; k <= 8; k++) {
    const a = num(`${k}A`);
    const y = num(`${k}Y`);
    if (a && y) out.push({ k, a, b: num(`${k}B`), y });
  }
  return out;
}
export function supplyPins(type: string): { vcc: number; gnd: number; n: number } | null {
  const c = CHIPS.find((x) => `ic.${x.id}` === type);
  if (!c) return null;
  const vcc = c.pins.find((p) => p.role === 'vcc')?.num;
  const gnd = c.pins.find((p) => p.role === 'gnd')?.num;
  return vcc && gnd ? { vcc, gnd, n: c.pins.length } : null;
}

/** pin 1 positions for up to six chips (block A then B; 8 rows apart so 16-pin packages fit) */
export const CHIP_SITES = ['A:e6', 'A:e18', 'A:e30', 'B:e6', 'B:e18', 'B:e30'];

export function dipHole(pin1: string, pins: number, n: number): string {
  const m = /^([AB]):e(\d+)$/.exec(pin1)!;
  const r0 = Number(m[2]);
  return n <= pins / 2 ? `${m[1]}:e${r0 + n - 1}` : `${m[1]}:f${r0 + (pins - n)}`;
}
/** bus strip next to a pin: left of block A = BUS1, between A and B = BUS2, right of B = BUS3; col 0 = +, 1 = − */
export function busBeside(pin1: string, pins: number, n: number): 1 | 2 | 3 {
  const h = dipHole(pin1, pins, n);
  const left = /:e\d+$/.test(h);
  const block = h[0];
  return block === 'A' ? (left ? 1 : 2) : left ? 2 : 3;
}

/** allocator for free holes: strip rows (4 free per pin row), bus holes, signal-row holes */
export class Holes {
  private used = new Set<string>();
  take(h: string): string {
    this.used.add(h);
    return h;
  }
  /** a free hole in the strip row of DIP pin n (a–d left of the gap, g–j right) */
  nearPin(pin1: string, pins: number, n: number): string {
    const h = dipHole(pin1, pins, n);
    const m = /^([AB]):([ef])(\d+)$/.exec(h)!;
    for (const c of m[2] === 'e' ? 'dcba' : 'ghij') {
      const x = `${m[1]}:${c}${m[3]}`;
      if (!this.used.has(x)) return this.take(x);
    }
    throw new Error(`no free hole next to ${h}`);
  }
  bus(n: 1 | 2 | 3, col: 0 | 1, near: number): string {
    for (let d = 0; d < 54; d++)
      for (const r of [near + d, near - d]) {
        if (r < 1 || r > 54) continue;
        const x = `BUS${n}:${col}:${r}`;
        if (!this.used.has(x)) return this.take(x);
      }
    throw new Error('bus full');
  }
  signal(s: string): string {
    for (let k = 1; k <= 4; k++) {
      const x = `sig:${s}:${k}`;
      if (!this.used.has(x)) return this.take(x);
    }
    throw new Error(`signal row ${s} full`);
  }
  strip(block: 'A' | 'B', row: number, cols = 'abcde'): string {
    for (const c of cols) {
      const x = `${block}:${c}${row}`;
      if (!this.used.has(x)) return this.take(x);
    }
    throw new Error(`row ${block}${row} full`);
  }
}

export interface ChipUse {
  role: string;
  type: string;
  site: string;
  pins: number;
}

export interface Layout {
  chips: ChipUse[];
  /** chips and their supply wires */
  place: Action[];
  /** DIO directions, signal wires and the output */
  wires: Action[];
  /** chip role and pin of every gate (for hints: “gate 1: pins 1, 2 → 3”) */
  gatePins: Array<{ role: string; ins: number[]; out: number; fn: GateFn }>;
  /** the output pin of the function */
  out: { role: string; pin: number } | null;
}

/**
 * Place the network: chips of the allowed types (more instances when slots run out), supplies to the buses,
 * variables from DIO0…, the output either through a resistor + LED to ground or to the board LED0 row.
 */
export function layout(net: Network, chipFor: Record<string, string>, holes: Holes, o: { rolePrefix: string; firstRole?: number; firstSite?: number; load: 'led' | 'board'; R?: number; loadRoles?: { R: string; D: string } }): Layout {
  const chips: ChipUse[] = [];
  const place: Action[] = [];
  const actions: Action[] = [];
  const free: Array<{ chip: ChipUse; slot: ReturnType<typeof slotsOf>[number] }> = [];
  let site = o.firstSite ?? 0;
  const slotFor = (fn: GateFn) => {
    const type = chipFor[fn];
    if (!type) throw new Error(`no IC for ${fn}`);
    let i = free.findIndex((f) => f.chip.type === type);
    if (i < 0) {
      if (site >= CHIP_SITES.length) throw new Error('too many ICs for the board');
      const sp = supplyPins(type)!;
      const chip: ChipUse = { role: `${o.rolePrefix}${(o.firstRole ?? 1) + chips.length}`, type, site: CHIP_SITES[site++], pins: sp.n };
      chips.push(chip);
      place.push({ op: 'place', role: chip.role, type, dip: chip.site });
      place.push({ op: 'wire', a: holes.nearPin(chip.site, chip.pins, sp.vcc), b: holes.bus(busBeside(chip.site, chip.pins, sp.vcc), 0, Number(/\d+$/.exec(dipHole(chip.site, chip.pins, sp.vcc))![0])) });
      place.push({ op: 'wire', a: holes.nearPin(chip.site, chip.pins, sp.gnd), b: holes.bus(busBeside(chip.site, chip.pins, sp.gnd), 1, Number(/\d+$/.exec(dipHole(chip.site, chip.pins, sp.gnd))![0])) });
      for (const s of slotsOf(type)) free.push({ chip, slot: s });
      i = free.findIndex((f) => f.chip.type === type);
    }
    return free.splice(i, 1)[0];
  };
  // assign every gate to a slot
  const placed = net.gates.map((g) => ({ g, at: slotFor(g.fn) }));
  const gatePins = placed.map(({ g, at }) => ({ role: at.chip.role, ins: g.ins.length === 1 ? [at.slot.a] : [at.slot.a, at.slot.b!], out: at.slot.y, fn: g.fn }));
  // nets: source → sinks; wired as a chain through free holes
  type End = { chip: ChipUse; pin: number };
  const sinks = new Map<string, End[]>();
  const keyOf = (s: Src) => ('v' in s ? `v:${s.v}` : 'g' in s ? `g:${s.g}` : `c:${s.c}`);
  placed.forEach(({ g, at }) => {
    const pinsIn = g.ins.length === 1 ? [at.slot.a] : [at.slot.a, at.slot.b!];
    g.ins.forEach((s, k) => {
      const key = keyOf(s);
      sinks.set(key, [...(sinks.get(key) ?? []), { chip: at.chip, pin: pinsIn[k] }]);
    });
  });
  const holeOf = (e: End) => holes.nearPin(e.chip.site, e.chip.pins, e.pin);
  const rowOf = (e: End) => Number(/\d+$/.exec(dipHole(e.chip.site, e.chip.pins, e.pin))![0]);
  net.vars.forEach((v, k) => {
    actions.push({ op: 'set', path: `dio.dir.${k}`, value: 'out' });
  });
  for (const [key, ends] of sinks) {
    let from: string;
    if (key.startsWith('v:')) from = holes.signal(`DIO${net.vars.indexOf(key.slice(2))}`);
    else if (key.startsWith('c:')) from = holes.bus(busBeside(ends[0].chip.site, ends[0].chip.pins, ends[0].pin), key === 'c:1' ? 0 : 1, rowOf(ends[0]));
    else {
      const gi = Number(key.slice(2));
      from = holeOf({ chip: placed[gi].at.chip, pin: placed[gi].at.slot.y });
    }
    ends.forEach((e, i) => {
      actions.push({ op: 'wire', a: from, b: holeOf(e) });
      if (i < ends.length - 1) from = holeOf(e);
    });
  }
  // output
  let out: Layout['out'] = null;
  if ('g' in net.out) {
    const { at } = placed[net.out.g];
    out = { role: at.chip.role, pin: at.slot.y };
    const h = holes.nearPin(at.chip.site, at.chip.pins, at.slot.y);
    if (o.load === 'led') {
      const row = 50 - (o.firstSite ?? 0);
      const r2 = holes.strip('A', row, 'bcde');
      actions.push({ op: 'place', role: o.loadRoles?.R ?? 'RL', type: 'resistor', params: { R: String(o.R ?? 220) }, pins: { '1': h, '2': r2 } });
      actions.push({ op: 'place', role: o.loadRoles?.D ?? 'DL', type: 'led', params: { model: 'LED_RED' }, pins: { A: holes.strip('A', row, 'a'), K: holes.bus(1, 1, row) } });
    } else actions.push({ op: 'wire', a: h, b: holes.signal('LED0') });
  } else if ('v' in net.out) {
    // F is a bare variable: route the DIO line straight to the output
    const src = holes.signal(`DIO${net.vars.indexOf(net.out.v)}`);
    actions.push({ op: 'wire', a: src, b: holes.signal('LED0') });
  }
  return { chips, place, wires: actions, gatePins, out };
}

export const BASIS_TEXT: Record<Network['basis'], { mk: string; en: string }> = {
  nand: { mk: 'само НИ (NAND) порти', en: 'NAND gates only' },
  nor: { mk: 'само НИЛИ (NOR) порти', en: 'NOR gates only' },
  'or-not': { mk: 'ИЛИ и НЕ порти', en: 'OR and NOT gates' },
  'and-not': { mk: 'И и НЕ порти', en: 'AND and NOT gates' },
  direct: { mk: 'портите од задачата', en: 'the gates of the task' },
};
