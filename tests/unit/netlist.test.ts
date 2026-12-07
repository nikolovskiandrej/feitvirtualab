// §14.2 — node/wire invariance and connectivity rules of the schematic netlister.
import { describe, it, expect } from 'vitest';
import { CircuitDoc, emptyDoc, PartInst, Pt } from '../../src/circuit/doc';
import { defaultParams, getComponent } from '../../src/catalog/components';
import { buildNetlist, pinPositions } from '../../src/circuit/netlist';
import { op } from './helpers';

function part(doc: CircuitDoc, type: string, ref: string, x: number, y: number, params: Record<string, string> = {}, rot: 0 | 1 | 2 | 3 = 0): PartInst {
  const p: PartInst = { id: `p_${ref}`, type, ref, x, y, rot, flip: false, params: { ...defaultParams(getComponent(type)), ...params } };
  doc.parts.push(p);
  return p;
}
const pin = (p: PartInst, id: string): Pt => pinPositions(p).find((q) => q.def.id === id)!.at;
let wid = 0;
const wire = (doc: CircuitDoc, a: Pt, b: Pt) => doc.wires.push({ id: `w${++wid}`, a, b });

/** 10 V source, R1 from top to mid, R2 from mid to ground, drawn with explicit wires */
function divider(route: 'short' | 'detour' | 'labels'): CircuitDoc {
  const doc = emptyDoc('divider');
  const v = part(doc, 'vdc', 'V1', 0, 0, { V: '10' }); // pins + (0,−3), − (0,3)
  const r1 = part(doc, 'resistor', 'R1', 10, -10, { R: '1k' }, 1); // vertical: pins (10,−13) (10,−7)
  const r2 = part(doc, 'resistor', 'R2', 10, 10, { R: '1k' }, 1); // pins (10,7) (10,13)
  const g = part(doc, 'ground', 'GND1', 0, 20);
  const vp = pin(v, '+');
  const vm = pin(v, '-');
  const r1a = pin(r1, '1');
  const r1b = pin(r1, '2');
  const r2a = pin(r2, '1');
  const r2b = pin(r2, '2');
  if (route === 'labels') {
    doc.labels.push({ id: 'l1', at: vp, name: 'TOP' }, { id: 'l2', at: r1a, name: 'TOP' }, { id: 'l3', at: r1b, name: 'MID' }, { id: 'l4', at: r2a, name: 'MID' });
    doc.labels.push({ id: 'l5', at: vm, name: 'GND' }, { id: 'l6', at: r2b, name: 'GND' });
    return doc;
  }
  // + to R1 top
  if (route === 'short') {
    wire(doc, vp, { x: vp.x, y: r1a.y });
    wire(doc, { x: vp.x, y: r1a.y }, r1a);
  } else {
    wire(doc, vp, { x: -5, y: vp.y });
    wire(doc, { x: -5, y: vp.y }, { x: -5, y: -20 });
    wire(doc, { x: -5, y: -20 }, { x: 10, y: -20 });
    wire(doc, { x: 10, y: -20 }, r1a);
  }
  wire(doc, r1b, r2a); // mid
  wire(doc, vm, pin(g, 'G'));
  wire(doc, r2b, { x: 0, y: r2b.y }); // T onto the ground wire interior
  return doc;
}

describe('Node and wire invariance', () => {
  it('different wire routes and labels give identical results', () => {
    const vals = (['short', 'detour', 'labels'] as const).map((r) => {
      const s = op(divider(r));
      const mid = s.b.netlist.pinNet['p_R1']['2'];
      return s.v(mid);
    });
    for (const v of vals) expect(v).toBeCloseTo(5, 9);
  });
  it('a wire end on another wire’s interior is a T-junction (connected, dot drawn)', () => {
    const doc = divider('short');
    const nl = buildNetlist(doc);
    expect(nl.pinNet['p_R2']['2']).toBe('0');
    expect(nl.junctionDots.some((p) => p.x === 0 && p.y === 13)).toBe(true);
  });
  it('wires that merely cross are not connected; a junction at the crossing connects them', () => {
    const doc = emptyDoc('cross');
    const v1 = part(doc, 'vdc', 'V1', 0, 0, { V: '5' });
    const v2 = part(doc, 'vdc', 'V2', 40, 30, { V: '2' }); // + (40,27), − (40,33)
    const ra = part(doc, 'resistor', 'RA', 20, -20, { R: '1k' }); // (17,−20) (23,−20)
    const rb = part(doc, 'resistor', 'RB', -20, -8, { R: '1k' }); // (−23,−8) (−17,−8)
    doc.labels.push({ id: 'g1', at: pin(v1, '-'), name: 'GND' }, { id: 'g2', at: pin(v2, '-'), name: 'GND' });
    doc.labels.push({ id: 'g3', at: pin(rb, '1'), name: 'GND' }, { id: 'g4', at: pin(ra, '2'), name: 'GND' });
    // V1+ → RA: horizontal y = −3 from x = 0 to 30, then up and left to RA pin 1
    const a = pin(v1, '+'); // (0,−3)
    wire(doc, a, { x: 30, y: a.y });
    wire(doc, { x: 30, y: a.y }, { x: 30, y: -10 });
    wire(doc, { x: 30, y: -10 }, { x: 17, y: -10 });
    wire(doc, { x: 17, y: -10 }, pin(ra, '1'));
    // V2+ → RB: vertical x = 10 from y = 27 up to y = −8 crosses the y = −3 wire at (10, −3)
    const b = pin(v2, '+');
    wire(doc, b, { x: 10, y: 27 });
    wire(doc, { x: 10, y: 27 }, { x: 10, y: -8 });
    wire(doc, { x: 10, y: -8 }, pin(rb, '2'));
    const s = op(doc);
    expect(s.b.issues.some((i) => i.code === 'WIRE_CROSSING')).toBe(true);
    expect(s.v(s.b.netlist.pinNet['p_RA']['1'])).toBeCloseTo(5, 9);
    expect(s.v(s.b.netlist.pinNet['p_RB']['2'])).toBeCloseTo(2, 9);
    // add a junction dot: the two sources are now in parallel → a source loop (error)
    doc.junctions.push({ id: 'j1', at: { x: 10, y: -3 } });
    const nl = buildNetlist(doc);
    expect(nl.pinNet['p_RA']['1']).toBe(nl.pinNet['p_RB']['2']);
    expect(() => op(doc)).toThrow(/VSOURCE_LOOP/);
  });
  it('dangling wire ends and unattached labels are reported', () => {
    const doc = divider('short');
    wire(doc, { x: 50, y: 50 }, { x: 60, y: 50 });
    doc.labels.push({ id: 'lx', at: { x: 99, y: 99 }, name: 'NOWHERE' });
    const nl = buildNetlist(doc);
    expect(nl.issues.filter((i) => i.code === 'WIRE_DANGLING').length).toBe(2);
    expect(nl.issues.some((i) => i.code === 'LABEL_UNATTACHED')).toBe(true);
  });
  it('rotation and flip map pins consistently', () => {
    const doc = emptyDoc('rot');
    for (const rot of [0, 1, 2, 3] as const) {
      const p = part(doc, 'resistor', `R${rot}`, 0, 0, {}, rot);
      const a = pin(p, '1');
      const b = pin(p, '2');
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(6, 9);
    }
    const p = part(doc, 'resistor', 'RF', 0, 0);
    p.flip = true;
    expect(pin(p, '1')).toEqual({ x: 3, y: 0 });
  });
  it('isolated ground domains get their own reference name', () => {
    const doc = emptyDoc('dom');
    const g = part(doc, 'ground', 'G1', 0, 0, { domain: 'SEC' });
    const r = part(doc, 'resistor', 'R1', 10, 0);
    doc.labels.push({ id: 'a', at: pin(g, 'G'), name: 'X' }, { id: 'b', at: pin(r, '1'), name: 'X' });
    const nl = buildNetlist(doc);
    expect(nl.pinNet['p_R1']['1']).toBe('GND_SEC');
  });
});
