// §14.2 reference suite — transient fixtures with analytic solutions.
import { describe, it, expect } from 'vitest';
import { tran, expectNear } from './helpers';
import { sampleAt, integral, meanProduct, vmax, vmin, periodic, mean } from '../../src/measure/waveform';

const R = (ref: string, val: string, a: string, b: string) => ({ type: 'resistor', ref, params: { R: val }, pins: { '1': a, '2': b } });
const step = (ref: string, v2: number, delay: string, p: string) => ({
  type: 'vsrc',
  ref,
  params: { shape: 'step', v1: '0', v2: String(v2), delay, rise: '1n' },
  pins: { '+': p, '-': '0' },
});

/** max |engine − analytic| over the engine's own time points in [ta, tb] */
function maxErr(t: Float64Array, y: Float64Array, f: (t: number) => number, ta = 0, tb = Infinity): number {
  let m = 0;
  for (let k = 0; k < t.length; k++) if (t[k] >= ta && t[k] <= tb) m = Math.max(m, Math.abs(y[k] - f(t[k])));
  return m;
}

describe('RC charge and discharge (τ = 1 ms)', () => {
  const td = 0.1e-3;
  const tau = 1e-3;
  const sim = () =>
    tran([step('V1', 5, '0.1m', 'in'), R('R1', '1k', 'in', 'c'), { type: 'capacitor', ref: 'C1', params: { C: '1u' }, pins: { '1': 'c', '2': '0' } }], {
      tstop: 8e-3,
      tstep: 10e-6,
    });
  it('initial 0 V, final 5 V, 63.2 % at one time constant', () => {
    const s = sim();
    const vc = s.v('c');
    expectNear(vc[0], 0, 1e-9, 0, 'v(0)');
    // v(t) = 5(1 − e^{−(t−td)/τ})
    const err = maxErr(s.t, vc, (t) => (t <= td ? 0 : 5 * (1 - Math.exp(-(t - td) / tau))), td + 2e-6);
    expect(err).toBeLessThan(5e-3); // ≤ 0.1 % of the 5 V step
    expectNear(sampleAt(s.t, vc, td + tau), 5 * (1 - Math.exp(-1)), 5e-3, 0, 'v(τ)');
    expectNear((sampleAt(s.t, vc, td + tau) - 0) / 5, 0.632, 0.001, 0, '63.2 %');
    expectNear(vc[vc.length - 1], 5 * (1 - Math.exp(-7.9)), 5e-3, 0, 'v(end)');
  });
  it('charging current enters the capacitor and decays from 5 mA', () => {
    const s = sim();
    const ic = s.i('C1', '1');
    expectNear(sampleAt(s.t, ic, td + 0.05e-3), 5e-3 * Math.exp(-0.05), 2e-5, 0, 'i(td+50µs)');
    expect(ic[ic.length - 1]).toBeGreaterThanOrEqual(-1e-7);
  });
  it('energy: source delivers CV², capacitor stores ½CV², resistor dissipates ½CV²', () => {
    const s = sim();
    const tEnd = s.t[s.t.length - 1];
    const vin = s.v('in');
    const isrc = s.i('V1', '+'); // into + terminal (negative while delivering)
    const delivered = -meanProduct(s.t, vin, isrc) * tEnd;
    const vc = s.v('c');
    const stored = 0.5 * 1e-6 * vc[vc.length - 1] ** 2;
    const vr = Float64Array.from(vin, (v, k) => v - vc[k]);
    const iR = s.i('R1', '1');
    const dissipated = meanProduct(s.t, vr, iR) * tEnd;
    const CV2 = 1e-6 * 25 * (1 - Math.exp(-7.9));
    expectNear(delivered, CV2, 0, 0.01, 'delivered');
    expectNear(stored + dissipated, delivered, 0, 0.005, 'balance');
    expectNear(stored, 12.5e-6, 0, 0.01, 'stored');
  });
  it('discharge from 5 V (UIC): v = 5e^{−t/τ}, current leaves the + plate', () => {
    const s = tran(
      [R('R1', '1k', 'c', '0'), { type: 'capacitor', ref: 'C1', params: { C: '1u', ic: '5' }, pins: { '1': 'c', '2': '0' } }],
      { tstop: 5e-3, tstep: 10e-6, uic: true },
    );
    const vc = s.v('c');
    expectNear(vc[0], 5, 1e-6, 0, 'v(0)');
    expect(maxErr(s.t, vc, (t) => 5 * Math.exp(-t / tau), 1e-6)).toBeLessThan(5e-3);
    expectNear(sampleAt(s.t, vc, tau), 5 * Math.exp(-1), 5e-3, 0, 'v(τ)=36.8 %');
    expect(sampleAt(s.t, s.i('C1', '1'), 0.5e-3)).toBeLessThan(0);
  });
});

describe('RL and RLC transients', () => {
  it('RL: i(t) = V/R (1 − e^{−t/τ}), τ = L/R = 1 ms', () => {
    const s = tran([step('V1', 10, '0', 'in'), R('R1', '100', 'in', 'a'), { type: 'inductor', ref: 'L1', params: { L: '100m' }, pins: { '1': 'a', '2': '0' } }], {
      tstop: 6e-3,
      tstep: 10e-6,
    });
    const iL = s.i('L1', '1');
    expect(maxErr(s.t, iL, (t) => 0.1 * (1 - Math.exp(-t / 1e-3)), 2e-6)).toBeLessThan(1e-4);
    expectNear(sampleAt(s.t, iL, 1e-3), 0.1 * (1 - Math.exp(-1)), 1e-4, 0, 'i(τ)');
    // stored energy at the end ½ L i²
    const iEnd = iL[iL.length - 1];
    expectNear(0.5 * 0.1 * iEnd * iEnd, 0.5 * 0.1 * 0.01 * (1 - Math.exp(-6)) ** 2, 0, 0.01, 'energy');
  });
  const rlc = (Rv: string) =>
    tran(
      [
        step('V1', 1, '0', 'in'),
        R('R1', Rv, 'in', 'a'),
        { type: 'inductor', ref: 'L1', params: { L: '10m' }, pins: { '1': 'a', '2': 'b' } },
        { type: 'capacitor', ref: 'C1', params: { C: '1u' }, pins: { '1': 'b', '2': '0' } },
      ],
      { tstop: 3e-3, tstep: 2e-6 },
    );
  it('underdamped series RLC (R=10 Ω, L=10 mH, C=1 µF)', () => {
    const a = 10 / (2 * 10e-3); // α = R/2L = 500 1/s
    const w0 = 1 / Math.sqrt(10e-3 * 1e-6); // 10⁴ rad/s
    const wd = Math.sqrt(w0 * w0 - a * a);
    const f = (t: number) => 1 - Math.exp(-a * t) * (Math.cos(wd * t) + (a / wd) * Math.sin(wd * t));
    const s = rlc('10');
    const vc = s.v('b');
    expect(maxErr(s.t, vc, f, 2e-6)).toBeLessThan(5e-3);
    // first peak at t = π/ωd with overshoot e^{−απ/ωd} = 0.8545
    const tp = Math.PI / wd;
    expectNear(sampleAt(s.t, vc, tp), 1 + Math.exp((-a * Math.PI) / wd), 5e-3, 0, 'peak');
    expect(vmax(vc)).toBeGreaterThan(1.8);
  });
  it('overdamped series RLC (R=1 kΩ)', () => {
    const a = 1000 / (2 * 10e-3);
    const w0 = 1e4;
    const s1 = -a + Math.sqrt(a * a - w0 * w0);
    const s2 = -a - Math.sqrt(a * a - w0 * w0);
    const f = (t: number) => 1 + (s2 * Math.exp(s1 * t) - s1 * Math.exp(s2 * t)) / (s1 - s2);
    const s = rlc('1k');
    const vc = s.v('b');
    expect(maxErr(s.t, vc, f, 2e-6)).toBeLessThan(5e-3);
    expect(vmax(vc)).toBeLessThan(1.0 + 1e-3); // no overshoot
  });
});

describe('Diode and Zener limiter', () => {
  const lim = (model: string, a: string, k: string) =>
    tran(
      [
        { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '10', freq: '50', offset: '0' }, pins: { '+': 'in', '-': '0' } },
        R('R1', '1k', 'in', 'out'),
        { type: 'zener', ref: 'DZ1', params: { model }, pins: { A: a, K: k } },
      ],
      { tstop: 40e-3, tstep: 20e-6 },
    );
  it('textbook PWL Zener (VZ = 3.3 V, VON = 0.7 V) clamps at +3.3 V and −0.7 V', () => {
    const s = lim('ZENER_IDEAL_3V3', '0', 'out');
    const vo = s.v('out');
    expectNear(vmax(vo), 3.3, 0.01, 0, 'max');
    expectNear(vmin(vo), -0.7, 0.01, 0, 'min');
    // linear region: out = in while −0.7 < in < 3.3 (no current flows)
    const vin = s.v('in');
    for (let k = 0; k < s.t.length; k++) if (vin[k] > -0.5 && vin[k] < 3.0) expect(Math.abs(vo[k] - vin[k])).toBeLessThan(0.02);
  });
  it('reversing the Zener swaps the clamp levels', () => {
    const s = lim('ZENER_IDEAL_3V3', 'out', '0');
    expectNear(vmax(s.v('out')), 0.7, 0.01, 0, 'max');
    expectNear(vmin(s.v('out')), -3.3, 0.01, 0, 'min');
  });
  it('Shockley-model Zener: clamp level follows V = BV + NBV·Vt·ln(I/IBV) + I·RS', () => {
    const s = lim('ZENER_3V3', '0', 'out');
    // independent solution of the model equation at the input peak (bisection, BV 3.3, IBV 1 mA, NBV 2, RS 5 Ω)
    const Vt = 0.025865;
    const f = (I: number) => 3.3 + 2 * Vt * Math.log(I / 1e-3) + I * 5;
    let lo = 1e-4;
    let hi = 10e-3;
    for (let k = 0; k < 80; k++) {
      const I = 0.5 * (lo + hi);
      if (10 - 1000 * I - f(I) > 0) lo = I;
      else hi = I;
    }
    const vPeak = f(lo);
    expectNear(vmax(s.v('out')), vPeak, 0.01, 0, 'peak clamp');
  });
});

describe('Rectifier and ripple', () => {
  it('half-wave with reservoir capacitor: conduction near the peak and RC discharge between peaks', () => {
    const s = tran(
      [
        { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '10', freq: '50' }, pins: { '+': 'in', '-': '0' } },
        { type: 'diode', ref: 'D1', params: { model: '1N4001' }, pins: { A: 'in', K: 'out' } },
        { type: 'capacitor', ref: 'C1', params: { C: '100u' }, pins: { '1': 'out', '2': '0' } },
        R('RL', '1k', 'out', '0'),
      ],
      { tstop: 120e-3, tstep: 20e-6 },
    );
    const vo = s.v('out');
    const id = s.i('D1', 'A');
    // last period [100 ms, 120 ms]: conduction interval (diode current > 1 mA)
    const T0 = 100e-3;
    let tOn = NaN;
    let tOff = NaN;
    for (let k = 1; k < s.t.length; k++) {
      if (s.t[k] < T0) continue;
      if (Number.isNaN(tOn) && id[k] > 1e-3) tOn = s.t[k];
      if (!Number.isNaN(tOn) && Number.isNaN(tOff) && id[k] < 1e-6) tOff = s.t[k];
    }
    expect(tOn).toBeGreaterThan(T0);
    // conduction starts before the input peak (T0 + 5 ms) and lasts less than a quarter period
    expect(tOn).toBeLessThan(T0 + 5e-3);
    expect(tOff - tOn).toBeLessThan(5e-3);
    // off interval: C dv/dt = −v/R exactly → v(t) = v(tOff)·e^{−(t−tOff)/RC}
    const v0 = sampleAt(s.t, vo, tOff + 0.2e-3);
    const v1 = sampleAt(s.t, vo, tOff + 0.2e-3 + 8e-3);
    expectNear(v1, v0 * Math.exp(-8e-3 / 0.1), 0, 0.002, 'RC discharge');
    // ripple: the textbook estimate Vpk/(f·R·C) assumes discharge over the whole period, so it is an
    // upper bound; the exponential law over the measured off-interval predicts it closely.
    const win = Array.from(vo).filter((_, k) => s.t[k] >= 80e-3);
    const vpk = Math.max(...win);
    const ripple = vpk - Math.min(...win);
    expect(ripple).toBeLessThan(vpk / (50 * 1000 * 100e-6));
    expect(ripple).toBeGreaterThan(0.5 * (vpk / (50 * 1000 * 100e-6)));
  });
  it('full-wave bridge: peak ≈ Vp − 2·VF and ripple at 2f', () => {
    const s = tran(
      [
        { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '10', freq: '50' }, pins: { '+': 'p1', '-': '0' } },
        { type: 'transformer', ref: 'T1', params: { n: '1' }, pins: { P1: 'p1', P2: '0', S1: 's1', S2: 's2' } },
        { type: 'diode', ref: 'D1', params: { model: '1N4001' }, pins: { A: 's1', K: 'pos' } },
        { type: 'diode', ref: 'D2', params: { model: '1N4001' }, pins: { A: 's2', K: 'pos' } },
        { type: 'diode', ref: 'D3', params: { model: '1N4001' }, pins: { A: '0', K: 's1' } },
        { type: 'diode', ref: 'D4', params: { model: '1N4001' }, pins: { A: '0', K: 's2' } },
        { type: 'capacitor', ref: 'C1', params: { C: '100u' }, pins: { '1': 'pos', '2': '0' } },
        R('RL', '1k', 'pos', '0'),
      ],
      { tstop: 100e-3, tstep: 20e-6 },
    );
    const vo = s.v('pos');
    const win = Array.from(vo).filter((_, k) => s.t[k] >= 60e-3);
    const vpk = Math.max(...win);
    expect(vpk).toBeGreaterThan(10 - 2 * 0.95);
    expect(vpk).toBeLessThan(10 - 2 * 0.6);
    const ripple = vpk - Math.min(...win);
    // upper bound Vpk/(2fRC); exponential discharge over the off part of a 10 ms half period
    expect(ripple).toBeLessThan(vpk / (2 * 50 * 1000 * 100e-6));
    expect(ripple).toBeGreaterThan(0.5 * (vpk / (2 * 50 * 1000 * 100e-6)));
    // off interval (no diode conducts): exact exponential discharge with τ = RC = 0.1 s
    const iD1 = s.i('D1', 'A');
    const iD2 = s.i('D2', 'A');
    let tOff = NaN;
    for (let k = 1; k < s.t.length; k++) {
      if (s.t[k] < 60e-3) continue;
      if (iD1[k - 1] > 1e-6 && iD1[k] <= 1e-6) {
        tOff = s.t[k];
        break;
      }
    }
    let tNext = NaN;
    for (let k = 0; k < s.t.length; k++) if (s.t[k] > tOff && iD2[k] > 1e-6) {
      tNext = s.t[k];
      break;
    }
    expect(tNext - tOff).toBeGreaterThan(3e-3);
    const ta = tOff + 0.2e-3;
    const tb = tNext - 0.5e-3;
    expectNear(sampleAt(s.t, vo, tb), sampleAt(s.t, vo, ta) * Math.exp(-(tb - ta) / 0.1), 0, 0.002, 'RC discharge');
    // both half-cycles conduct: D1 and D2 currents are positive in alternate halves
    const i1 = s.i('D1', 'A');
    const i2 = s.i('D2', 'A');
    expect(vmax(i1)).toBeGreaterThan(5e-3);
    expect(vmax(i2)).toBeGreaterThan(5e-3);
    const per = periodic(
      s.t.filter((t) => t >= 60e-3),
      Float64Array.from(win),
    );
    expect(per).not.toBeNull();
    expectNear(per!.freq, 100, 0, 0.03, 'ripple frequency');
  });
});

describe('Op-amp slew rate and FGEN to scope', () => {
  it('μA741 follower: large step slews at ≈ 0.5 V/µs', () => {
    const s = tran(
      [
        { type: 'vsrc', ref: 'V1', params: { shape: 'step', v1: '-5', v2: '5', delay: '5u', rise: '10n' }, pins: { '+': 'in', '-': '0' } },
        { type: 'opamp', ref: 'U1', params: { model: 'uA741' }, pins: { '+': 'in', '-': 'out', out: 'out', 'V+': 'vp', 'V-': 'vn' } },
        { type: 'vdc', ref: 'VP', params: { V: '15' }, pins: { '+': 'vp', '-': '0' } },
        { type: 'vdc', ref: 'VN', params: { V: '15' }, pins: { '+': '0', '-': 'vn' } },
        R('RL', '10k', 'out', '0'),
      ],
      { tstop: 40e-6, tstep: 50e-9 },
    );
    const vo = s.v('out');
    const t1 = 10e-6;
    const t2 = 20e-6;
    const slope = (sampleAt(s.t, vo, t2) - sampleAt(s.t, vo, t1)) / (t2 - t1);
    expectNear(slope, 0.5e6, 0, 0.1, 'slew rate V/s');
    expectNear(vo[vo.length - 1], 5, 0.01, 0, 'final');
  });
  it('FGEN 2 Vpp, 0.5 V offset, 1 kHz into a 1 MΩ scope input', () => {
    const mk = (enabled: boolean) =>
      tran(
        [
          { type: 'fgen', ref: 'FG1', params: { shape: 'sine', freq: '1k', vpp: '2', offset: '0.5', enabled }, pins: { '+': 'fg', '-': '0' } },
          { type: 'scope.probe', ref: 'CH0', params: { channel: 'CH0', load: true }, pins: { S: 'fg', R: '0' } },
        ],
        { tstop: 5e-3, tstep: 1e-6 },
      );
    const s = mk(true);
    const v = s.v('fg');
    const k = 1e6 / (1e6 + 50); // 50 Ω source into 1 MΩ
    expectNear(vmax(v) - vmin(v), 2 * k, 2e-3, 0, 'Vpp');
    expectNear(mean(s.t, v, 1e-3, 5e-3), 0.5 * k, 1e-3, 0, 'offset');
    const per = periodic(s.t, v);
    expectNear(per!.freq, 1000, 0, 1e-3, 'frequency');
    const off = mk(false);
    expect(Math.max(...Array.from(off.v('fg'), Math.abs))).toBeLessThan(1e-9);
  });
  it('integral helper agrees with an analytic integral', () => {
    const t = Float64Array.from({ length: 1001 }, (_, k) => k / 1000);
    const y = Float64Array.from(t, (x) => 2 * x);
    expectNear(integral(t, y), 1, 1e-12);
  });
});
