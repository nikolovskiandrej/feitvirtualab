// Sinusoidal steady-state (phasor) analysis at one frequency.
//
// Convention (documented in the UI): a source u(t) = Um·sin(ωt + φ) is represented by the phasor
// Um∠φ (sine reference, peak amplitude). The UI may display RMS phasors (|U| = Um/√2) — that is a
// display scaling only; angles do not change.
import { ACCtx, Circuit, Device, Solver, collectOp } from './engine';
import { VoltageSource, CurrentSource } from './devices/basic';
import { Cx } from '../core/complex';

export interface PhasorResult {
  kind: 'phasor';
  ok: boolean;
  freq: number;
  /** node phasors (peak, sine reference) */
  v: Record<string, Cx>;
  /** device → current INTO the device at each pin (peak phasor) */
  i: Record<string, Cx[]>;
  warnings: Array<{ code: string; detail?: string }>;
  error?: string;
}

/** Generic AC pin currents: row of the device's own stamp times the solution. */
export function acPinCurrents(circuit: Circuit, x0: Float64Array, omega: number, re: Float64Array, im: Float64Array): Record<string, Cx[]> {
  const n = circuit.n;
  const ac = new ACCtx(n, x0);
  ac.omega = omega;
  const out: Record<string, Cx[]> = {};
  for (const d of circuit.devices) {
    ac.clear();
    d.stampAC(ac);
    out[d.id] = devicePinCurrents(d, ac, re, im);
  }
  return out;
}

function devicePinCurrents(d: Device, ac: ACCtx, re: Float64Array, im: Float64Array): Cx[] {
  const n = ac.n;
  const res: Cx[] = d.pins.map(() => ({ re: 0, im: 0 }));
  let sr = 0;
  let si = 0;
  let groundIdx = -1;
  const seen = new Set<number>();
  d.pins.forEach((p, k) => {
    if (p < 0) {
      groundIdx = k;
      return;
    }
    if (seen.has(p)) return; // pins tied together: total reported on the first
    seen.add(p);
    let ir = -ac.br[p];
    let ii = -ac.bi[p];
    const row = p * n;
    for (let j = 0; j < n; j++) {
      const ar = ac.Ar[row + j];
      const ai = ac.Ai[row + j];
      if (ar === 0 && ai === 0) continue;
      ir += ar * re[j] - ai * im[j];
      ii += ar * im[j] + ai * re[j];
    }
    res[k] = { re: ir, im: ii };
    sr += ir;
    si += ii;
  });
  if (groundIdx >= 0) res[groundIdx] = { re: -sr, im: -si };
  return res;
}

export function runPhasor(circuit: Circuit, freq: number): PhasorResult {
  const warnings: PhasorResult['warnings'] = [];
  const res: PhasorResult = { kind: 'phasor', ok: false, freq, v: {}, i: {}, warnings };
  if (!(freq > 0)) {
    res.error = 'Frequency must be > 0';
    return res;
  }
  // set excitation from sine sources; remember to restore
  const saved: Array<{ d: VoltageSource | CurrentSource; mag?: number; ph?: number }> = [];
  let excited = 0;
  for (const d of circuit.devices) {
    if (!(d instanceof VoltageSource) && !(d instanceof CurrentSource)) continue;
    const w = d.wave;
    saved.push({ d, mag: w.acMag, ph: w.acPhase });
    if (w.shape === 'sine' && w.enabled !== false && w.amp !== 0) {
      if (Math.abs(w.freq - freq) > 1e-9 * freq) {
        warnings.push({ code: 'PHASOR_OTHER_FREQUENCY', detail: d.id });
        w.acMag = 0;
      } else {
        w.acMag = w.amp;
        w.acPhase = w.phase;
        excited++;
      }
    } else {
      if (w.shape !== 'dc' && w.shape !== 'sine' && w.enabled !== false) warnings.push({ code: 'PHASOR_NONSINE_SOURCE', detail: d.id });
      w.acMag = 0;
    }
  }
  if (circuit.devices.some((d) => d.nonlinear)) warnings.push({ code: 'PHASOR_LINEARIZED' });
  if (excited === 0) warnings.push({ code: 'PHASOR_NO_SOURCE' });
  try {
    const s = new Solver(circuit);
    s.c.bias = true;
    const st = s.opSettled();
    collectOp(circuit, s, st);
    const x0 = new Float64Array(s.c.x);
    const omega = 2 * Math.PI * freq;
    const { re, im } = s.acSolve(x0, omega, () => {});
    res.v['0'] = { re: 0, im: 0 };
    circuit.nodeNames.forEach((nm, i) => (res.v[nm] = { re: re[i], im: im[i] }));
    res.i = acPinCurrents(circuit, x0, omega, re, im);
    res.ok = true;
  } catch (e) {
    res.error = e instanceof Error ? e.message : String(e);
  } finally {
    for (const s of saved) {
      s.d.wave.acMag = s.mag;
      s.d.wave.acPhase = s.ph;
    }
  }
  return res;
}
