// §14.2 — small-signal AC, phasors, complex power, three-phase and coupled inductors.
// Expected values come from hand calculations with complex arithmetic (shown inline).
import { describe, it, expect } from 'vitest';
import { ac, phasor, expectNear } from './helpers';
import { cabs, cargDeg, cdiv, cmul, cconj, csub, cadd, cx, polar, Cx } from '../../src/core/complex';

const R = (ref: string, val: string, a: string, b: string) => ({ type: 'resistor', ref, params: { R: val }, pins: { '1': a, '2': b } });
const sine = (ref: string, amp: number, ph: number, f: number, p: string, m = '0') => ({
  type: 'vsrc',
  ref,
  params: { shape: 'sine', amp: String(amp), phase: String(ph), freq: String(f) },
  pins: { '+': p, '-': m },
});
const wrap = (d: number) => {
  let x = d;
  while (x <= -180) x += 360;
  while (x > 180) x -= 360;
  return x;
};

describe('Small-signal AC: first-order RC low-pass', () => {
  const C = 1 / (2 * Math.PI * 1000 * 1000); // fc = 1 kHz with R = 1 kΩ
  const circuit = [sine('V1', 1, 0, 1000, 'in'), R('R1', '1k', 'in', 'out'), { type: 'capacitor', ref: 'C1', params: { C: String(C) }, pins: { '1': 'out', '2': '0' } }];
  it('−3.01 dB and −45° at the corner frequency', () => {
    const { r } = ac(circuit, [1000]);
    const H = cdiv(cx(r.re.out[0], r.im.out[0]), cx(r.re.in[0], r.im.in[0]));
    expectNear(20 * Math.log10(cabs(H)), -3.0103, 1e-3, 0, 'dB');
    expectNear(cargDeg(H), -45, 1e-3, 0, 'phase');
  });
  it('decade above: |H| = 1/√101, φ = −atan(10)', () => {
    const { r } = ac(circuit, [100, 10000]);
    const H0 = cabs(cx(r.re.out[0], r.im.out[0]));
    const H1 = cx(r.re.out[1], r.im.out[1]);
    expectNear(H0, 1 / Math.sqrt(1 + 0.01), 1e-6, 0, '|H(100 Hz)|');
    expectNear(cabs(H1), 1 / Math.sqrt(101), 1e-6, 0, '|H(10 kHz)|');
    expectNear(cargDeg(H1), (-Math.atan(10) * 180) / Math.PI, 1e-4, 0, 'phase');
  });
});

describe('Phasors and complex power (sine reference, peak phasors)', () => {
  // u(t) = 10 sin(2π·50t + 30°) across R = 3 Ω in series with L, X_L = 4 Ω → Z = 5∠53.13°
  const L = 4 / (2 * Math.PI * 50);
  const specs = [sine('V1', 10, 30, 50, 'a'), R('R1', '3', 'a', 'b'), { type: 'inductor', ref: 'L1', params: { L: String(L) }, pins: { '1': 'b', '2': '0' } }];
  it('current phasor I = U/Z = 2∠−23.13°', () => {
    const { r } = phasor(specs, 50);
    const iR = r.i['p_R1'][0]; // into R1 pin 1
    expectNear(cabs(iR), 2, 1e-9, 0, '|I|');
    expectNear(cargDeg(iR), 30 - (Math.atan2(4, 3) * 180) / Math.PI, 1e-6, 0, '∠I');
    const uL = r.v.b;
    // U_L = jX_L·I = 8∠66.87°
    expectNear(cabs(uL), 8, 1e-9, 0, '|U_L|');
    expectNear(cargDeg(uL), 30 - 53.130102354 + 90, 1e-6, 0, '∠U_L');
  });
  it('complex power S = ½·U·I* = 6 + j8 VA (peak phasors) delivered by the source', () => {
    const { r } = phasor(specs, 50);
    const U = r.v.a;
    const Iinto = r.i['p_V1'][0]; // current INTO the + terminal
    const Sdeliv = cmul(cx(-0.5, 0), cmul(U, cconj(Iinto)));
    expectNear(Sdeliv.re, 6, 1e-9, 0, 'P');
    expectNear(Sdeliv.im, 8, 1e-9, 0, 'Q');
    // RMS display: U_rms = 10/√2, I_rms = 2/√2 → |S| = U_rms·I_rms = 10 VA
    expectNear((10 / Math.SQRT2) * (2 / Math.SQRT2), cabs(Sdeliv), 1e-9);
  });
});

describe('Three-phase Y source (230 V RMS phase)', () => {
  const Up = 230 * Math.SQRT2;
  const src = [sine('VA', Up, 0, 50, 'A', 'N'), sine('VB', Up, -120, 50, 'B', 'N'), sine('VC', Up, 120, 50, 'C', 'N'), R('RN', '1m', 'N', '0')];
  it('line voltage U_AB = √3·U_A∠+30°; balanced star point stays at neutral', () => {
    const { r } = phasor([...src, R('RA', '100', 'A', 'S'), R('RB', '100', 'B', 'S'), R('RC', '100', 'C', 'S')], 50);
    const uab = csub(r.v.A, r.v.B);
    expectNear(cabs(uab) / Math.SQRT2, 230 * Math.sqrt(3), 1e-6, 0, 'U_AB rms');
    expectNear(wrap(cargDeg(uab) - cargDeg(csub(r.v.A, r.v.N))), 30, 1e-6, 0, 'phase lead');
    expectNear(cabs(csub(r.v.S, r.v.N)), 0, 1e-6, 0, 'star point');
  });
  it('unbalanced load: star-point displacement by Millman’s theorem', () => {
    const { r } = phasor([...src, R('RA', '100', 'A', 'S'), R('RB', '200', 'B', 'S'), R('RC', '300', 'C', 'S')], 50);
    const Ua = polar(Up, 0);
    const Ub = polar(Up, -120);
    const Uc = polar(Up, 120);
    const num: Cx = cadd(cadd(cdiv(Ua, cx(100, 0)), cdiv(Ub, cx(200, 0))), cdiv(Uc, cx(300, 0)));
    const den = 1 / 100 + 1 / 200 + 1 / 300;
    const Us = cdiv(num, cx(den, 0));
    const got = csub(r.v.S, r.v.N);
    expectNear(got.re, Us.re, 1e-6, 0, 'Re U_SN');
    expectNear(got.im, Us.im, 1e-6, 0, 'Im U_SN');
  });
});

describe('Coupled inductors and transformer polarity', () => {
  it('open secondary: U2/U1 = k·√(L2/L1), in phase at the dotted terminals', () => {
    const mk = (s1: string, s2: string) =>
      phasor(
        [
          sine('V1', 10, 0, 1000, 'p'),
          { type: 'coupled', ref: 'T1', params: { L1: '100m', L2: '25m', k: '0.95' }, pins: { P1: 'p', P2: '0', S1: s1, S2: s2 } },
          R('RL', '1G', 'sec', '0'),
        ],
        1000,
      );
    const a = mk('sec', '0');
    const ratio = cdiv(a.r.v.sec, a.r.v.p);
    expectNear(cabs(ratio), 0.95 * 0.5, 1e-6, 0, '|U2/U1|');
    expectNear(cargDeg(ratio), 0, 1e-4, 0, 'in phase');
    const b = mk('0', 'sec');
    expectNear(Math.abs(wrap(cargDeg(cdiv(b.r.v.sec, b.r.v.p)))), 180, 1e-4, 0, 'reversed');
  });
  it('series aiding L1+L2+2M and opposing L1+L2−2M (L1 = L2 = 10 mH, k = 0.5)', () => {
    const run = (aiding: boolean) =>
      phasor(
        [
          sine('V1', 1, 0, 1000, 'p'),
          {
            type: 'coupled',
            ref: 'T1',
            params: { L1: '10m', L2: '10m', k: '0.5' },
            pins: aiding ? { P1: 'p', P2: 'm', S1: 'm', S2: '0' } : { P1: 'p', P2: 'm', S1: '0', S2: 'm' },
          },
        ],
        1000,
      );
    const w = 2 * Math.PI * 1000;
    const ia = cabs(run(true).r.i['p_V1'][0]);
    const io = cabs(run(false).r.i['p_V1'][0]);
    expectNear(ia, 1 / (w * 30e-3), 0, 1e-6, 'aiding');
    expectNear(io, 1 / (w * 10e-3), 0, 1e-6, 'opposing');
  });
});

describe('Ideal transformer', () => {
  it('10:1 transforms voltage down and load impedance up by n²', () => {
    const { r } = phasor(
      [sine('V1', 100, 0, 50, 'p'), { type: 'transformer', ref: 'T1', params: { n: '10' }, pins: { P1: 'p', P2: '0', S1: 's', S2: '0' } }, R('RL', '10', 's', '0')],
      50,
    );
    expectNear(cabs(r.v.s), 10, 1e-9, 0, 'U2');
    // primary sees 10²·10 Ω = 1 kΩ → 0.1 A
    expectNear(cabs(r.i['p_V1'][0]), 0.1, 1e-9, 0, 'I1');
    expect(cabs(cx(0, 0))).toBe(0);
  });
});
