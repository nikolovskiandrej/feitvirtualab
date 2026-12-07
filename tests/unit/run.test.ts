// Analysis runner + virtual meter readings: results are tied to document revisions and come from the
// same engine paths the UI uses. Expected values are hand-derived (comments).
import { describe, it, expect } from 'vitest';
import { docFrom } from './helpers';
import { runAnalysis, OpRes, TranRes, PhasorRes, SweepRes, DigitalRes } from '../../src/sim/run';

describe('runAnalysis', () => {
  const divider = () =>
    docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'top', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'top', '2': 'mid' } },
      { type: 'resistor', ref: 'R2', params: { R: '1k' }, pins: { '1': 'mid', '2': '0' } },
    ]);
  it('OP result carries revision, voltages, pin currents and absorbed power with sign convention', () => {
    const doc = divider();
    doc.revision = 7;
    const r = runAnalysis({ reqId: 1, kind: 'op', doc }) as OpRes;
    expect(r.ok).toBe(true);
    expect(r.revision).toBe(7);
    expect(r.v.mid).toBeCloseTo(5, 9);
    expect(r.i.p_R1['1']).toBeCloseTo(5e-3, 12); // 5 mA into R1 pin 1
    expect(r.power.p_R1).toBeCloseTo(25e-3, 12); // 25 mW absorbed
    expect(r.power.p_V1).toBeCloseTo(-50e-3, 12); // source delivers 50 mW
  });
  it('DMM: DCV with 10 MΩ loading, ideal when loading is off; open leads are reported', () => {
    const doc = divider();
    doc.parts.push(...docFrom([{ type: 'dmm', ref: 'DMM1', params: { mode: 'DCV' }, pins: { V: 'mid', COM: '0' } }]).parts);
    // re-create with labels: use docFrom for the whole set instead
    const d2 = docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'top', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '1Meg' }, pins: { '1': 'top', '2': 'mid' } },
      { type: 'resistor', ref: 'R2', params: { R: '1Meg' }, pins: { '1': 'mid', '2': '0' } },
      { type: 'dmm', ref: 'DMM1', params: { mode: 'DCV', loading: true }, pins: { V: 'mid', COM: '0' } },
      { type: 'dmm', ref: 'DMM2', params: { mode: 'DCV' }, pins: { V: 'mid' } },
    ]);
    const r = runAnalysis({ reqId: 2, kind: 'op', doc: d2 }) as OpRes;
    // 1 MΩ ∥ 10 MΩ = 909.09 kΩ → 10·0.90909/(1 + 0.90909) = 4.7619 V
    expect(r.meters.p_DMM1.value!).toBeCloseTo(4.761905, 5);
    expect(r.meters.p_DMM2.status).toBe('open');
    d2.parts.find((p) => p.ref === 'DMM1')!.params.loading = false;
    const r2 = runAnalysis({ reqId: 3, kind: 'op', doc: d2 }) as OpRes;
    expect(r2.meters.p_DMM1.value!).toBeCloseTo(5, 9);
  });
  it('DMM: Ω on a de-energised network; refuses a powered circuit; diode test ~0.6 V', () => {
    // 1k + (2k ∥ 2k) = 2 kΩ between a and 0
    const net = docFrom([
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'a', '2': 'b' } },
      { type: 'resistor', ref: 'R2', params: { R: '2k' }, pins: { '1': 'b', '2': '0' } },
      { type: 'resistor', ref: 'R3', params: { R: '2k' }, pins: { '1': 'b', '2': '0' } },
      { type: 'dmm', ref: 'DMM1', params: { mode: 'OHM' }, pins: { V: 'a', COM: '0' } },
    ]);
    const r = runAnalysis({ reqId: 4, kind: 'op', doc: net }) as OpRes;
    expect(r.meters.p_DMM1.status).toBe('ok');
    expect(r.meters.p_DMM1.value!).toBeCloseTo(2000, 6);
    // 100 kΩ selects the 10 µA range
    const big = docFrom([
      { type: 'resistor', ref: 'R1', params: { R: '100k' }, pins: { '1': 'a', '2': '0' } },
      { type: 'dmm', ref: 'DMM1', params: { mode: 'OHM' }, pins: { V: 'a', COM: '0' } },
    ]);
    const rb = runAnalysis({ reqId: 5, kind: 'op', doc: big }) as OpRes;
    expect(rb.meters.p_DMM1.value!).toBeCloseTo(100e3, 3);
    expect(rb.meters.p_DMM1.detail).toBe('I_TEST=0.00001');
    // open leads → OL
    const open = docFrom([{ type: 'dmm', ref: 'DMM1', params: { mode: 'OHM' }, pins: { V: 'a', COM: '0' } }, { type: 'resistor', ref: 'R9', params: { R: '1k' }, pins: { '1': 'a', '2': 'x' } }]);
    expect((runAnalysis({ reqId: 6, kind: 'op', doc: open }) as OpRes).meters.p_DMM1.status).toBe('OL');
    // powered
    const pw = docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '5' }, pins: { '+': 'a', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'a', '2': '0' } },
      { type: 'dmm', ref: 'DMM1', params: { mode: 'OHM' }, pins: { V: 'a', COM: '0' } },
    ]);
    expect((runAnalysis({ reqId: 7, kind: 'op', doc: pw }) as OpRes).meters.p_DMM1.status).toBe('powered');
    const dio = docFrom([
      { type: 'diode', ref: 'D1', params: { model: '1N4001' }, pins: { A: 'a', K: '0' } },
      { type: 'dmm', ref: 'DMM1', params: { mode: 'DIODE' }, pins: { V: 'a', COM: '0' } },
    ]);
    const rd = runAnalysis({ reqId: 8, kind: 'op', doc: dio }) as OpRes;
    expect(rd.meters.p_DMM1.value!).toBeGreaterThan(0.45);
    expect(rd.meters.p_DMM1.value!).toBeLessThan(0.8);
  });
  it('bench mode runs a transient when a generator is on and measures over the window', () => {
    const doc = docFrom([
      { type: 'fgen', ref: 'FG1', params: { shape: 'sine', freq: '1k', vpp: '4', offset: '1', zout: '50' }, pins: { '+': 'in', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '950' }, pins: { '1': 'in', '2': '0' } },
      { type: 'dmm', ref: 'DMM1', params: { mode: 'ACV', loading: false }, pins: { V: 'in', COM: '0' } },
      { type: 'dmm', ref: 'DMM2', params: { mode: 'DCV', loading: false }, pins: { V: 'in', COM: '0' } },
    ]);
    const r = runAnalysis({ reqId: 9, kind: 'bench', doc }) as TranRes;
    expect(r.kind).toBe('tran');
    // divider 950/(950+50) = 0.95: AC amplitude 2·0.95 = 1.9 V peak → 1.3435 Vrms; DC 0.95 V
    expect(r.meters.p_DMM1.value!).toBeCloseTo(1.9 / Math.SQRT2, 2);
    expect(r.meters.p_DMM2.value!).toBeCloseTo(0.95, 2);
    doc.parts.find((p) => p.ref === 'FG1')!.params.enabled = false;
    const off = runAnalysis({ reqId: 10, kind: 'bench', doc }) as OpRes;
    expect(off.kind).toBe('op');
    expect(off.meters.p_DMM1.value).toBe(0);
  });
  it('wattmeter in phasor mode gives P = ½Re(U·I*) for R–L load (independent: P = I_rms²·R)', () => {
    // 10 V peak, 50 Hz; R = 3 Ω, X_L = 4 Ω → |Z| = 5, I = 2 A peak → P = ½·2²·3 = 6 W
    const L = 4 / (2 * Math.PI * 50);
    const doc = docFrom([
      { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '10', freq: '50', offset: '0' }, pins: { '+': 'a', '-': '0' } },
      { type: 'meter.w', ref: 'W1', pins: { 'I+': 'a', 'I-': 'b', 'V+': 'b', 'V-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '3' }, pins: { '1': 'b', '2': 'c' } },
      { type: 'inductor', ref: 'L1', params: { L: String(L) }, pins: { '1': 'c', '2': '0' } },
      { type: 'meter.v', ref: 'VM1', params: { mode: 'AC' }, pins: { '+': 'b', '-': '0' } },
    ]);
    doc.analysis.phasor.freq = 50;
    const r = runAnalysis({ reqId: 11, kind: 'phasor', doc }) as PhasorRes;
    expect(r.meters.p_W1.value!).toBeCloseTo(6, 9);
    expect(r.meters.p_VM1.value!).toBeCloseTo(10 / Math.SQRT2, 9);
  });
  it('DC sweep of a source value traces a diode clamp with region states', () => {
    const doc = docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '0' }, pins: { '+': 'in', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'in', '2': 'out' } },
      { type: 'diode', ref: 'D1', params: { model: '1N4001' }, pins: { A: 'out', K: '0' } },
    ]);
    doc.analysis.dc = { source: 'V1', param: 'V', start: -5, stop: 5, points: 51 };
    const r = runAnalysis({ reqId: 12, kind: 'dcsweep', doc }) as SweepRes;
    expect(r.ok).toBe(true);
    expect(r.x.length).toBe(51);
    expect(r.v.out[0]).toBeCloseTo(-5, 3); // reverse: diode off, no drop across R
    expect(r.v.out[50]).toBeGreaterThan(0.6);
    expect(r.v.out[50]).toBeLessThan(0.85);
    expect(r.states.p_D1[0]).not.toBe(r.states.p_D1[50]);
  });
  it('digital run returns traces, probe names and final values', () => {
    const doc = docFrom([
      { type: 'logic.in', ref: 'I1', params: { name: 'A', value: '1' }, pins: { Y: 'a' } },
      { type: 'gate.not', ref: 'G1', pins: { A: 'a', Y: 'y' } },
      { type: 'logic.probe', ref: 'P1', params: { name: 'Y' }, pins: { A: 'y' } },
    ]);
    const r = runAnalysis({ reqId: 13, kind: 'digital', doc }) as DigitalRes;
    expect(r.ok).toBe(true);
    expect(r.final.y).toBe(0);
    expect(r.probes[0]).toEqual({ part: 'p_P1', name: 'Y', net: 'y' });
  });
  it('build errors surface as a failed result, never as plausible numbers', () => {
    const doc = docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '5' }, pins: { '+': 'a', '-': '0' } },
      { type: 'vdc', ref: 'V2', params: { V: '3' }, pins: { '+': 'a', '-': '0' } },
    ]);
    const r = runAnalysis({ reqId: 14, kind: 'op', doc }) as OpRes;
    expect(r.ok).toBe(false);
    expect(r.error).toBe('VSOURCE_LOOP');
    expect(Object.keys(r.v)).toEqual([]);
  });
});
