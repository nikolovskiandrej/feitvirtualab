// §14.2 reference suite — DC fixtures. Expected values are derived by hand (shown in comments),
// never by re-running the engine.
import { describe, it, expect } from 'vitest';
import { op, docFrom, build, errorsOf, expectNear } from './helpers';
import { parseEng } from '../../src/core/units';

const R = (ref: string, val: string, a: string, b: string) => ({ type: 'resistor', ref, params: { R: val }, pins: { '1': a, '2': b } });
const V = (ref: string, val: number | string, p: string, m: string) => ({ type: 'vdc', ref, params: { V: String(val) }, pins: { '+': p, '-': m } });

describe('DC voltage divider', () => {
  it('10 V across two equal resistors gives 5 V at the midpoint', () => {
    // Vmid = 10·R2/(R1+R2) = 5 V
    const s = op([V('V1', 10, 'in', '0'), R('R1', '1k', 'in', 'mid'), R('R2', '1k', 'mid', '0')]);
    expectNear(s.v('mid'), 5, 1e-9);
    // current 10 V / 2 kΩ = 5 mA flows into R1 at pin 1 and out of the source's + terminal
    expectNear(s.i('R1', '1'), 5e-3, 1e-12);
    expectNear(s.i('V1', '+'), -5e-3, 1e-12);
  });
  it('an equal resistor across the lower one gives 10/3 V', () => {
    // Vmid = 10·(R‖R)/(R + R‖R) = 10·0.5/1.5 = 10/3 V
    const s = op([V('V1', 10, 'in', '0'), R('R1', '1k', 'in', 'mid'), R('R2', '1k', 'mid', '0'), R('R3', '1k', 'mid', '0')]);
    expectNear(s.v('mid'), 10 / 3, 1e-9);
  });
});

describe('Parallel current division', () => {
  it('3 mA into 1 kΩ ‖ 2 kΩ splits 2 mA / 1 mA', () => {
    // V = 3 mA·(1k‖2k) = 3 mA·666.67 Ω = 2 V; I1 = 2 mA, I2 = 1 mA
    const s = op([
      { type: 'idc', ref: 'I1', params: { I: '3m' }, pins: { to: 'a', from: '0' } },
      R('R1', '1k', 'a', '0'),
      R('R2', '2k', 'a', '0'),
    ]);
    expectNear(s.v('a'), 2, 1e-9);
    expectNear(s.i('R1', '1'), 2e-3, 1e-12);
    expectNear(s.i('R2', '1'), 1e-3, 1e-12);
    // source: current leaves the "to" terminal → current INTO the device at "to" is −3 mA
    expectNear(s.i('I1', 'to'), -3e-3, 1e-12);
    expectNear(s.i('I1', 'from'), 3e-3, 1e-12);
  });
});

describe('KCL and KVL', () => {
  // V1 = 12 V at a, R1 = 2k a–b, R2 = 4k b–0, R3 = 4k b–c, V2 = 6 V at c.
  // Node b: (12−Vb)/2k = Vb/4k + (Vb−6)/4k → 4Vb = 30 → Vb = 7.5 V.
  const specs = [V('V1', 12, 'a', '0'), R('R1', '2k', 'a', 'b'), R('R2', '4k', 'b', '0'), R('R3', '4k', 'b', 'c'), V('V2', 6, 'c', '0')];
  it('node voltage and branch currents match the hand solution', () => {
    const s = op(specs);
    expectNear(s.v('b'), 7.5, 1e-9);
    expectNear(s.i('R1', '1'), 2.25e-3, 1e-12);
    expectNear(s.i('R2', '1'), 1.875e-3, 1e-12);
    expectNear(s.i('R3', '1'), 0.375e-3, 1e-12);
    // V2 absorbs 0.375 mA at its + terminal (being charged); V1 delivers 2.25 mA
    expectNear(s.i('V2', '+'), 0.375e-3, 1e-12);
    expectNear(s.i('V1', '+'), -2.25e-3, 1e-12);
  });
  it('KCL residual at every net is ~0 and KVL around a loop is ~0', () => {
    const s = op(specs);
    for (const net of s.b.netlist.nets) {
      let sum = 0;
      for (const p of net.pins) sum += s.i(p.ref, p.pinId);
      expect(Math.abs(sum)).toBeLessThan(1e-12);
    }
    const kvl = -12 + (s.v('a') - s.v('b')) + (s.v('b') - s.v('0'));
    expect(Math.abs(kvl)).toBeLessThan(1e-9);
  });
  it('power balance: delivered = absorbed', () => {
    const s = op(specs);
    let total = 0;
    for (const part of s.b.doc.parts) {
      const pn = s.b.netlist.pinNet[part.id];
      for (const [pin, net] of Object.entries(pn)) total += s.v(net) * s.i(part.ref, pin);
    }
    expect(Math.abs(total)).toBeLessThan(1e-12);
  });
});

describe('Dependent sources (hand-derived operating points)', () => {
  it('VCVS gain 10 with reversed control polarity', () => {
    // Vout = 10·(Vc+ − Vc−) = 10·1 V
    const mk = (cp: string, cm: string) =>
      op([
        V('V1', 1, 'in', '0'),
        { type: 'vcvs', ref: 'E1', params: { gain: '10' }, pins: { '+': 'out', '-': '0', 'c+': cp, 'c-': cm } },
        R('RL', '1k', 'out', '0'),
      ]);
    expectNear(mk('in', '0').v('out'), 10, 1e-9);
    expectNear(mk('0', 'in').v('out'), -10, 1e-9);
  });
  it('VCCS 1 mS into 1 kΩ', () => {
    // I = 1 mS · 1 V = 1 mA leaves "to" into RL → Vout = +1 V
    const s = op([
      V('V1', 1, 'in', '0'),
      { type: 'vccs', ref: 'G1', params: { gm: '1m' }, pins: { to: 'out', from: '0', 'c+': 'in', 'c-': '0' } },
      R('RL', '1k', 'out', '0'),
    ]);
    expectNear(s.v('out'), 1, 1e-9);
  });
  it('CCCS β=100 and CCVS r=1 kΩ sense the same 1 mA', () => {
    // i_s = 1 V / 1 kΩ = 1 mA through the sense port s+→s−
    const f = op([
      V('V1', 1, 'a', '0'),
      R('R1', '1k', 'a', 's'),
      { type: 'cccs', ref: 'F1', params: { beta: '100' }, pins: { to: 'out', from: '0', 's+': 's', 's-': '0' } },
      R('RL', '100', 'out', '0'),
    ]);
    expectNear(f.v('out'), 10, 1e-9); // 100 mA · 100 Ω
    const h = op([
      V('V1', 1, 'a', '0'),
      R('R1', '1k', 'a', 's'),
      { type: 'ccvs', ref: 'H1', params: { r: '1k' }, pins: { '+': 'out', '-': '0', 's+': 's', 's-': '0' } },
      R('RL', '1k', 'out', '0'),
    ]);
    expectNear(h.v('out'), 1, 1e-9);
  });
});

describe('Open, short and invalid inputs', () => {
  it('parses engineering notation and rejects garbage', () => {
    expect(parseEng('4k7').value).toBeCloseTo(4700, 9);
    expect(parseEng('1meg').value).toBeCloseTo(1e6, 6);
    expect(parseEng('10u').value).toBeCloseTo(1e-5, 15);
    expect(parseEng('2.2nF', 'F').value).toBeCloseTo(2.2e-9, 18);
    expect(parseEng('1m').value).toBeCloseTo(1e-3, 15);
    expect(parseEng('abc').ok).toBe(false);
    expect(parseEng('').ok).toBe(false);
    expect(parseEng('5 V', 'A').ok).toBe(false);
  });
  it('invalid and zero resistance are distinct build errors', () => {
    expect(errorsOf(build(docFrom([V('V1', 5, 'a', '0'), R('R1', 'abc', 'a', '0')])))).toContain('PARAM_INVALID');
    expect(errorsOf(build(docFrom([V('V1', 5, 'a', '0'), R('R1', '0', 'a', '0')])))).toContain('PARAM_RANGE');
  });
  it('open path: an unconnected resistor end is reported and carries no current', () => {
    const s = op([V('V1', 5, 'a', '0'), R('R1', '1k', 'a', 'b'), { type: 'resistor', ref: 'R2', params: { R: '1k' }, pins: { '1': 'b' } }]);
    expect(s.b.issues.some((i) => i.code === 'PIN_UNCONNECTED')).toBe(true);
    expectNear(s.i('R1', '1'), 0, 1e-12);
    expectNear(s.v('b'), 5, 1e-6);
  });
  it('parallel voltage sources, ammeter across a source and conflicting rails are errors', () => {
    expect(errorsOf(build(docFrom([V('V1', 5, 'a', '0'), V('V2', 3, 'a', '0'), R('R1', '1k', 'a', '0')])))).toContain('VSOURCE_LOOP');
    expect(
      errorsOf(build(docFrom([V('V1', 5, 'a', '0'), { type: 'meter.a', ref: 'A1', params: { rsh: '0' }, pins: { '+': 'a', '-': '0' } }]))),
    ).toContain('AMMETER_ACROSS_SOURCE');
    expect(
      errorsOf(
        build(
          docFrom([
            { type: 'rail', ref: 'P1', params: { V: '5', name: 'VCC' }, pins: { V: 'x' } },
            { type: 'rail', ref: 'P2', params: { V: '3.3', name: 'VCC' }, pins: { V: 'y' } },
            R('R1', '1k', 'VCC', '0'),
          ]),
        ),
      ),
    ).toContain('RAIL_CONFLICT');
  });
  it('a shorted source is an error; a missing reference is an error', () => {
    expect(errorsOf(build(docFrom([V('V1', 5, 'a', 'a'), R('R1', '1k', 'a', '0')])))).toContain('SOURCE_SHORTED');
    expect(errorsOf(build(docFrom([V('V1', 5, 'a', 'b'), R('R1', '1k', 'a', 'b')])))).toContain('NO_GROUND');
  });
  it('a current source into an open node is an error; a series-capacitor node is a warning', () => {
    const b1 = build(
      docFrom([
        { type: 'idc', ref: 'I1', params: { I: '1m' }, pins: { to: 'a', from: '0' } },
        { type: 'capacitor', ref: 'C1', params: { C: '1u' }, pins: { '1': 'a', '2': '0' } },
      ]),
    );
    expect(errorsOf(b1)).toContain('CURRENT_SOURCE_OPEN');
    const b2 = build(
      docFrom([
        V('V1', 5, 'a', '0'),
        { type: 'capacitor', ref: 'C1', params: { C: '1u' }, pins: { '1': 'a', '2': 'm' } },
        { type: 'capacitor', ref: 'C2', params: { C: '1u' }, pins: { '1': 'm', '2': '0' } },
      ]),
    );
    expect(errorsOf(b2)).toEqual([]);
    expect(b2.issues.some((i) => i.code === 'NO_DC_PATH' && i.net === 'm')).toBe(true);
  });
  it('extreme but valid values solve', () => {
    const s = op([V('V1', 1, 'a', '0'), R('R1', '1T', 'a', 'b'), R('R2', '1m', 'b', '0')]);
    expectNear(s.v('b'), 1e-15, 1e-18);
    const s2 = op([V('V1', 1000, 'a', '0'), R('R1', '1', 'a', 'b'), R('R2', '1G', 'b', '0')]);
    expectNear(s2.v('b'), 1000, 1e-5);
  });
});
