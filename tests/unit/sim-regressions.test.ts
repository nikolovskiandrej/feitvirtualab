// Defects found in the 2026-12 audit of the simulation core. Every expected value is worked out by hand from the
// circuit, never copied from the program.
import { describe, it, expect } from 'vitest';
import { ac, docFrom, expectNear, op, PartSpec, phasor, tran } from './helpers';
import { MAX_SWEEP_POINTS, runAnalysis, OpRes, sweepValues, TranRes } from '../../src/sim/run';
import { DigitalSim } from '../../src/logic/digisim';
import { diagnose } from '../../src/diag/diagnose';
import { CHIP_BY_ID, ChipIO } from '../../src/catalog/chips';
import { L } from '../../src/logic/values';

const V = (ref: string, v: string, p: string, m = '0'): PartSpec => ({ type: 'vdc', ref, params: { V: v }, pins: { '+': p, '-': m } });
const R = (ref: string, r: string, a: string, b: string): PartSpec => ({ type: 'resistor', ref, params: { R: r }, pins: { '1': a, '2': b } });
const last = (a: ArrayLike<number>) => a[a.length - 1];

describe('7805 regulator', () => {
  const load: PartSpec[] = [V('V1', '12', 'a'), R('RS', '10', 'a', 'in'), { type: 'reg78xx', ref: 'U1', params: { model: '7805' }, pins: { IN: 'in', GND: '0', OUT: 'out' } }, R('RL', '100', 'out', '0')];
  it('takes the load current from its input, not from ground', () => {
    const s = op(load);
    // I_in = 5 V/100 Ω + Vin/1 kΩ and Vin = 12 − 10·I_in → Vin = (12 − 0.5)/1.01
    expectNear(s.v('in'), 11.5 / 1.01, 5e-3);
    expectNear(s.v('out'), 5, 5e-3);
    expectNear(-s.i('V1', '+'), 0.05 + 11.386e-3, 1e-4);
    // the ground pin carries the quiescent current only
    expectNear(s.i('U1', 'GND'), -11.386e-3, 1e-4);
  });
  it('has its small output resistance in the AC analysis', () => {
    const r = ac([...load, { type: 'isrc', ref: 'I1', params: { shape: 'dc', dc: '0', acmag: '1m' }, pins: { from: '0', to: 'out' } }], [1000]).r;
    const z = Math.hypot(r.re.out[0], r.im.out[0]);
    expectNear(z, 1e-3 * 0.05, 0, 0.01); // 1 mA through 0.05 Ω; the load alone would give 100 mV
  });
});

describe('supply currents of ICs', () => {
  it('74LS04: the ground pin returns everything that enters at the other pins, also during the edges', () => {
    const s = tran(
      [
        V('V1', '5', 'vcc'),
        { type: 'vsrc', ref: 'VS', params: { shape: 'square', amp: '2.5', offset: '2.5', freq: '100k' }, pins: { '+': 'in', '-': '0' } },
        { type: 'ic.74LS04', ref: 'U1', pins: { '14': 'vcc', '7': '0', '1': 'in', '2': 'out' } },
        R('RL', '1k', 'out', '0'),
      ],
      { tstop: 40e-6, tstep: 1e-7 },
    );
    const [vcc, gnd, inp, out] = ['14', '7', '1', '2'].map((p) => s.i('U1', p));
    let worst = 0;
    for (let k = 0; k < s.t.length; k++) worst = Math.max(worst, Math.abs(vcc[k] + gnd[k] + inp[k] + out[k]));
    expect(worst).toBeLessThan(1e-6);
    // and the source delivers what the VCC pin takes
    const src = s.i('V1', '+');
    for (let k = 0; k < s.t.length; k += 7) expectNear(vcc[k], -src[k], 1e-6);
  });
  it('NE555 astable: no current spikes the circuit does not have, and the right frequency', () => {
    const s = tran(
      [V('V1', '5', 'vcc'), { type: 'timer555', ref: 'U1', pins: { '1': '0', '2': 'c', '3': 'out', '4': 'vcc', '5': 'ctl', '6': 'c', '7': 'd', '8': 'vcc' } }, R('RA', '10k', 'vcc', 'd'), R('RB', '10k', 'd', 'c'), { type: 'capacitor', ref: 'C1', params: { C: '100n' }, pins: { '1': 'c', '2': '0' } }, R('RL', '10k', 'out', '0'), { type: 'capacitor', ref: 'C2', params: { C: '10n' }, pins: { '1': 'ctl', '2': '0' } }],
      { tstop: 20e-3, tstep: 2e-5 },
    );
    const i = s.i('V1', '+');
    // divider 5/15k + supply 5/1.5k + RA ≤ 5/10k + load ≤ 3.6/10k  → never above 5 mA
    expect(Math.max(...Array.from(i, Math.abs))).toBeLessThan(5e-3);
    const out = s.v('out');
    const rises: number[] = [];
    for (let k = 1; k < out.length; k++) if (out[k - 1] < 1.8 && out[k] >= 1.8) rises.push(s.t[k]);
    const f = (rises.length - 2) / (last(rises) - rises[1]);
    expectNear(f, 1 / (Math.LN2 * 30e3 * 100e-9), 0, 0.01);
  });
});

describe('bias point of AC and phasor analysis', () => {
  const diode = (phase: string): PartSpec[] => [
    { type: 'vsrc', ref: 'VS', params: { shape: 'sine', amp: '4', offset: '5', freq: '1k', phase, acmag: '1' }, pins: { '+': 'a', '-': '0' } },
    R('R1', '1k', 'a', 'k'),
    { type: 'diode', ref: 'D1', params: { model: '1N4148' }, pins: { A: 'k', K: '0' } },
  ];
  it('does not depend on the phase of the source', () => {
    const mag = (ph: string) => {
      const p = phasor(diode(ph), 1000).r.v.k;
      const a = ac(diode(ph), [1000]).r;
      return [Math.hypot(p.re, p.im) / 4, Math.hypot(a.re.k[0], a.im.k[0])];
    };
    const [p0, a0] = mag('0');
    for (const ph of ['90', '-90', '37']) {
      const [p, a] = mag(ph);
      expectNear(p, p0, 0, 1e-6);
      expectNear(a, a0, 0, 1e-6);
    }
  });
  it('the DC operating point of a sine source is its offset; the transient still starts at its phase', () => {
    expectNear(op(diode('90')).v('a'), 5, 1e-9);
    const t = tran(diode('90'), { tstop: 1e-3, tstep: 1e-6 });
    expectNear(t.v('a')[0], 9, 1e-9);
  });
});

describe('Newton accuracy', () => {
  it('a high-side PNP obeys Ohm’s law at its emitter and collector resistors to 0.01 %', () => {
    const s = op([V('V1', '12', 'vcc'), R('RE', '1k', 'vcc', 'e'), R('R1', '22k', 'vcc', 'b'), R('R2', '100k', 'b', '0'), R('RC', '4k7', 'c', '0'), { type: 'pnp', ref: 'Q1', pins: { C: 'c', B: 'b', E: 'e' } }]);
    expectNear(s.i('Q1', 'E'), (12 - s.v('e')) / 1e3, 0, 1e-4);
    expectNear(-s.i('Q1', 'C'), s.v('c') / 4.7e3, 0, 1e-4);
  });
});

describe('references', () => {
  const isolated = (domain: string): PartSpec[] => [V('V1', '5', 'b'), R('R1', '1k', 'b', '0'), { type: 'ground', ref: 'G2', params: { domain }, pins: { G: 'c' } }, V('V2', '3', 'd', 'c'), R('R2', '1k', 'd', 'c')];
  for (const dom of ['REF', 'SEC'])
    it(`an isolated ground domain “${dom}” is solved and stands at 0 V`, () => {
      const r = runAnalysis({ reqId: 1, kind: 'op', doc: docFrom(isolated(dom)) }) as OpRes;
      expect(r.ok, r.error).toBe(true);
      expectNear(r.v.b, 5, 1e-9);
      expectNear(r.v.d, 3, 1e-6);
      expectNear(r.v[`GND_${dom}`], 0, 1e-6);
      expectNear(r.i.p_R2['1'], 3e-3, 1e-9);
      expect(r.issues.some((i) => i.code === 'NO_DC_PATH')).toBe(false);
    });
  it('a floating source loop without any ground symbol is solved and reported', () => {
    const r = runAnalysis({ reqId: 1, kind: 'op', doc: docFrom([V('V1', '5', 'b'), R('R1', '1k', 'b', '0'), V('V2', '3', 'd', 'c'), R('R2', '1k', 'd', 'c')]) }) as OpRes;
    expect(r.ok, r.error).toBe(true);
    expectNear(r.v.d - r.v.c, 3, 1e-6);
    expect(r.issues.filter((i) => i.code === 'NO_DC_PATH').map((i) => i.net).sort()).toEqual(['c', 'd']);
  });
});

describe('initial conditions entered on a part', () => {
  const rc = (ic: string): PartSpec[] => [V('V1', '5', 'a'), R('R1', '1k', 'a', 'c'), { type: 'capacitor', ref: 'C1', params: { C: '1u', ic }, pins: { '1': 'c', '2': '0' } }];
  const run = (ic: string) => runAnalysis({ reqId: 1, kind: 'tran', doc: docFrom(rc(ic)), settings: { tran: { tstop: 1e-3, tstep: 1e-6, uic: false } } }) as TranRes;
  it('the transient starts from the entered voltage and charges with τ = RC', () => {
    const r = run('0');
    expectNear(r.v.c[0], 0, 1e-4);
    expectNear(last(r.v.c), 5 * (1 - Math.exp(-1)), 5e-3);
    const s = run('2');
    expectNear(s.v.c[0], 2, 1e-4);
    expectNear(last(s.v.c), 5 - 3 * Math.exp(-1), 5e-3);
  });
  it('without an entered voltage it starts from the steady state', () => {
    expectNear(run('').v.c[0], 5, 1e-6);
  });
});

describe('digital engine', () => {
  const highShare = (duty: string) => {
    const sim = new DigitalSim(docFrom([{ type: 'logic.clock', ref: 'CLK', params: { freq: '1k', duty }, pins: { Y: 'y' } }, { type: 'logic.probe', ref: 'P', pins: { A: 'y' } }]), { startup: 0, delay: 'family' });
    const s = sim.sources.find((x) => x.kind === 'clock')!;
    return s.highPs! / s.periodPs!;
  };
  it('reads the duty cycle like the analog engine (“30%”, 0 → the 1 % limit)', () => {
    expectNear(highShare('30%'), 0.3, 1e-6);
    expectNear(highShare('30'), 0.3, 1e-6);
    expectNear(highShare('0'), 0.01, 1e-6);
  });
  it('a “500m” rail is 0.5 V, i.e. logic 0', () => {
    const r = runAnalysis({ reqId: 1, kind: 'digital', doc: docFrom([{ type: 'rail', ref: 'P1', params: { V: '500m', name: 'X' }, pins: { V: 'x' } }, { type: 'gate.buf', ref: 'G1', pins: { A: 'x', Y: 'y' } }]) });
    expect(r.kind === 'digital' && r.final.y).toBe(0);
  });
  it('rails “5” and “5000m” on one net are the same voltage, not a conflict', () => {
    const r = runAnalysis({ reqId: 1, kind: 'op', doc: docFrom([{ type: 'rail', ref: 'P1', params: { V: '5' }, pins: { V: 'x' } }, { type: 'rail', ref: 'P2', params: { V: '5000m' }, pins: { V: 'x' } }, R('R1', '1k', 'x', '0')]) });
    expect(r.issues.some((i) => i.code === 'RAIL_CONFLICT')).toBe(false);
    expect(r.ok).toBe(true);
  });
});

describe('counters', () => {
  /** drives a chip's behaviour directly: `step` applies input levels and evaluates once */
  const chip = (id: string) => {
    let prev: Record<string, L> = {};
    let cur: Record<string, L> = {};
    const s: ChipIO['s'] = {};
    const outs: Record<string, L> = {};
    const step = (levels: Record<string, L>) => {
      prev = Object.keys(cur).length ? cur : { ...levels };
      cur = { ...cur, ...levels };
      const io: ChipIO = {
        i: (n) => cur[n],
        p: (n) => prev[n],
        rise: (n) => prev[n] === 0 && cur[n] === 1,
        fall: (n) => prev[n] === 1 && cur[n] === 0,
        maybeRise: (n) => (prev[n] === 0 && cur[n] === 2) || (prev[n] === 2 && cur[n] === 1),
        maybeFall: (n) => (prev[n] === 1 && cur[n] === 2) || (prev[n] === 2 && cur[n] === 0),
        o: (n, v) => void (outs[n] = v),
        s,
        startup: 0,
      };
      CHIP_BY_ID[id].behavior(io);
      return outs;
    };
    return { step, outs };
  };
  it('74LS192 counts down from a loaded 12 through 11 and 10 to 9', () => {
    const c = chip('74LS192');
    const q = () => c.outs.QA + 2 * c.outs.QB + 4 * c.outs.QC + 8 * c.outs.QD;
    c.step({ CLR: 0, LOAD: 0, UP: 1, DOWN: 1, A: 0, B: 0, C: 1, D: 1 });
    c.step({ LOAD: 1 });
    const seen = [q()];
    for (let k = 0; k < 4; k++) {
      c.step({ DOWN: 0 });
      c.step({ DOWN: 1 });
      seen.push(q());
    }
    expect(seen).toEqual([12, 11, 10, 9, 8]);
  });
  it('CD4017B advances on a rising clock and on INH falling while the clock is high (clock = CLK·¬INH)', () => {
    const c = chip('CD4017B');
    const at = () => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].findIndex((k) => c.outs[`Q${k}`] === 1);
    c.step({ CLK: 0, INH: 0, RST: 0 });
    c.step({ CLK: 1 });
    expect(at()).toBe(1);
    c.step({ INH: 1 });
    expect(at()).toBe(1);
    c.step({ INH: 0 });
    expect(at()).toBe(2);
    c.step({ INH: 1 });
    c.step({ CLK: 0 });
    c.step({ CLK: 1 });
    expect(at()).toBe(2);
  });
});

describe('overloads reach the diagnosis', () => {
  const codes = (specs: PartSpec[], kind: 'op' | 'tran' = 'op') => {
    const doc = docFrom(specs);
    return diagnose({ doc, result: runAnalysis({ reqId: 1, kind, doc }) });
  };
  it('a short-circuited variable supply', () => {
    const f = codes([{ type: 'vps', ref: 'VPS', params: { vpos: '5', vneg: '-5', enabled: true }, pins: { '+': 'a', G: '0', '-': 'b' } }, R('R1', '1m', 'a', '0'), R('R2', '1k', 'b', '0')]);
    const s = f.filter((x) => x.code === 'SUPPLY_SHORTED');
    expect(s.map((x) => x.pins[0].pin)).toEqual(['+']);
    expect(s[0].severity).toBe('error');
  });
  it('an LED without a series resistor, in DC and with a running generator', () => {
    const led: PartSpec = { type: 'led', ref: 'D1', params: { model: 'LED_RED' }, pins: { A: 'a', K: '0' } };
    expect(codes([V('V1', '5', 'a'), led]).some((x) => x.code === 'LED_OVERCURRENT')).toBe(true);
    expect(codes([{ type: 'vsrc', ref: 'VS', params: { shape: 'square', amp: '2.5', offset: '2.5', freq: '1k' }, pins: { '+': 'a', '-': '0' } }, led], 'tran').some((x) => x.code === 'LED_OVERCURRENT')).toBe(true);
    expect(codes([V('V1', '5', 'v'), R('R1', '330', 'v', 'a'), led]).some((x) => x.code === 'LED_OVERCURRENT')).toBe(false);
  });
  it('an IC supply that is too low or too high is not called “no supply”', () => {
    const ic = (v: string) => codes([V('V1', v, 'vcc'), { type: 'ic.74LS00', ref: 'U1', pins: { '14': 'vcc', '7': '0', '1': '0', '2': '0' } }]).map((x) => x.code);
    expect(ic('4.4')).toContain('IC_LOW_SUPPLY');
    expect(ic('4.4')).not.toContain('IC_NO_SUPPLY');
    expect(ic('12')).toContain('IC_OVERVOLTAGE');
    expect(ic('5').filter((c) => /SUPPLY|OVERVOLTAGE/.test(c))).toEqual([]);
    expect(ic('0.5')).toContain('IC_NO_SUPPLY');
  });
  it('an unpowered IC is also reported while a generator runs', () => {
    const f = codes([{ type: 'vsrc', ref: 'VS', params: { shape: 'square', amp: '2.5', offset: '2.5', freq: '1k' }, pins: { '+': 'ck', '-': '0' } }, { type: 'ic.74LS04', ref: 'U1', pins: { '7': '0', '1': 'ck', '2': 'y' } }, R('R1', '1k', 'y', '0')], 'tran');
    expect(f.some((x) => x.code === 'IC_NO_SUPPLY')).toBe(true);
  });
});

describe('DC sweep points', () => {
  it('computes as many points as the analysis form accepts (2001), evenly spaced and with both ends', () => {
    const x = sweepValues(0, 10, 2001);
    expect(x).toHaveLength(2001);
    expect(x[0]).toBe(0);
    expect(x[2000]).toBe(10);
    expect(x[1]).toBeCloseTo(0.005, 12);
    expect(sweepValues(0, 1, 50000)).toHaveLength(MAX_SWEEP_POINTS);
  });
});
