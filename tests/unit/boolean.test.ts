// §14.2 Boolean equivalence: De Morgan transformations and Karnaugh minimisation with don't-cares,
// checked on all defined input rows. Expected minimal forms are textbook results (cited inline).
import { describe, it, expect } from 'vitest';
import {
  parse,
  truthTable,
  equivalent,
  minimize,
  pushNegations,
  toNandOnly,
  toNorOnly,
  bubblePush,
  toText,
  minterms,
  kmapLayout,
  implicantRects,
  isValidGroup,
  variables,
  gateCount,
  RewriteStep,
} from '../../src/logic/boolexpr';

describe('Parsing and truth tables', () => {
  it('accepts the usual notations with correct precedence', () => {
    const forms = ["A·B + ¬C", 'A*B + !C', 'AB + C\'', 'A AND B OR NOT C', '(A&B)|~C', 'A∧B ∨ ¬C'];
    const ref = parse(forms[0]);
    for (const f of forms) expect(equivalent(parse(f), ref).equal, f).toBe(true);
    // AND binds tighter than XOR which binds tighter than OR
    expect(equivalent(parse('A + B ⊕ C·D'), parse('A + (B ⊕ (C·D))')).equal).toBe(true);
  });
  it('MSB-first row order', () => {
    const t = truthTable(parse('A·¬B'));
    expect(t.vars).toEqual(['A', 'B']);
    expect(t.out).toEqual([0, 0, 1, 0]); // rows AB = 00, 01, 10, 11
  });
  it('rejects malformed input with a position', () => {
    expect(() => parse('A + ')).toThrow();
    expect(() => parse('(A + B')).toThrow();
    expect(() => parse('A # B')).toThrow();
    expect(variables(parse('BAND'))).toEqual(['A', 'B', 'D', 'N']);
  });
});

describe('De Morgan and push the bubble', () => {
  const cases = ['¬(A·B)', '¬(A + B)', '¬(A·B + C)', '¬(¬A + B·¬C)', 'A ↑ B', 'A ↓ B', '¬((A ⊕ B)·C)'];
  it('negation normal form is equivalent on all rows and records the identities used', () => {
    for (const c of cases) {
      const e = parse(c);
      const steps: RewriteStep[] = [];
      const nnf = pushNegations(e, steps);
      expect(equivalent(e, nnf).equal, c).toBe(true);
    }
    const steps: RewriteStep[] = [];
    expect(toText(pushNegations(parse('¬(A·B)'), steps))).toBe('¬A + ¬B');
    expect(steps[0].rule.en).toContain('De Morgan');
  });
  it('NAND-only and NOR-only implementations preserve the function', () => {
    for (const c of ['A·B + C', 'A ⊕ B', '¬(A + B·C)', 'A·¬B + ¬A·B', 'A ⊙ B', '(A + B)·(C + D)']) {
      const e = parse(c);
      const nand = toNandOnly(e);
      const nor = toNorOnly(e);
      expect(equivalent(e, nand).equal, `NAND ${c}`).toBe(true);
      expect(equivalent(e, nor).equal, `NOR ${c}`).toBe(true);
      expect(Object.keys(gateCount(nand))).toEqual(['nand']);
      expect(Object.keys(gateCount(nor))).toEqual(['nor']);
    }
  });
  it('bubble pushing swaps gate symbols without inverting the function', () => {
    for (const c of ['A ↑ B', 'A ↓ B', 'A·B', 'A + B', '¬(A·B)', '¬(A + B)']) {
      const e = parse(c);
      const r = bubblePush(e)!;
      expect(r, c).not.toBeNull();
      expect(equivalent(e, r.after).equal, c).toBe(true);
    }
  });
});

describe('Quine–McCluskey / Karnaugh minimisation', () => {
  it('textbook example with don’t-cares: F(w,x,y,z) = Σm(1,3,7,11,15) + d(0,2,5) → yz + w′x′ (Mano, Digital Design)', () => {
    const r = minimize(['w', 'x', 'y', 'z'], [1, 3, 7, 11, 15], [0, 2, 5]);
    expect(r.solutions[0].length).toBe(2);
    expect(r.text.replace(/\s/g, '')).toBe('¬w·¬x+y·z');
    // verified on all care rows
    const f = parse('w′x′ + yz'.replace(/′/g, "'"));
    const ones = minterms(f, ['w', 'x', 'y', 'z']);
    for (const m of [1, 3, 7, 11, 15]) expect(ones).toContain(m);
    for (const m of [4, 6, 8, 9, 10, 12, 13, 14]) expect(ones).not.toContain(m);
    expect(equivalent(r.expr, f, [0, 2, 5]).equal).toBe(true);
  });
  it('corner wrap-around: Σm(0,2,8,10) → ¬B·¬D', () => {
    const r = minimize(['A', 'B', 'C', 'D'], [0, 2, 8, 10]);
    expect(r.text).toBe('¬B·¬D');
    const L = kmapLayout(['A', 'B', 'C', 'D']);
    expect(implicantRects(r.solutions[0][0], L).length).toBe(4); // four corner pieces
  });
  it('cyclic function has two equally minimal covers (alternative groupings)', () => {
    // f(A,B,C) = Σm(0,1,2,5,6,7): A′B′ + BC′ + AC  or  A′C′ + B′C + AB
    const r = minimize(['A', 'B', 'C'], [0, 1, 2, 5, 6, 7]);
    expect(r.essential.length).toBe(0);
    expect(r.solutions.length).toBe(2);
    for (const s of r.solutions) expect(s.length).toBe(3);
    for (const s of r.solutions) {
      const e = { k: 'or' as const, xs: s.map((imp) => parse(imp.covers.length ? toText(minimize(['A', 'B', 'C'], imp.covers).expr) : '0')) };
      expect(minterms(e, ['A', 'B', 'C'])).toEqual([0, 1, 2, 5, 6, 7]);
    }
  });
  it('POS form via the zeros: Σm(0,1,2,5,6,7) has the same function', () => {
    const r = minimize(['A', 'B', 'C'], [0, 1, 2, 5, 6, 7], [], 'pos');
    expect(minterms(r.expr, ['A', 'B', 'C'])).toEqual([0, 1, 2, 5, 6, 7]);
  });
  it('exhaustive check: every 3-variable function minimises to an equivalent expression', () => {
    for (let f = 0; f < 256; f++) {
      const ones = [...Array(8).keys()].filter((m) => (f >> m) & 1);
      const r = minimize(['A', 'B', 'C'], ones);
      expect(minterms(r.expr, ['A', 'B', 'C'])).toEqual(ones);
      const p = minimize(['A', 'B', 'C'], ones, [], 'pos');
      expect(minterms(p.expr, ['A', 'B', 'C'])).toEqual(ones);
    }
  });
  it('K-map layout is Gray coded and group validity respects wrap-around', () => {
    const L = kmapLayout(['A', 'B', 'C', 'D']);
    expect(L.colCodes).toEqual([0, 1, 3, 2]);
    expect(L.cell(0, 3)).toBe(2);
    expect(L.cell(3, 0)).toBe(8);
    expect(isValidGroup([0, 2, 8, 10], 4)).toBe(true);
    expect(isValidGroup([0, 1, 2], 4)).toBe(false);
    expect(isValidGroup([0, 3], 4)).toBe(false);
    expect(isValidGroup([1, 3, 5, 7], 4)).toBe(true);
  });
});
