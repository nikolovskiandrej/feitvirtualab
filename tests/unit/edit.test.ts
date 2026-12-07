// Schematic editing operations that must or must not change the circuit: rotate and mirror carry the attached
// wires along (same circuit), reverse polarity swaps the terminals under fixed wires (the element is turned round).
import { describe, it, expect } from 'vitest';
import { CircuitDoc, emptyDoc, PartInst, Pt } from '../../src/circuit/doc';
import { defaultParams, getComponent } from '../../src/catalog/components';
import { buildNetlist, pinPositions } from '../../src/circuit/netlist';
import { canReverse, reverseParts, transformParts } from '../../src/ui/schematic/edit';
import { op } from './helpers';

function part(doc: CircuitDoc, type: string, ref: string, x: number, y: number, params: Record<string, string> = {}, rot: 0 | 1 | 2 | 3 = 0): PartInst {
  const p: PartInst = { id: `p_${ref}`, type, ref, x, y, rot, flip: false, params: { ...defaultParams(getComponent(type)), ...params } };
  doc.parts.push(p);
  return p;
}
const pin = (p: PartInst, id: string): Pt => pinPositions(p).find((q) => q.def.id === id)!.at;

/** 5 V source → R1 1 kΩ → D1 (anode at R1, cathode to ground), labels IN and A */
function diodeCircuit(): CircuitDoc {
  const doc = emptyDoc('diode');
  const v = part(doc, 'vdc', 'V1', 0, 0, { V: '5' });
  const r = part(doc, 'resistor', 'R1', 6, -6, { R: '1k' });
  const d = part(doc, 'diode', 'D1', 12, 0, { model: '1N4148' }, 1); // vertical: A (12,−3), K (12,3)
  const g = part(doc, 'ground', 'GND1', 0, 6);
  let k = 0;
  const w = (a: Pt, b: Pt) => doc.wires.push({ id: `w${++k}`, a, b });
  w(pin(v, '+'), { x: 0, y: -6 });
  w({ x: 0, y: -6 }, pin(r, '1'));
  w(pin(r, '2'), { x: 12, y: -6 });
  w({ x: 12, y: -6 }, pin(d, 'A'));
  w(pin(d, 'K'), { x: 12, y: 6 });
  w({ x: 12, y: 6 }, pin(g, 'G'));
  w(pin(v, '-'), pin(g, 'G'));
  doc.labels.push({ id: 'l1', at: pin(r, '2'), name: 'A' });
  return doc;
}

const pinNets = (doc: CircuitDoc, ref: string) => {
  const nl = buildNetlist(doc);
  const p = doc.parts.find((q) => q.ref === ref)!;
  return Object.fromEntries(pinPositions(p).map((q) => [q.def.id, nl.netAt(q.at)]));
};

describe('reverse polarity', () => {
  it('is offered for polarized two-terminal parts only', () => {
    const doc = diodeCircuit();
    const by = (ref: string) => doc.parts.find((p) => p.ref === ref)!;
    expect(canReverse(by('D1'))).toBe(true);
    expect(canReverse(by('V1'))).toBe(true);
    expect(canReverse(by('R1'))).toBe(false); // pins 1/2: turning it round changes nothing
    expect(canReverse(by('GND1'))).toBe(false);
  });

  it('rotate carries the wires along without changing the circuit; mirror never shorts the part', () => {
    const doc = diodeCircuit();
    const before = pinNets(doc, 'D1');
    expect(before).toEqual({ A: 'A', K: '0' });
    const nets = buildNetlist(doc).nets.length;
    // a quarter turn: the wire ends follow the pins (diagonally), every terminal stays on its net
    const turned = transformParts(doc, ['p_D1'], 'rotate');
    expect(turned.wires).not.toEqual(doc.wires);
    expect(pinNets(turned, 'D1')).toEqual(before);
    expect(pinNets(turned, 'R1')).toEqual(pinNets(doc, 'R1'));
    // mirroring a two-terminal part swaps its terminals in place; dragging the wires along would run them over the
    // other terminal and short the diode, so the wires stay and the drawing shows the diode turned round
    const mirrored = transformParts(doc, ['p_D1'], 'flip');
    expect(mirrored.wires).toEqual(doc.wires);
    expect(pinNets(mirrored, 'D1')).toEqual({ A: before.K, K: before.A });
    expect(buildNetlist(mirrored).nets.length).toBe(nets);
  });

  it('reverse swaps the diode terminals under fixed wires', () => {
    const doc = diodeCircuit();
    const before = pinNets(doc, 'D1');
    const reversed = reverseParts(doc, ['p_D1']);
    expect(reversed.wires).toEqual(doc.wires);
    expect(pinNets(reversed, 'D1')).toEqual({ A: before.K, K: before.A });
    expect(reverseParts(doc, ['p_R1'])).toBe(doc); // nothing to reverse
  });

  it('changes the operating point the way the physics says', () => {
    const doc = diodeCircuit();
    const fwd = op(doc);
    // forward: about 0.6–0.75 V across a small-signal silicon diode, (5 − V_D)/1 kΩ through it
    expect(fwd.v('A')).toBeGreaterThan(0.55);
    expect(fwd.v('A')).toBeLessThan(0.8);
    expect(fwd.i('R1', '1')).toBeCloseTo((5 - fwd.v('A')) / 1000, 6);
    const rev = op(reverseParts(doc, ['p_D1']));
    // reverse: only leakage flows, so node A sits at the source voltage
    expect(rev.v('A')).toBeGreaterThan(4.99);
    expect(Math.abs(rev.i('R1', '1'))).toBeLessThan(1e-5);
  });
});
