// A small arithmetic evaluator for the formulas printed in handouts ("IR1 = (VCC − VB) / R1",
// "Av(dB) = 20log10(Vo/Vi)", "β = IC / IB"). Only numbers, symbols, + − · / ^, parentheses and a few
// functions; implicit multiplication ("20log10(x)", "2 R1") is accepted. Nothing is ever executed as code.
import { normForValues } from './text';

type Tok = { t: 'num' | 'id' | 'op' | 'lp' | 'rp' | 'comma'; v: string };

const FUN: Record<string, (x: number) => number> = {
  log10: Math.log10,
  log: Math.log10,
  ln: Math.log,
  sqrt: Math.sqrt,
  abs: Math.abs,
  exp: Math.exp,
};

function lex(src: string): Tok[] {
  const s = normForValues(src).replace(/[·×]/g, '*').replace(/[−–]/g, '-');
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const n = /^(\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(s.slice(i));
    if (n) {
      out.push({ t: 'num', v: n[0] });
      i += n[0].length;
      continue;
    }
    const id = /^(?:log10|[A-Za-zβαπ][A-Za-z0-9]*(?:\(dB\))?)/.exec(s.slice(i));
    if (id) {
      out.push({ t: 'id', v: id[0] });
      i += id[0].length;
      continue;
    }
    if ('+-*/^'.includes(c)) out.push({ t: 'op', v: c });
    else if (c === '(') out.push({ t: 'lp', v: c });
    else if (c === ')') out.push({ t: 'rp', v: c });
    else if (c === ',') out.push({ t: 'comma', v: c });
    else throw new Error(`unexpected “${c}”`);
    i++;
  }
  return out;
}

/** symbols a formula uses (for dependency ordering) */
export function symbols(src: string): string[] {
  try {
    return [...new Set(lex(src).filter((t) => t.t === 'id' && !(t.v in FUN)).map((t) => t.v))];
  } catch {
    return [];
  }
}

export function evalFormula(src: string, env: Record<string, number>): number {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const take = () => toks[p++];
  const startsPrimary = (t: Tok | undefined) => !!t && (t.t === 'num' || t.t === 'id' || t.t === 'lp');
  function primary(): number {
    const t = take();
    if (!t) throw new Error('unexpected end');
    if (t.t === 'num') return parseFloat(t.v);
    if (t.t === 'lp') {
      const v = expr();
      if (take()?.t !== 'rp') throw new Error('missing )');
      return v;
    }
    if (t.t === 'op' && t.v === '-') return -factor();
    if (t.t === 'op' && t.v === '+') return factor();
    if (t.t === 'id') {
      if (t.v in FUN && peek()?.t === 'lp') {
        take();
        const v = expr();
        if (take()?.t !== 'rp') throw new Error('missing )');
        return FUN[t.v](v);
      }
      if (!(t.v in env)) throw new Error(`unknown symbol ${t.v}`);
      return env[t.v];
    }
    throw new Error(`unexpected ${t.v}`);
  }
  function factor(): number {
    const b = primary();
    if (peek()?.t === 'op' && peek()!.v === '^') {
      take();
      return Math.pow(b, factor());
    }
    return b;
  }
  function term(): number {
    let v = factor();
    for (;;) {
      const t = peek();
      if (t?.t === 'op' && (t.v === '*' || t.v === '/')) {
        take();
        const r = factor();
        v = t.v === '*' ? v * r : v / r;
      } else if (startsPrimary(t)) v *= factor();
      else return v;
    }
  }
  function expr(): number {
    let v = term();
    for (;;) {
      const t = peek();
      if (t?.t === 'op' && (t.v === '+' || t.v === '-')) {
        take();
        const r = term();
        v = t.v === '+' ? v + r : v - r;
      } else return v;
    }
  }
  const v = expr();
  if (p < toks.length) throw new Error(`unexpected ${toks[p].v}`);
  return v;
}
