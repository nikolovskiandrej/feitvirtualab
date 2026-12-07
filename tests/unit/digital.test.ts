// Pure 4-state event-driven digital engine (Logic Design workbench).
import { describe, it, expect } from 'vitest';
import { docFrom, PartSpec } from './helpers';
import { DigitalSim, schematicTruthTable, PS } from '../../src/logic/digisim';
import { parse, truthTable } from '../../src/logic/boolexpr';
import { lchar } from '../../src/logic/values';

const IN = (ref: string, name: string, value: 0 | 1, net: string): PartSpec => ({ type: 'logic.in', ref, params: { name, value: String(value) }, pins: { Y: net } });
const OUT = (ref: string, name: string, net: string): PartSpec => ({ type: 'logic.probe', ref, params: { name }, pins: { A: net } });

describe('Schematic ↔ expression', () => {
  it('gate-level 2:1 multiplexer has the truth table of Y = ¬S·A + S·B', () => {
    const doc = docFrom([
      IN('I1', 'A', 0, 'a'),
      IN('I2', 'B', 0, 'b'),
      IN('I3', 'S', 0, 's'),
      { type: 'gate.not', ref: 'G1', pins: { A: 's', Y: 'sn' } },
      { type: 'gate.and2', ref: 'G2', pins: { A: 'sn', B: 'a', Y: 'p' } },
      { type: 'gate.and2', ref: 'G3', pins: { A: 's', B: 'b', Y: 'q' } },
      { type: 'gate.or2', ref: 'G4', pins: { A: 'p', B: 'q', Y: 'y' } },
      OUT('O1', 'Y', 'y'),
    ]);
    const tt = schematicTruthTable(doc);
    expect(tt.inputs).toEqual(['A', 'B', 'S']);
    const ref = truthTable(parse('¬S·A + S·B'), ['A', 'B', 'S']).out;
    expect(tt.rows.map((r) => r.out[0])).toEqual(ref.map(String));
  });
});

describe('Four-state values and resolution', () => {
  it('an unconnected ideal-gate input is X; a controlling 0 still forces AND low', () => {
    const doc = docFrom([IN('I1', 'A', 1, 'a'), { type: 'gate.and2', ref: 'G1', pins: { A: 'a', Y: 'y' } }, OUT('O1', 'Y', 'y')]);
    const d = new DigitalSim(doc);
    d.runQuiescent();
    expect(lchar(d.probe('Y'))).toBe('X');
    expect(d.chipFlags('p_G1').some((f) => f.startsWith('FLOATING_INPUT'))).toBe(true);
    const doc0 = docFrom([IN('I1', 'A', 0, 'a'), { type: 'gate.and2', ref: 'G1', pins: { A: 'a', Y: 'y' } }, OUT('O1', 'Y', 'y')]);
    const d0 = new DigitalSim(doc0);
    d0.runQuiescent();
    expect(lchar(d0.probe('Y'))).toBe('0');
  });
  it('two drivers in conflict give X and are reported as contention', () => {
    const doc = docFrom([IN('I1', 'A', 0, 'n'), IN('I2', 'B', 1, 'n'), OUT('O1', 'Y', 'n')]);
    const d = new DigitalSim(doc);
    expect(lchar(d.probe('Y'))).toBe('X');
    expect(d.contentionNets()).toContain('n');
  });
  it('open-collector output needs a pull-up; the pull-up (weak) yields to a strong low', () => {
    const mk = (pull: boolean, a: 0 | 1) =>
      docFrom([
        { type: 'rail', ref: 'P1', params: { V: '5', name: 'VCC' }, pins: { V: 'VCC' } },
        IN('I1', 'A', a, 'a'),
        { type: 'gate.ocnot', ref: 'G1', pins: { A: 'a', Y: 'y' } },
        ...(pull ? [{ type: 'resistor', ref: 'RP', params: { R: '4.7k' }, pins: { '1': 'y', '2': 'VCC' } } as PartSpec] : []),
        OUT('O1', 'Y', 'y'),
      ]);
    const run = (pull: boolean, a: 0 | 1) => {
      const d = new DigitalSim(mk(pull, a));
      d.runQuiescent();
      return lchar(d.probe('Y'));
    };
    expect(run(true, 0)).toBe('1');
    expect(run(true, 1)).toBe('0');
    expect(run(false, 0)).toBe('Z');
  });
  it('a floating 74LS input reads HIGH (TTL), a floating 74HC input reads X', () => {
    const mk = (family: string) =>
      docFrom([
        { type: 'rail', ref: 'P1', params: { V: '5', name: 'VCC' }, pins: { V: 'VCC' } },
        { type: 'ic.74LS04', ref: 'U1', params: { family }, pins: { '2': 'y', '7': '0', '14': 'VCC' } },
        OUT('O1', 'Y', 'y'),
      ]);
    const ls = new DigitalSim(mk('LS'));
    ls.runQuiescent();
    expect(lchar(ls.probe('Y'))).toBe('0');
    const hc = new DigitalSim(mk('HC'));
    hc.runQuiescent();
    expect(lchar(hc.probe('Y'))).toBe('X');
    expect(hc.chipFlags('p_U1')).toContain('FLOATING_INPUT:1');
  });
  it('a physical chip without its supply connection is unpowered: outputs Z, NO_POWER flag', () => {
    const doc = docFrom([IN('I1', 'A', 0, 'a'), { type: 'ic.74LS04', ref: 'U1', params: {}, pins: { '1': 'a', '2': 'y', '7': '0' } }, OUT('O1', 'Y', 'y')]);
    const d = new DigitalSim(doc);
    d.runQuiescent();
    expect(lchar(d.probe('Y'))).toBe('Z');
    expect(d.chipFlags('p_U1')).toContain('NO_POWER');
  });
});

describe('Sequential behaviour and timing', () => {
  const dff = (startup: 0 | 2) =>
    new DigitalSim(
      docFrom([
        IN('I1', 'D', 1, 'd'),
        IN('I2', 'S', 1, 'sn'),
        IN('I3', 'R', 1, 'rn'),
        { type: 'logic.clock', ref: 'CK', params: { freq: '1M', duty: '50' }, pins: { Y: 'clk' } },
        { type: 'ff.d', ref: 'F1', pins: { D: 'd', CLK: 'clk', S: 'sn', R: 'rn', Q: 'q', QB: 'qb' } },
        OUT('O1', 'Q', 'q'),
      ]),
      { startup: startup as 0, delay: 'unit' },
    );
  it('with start-up policy X, Q stays unknown until a legitimate clock edge', () => {
    const d = dff(2);
    d.runUntil(400e-9 / PS);
    expect(lchar(d.probe('Q'))).toBe('X');
    d.runUntil(600e-9 / PS); // first rising edge at 500 ns
    expect(lchar(d.probe('Q'))).toBe('1');
  });
  it('with start-up policy 0, Q starts at 0', () => {
    const d = dff(0);
    d.runUntil(400e-9 / PS);
    expect(lchar(d.probe('Q'))).toBe('0');
  });
  it('a ring of three inverters started from X stays X (no invented oscillation)', () => {
    const d = new DigitalSim(
      docFrom([
        { type: 'gate.not', ref: 'G1', pins: { A: 'c', Y: 'a' } },
        { type: 'gate.not', ref: 'G2', pins: { A: 'a', Y: 'b' } },
        { type: 'gate.not', ref: 'G3', pins: { A: 'b', Y: 'c' } },
      ]),
      { delay: 'unit' },
    );
    d.runUntil(50e-9 / PS);
    const tr = d.trace.get(d.netIndex.get('a')!)!;
    expect(tr.every(([, v]) => v === 2 || v === 3)).toBe(true);
  });
  it('a NAND-gated ring oscillator (enable 0 → 1) oscillates with period 2·3·tpd = 6 ns', () => {
    const doc = docFrom([
      IN('I1', 'E', 0, 'en'),
      { type: 'gate.nand2', ref: 'G1', pins: { A: 'en', B: 'c', Y: 'a' } },
      { type: 'gate.not', ref: 'G2', pins: { A: 'a', Y: 'b' } },
      { type: 'gate.not', ref: 'G3', pins: { A: 'b', Y: 'c' } },
    ]);
    const d = new DigitalSim(doc, { delay: 'unit' });
    d.runUntil(10e-9 / PS);
    expect(d.valueChar('a')).toBe('1');
    expect(d.valueChar('c')).toBe('1');
    d.setInput('p_I1', 1);
    d.runUntil(60e-9 / PS);
    const tr = d.trace.get(d.netIndex.get('a')!)!.filter(([t]) => t >= 10e-9 / PS);
    expect(tr.length).toBeGreaterThan(10);
    for (let k = 1; k < tr.length; k++) expect(tr[k][0] - tr[k - 1][0]).toBe(3000); // half period = 3 gate delays
    expect(tr[0][0]).toBe(11000); // first change one gate delay after the enable edge
  });
  it('74LS193 counts clock edges with datasheet-typical delay; stepped clock advances one count', () => {
    const doc = docFrom([
      { type: 'rail', ref: 'P1', params: { V: '5', name: 'VCC' }, pins: { V: 'VCC' } },
      { type: 'logic.clock', ref: 'CK', params: { freq: '1M', duty: '50' }, pins: { Y: 'up' } },
      {
        type: 'ic.74LS193',
        ref: 'U1',
        pins: { '1': '0', '2': 'qb', '3': 'qa', '4': 'VCC', '5': 'up', '6': 'qc', '7': 'qd', '8': '0', '9': '0', '10': '0', '11': 'VCC', '12': 'co', '13': 'bo', '14': '0', '15': '0', '16': 'VCC' },
      },
    ]);
    const d = new DigitalSim(doc);
    const count = () => ['qa', 'qb', 'qc', 'qd'].reduce((acc, n, i) => acc + (d.value(n) === 1 ? 1 << i : 0), 0);
    d.runUntil(5.75e-6 / PS); // edges at 0.5, 1.5, …, 5.5 µs → 6 edges
    expect(count()).toBe(6);
    // QA changes after the rising edge by tpd (> 0)
    const qa = d.trace.get(d.netIndex.get('qa')!)!;
    const firstRise = qa.find(([t, v]) => v === 1 && t > 0)!;
    expect(firstRise[0]).toBeGreaterThan(500e-9 / PS);
    expect(firstRise[0]).toBeLessThan(560e-9 / PS);
    d.stepClock('p_CK', 200e-9 / PS);
    expect(count()).toBe(7);
  });
});
