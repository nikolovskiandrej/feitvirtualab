// The phasor drawing agrees with the phasors it draws: angle and sign (screen y = −Im), quadrants, wrapping,
// peak/RMS scaling (angles unchanged), separate V and I scales, reversed probe polarity, zero vectors, labels.
import { describe, expect, it } from 'vitest';
import { cdeg, csub, labelText, layoutPhasors, niceCeil, overlaps, PhLayout, PhQuantity, textBox } from '../../src/ui/phasorGeom';
import { phasor } from './helpers';
import { cabs, cdiv } from '../../src/core/complex';

const V = (key: string, re: number, im: number): PhQuantity => ({ key, kind: 'V', label: key, z: { re, im } });
const I = (key: string, re: number, im: number): PhQuantity => ({ key, kind: 'I', label: key, z: { re, im } });
const angleOf = (x: number, y: number) => (Math.atan2(-y, x) * 180) / Math.PI;

describe('phasor diagram geometry', () => {
  it('wraps angles to (−180°, 180°] and reports −0 as 0', () => {
    expect(cdeg({ re: -1, im: 0 })).toBe(180);
    expect(cdeg({ re: -1, im: -0 })).toBe(180);
    expect(cdeg({ re: 1, im: -0 })).toBe(0);
    expect(cdeg({ re: 0, im: -1 })).toBe(-90);
    expect(cdeg({ re: -1, im: -1e-12 })).toBeCloseTo(-180 + 5.7e-11, 6);
  });
  it('nice full-scale values', () => {
    expect([0.7071, 1, 1.2, 2.4, 3, 7, 0.0009].map(niceCeil)).toEqual([1, 1, 2, 2.5, 5, 10, 0.001]);
  });
  it('quadrants: each vector points where its phasor is (Im up)', () => {
    const L = layoutPhasors([V('q1', 1, 1), V('q2', -1, 1), V('q3', -1, -1), V('q4', 1, -1)], { rms: false, radius: 100 });
    const sign = L.vectors.map((v) => [Math.sign(v.x), Math.sign(v.y)]);
    expect(sign).toEqual([
      [1, -1],
      [-1, -1],
      [-1, 1],
      [1, 1],
    ]);
    for (const v of L.vectors) expect(angleOf(v.x, v.y)).toBeCloseTo(v.deg, 9);
  });
  it('peak and RMS: lengths and readouts scale by 1/√2, angles do not change', () => {
    const q = [V('IN', 1, 0), V('OUT', 0.5, -0.5)];
    const pk = layoutPhasors(q, { rms: false, radius: 100 });
    const rm = layoutPhasors(q, { rms: true, radius: 100 });
    expect(pk.vectors[1].mag).toBeCloseTo(Math.SQRT1_2, 12);
    expect(rm.vectors[1].mag).toBeCloseTo(0.5, 12);
    expect(rm.vectors.map((v) => v.deg)).toEqual(pk.vectors.map((v) => v.deg));
    // the drawn length over the circle radius is the readout over the full-scale value
    for (const L of [pk, rm]) for (const v of L.vectors) expect(Math.hypot(v.x, v.y) / L.radius).toBeCloseTo(v.mag / L.vScale, 12);
  });
  it('voltages and currents each have their own full scale', () => {
    const L = layoutPhasors([V('V', 10, 0), I('I', 0.002, 0.002)], { rms: false, radius: 100 });
    expect(L.vScale).toBe(10);
    expect(L.iScale).toBeCloseTo(0.005, 15);
    expect(Math.hypot(L.vectors[1].x, L.vectors[1].y)).toBeCloseTo((Math.hypot(0.002, 0.002) / 0.005) * 100, 9);
  });
  it('a probe with reversed polarity shows the opposite phasor (+180°)', () => {
    const a = { re: 0.5, im: -0.5 };
    const b = { re: 0, im: 0 };
    const fwd = layoutPhasors([{ key: 'V(a)', kind: 'V', label: 'a', z: csub(a, b) }], { rms: false, radius: 100 }).vectors[0];
    const rev = layoutPhasors([{ key: 'V(0,a)', kind: 'V', label: 'r', z: csub(b, a) }], { rms: false, radius: 100 }).vectors[0];
    expect(rev.deg - fwd.deg).toBeCloseTo(180, 9);
    expect(rev.x).toBeCloseTo(-fwd.x, 9);
    expect(rev.y).toBeCloseTo(-fwd.y, 9);
  });
  it('a zero phasor is a dot at the origin, not an arrow with an undefined direction', () => {
    const L = layoutPhasors([V('A', 1, 0), V('Z', 0, 0)], { rms: false, radius: 100 });
    expect(L.vectors[1]).toMatchObject({ zero: true, x: 0, y: 0, deg: 0 });
    const none = layoutPhasors([V('Z', 0, 0)], { rms: true, radius: 100 });
    expect(none.vScale).toBe(0);
    expect(none.vectors[0].zero).toBe(true);
  });
  const boxes = (L: PhLayout) => [...L.axes.map((a) => ({ k: a.text, b: textBox(a.text, a.x, a.y, a.anchor, L.fontSize) })), ...L.vectors.map((v) => ({ k: v.key, b: textBox(labelText(v), v.lx, v.ly, v.anchor, L.fontSize) }))];
  const clashes = (L: PhLayout) => {
    const bs = boxes(L);
    const out: string[] = [];
    for (let i = 0; i < bs.length; i++) for (let j = 0; j < i; j++) if (overlaps(bs[i].b, bs[j].b, 0)) out.push(`${bs[i].k} × ${bs[j].k}`);
    return out;
  };
  const inside = (L: PhLayout) => boxes(L).every(({ b }) => Math.max(Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.y0), Math.abs(b.y1)) <= L.half);
  it('labels of in-phase vectors, of identical phasors and the axis captions do not overlap, and all fit', () => {
    const cases = [
      [V('V(IN)', 1, 0), V('V(OUT)', 0.98, 0), V('V(MID)', 0.99, 0.001)],
      [V('V(IN)', 1, 0), V('V(OUT)', 0.5, -0.5), I('I(R1)', 5e-4, 5e-4), I('I(C1)', 5e-4, 5e-4), I('I(V1)', -5e-4, -5e-4)],
      [V('V(A)', 0, 1), V('V(B)', 0, 0.5), V('V(C)', 0, -1), V('V(D)', -1, 0), V('V(E)', 0, 0)],
      [V('V(a,b) dlg-probe-name', -1, 0.01), V('V(x)', -1, -0.01)],
    ];
    for (const q of cases) {
      const L = layoutPhasors(q, { rms: true, radius: 96 });
      expect(clashes(L), q.map((x) => x.key).join(' ')).toEqual([]);
      expect(inside(L)).toBe(true);
      expect(L.half).toBeGreaterThanOrEqual(96 + 24);
    }
  });
  it('a label does not sit on another arrow: the half-length OUT label clears the IN shaft', () => {
    const L = layoutPhasors([V('V(IN)', 2, 0), V('V(OUT)', 1, 0)], { rms: false, radius: 96 });
    const out = L.vectors[1];
    const b = textBox(labelText(out), out.lx, out.ly, out.anchor, L.fontSize);
    expect(b.y1).toBeLessThanOrEqual(-1); // above the IN arrow on the Re axis
  });
});

describe('phasor diagram of real circuits (solver → drawing)', () => {
  const R = (ref: string, val: string, a: string, b: string) => ({ type: 'resistor', ref, params: { R: val }, pins: { '1': a, '2': b } });
  const sine = (amp: number, f: number) => ({ type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: String(amp), phase: '0', freq: String(f) }, pins: { '+': 'in', '-': '0' } });
  it('resistive divider: IN and OUT in phase, OUT half as long', () => {
    const { r } = phasor([sine(2, 1000), R('R1', '1k', 'in', 'out'), R('R2', '1k', 'out', '0')], 1000);
    const L = layoutPhasors([V('IN', r.v.in.re, r.v.in.im), V('OUT', r.v.out.re, r.v.out.im)], { rms: true, radius: 100 });
    const [vin, vout] = L.vectors;
    expect(vin.deg).toBe(0);
    expect(vout.deg).toBe(0);
    expect(vout.y).toBeCloseTo(0, 12);
    expect(vout.x / vin.x).toBeCloseTo(0.5, 12);
    expect(vin.mag).toBeCloseTo(2 * Math.SQRT1_2, 12);
  });
  it('RC low-pass at fc: |OUT/IN| = 0.707, −45°, fourth quadrant (below Re, right of Im)', () => {
    const fc = 1000;
    const C = 1 / (2 * Math.PI * 1000 * fc);
    const { r } = phasor([sine(1, fc), R('R1', '1k', 'in', 'out'), { type: 'capacitor', ref: 'C1', params: { C: String(C) }, pins: { '1': 'out', '2': '0' } }], fc);
    const H = cdiv(r.v.out, r.v.in);
    expect(cabs(H)).toBeCloseTo(Math.SQRT1_2, 9);
    const L = layoutPhasors([V('IN', r.v.in.re, r.v.in.im), V('OUT', r.v.out.re, r.v.out.im), I('I(R1)', r.i.p_R1[0].re, r.i.p_R1[0].im)], { rms: false, radius: 100 });
    const out = L.vectors[1];
    expect(out.deg).toBeCloseTo(-45, 9);
    expect(out.x).toBeGreaterThan(0);
    expect(out.y).toBeGreaterThan(0); // screen y down: below the Re axis
    expect(Math.hypot(out.x, out.y) / Math.hypot(L.vectors[0].x, L.vectors[0].y)).toBeCloseTo(Math.SQRT1_2, 9);
    // the capacitor current leads the output voltage by 90°: I(R1) = I(C1) at +45°
    expect(L.vectors[2].deg).toBeCloseTo(45, 9);
  });
});
