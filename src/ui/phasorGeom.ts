// Geometry of the phasor diagram, kept apart from drawing so it can be tested.
// Conventions: a phasor is the complex amplitude of a sine (0° = sin ωt); angles are atan2(Im, Re) in degrees,
// wrapped to (−180°, 180°]; the drawing has equal axes, Re to the right and Im up (screen y = −Im). Voltages and
// currents have separate scales (a “nice” full-scale value each, shown in the legend); a quantity shown as RMS is
// the same vector scaled by 1/√2, so the angle never depends on the display mode.
import type { Cx } from '../core/complex';

export interface PhQuantity {
  key: string;
  kind: 'V' | 'I';
  label: string;
  /** peak phasor */
  z: Cx;
}

export interface PhVector extends PhQuantity {
  /** shown magnitude (peak or RMS) */
  mag: number;
  deg: number;
  /** tip in drawing units (origin at 0,0; y down) */
  x: number;
  y: number;
  zero: boolean;
  /** label position (text centre line) and alignment */
  lx: number;
  ly: number;
  anchor: 'start' | 'middle' | 'end';
}

export interface PhText {
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}

export interface PhLayout {
  vectors: PhVector[];
  /** full-scale (circle) values, in shown units; 0 when there is no such quantity */
  vScale: number;
  iScale: number;
  radius: number;
  /** axis captions, placed so that no vector label covers them */
  axes: PhText[];
  /** half the side of the square drawing area that holds every arrow and label (≥ radius + margin) */
  half: number;
  fontSize: number;
}

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
/** approximate extent of a label (centre line y, anchored at x); generous so that real glyphs fit inside */
export function textBox(text: string, x: number, y: number, anchor: PhText['anchor'], fs: number): Box {
  const w = text.length * fs * 0.64;
  const x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
  return { x0, x1: x0 + w, y0: y - fs * 0.62, y1: y + fs * 0.62 };
}
export const overlaps = (a: Box, b: Box, pad = 1) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
export const labelText = (v: Pick<PhVector, 'label' | 'zero'>) => (v.zero ? `${v.label} = 0` : v.label);

export const cabs = (z: Cx) => Math.hypot(z.re, z.im);
/** angle in degrees, wrapped to (−180, 180]; −0 is reported as 0 */
export function cdeg(z: Cx): number {
  let d = (Math.atan2(z.im, z.re) * 180) / Math.PI;
  if (d <= -180) d += 360;
  if (d > 180) d -= 360;
  return Object.is(d, -0) || Math.abs(d) < 1e-9 ? 0 : d;
}

/** the smallest of 1, 2, 2.5, 5 × 10ⁿ not below x */
export function niceCeil(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return 0;
  const e = Math.floor(Math.log10(x));
  const f = x / 10 ** e;
  const m = f <= 1 + 1e-9 ? 1 : f <= 2 + 1e-9 ? 2 : f <= 2.5 + 1e-9 ? 2.5 : f <= 5 + 1e-9 ? 5 : 10;
  return m * 10 ** e;
}

/** a − b (differential probe: the reading of `at` against `ref`) */
export const csub = (a: Cx, b: Cx): Cx => ({ re: a.re - b.re, im: a.im - b.im });

export function layoutPhasors(qs: PhQuantity[], o: { rms: boolean; radius: number; labelGap?: number; fontSize?: number }): PhLayout {
  const k = o.rms ? Math.SQRT1_2 : 1;
  const R = o.radius;
  const vmax = Math.max(0, ...qs.filter((q) => q.kind === 'V').map((q) => cabs(q.z) * k));
  const imax = Math.max(0, ...qs.filter((q) => q.kind === 'I').map((q) => cabs(q.z) * k));
  const vScale = niceCeil(vmax);
  const iScale = niceCeil(imax);
  const gap = o.labelGap ?? 10;
  const fs = o.fontSize ?? 11;
  const vectors: PhVector[] = qs.map((q) => {
    const mag = cabs(q.z) * k;
    const s = q.kind === 'V' ? vScale : iScale;
    const zero = !(s > 0) || mag < s * 1e-6;
    const deg = zero ? 0 : cdeg(q.z);
    const r = zero ? 0 : (mag / s) * R;
    const a = (deg * Math.PI) / 180;
    const x = r === 0 ? 0 : r * Math.cos(a);
    const y = r === 0 ? 0 : -r * Math.sin(a);
    // the label sits beyond the tip, along the vector (or above the origin for a zero vector)
    const lr = r + gap;
    const lx = zero ? 0 : lr * Math.cos(a);
    const ly = zero ? -gap : -lr * Math.sin(a);
    const anchor: PhText['anchor'] = lx > 3 ? 'start' : lx < -3 ? 'end' : 'middle';
    return { ...q, mag, deg, x, y, zero, lx, ly, anchor };
  });
  // axis captions first, then labels from the longest arrow down: a label that would cover one already placed moves
  // outward (up for arrows in the upper half, down otherwise) in half-line steps until it is clear
  const axes: PhText[] = [
    { text: 'Re', x: R + 16, y: 9, anchor: 'end' },
    { text: 'Im', x: -5, y: -R - 9, anchor: 'end' },
  ];
  const placed: Box[] = axes.map((t) => textBox(t.text, t.x, t.y, t.anchor, fs));
  // the shafts of the other arrows are obstacles too (sampled every 4 units), so a label never sits on a line
  const shafts = vectors
    .filter((v) => !v.zero)
    .map((v) => {
      const n = Math.max(2, Math.ceil(Math.hypot(v.x, v.y) / 4));
      return { key: v.key, pts: Array.from({ length: n }, (_, k) => ({ x0: (v.x * (k + 1)) / n - 1, x1: (v.x * (k + 1)) / n + 1, y0: (v.y * (k + 1)) / n - 1, y1: (v.y * (k + 1)) / n + 1 })) };
    });
  const order = [...vectors].sort((p, q) => Math.hypot(q.x, q.y) - Math.hypot(p.x, p.y) || p.deg - q.deg);
  for (const v of order) {
    const dir = v.y > 0 ? 1 : -1;
    const blocked = (b: Box) => placed.some((p) => overlaps(p, b)) || shafts.some((sh) => sh.key !== v.key && sh.pts.some((p) => overlaps(p, b, 0)));
    let b = textBox(labelText(v), v.lx, v.ly, v.anchor, fs);
    for (let k = 0; k < 24 && blocked(b); k++) {
      v.ly += dir * fs * 0.62;
      b = textBox(labelText(v), v.lx, v.ly, v.anchor, fs);
    }
    placed.push(b);
  }
  // the drawing area: square, centred on the origin, large enough for every label
  let half = R + 24;
  for (const b of placed) half = Math.max(half, Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.y0), Math.abs(b.y1));
  half = Math.ceil(half + 4);
  return { vectors, vScale, iScale, radius: R, axes, half, fontSize: fs };
}
