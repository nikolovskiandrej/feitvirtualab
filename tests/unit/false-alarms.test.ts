// What is right must not be reported as wrong. The check for nodes without a DC path runs before the circuit is
// solved, when every junction and every chip output is still off: it called them all floating, and refused to simulate
// a current source that feeds a diode. The bench called a reader (AI, LED) joined to a source a conflict, and every
// unused chip output a loose lead. Expected voltages are derived by hand from the model equations.
import { describe, expect, it } from 'vitest';
import { docFrom, expectNear, type PartSpec } from './helpers';
import { runAnalysis } from '../../src/sim/run';
import type { OpRes } from '../../src/sim/run';
import { diagnose } from '../../src/diag/diagnose';
import { benchToCircuit, dipHoles, emptyBench } from '../../src/bench/benchdoc';
import { BOARDS } from '../../src/bench/boards';
import { LIBRARY } from '../../src/lessons/library';
import { startWork } from '../../src/lessons/session';
import { applyActions } from '../../src/lessons/actions';
import { requestFor } from '../../src/ui/store';

const solve = (parts: PartSpec[]) => runAnalysis({ reqId: 1, kind: 'op', doc: docFrom(parts) }) as OpRes;
const I1: PartSpec = { type: 'idc', ref: 'I1', params: { I: '1m' }, pins: { to: 'a', from: '0' } };
const R = (ref: string, r: string, a: string, b: string): PartSpec => ({ type: 'resistor', ref, params: { R: r }, pins: { '1': a, '2': b } });

describe('a current source feeding a semiconductor', () => {
  const cases: Array<[string, PartSpec[], [number, number]]> = [
    ['a diode', [I1, { type: 'diode', ref: 'D1', pins: { A: 'a', K: '0' } }], [0.45, 0.75]],
    ['a Zener diode in breakdown', [I1, { type: 'zener', ref: 'D1', params: { model: 'ZENER_3V3' }, pins: { A: '0', K: 'a' } }], [2.9, 3.6]],
    ['an LED with a resistor', [I1, { type: 'led', ref: 'D1', pins: { A: 'a', K: 'b' } }, R('R1', '100', 'b', '0')], [1.5, 2.2]],
    ['a diode-connected transistor', [I1, { type: 'npn', ref: 'Q1', pins: { C: 'a', B: 'a', E: '0' } }], [0.55, 0.75]],
  ];
  for (const [name, parts, [lo, hi]] of cases)
    it(`${name} is simulated and carries the whole 1 mA`, () => {
      const r = solve(parts);
      expect(r.ok, r.error).toBe(true);
      expect(r.issues.map((i) => i.code)).not.toContain('CURRENT_SOURCE_OPEN');
      expect(r.v.a).toBeGreaterThan(lo);
      expect(r.v.a).toBeLessThan(hi);
      const into = Object.entries(r.i).filter(([id]) => id !== 'p_I1' && id !== 'p_R1').map(([, pins]) => Object.values(pins).filter((x) => x > 0).reduce((s, x) => s + x, 0));
      expectNear(Math.max(...into), 1e-3, 1e-8);
      if (r.v.b !== undefined) expectNear(r.v.b, 0.1, 1e-6); // 1 mA · 100 Ω
    });
  it('with one end free it is refused (it was shown as 1 000 000 000 V); one not connected at all stops nothing', () => {
    const rest: PartSpec[] = [{ type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'v', '-': '0' } }, R('R1', '1k', 'v', '0')];
    expect(solve([...rest, { ...I1, pins: { from: '0' } }]).issues.map((i) => i.code)).toContain('CURRENT_SOURCE_OPEN');
    const r = solve([...rest, { ...I1, pins: {} }]);
    expect(r.ok, r.error).toBe(true);
    expectNear(r.v.v, 10, 1e-9);
  });
  it('into a capacitor or an open manual switch it is still refused', () => {
    expect(solve([I1, { type: 'switch', ref: 'S1', params: { closed: false }, pins: { '1': 'a', '2': '0' } }]).issues.map((i) => i.code)).toContain('CURRENT_SOURCE_OPEN');
    expect(solve([I1, { type: 'capacitor', ref: 'C1', params: { C: '1u' }, pins: { '1': 'a', '2': '0' } }]).issues.map((i) => i.code)).toContain('CURRENT_SOURCE_OPEN');
  });
});

describe('nodes without a DC path', () => {
  const floating = (parts: PartSpec[]) => solve(parts).issues.filter((i) => i.code === 'NO_DC_PATH').map((i) => i.net);
  const V: PartSpec = { type: 'vdc', ref: 'V1', params: { V: '5' }, pins: { '+': 'v', '-': '0' } };
  it('a node between two opposed Zener diodes, or at a chip output, is not one', () => {
    expect(floating([V, R('R1', '10k', 'v', 'x'), { type: 'zener', ref: 'D1', pins: { A: 'm', K: 'x' } }, { type: 'zener', ref: 'D2', pins: { A: 'm', K: '0' } }])).toEqual([]);
    expect(floating([V, { type: 'ic.CD4069UB', ref: 'U1', pins: { '14': 'v', '7': '0', '1': '0', '2': 'y', '3': 'y' } }])).toEqual([]);
  });
  it('a node between two capacitors, and the output of a chip that is wired to nothing else, still are', () => {
    expect(floating([V, { type: 'capacitor', ref: 'C1', params: { C: '1u' }, pins: { '1': 'v', '2': 'm' } }, { type: 'capacitor', ref: 'C2', params: { C: '1u' }, pins: { '1': 'm', '2': '0' } }])).toEqual(['m']);
    expect(floating([V, R('R1', '1k', 'v', '0'), { type: 'ic.CD4069UB', ref: 'U1', pins: { '2': 'y' } }, { type: 'capacitor', ref: 'C1', params: { C: '1u' }, pins: { '1': 'y', '2': '0' } }])).toContain('y');
  });
});

describe('board signals and leads', () => {
  const NI = BOARDS['ni-elvis-2plus'];
  const on = () => {
    const b = emptyBench('ni-elvis-2plus');
    b.power.workstation = b.power.board = true;
    return b;
  };
  const wire = (b: ReturnType<typeof on>, ...pairs: Array<[string, string]>) => pairs.forEach(([a, z], k) => b.wires.push({ id: `w${k}`, a, b: z, color: '#000' } as (typeof b.wires)[number]));
  const joined = (b: ReturnType<typeof on>) => benchToCircuit(b).issues.filter((i) => i.code === 'SIGNALS_JOINED').map((i) => i.detail);
  it('a reader on a source is a measurement; two sources together are a conflict', () => {
    const b = on();
    wire(b, ['sig:FGEN:1', 'A:a10'], ['sig:AI0+:1', 'A:b10'], ['sig:LED3:1', 'A:c10'], ['sig:DIO5:1', 'A:d10']);
    expect(joined(b)).toEqual([]);
    b.instruments.dio.dir[5] = 'out'; // now DIO5 drives as well
    expect(joined(b)).toEqual(['DIO5 + FGEN']);
    const c = on();
    wire(c, ['sig:FGEN:1', 'A:a10'], ['sig:+5V:1', 'A:b10'], ['sig:AI0+:1', 'A:c10']);
    expect(joined(c)).toEqual(['+5V + FGEN']);
  });
  it('an unused chip output is not a loose lead; an unused input and a resistor’s end are', () => {
    const b = on();
    b.parts.push({ id: 'u1', type: 'ic.CD4069UB', ref: 'U1', params: {}, pins: dipHoles(NI, 'A:e10', 14)! });
    b.parts.push({ id: 'r1', type: 'resistor', ref: 'R1', params: { R: '220' }, pins: { '1': 'A:a30', '2': 'A:a34' } });
    const conv = benchToCircuit(b);
    const lone = diagnose({ doc: conv.doc, result: null, bench: { doc: b, conv } }).filter((x) => x.code === 'LEAD_ALONE').map((x) => `${x.pins[0].part}.${x.pins[0].pin}`);
    expect(lone).toEqual(expect.arrayContaining(['r1.1', 'r1.2', 'u1.1', 'u1.7', 'u1.14']));
    for (const out of ['2', '4', '6', '8', '10', '12']) expect(lone).not.toContain(`u1.${out}`);
  });
});

describe('every built-in lab, solved as demonstrated', () => {
  for (const ex of LIBRARY)
    it(`${ex.id}: the diagnosis finds no error and no warning`, () => {
      let cur = { work: startWork(ex), st: { roles: {}, answers: {} } } as ReturnType<typeof applyActions>;
      for (const s of ex.steps) cur = applyActions(cur.work, cur.st, s.demo ?? []);
      const p = { doc: cur.work.doc, bench: cur.work.bench } as Parameters<typeof requestFor>[0];
      const q = requestFor(p, p.bench ? 'board' : '2d');
      const result = runAnalysis({ ...q, reqId: 1 } as Parameters<typeof runAnalysis>[0]);
      expect(result.ok, result.error).toBe(true);
      const conv = p.bench ? benchToCircuit(p.bench) : null;
      const f = diagnose(conv ? { doc: conv.doc, result, bench: { doc: p.bench!, conv } } : { doc: p.doc, result });
      expect(f.filter((x) => x.severity === 'error' || x.severity === 'warning').map((x) => `${x.code}: ${x.what.en}`)).toEqual([]);
    }, 60_000);
});
