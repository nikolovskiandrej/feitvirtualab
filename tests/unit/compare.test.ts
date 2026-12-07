// Guide alternatives (§14.2): electrically equivalent wiring is accepted; missing and extra connections are
// reported with the pins involved.
import { describe, it, expect } from 'vitest';
import { docFrom } from './helpers';
import { compareCircuits, sideFromDoc, Side } from '../../src/circuit/compare';
import { benchToCircuit, dipHoles, emptyBench } from '../../src/bench/benchdoc';
import { BOARDS } from '../../src/bench/boards';

const divider = (flipR2 = false, short = false) =>
  sideFromDoc(
    docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'top', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'top', '2': 'mid' } },
      { type: 'resistor', ref: 'R2', params: { R: '1k' }, pins: flipR2 ? { '2': 'mid', '1': short ? 'top' : '0' } : { '1': 'mid', '2': short ? 'top' : '0' } },
    ]),
  );

describe('compareCircuits', () => {
  it('accepts a reversed resistor and different net names', () => {
    const r = compareCircuits(divider(), divider(true));
    expect(r.equivalent).toBe(true);
    expect(r.cost).toBe(0);
  });
  it('reports a short (two target nodes merged) with the pins', () => {
    const r = compareCircuits(divider(), divider(false, true));
    expect(r.equivalent).toBe(false);
    expect(r.merged.length).toBeGreaterThan(0);
  });
  it('NAND lab: any gate of the 74LS00 with inputs in either order is accepted; a missing GND is reported', () => {
    const NI = BOARDS['ni-elvis-2plus'];
    const target: Side = sideFromDoc(
      docFrom([
        { type: 'rail', ref: 'P1', params: { V: '5', name: '+5V' }, pins: { V: '+5V' } },
        { type: 'ic.74LS00', ref: 'U1', pins: { '1': 'A', '2': 'B', '3': 'Y', '7': '0', '14': '+5V' } },
        { type: 'resistor', ref: 'R1', params: { R: '220' }, pins: { '1': 'Y', '2': 'k' } },
        { type: 'led', ref: 'D1', pins: { A: 'k', K: '0' } },
        { type: 'logic.in', ref: 'IA', params: { name: 'A' }, pins: { Y: 'A' } },
        { type: 'logic.in', ref: 'IB', params: { name: 'B' }, pins: { Y: 'B' } },
      ]),
    );
    const mk = (withGnd: boolean) => {
      const b = emptyBench('ni-elvis-2plus');
      b.parts.push({ id: 'u1', type: 'ic.74LS00', ref: 'U7', params: {}, pins: dipHoles(NI, 'A:e10', 14)! });
      // gate 3: pins 9, 10 inputs, 8 output (rows 15, 14 right side; 16 right side)
      b.parts.push({ id: 'r', type: 'resistor', ref: 'R9', params: { R: '220' }, pins: { '2': 'A:j16', '1': 'A:j20' } });
      b.parts.push({ id: 'd', type: 'led', ref: 'D4', params: {}, pins: { A: 'A:i20', K: 'A:i22' } });
      b.parts.push({ id: 'ia', type: 'logic.in', ref: 'S1', params: {}, pins: { Y: 'A:j15' } });
      b.parts.push({ id: 'ib', type: 'logic.in', ref: 'S2', params: {}, pins: { Y: 'A:j14' } });
      b.wires.push({ id: 'w1', a: 'sig:+5V:1', b: 'A:j10', color: 'red' });
      b.wires.push({ id: 'w3', a: 'A:j22', b: 'sig:GROUND:1', color: 'black' });
      if (withGnd) b.wires.push({ id: 'w2', a: 'sig:GROUND:2', b: 'A:a16', color: 'black' });
      const c = benchToCircuit(b);
      return { parts: b.parts.map((p) => ({ id: p.id, type: p.type, ref: p.ref, params: p.params })), pinNet: c.partPins } as Side;
    };
    const ok = compareCircuits(target, mk(true), { netAlias: { '+5V': '+5V' }, ignoreTypes: (t) => t === 'rail' });
    expect(ok.equivalent).toBe(true);
    const bad = compareCircuits(target, mk(false), { netAlias: { '+5V': '+5V' }, ignoreTypes: (t) => t === 'rail' });
    expect(bad.equivalent).toBe(false);
    // ground node of the target is split: the chip's pin 7 is not on ground
    const g = bad.missing.find((m) => m.targetNet === '0')!;
    expect(g.groups.flat().some((p) => p.pin === 'gnd')).toBe(true);
  });
});
