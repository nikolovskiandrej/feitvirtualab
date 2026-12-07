// §14.2 — latches, flip-flops, counters (event timing in the mixed-signal transient engine),
// Schmitt-trigger hysteresis and the NE555 astable.
import { describe, it, expect } from 'vitest';
import { tran, op, expectNear, PartSpec } from './helpers';
import { sampleAt, crossings, periodic } from '../../src/measure/waveform';

const VDC = (ref: string, v: number, p: string, m = '0'): PartSpec => ({ type: 'vdc', ref, params: { V: String(v) }, pins: { '+': p, '-': m } });
const CLK = (ref: string, f: string, y: string): PartSpec => ({ type: 'logic.clock', ref, params: { freq: f, duty: '50' }, pins: { Y: y } });
const lvl = (v: number, vcc = 5) => (v > 0.7 * vcc ? 1 : v < 0.3 * vcc ? 0 : -1);

describe('CD4013B D flip-flop', () => {
  it('~Q → D toggles on every rising clock edge (startup Q = 0)', () => {
    const s = tran(
      [
        VDC('VDD', 5, 'VDD'),
        CLK('CK', '10k', 'clk'),
        // pins: 1 Q1, 2 ~Q1, 3 CK1, 4 R1, 5 D1, 6 S1, 7 VSS, 14 VDD
        { type: 'ic.CD4013B', ref: 'U1', pins: { '1': 'q', '2': 'qb', '3': 'clk', '4': '0', '5': 'qb', '6': '0', '7': '0', '8': '0', '9': '0', '10': '0', '11': '0', '14': 'VDD' } },
      ],
      { tstop: 1.2e-3, tstep: 1e-6 },
    );
    const q = s.v('q');
    // rising edges at 50 µs + k·100 µs; sample 25 µs after each
    for (let k = 0; k < 10; k++) {
      const t = 50e-6 + k * 100e-6 + 25e-6;
      expect(lvl(sampleAt(s.t, q, t)), `edge ${k + 1}`).toBe((k + 1) % 2);
    }
    // Q changes after the edge by the propagation delay (≈125 ns for the CD4000 family at 5 V)
    const first = crossings(s.t, q, 2.5).find((c) => c.dir === 1)!;
    expect(first.t - 50e-6).toBeGreaterThan(50e-9);
    expect(first.t - 50e-6).toBeLessThan(400e-9);
  });
  it('asynchronous set/reset: S=1 → Q=1, R=1 → Q=0, S=R=1 → Q = ~Q = 1 (TI SCHS023E)', () => {
    const run = (S: number, R: number) =>
      op([
        VDC('VDD', 5, 'VDD'),
        VDC('VS', S * 5, 's'),
        VDC('VR', R * 5, 'r'),
        { type: 'ic.CD4013B', ref: 'U1', pins: { '1': 'q', '2': 'qb', '3': '0', '4': 'r', '5': '0', '6': 's', '7': '0', '8': '0', '9': '0', '10': '0', '11': '0', '14': 'VDD' } },
      ]);
    let r = run(1, 0);
    expect([lvl(r.v('q')), lvl(r.v('qb'))]).toEqual([1, 0]);
    r = run(0, 1);
    expect([lvl(r.v('q')), lvl(r.v('qb'))]).toEqual([0, 1]);
    r = run(1, 1);
    expect([lvl(r.v('q')), lvl(r.v('qb'))]).toEqual([1, 1]);
  });
});

describe('74LS193 synchronous up/down counter', () => {
  it('counts up on rising UP edges; ~CO goes low at 15 while UP is low', () => {
    const s = tran(
      [
        VDC('VCC', 5, 'VCC'),
        CLK('CK', '10k', 'up'),
        // 1 B, 2 QB, 3 QA, 4 DOWN, 5 UP, 6 QC, 7 QD, 8 GND, 9 D, 10 C, 11 ~LOAD, 12 ~CO, 13 ~BO, 14 CLR, 15 A, 16 VCC
        {
          type: 'ic.74LS193',
          ref: 'U1',
          pins: { '1': '0', '2': 'qb', '3': 'qa', '4': 'VCC', '5': 'up', '6': 'qc', '7': 'qd', '8': '0', '9': '0', '10': '0', '11': 'VCC', '12': 'co', '13': 'bo', '14': '0', '15': '0', '16': 'VCC' },
        },
      ],
      { tstop: 2.0e-3, tstep: 1e-6 },
    );
    const lv = (net: string, t: number) => (sampleAt(s.t, s.v(net), t) > 2 ? 1 : sampleAt(s.t, s.v(net), t) < 0.8 ? 0 : -1);
    for (let k = 0; k < 18; k++) {
      const t = 50e-6 + k * 100e-6 + 25e-6; // high phase after edge k+1
      const count = lv('qa', t) + 2 * lv('qb', t) + 4 * lv('qc', t) + 8 * lv('qd', t);
      expect(count, `after edge ${k + 1}`).toBe((k + 1) % 16);
      // ~CO during the following LOW phase of UP
      const tLow = t + 50e-6;
      expect(lv('co', tLow), `~CO after edge ${k + 1}`).toBe((k + 1) % 16 === 15 ? 0 : 1);
    }
  });
});

describe('CD4017B decade counter', () => {
  it('one-hot outputs advance on rising edges; CO high for counts 0–4', () => {
    const s = tran(
      [
        VDC('VDD', 5, 'VDD'),
        CLK('CK', '10k', 'clk'),
        // 1 Q5 2 Q1 3 Q0 4 Q2 5 Q6 6 Q7 7 Q3 8 VSS 9 Q8 10 Q4 11 Q9 12 CO 13 INH 14 CLK 15 RST 16 VDD
        {
          type: 'ic.CD4017B',
          ref: 'U1',
          pins: { '1': 'q5', '2': 'q1', '3': 'q0', '4': 'q2', '5': 'q6', '6': 'q7', '7': 'q3', '8': '0', '9': 'q8', '10': 'q4', '11': 'q9', '12': 'co', '13': '0', '14': 'clk', '15': '0', '16': 'VDD' },
        },
      ],
      { tstop: 1.5e-3, tstep: 1e-6 },
    );
    for (let k = -1; k < 13; k++) {
      const t = k < 0 ? 25e-6 : 50e-6 + k * 100e-6 + 25e-6;
      const count = (k + 1) % 10;
      for (let j = 0; j < 10; j++) expect(lvl(sampleAt(s.t, s.v(`q${j}`), t)), `t=${t} Q${j}`).toBe(j === count ? 1 : 0);
      expect(lvl(sampleAt(s.t, s.v('co'), t))).toBe(count < 5 ? 1 : 0);
    }
  });
});

describe('74LS90 decade counter (QA → ~CKB, BCD)', () => {
  it('counts 0…9 on falling edges of CKA; reset inputs must be grounded (TTL inputs float high)', () => {
    const parts = (rTied: boolean): PartSpec[] => [
      VDC('VCC', 5, 'VCC'),
      CLK('CK', '10k', 'clk'),
      // 1 ~CKB 2 R01 3 R02 4 NC 5 VCC 6 R91 7 R92 8 QC 9 QB 10 GND 11 QD 12 QA 13 NC 14 ~CKA
      {
        type: 'ic.74LS90',
        ref: 'U1',
        pins: rTied
          ? { '1': 'qa', '2': '0', '3': '0', '5': 'VCC', '6': '0', '7': '0', '8': 'qc', '9': 'qb', '10': '0', '11': 'qd', '12': 'qa', '14': 'clk' }
          : { '1': 'qa', '5': 'VCC', '8': 'qc', '9': 'qb', '10': '0', '11': 'qd', '12': 'qa', '14': 'clk' },
      },
    ];
    const s = tran(parts(true), { tstop: 1.3e-3, tstep: 1e-6 });
    const lv = (net: string, t: number) => (sampleAt(s.t, s.v(net), t) > 2 ? 1 : 0);
    for (let k = 0; k < 12; k++) {
      const t = 100e-6 + k * 100e-6 + 25e-6; // after falling edge k+1
      const count = lv('qa', t) + 2 * lv('qb', t) + 4 * lv('qc', t) + 8 * lv('qd', t);
      expect(count, `after falling edge ${k + 1}`).toBe((k + 1) % 10);
    }
    // floating R0 and R9 inputs read HIGH on TTL → the counter is held (R9 sets 9 = 1001)
    const h = tran(parts(false), { tstop: 0.5e-3, tstep: 1e-6 });
    const lh = (net: string, t: number) => (sampleAt(h.t, h.v(net), t) > 2 ? 1 : 0);
    const t = 425e-6;
    expect(lh('qa', t) + 2 * lh('qb', t) + 4 * lh('qc', t) + 8 * lh('qd', t)).toBe(9);
  });
});

describe('Schmitt trigger and 555', () => {
  it('74HC14: switches at VT+ = 0.6·VCC on a rising input and VT− = 0.36·VCC on a falling input', () => {
    const s = tran(
      [
        VDC('VCC', 5, 'VCC'),
        { type: 'vsrc', ref: 'VI', params: { shape: 'triangle', amp: '2.5', offset: '2.5', freq: '1k' }, pins: { '+': 'in', '-': '0' } },
        { type: 'ic.74HC14', ref: 'U1', pins: { '1': 'in', '2': 'out', '7': '0', '14': 'VCC', '3': '0', '5': '0', '9': '0', '11': '0', '13': '0' } },
      ],
      { tstop: 3e-3, tstep: 1e-6 },
    );
    const out = s.v('out');
    const vin = s.v('in');
    const cr = crossings(s.t, out, 2.5);
    const falls = cr.filter((c) => c.dir === -1);
    const rises = cr.filter((c) => c.dir === 1);
    expect(falls.length).toBeGreaterThanOrEqual(2);
    expect(rises.length).toBeGreaterThanOrEqual(2);
    for (const c of falls) expectNear(sampleAt(s.t, vin, c.t), 3.0, 0.02, 0, 'VT+ (input rising)');
    for (const c of rises) expectNear(sampleAt(s.t, vin, c.t), 1.8, 0.02, 0, 'VT− (input falling)');
  });
  it('NE555 astable: RA = 1 kΩ, RB = 10 kΩ, C = 100 nF', () => {
    const s = tran(
      [
        VDC('VCC', 5, 'VCC'),
        // 1 GND 2 TRIG 3 OUT 4 RESET 5 CTRL 6 THRES 7 DISCH 8 VCC
        { type: 'timer555', ref: 'U1', pins: { '1': '0', '2': 'c', '3': 'out', '4': 'VCC', '6': 'c', '7': 'dis', '8': 'VCC' } },
        { type: 'resistor', ref: 'RA', params: { R: '1k' }, pins: { '1': 'VCC', '2': 'dis' } },
        { type: 'resistor', ref: 'RB', params: { R: '10k' }, pins: { '1': 'dis', '2': 'c' } },
        { type: 'capacitor', ref: 'C1', params: { C: '100n' }, pins: { '1': 'c', '2': '0' } },
      ],
      { tstop: 12e-3, tstep: 2e-6 },
    );
    // thresholds 2/3 and 1/3 VCC. Charge: tH = (RA+RB)·C·ln2.
    // Discharge: the DIS node is the 10 Ω switch in parallel with RA from VCC → Thevenin
    // Vth = 5·10/1010 = 49.5 mV, Rth = 9.90 Ω; C discharges through RB + Rth toward Vth:
    // tL = (RB + Rth)·C·ln((2/3·VCC − Vth)/(1/3·VCC − Vth))
    const tH = Math.LN2 * 11e3 * 100e-9;
    const Vth = (5 * 10) / 1010;
    const Rth = (10 * 1000) / 1010;
    const tL = (10e3 + Rth) * 100e-9 * Math.log((10 / 3 - Vth) / (5 / 3 - Vth));
    const win = s.t.map((t) => t);
    const k0 = win.findIndex((t) => t >= 3e-3);
    const per = periodic(s.t.subarray(k0), s.v('out').subarray(k0));
    expect(per).not.toBeNull();
    expectNear(per!.freq, 1 / (tH + tL), 0, 0.01, 'frequency');
    expectNear(per!.duty, tH / (tH + tL), 0.01, 0, 'duty');
    // capacitor swings between 1/3 and 2/3 VCC
    const vc = Array.from(s.v('c').subarray(k0));
    expectNear(Math.max(...vc), 10 / 3, 0.03, 0, 'upper threshold');
    expectNear(Math.min(...vc), 5 / 3, 0.03, 0, 'lower threshold');
  });
});

describe('Static (DC) bench mode: live edits continue the digital state', () => {
  it('pressing a pushbutton on CD4017 CLK advances one step per press across rebuilds', async () => {
    const { docFrom } = await import('./helpers');
    const { buildCircuit, carryState, mapInitialGuess } = await import('../../src/sim/build');
    const { runOp } = await import('../../src/sim/engine');
    const mk = (pressed: boolean) =>
      docFrom([
        VDC('VDD', 5, 'VDD'),
        { type: 'pushbutton', ref: 'S1', params: { closed: pressed }, pins: { '1': 'VDD', '2': 'clk' } },
        { type: 'resistor', ref: 'RPD', params: { R: '10k' }, pins: { '1': 'clk', '2': '0' } },
        {
          type: 'ic.CD4017B',
          ref: 'U1',
          pins: { '1': 'q5', '2': 'q1', '3': 'q0', '4': 'q2', '5': 'q6', '6': 'q7', '7': 'q3', '8': '0', '9': 'q8', '10': 'q4', '11': 'q9', '12': 'co', '13': '0', '14': 'clk', '15': '0', '16': 'VDD' },
        },
      ]);
    let prevBuilt: ReturnType<typeof buildCircuit> | null = null;
    let prevX: Float64Array | null = null;
    const seq = [false, true, false, true, false, true, true, false];
    const counts: number[] = [];
    for (const pressed of seq) {
      const b = buildCircuit(mk(pressed));
      carryState(prevBuilt, b);
      const r = runOp(b.circuit, mapInitialGuess(prevBuilt && prevX ? { circuit: prevBuilt.circuit, x: prevX } : null, b.circuit));
      expect(r.ok).toBe(true);
      const hot = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((j) => r.nodeVoltages[`q${j}`] > 2.5);
      expect(hot.length).toBe(1);
      counts.push(hot[0]);
      prevBuilt = b;
      prevX = r.x;
    }
    // rising edges at presses 2, 4, 6 (press 7 holds the button: no new edge)
    expect(counts).toEqual([0, 1, 1, 2, 2, 3, 3, 3]);
  });
});
