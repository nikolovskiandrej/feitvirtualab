import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { FORMULAS, FORMULA_BY_ID } from '../../src/learn/formulas';
import { LIBRARY } from '../../src/lessons/library';

describe('formula cards', () => {
  it('every formula referenced by a lesson step exists', () => {
    const missing: string[] = [];
    for (const ex of LIBRARY) for (const s of ex.steps) if (s.formula && !FORMULA_BY_ID[s.formula]) missing.push(`${ex.id}/${s.id}: ${s.formula}`);
    expect(missing).toEqual([]);
  });
  it('ids are unique and every KaTeX line renders', () => {
    expect(new Set(FORMULAS.map((f) => f.id)).size).toBe(FORMULAS.length);
    for (const f of FORMULAS)
      for (const t of f.tex) {
        const html = katex.renderToString(t, { throwOnError: true, displayMode: true, strict: 'ignore' });
        expect(html, `${f.id}: ${t}`).toContain('katex');
      }
  });
});
