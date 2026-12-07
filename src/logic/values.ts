// Four-state logic values: 0, 1, X (unknown / indeterminate), Z (high impedance).
export type L = 0 | 1 | 2 | 3;
export const L0: L = 0;
export const L1: L = 1;
export const LX: L = 2;
export const LZ: L = 3;

export const lchar = (v: L): string => '01XZ'[v];
export const lfrom = (b: boolean): L => (b ? 1 : 0);
/** Z read by an input behaves as unknown */
export const lin = (v: L): L => (v === 3 ? 2 : v);

export function lnot(a: L): L {
  a = lin(a);
  return a === 0 ? 1 : a === 1 ? 0 : 2;
}
export function land(...xs: L[]): L {
  let unk = false;
  for (const x0 of xs) {
    const x = lin(x0);
    if (x === 0) return 0;
    if (x === 2) unk = true;
  }
  return unk ? 2 : 1;
}
export function lor(...xs: L[]): L {
  let unk = false;
  for (const x0 of xs) {
    const x = lin(x0);
    if (x === 1) return 1;
    if (x === 2) unk = true;
  }
  return unk ? 2 : 0;
}
export function lxor(...xs: L[]): L {
  let p = 0;
  for (const x0 of xs) {
    const x = lin(x0);
    if (x === 2) return 2;
    p ^= x;
  }
  return p as L;
}
export const lnand = (...xs: L[]): L => lnot(land(...xs));
export const lnor = (...xs: L[]): L => lnot(lor(...xs));
export const lxnor = (...xs: L[]): L => lnot(lxor(...xs));

/** 2^n:1 multiplexer with X-aware selection (unknown select → X unless all candidates agree). */
export function lmux(data: L[], sel: L[]): L {
  // sel[0] is LSB
  let cands = [0];
  for (let b = 0; b < sel.length; b++) {
    const s = lin(sel[b]);
    const next: number[] = [];
    for (const c of cands) {
      if (s === 0 || s === 2) next.push(c);
      if (s === 1 || s === 2) next.push(c | (1 << b));
    }
    cands = next;
  }
  let v: L | null = null;
  for (const c of cands) {
    const d = lin(data[c] ?? 2);
    if (v === null) v = d;
    else if (v !== d) return 2;
  }
  return v ?? 2;
}

/** Number from bits (LSB first); null if any bit unknown. */
export function lnum(bits: L[]): number | null {
  let n = 0;
  for (let i = 0; i < bits.length; i++) {
    const b = lin(bits[i]);
    if (b === 2) return null;
    n |= b << i;
  }
  return n;
}
export function lbits(n: number | null, width: number): L[] {
  const out: L[] = [];
  for (let i = 0; i < width; i++) out.push(n === null ? 2 : (((n >> i) & 1) as L));
  return out;
}

/** Resolve the value of a set of drivers on one net. strength: 2 strong, 1 weak (pull), 0 none (Z). */
export interface Drive {
  v: L;
  s: 0 | 1 | 2;
}
export function resolve(drives: Drive[]): { v: L; s: 0 | 1 | 2; contention: boolean } {
  let best: 0 | 1 | 2 = 0;
  for (const d of drives) if (d.v !== 3 && d.s > best) best = d.s;
  if (best === 0) return { v: 3, s: 0, contention: false };
  let v: L | null = null;
  let contention = false;
  for (const d of drives) {
    if (d.v === 3 || d.s !== best) continue;
    const dv = lin(d.v);
    if (v === null) v = dv;
    else if (v !== dv) {
      v = 2;
      if (best === 2 && dv !== 2) contention = true;
    }
  }
  return { v: v ?? 3, s: best, contention };
}
