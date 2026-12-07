// §14.2 — BJT, MOSFET, op-amp, meters and uncertainty.
import { describe, it, expect } from 'vitest';
import { op, expectNear } from './helpers';
import { findModel, MOS_MODELS } from '../../src/catalog/models';
import { typeA, typeB, combine, specHalfWidth, formatWithUncertainty, tFactor95 } from '../../src/measure/uncertainty';

const R = (ref: string, val: string, a: string, b: string) => ({ type: 'resistor', ref, params: { R: val }, pins: { '1': a, '2': b } });
const V = (ref: string, val: number | string, p: string, m: string) => ({ type: 'vdc', ref, params: { V: String(val) }, pins: { '+': p, '-': m } });

describe('BJT bias and switching (BC109C model)', () => {
  it('voltage-divider bias: hand analysis with VBE from the model and β ≈ 500', () => {
    // VCC 12 V, R1 47k, R2 10k, RC 2.2k, RE 1k. Thevenin: VTH = 2.105 V, RTH = 8.246 kΩ.
    // IE = (VTH − VBE)/(RE + RTH/(β+1)) with VBE ≈ 0.65 V → IE ≈ 1.43 mA, IC ≈ 1.43 mA, VCE ≈ 7.4 V
    const s = op([
      V('VCC', 12, 'vcc', '0'),
      R('R1', '47k', 'vcc', 'b'),
      R('R2', '10k', 'b', '0'),
      R('RC', '2.2k', 'vcc', 'c'),
      R('RE', '1k', 'e', '0'),
      { type: 'npn', ref: 'Q1', params: { model: 'BC109C' }, pins: { C: 'c', B: 'b', E: 'e' } },
    ]);
    const ic = s.i('Q1', 'C');
    expectNear(ic, 1.43e-3, 0, 0.02, 'IC');
    expectNear(s.v('c') - s.v('e'), 12 - 3.2e3 * 1.432e-3, 0, 0.02, 'VCE');
    const vbe = s.v('b') - s.v('e');
    expect(vbe).toBeGreaterThan(0.6);
    expect(vbe).toBeLessThan(0.7);
    expect(s.r.info['p_Q1'].state).toBe('active');
  });
  it('switch: 5 V through 10 kΩ saturates the transistor (VCE < 0.2 V)', () => {
    const s = op([
      V('VCC', 5, 'vcc', '0'),
      V('VIN', 5, 'in', '0'),
      R('RB', '10k', 'in', 'b'),
      R('RC', '1k', 'vcc', 'c'),
      { type: 'npn', ref: 'Q1', params: { model: 'BC109C' }, pins: { C: 'c', B: 'b', E: '0' } },
    ]);
    expect(s.v('c')).toBeLessThan(0.2);
    expect(s.r.info['p_Q1'].state).toBe('saturation');
    // with 0 V input the transistor is cut off and the collector sits at VCC
    const off = op([
      V('VCC', 5, 'vcc', '0'),
      V('VIN', 0, 'in', '0'),
      R('RB', '10k', 'in', 'b'),
      R('RC', '1k', 'vcc', 'c'),
      { type: 'npn', ref: 'Q1', params: { model: 'BC109C' }, pins: { C: 'c', B: 'b', E: '0' } },
    ]);
    expectNear(off.v('c'), 5, 1e-3, 0, 'cutoff');
    expect(off.r.info['p_Q1'].state).toBe('cutoff');
  });
});

describe('MOSFET (level-1 equations, 2N7000 parameters)', () => {
  it('saturation: ID = ½·β·(VGS−VT)²·(1+λ·VDS)', () => {
    const m = findModel(MOS_MODELS, '2N7000').params;
    const s = op([
      V('VDD', 10, 'vdd', '0'),
      V('VG', 3, 'g', '0'),
      R('RD', '100', 'vdd', 'd'),
      { type: 'nmos', ref: 'M1', params: { model: '2N7000' }, pins: { D: 'd', G: 'g', S: '0' } },
    ]);
    // closed form with VDS = 10 − 100·ID: ID = k(1 + λ·10)/(1 + 100·λ·k), k = ½β(VGS−VT)²
    const k = 0.5 * m.KP * (3 - m.VTO) ** 2;
    const idExp = (k * (1 + m.LAMBDA * 10)) / (1 + 100 * m.LAMBDA * k);
    expectNear(s.i('M1', 'D'), idExp, 0, 1e-3, 'ID');
    expect(s.r.info['p_M1'].state).toBe('saturation');
  });
  it('textbook NMOS in triode: ID = β[(VGS−VT)VDS − VDS²/2]', () => {
    const s = op([
      V('VDD', 5, 'vdd', '0'),
      V('VG', 5, 'g', '0'),
      R('RD', '10k', 'vdd', 'd'),
      { type: 'nmos', ref: 'M1', params: { model: 'NMOS_EDU' }, pins: { D: 'd', G: 'g', S: '0' } },
    ]);
    // β = 1 mA/V², VOV = 4 V. Solve (5 − VDS)/10k = 1e-3·(4·VDS − VDS²/2) → VDS by bisection
    let lo = 0;
    let hi = 4;
    for (let i = 0; i < 100; i++) {
      const vds = 0.5 * (lo + hi);
      if ((5 - vds) / 1e4 - 1e-3 * (4 * vds - (vds * vds) / 2) > 0) lo = vds;
      else hi = vds;
    }
    expectNear(s.v('d'), lo, 1e-4, 0, 'VDS');
    expect(s.r.info['p_M1'].state).toBe('triode');
  });
});

describe('Op-amp circuits', () => {
  it('ideal inverting amplifier −Rf/Rin (A = 10⁶)', () => {
    const s = op([
      V('V1', 0.5, 'in', '0'),
      R('Rin', '1k', 'in', 'n'),
      R('Rf', '10k', 'n', 'out'),
      { type: 'opamp.ideal', ref: 'U1', pins: { '-': 'n', '+': '0', out: 'out' } },
    ]);
    // Vout = −10·0.5/(1 + 11/A)
    expectNear(s.v('out'), -5 / (1 + 11e-6), 1e-9, 0, 'Vout');
    expectNear(s.v('n'), 0, 1e-5, 0, 'virtual ground');
  });
  const ua741 = (vin: number) =>
    op([
      V('V1', vin, 'in', '0'),
      R('Rin', '1k', 'in', 'n'),
      R('Rf', '10k', 'n', 'out'),
      { type: 'opamp', ref: 'U1', params: { model: 'uA741' }, pins: { '-': 'n', '+': '0', out: 'out', 'V+': 'vp', 'V-': 'vn' } },
      V('VP', 15, 'vp', '0'),
      V('VN', 15, '0', 'vn'),
      R('RL', '10k', 'out', '0'),
    ]);
  it('μA741 inverting amplifier: gain −10 in the linear region', () => {
    const s = ua741(0.5);
    expectNear(s.v('out'), -5, 2e-3, 0, 'Vout');
    expect(s.r.info['p_U1'].state).toBe('linear');
  });
  it('μA741 saturates about 1.8 V inside the negative rail and reports it', () => {
    const s = ua741(2);
    expectNear(s.v('out'), -15 + 1.8, 0.3, 0, 'Vout(sat)');
    expect(s.r.info['p_U1'].state).toBe('sat-');
  });
  it('μA741 without supply is flagged', () => {
    const s = op([
      V('V1', 0.5, 'in', '0'),
      R('Rin', '1k', 'in', 'n'),
      R('Rf', '10k', 'n', 'out'),
      { type: 'opamp', ref: 'U1', params: { model: 'uA741' }, pins: { '-': 'n', '+': '0', out: 'out', 'V+': 'vp', 'V-': 'vn' } },
      R('RP', '1k', 'vp', '0'),
      R('RN', '1k', 'vn', '0'),
    ]);
    expect(s.r.info['p_U1'].flags).toContain('OPAMP_NO_SUPPLY');
  });
  it('non-inverting amplifier 1 + Rf/Rg', () => {
    const s = op([
      V('V1', 1, 'in', '0'),
      { type: 'opamp.ideal', ref: 'U1', pins: { '-': 'n', '+': 'in', out: 'out' } },
      R('Rf', '9k', 'out', 'n'),
      R('Rg', '1k', 'n', '0'),
    ]);
    expectNear(s.v('out'), 10 / (1 + 10e-6), 1e-9, 0, 'Vout');
  });
});

describe('Meter interaction', () => {
  const divider = (meter: object) => op([V('V1', 10, 'a', '0'), R('R1', '10meg', 'a', 'm'), R('R2', '10meg', 'm', '0'), meter as never]);
  it('ideal voltmeter reads 5 V; a 10 MΩ meter loads the divider to 3.333 V', () => {
    const ideal = divider({ type: 'meter.v', ref: 'VM1', params: { rin: '' }, pins: { '+': 'm', '-': '0' } });
    expectNear(ideal.v('m'), 5, 1e-9, 0, 'ideal');
    const loaded = divider({ type: 'meter.v', ref: 'VM1', params: { rin: '10meg' }, pins: { '+': 'm', '-': '0' } });
    // R2‖Rm = 5 MΩ → 10·5/(10+5) = 3.333 V
    expectNear(loaded.v('m'), 10 / 3, 1e-9, 0, 'loaded');
    const dmm = divider({ type: 'dmm', ref: 'DMM1', params: { mode: 'DCV', loading: true }, pins: { V: 'm', COM: '0' } });
    expectNear(dmm.v('m'), 10 / 3, 1e-9, 0, 'DMM loaded');
  });
  it('reversed leads read a negative voltage', () => {
    const s = divider({ type: 'meter.v', ref: 'VM1', params: { rin: '' }, pins: { '+': '0', '-': 'm' } });
    expectNear(s.v('0') - s.v('m'), -5, 1e-9);
  });
  it('series ammeter reads the known current; the DMM shunt (0.1 Ω) changes it slightly', () => {
    const ideal = op([V('V1', 10, 'a', '0'), { type: 'meter.a', ref: 'A1', params: { rsh: '0' }, pins: { '+': 'a', '-': 'b' } }, R('R1', '10k', 'b', '0')]);
    expectNear(ideal.i('A1', '+'), 1e-3, 1e-15, 0, 'ideal');
    const dmm = op([V('V1', 10, 'a', '0'), { type: 'dmm', ref: 'DMM1', params: { mode: 'DCA' }, pins: { A: 'a', COM: 'b' } }, R('R1', '10k', 'b', '0')]);
    expectNear(dmm.i('DMM1', 'A'), 10 / 10000.1, 1e-15, 0, 'shunted');
  });
});

describe('Uncertainty (type A and type B)', () => {
  it('five repeated readings', () => {
    // mean 10.1; deviations 0, .2, −.2, −.1, .1 → s = √(0.1/4) = 0.158114; uA = s/√5 = 0.0707107
    const a = typeA([10.1, 10.3, 9.9, 10.0, 10.2]);
    expectNear(a.mean, 10.1, 1e-12);
    expectNear(a.s, Math.sqrt(0.025), 1e-12);
    expectNear(a.uA, Math.sqrt(0.025) / Math.sqrt(5), 1e-12);
    expect(a.dof).toBe(4);
  });
  it('type B from a DMM specification and the combined/expanded result', () => {
    // ±(0.5 % of reading + 2 digits), reading 10.10 V, resolution 0.01 V → a = 0.0505 + 0.02 = 0.0705 V
    const aB = specHalfWidth(10.1, 0.5, 2, 0.01);
    expectNear(aB, 0.0705, 1e-12);
    const uB = typeB(aB, 'rectangular');
    expectNear(uB, 0.0705 / Math.sqrt(3), 1e-12);
    const uc = combine(Math.sqrt(0.025) / Math.sqrt(5), uB);
    expectNear(uc, Math.sqrt(0.005 + 0.0705 ** 2 / 3), 1e-12);
    // uc = √(0.005 + 0.00165675) = 0.081589 → U = 2·uc = 0.16318 → rounded up to 2 s.f. = 0.17
    const f = formatWithUncertainty(10.1, 2 * uc);
    expect(f.U).toBe('0.17');
    expect(f.value).toBe('10.10');
    expect(tFactor95(4)).toBeCloseTo(2.87, 2);
  });
});
