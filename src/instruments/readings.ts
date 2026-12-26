// Virtual meter readings derived from analysis results (DMM, voltmeter, ammeter, wattmeter).
// The same functions serve the 2D instrument panels, the 3D bench and lesson checks.
import { CircuitDoc } from '../circuit/doc';
import type { Built } from '../sim/build';
import type { OpRes, TranRes, PhasorRes } from '../sim/run';
import { Cx, cabs, cmul, cconj, csub } from '../core/complex';
import { mean, meanProduct, periodic, rms } from '../measure/waveform';

export type MeterStatus = 'ok' | 'OL' | 'open' | 'powered' | 'needs-tran' | 'error';

export interface MeterReading {
  part: string;
  type: 'dmm' | 'meter.v' | 'meter.a' | 'meter.w';
  mode: string;
  /** SI value, null when no valid reading exists */
  value: number | null;
  unit: 'V' | 'A' | 'Ω' | 'W';
  status: MeterStatus;
  /** what the value is based on */
  basis: 'op' | 'window' | 'phasor' | 'ohm-test';
  detail?: string;
}

/** NI ELVIS II DMM input limits (User Manual 374629C p. 2-2): 60 VDC / 20 Vrms */
export const DMM_LIMITS = { dcv: 60, acv: 20 };
/** auto-ranging ohmmeter: test current per range and the range's upper limit (compliance 2 V) */
const OHM_RANGES: Array<[number, number]> = [
  [1e-3, 2e3],
  [10e-6, 200e3],
  [0.1e-6, 20e6],
];

type AnyRes = OpRes | TranRes | PhasorRes;
type Probe = () => (dmmId: string, testCurrent: number) => { v: number; ok: boolean };

interface Access {
  /** DC value of node voltage difference / current, or null */
  dcV(a: string, b: string): number | null;
  acV(a: string, b: string): number | null;
  dcI(part: string, pin: string): number | null;
  acI(part: string, pin: string): number | null;
  power(part: string, vp: string, vm: string, ip: string): number | null;
  maxAbsV(a: string, b: string): number | null;
  basis: MeterReading['basis'];
}

/** The part of a transient run a meter averages over: whole periods, ending with the run. A meter integrates much longer
 *  than a scope screen lasts, so its reading must not depend on the time base. The slowest source gives the period;
 *  a signal slower than that (a counter's output) or without a source (an oscillator) gives its own. A screen shorter
 *  than one period takes the missing part from the settling time before it. */
function wholePeriods(t: Float64Array, y: Float64Array | null, t0: number, period?: number): [number, number] {
  const t1 = t[t.length - 1];
  if (y) {
    let a = 0;
    while (a < t.length - 1 && t[a] < t0) a++;
    const own = periodic(t.subarray(a), y.subarray(a));
    if (own && (!period || own.period > 1.5 * period)) return [own.t0, own.t1];
  }
  if (period) {
    const from = t1 - Math.max(1, Math.floor((t1 - t0) / period + 1e-6)) * period;
    if (from >= -1e-9 * period) return [Math.max(0, from), t1];
  }
  return [t0, t1];
}

function access(res: AnyRes, pn: Record<string, Record<string, string>>, period?: number): Access {
  if (res.kind === 'op') {
    const v = (n: string) => res.v[n] ?? 0;
    return {
      dcV: (a, b) => v(a) - v(b),
      acV: () => 0,
      dcI: (p, pin) => res.i[p]?.[pin] ?? null,
      acI: () => 0,
      power: (p, vp, vm, ip) => (v(vp) - v(vm)) * (res.i[p]?.[ip] ?? 0),
      maxAbsV: (a, b) => Math.abs(v(a) - v(b)),
      basis: 'op',
    };
  }
  if (res.kind === 'tran') {
    const t = res.time;
    const t0 = res.t0;
    const t1 = t[t.length - 1];
    const diff = (a: string, b: string): Float64Array | null => {
      const va = res.v[a];
      const vb = res.v[b];
      if (!va || !vb) return null;
      const out = new Float64Array(va.length);
      for (let k = 0; k < out.length; k++) out[k] = va[k] - vb[k];
      return out;
    };
    const dcOf = (y: Float64Array) => mean(t, y, ...wholePeriods(t, y, t0, period));
    const acOf = (y: Float64Array) => {
      const w = wholePeriods(t, y, t0, period);
      const m = mean(t, y, ...w);
      const r = rms(t, y, ...w);
      return Math.sqrt(Math.max(0, r * r - m * m));
    };
    return {
      dcV: (a, b) => {
        const d = diff(a, b);
        return d ? dcOf(d) : null;
      },
      acV: (a, b) => {
        const d = diff(a, b);
        return d ? acOf(d) : null;
      },
      dcI: (p, pin) => {
        const y = res.i[p]?.[pin];
        return y ? dcOf(y) : null;
      },
      acI: (p, pin) => {
        const y = res.i[p]?.[pin];
        return y ? acOf(y) : null;
      },
      power: (p, vp, vm, ip) => {
        const d = diff(vp, vm);
        const y = res.i[p]?.[ip];
        return d && y ? meanProduct(t, d, y, ...wholePeriods(t, d, t0, period)) : null;
      },
      maxAbsV: (a, b) => {
        const d = diff(a, b);
        if (!d) return null;
        let m = 0;
        for (let k = 0; k < d.length; k++) if (t[k] >= t0) m = Math.max(m, Math.abs(d[k]));
        return m;
      },
      basis: 'window',
    };
  }
  // phasor: peak phasors (sine reference); AC readings are RMS = |U|/√2, DC is not part of a phasor solve
  const pv = (n: string): Cx => res.v[n] ?? { re: 0, im: 0 };
  void pn;
  return {
    dcV: () => null,
    acV: (a, b) => cabs(csub(pv(a), pv(b))) / Math.SQRT2,
    dcI: () => null,
    acI: (p, pin) => {
      const c = res.i[p]?.[pin];
      return c ? cabs(c) / Math.SQRT2 : null;
    },
    power: (p, vp, vm, ip) => {
      const u = csub(pv(vp), pv(vm));
      const i = res.i[p]?.[ip];
      return i ? 0.5 * cmul(u, cconj(i)).re : null;
    },
    maxAbsV: (a, b) => cabs(csub(pv(a), pv(b))),
    basis: 'phasor',
  };
}

/** @param period period of the slowest source of a transient run (s), if it has one */
export function meterReadings(doc: CircuitDoc, b: Built, res: AnyRes, probe: Probe, period?: number): Record<string, MeterReading> {
  const out: Record<string, MeterReading> = {};
  if (!res.ok) return out;
  const pn = b.netlist.pinNet;
  const acc = access(res, pn, period);
  for (const part of doc.parts) {
    // a lead counts as connected only if its net reaches ground or another part
    const n: Record<string, string> = {};
    for (const [pin, net] of Object.entries(pn[part.id] ?? {})) {
      const N = b.netlist.netByName.get(net);
      if (N && (N.ground || N.pins.some((q) => q.partId !== part.id))) n[pin] = net;
    }
    const mk = (r: Omit<MeterReading, 'part' | 'type' | 'basis'> & { basis?: MeterReading['basis'] }): MeterReading => ({
      part: part.id,
      type: part.type as MeterReading['type'],
      basis: r.basis ?? acc.basis,
      ...r,
    });
    if (part.type === 'dmm') {
      const mode = String(part.params.mode ?? 'DCV');
      if (mode === 'DCV' || mode === 'ACV') {
        if (!n.V || !n.COM) {
          out[part.id] = mk({ mode, value: null, unit: 'V', status: 'open' });
          continue;
        }
        const v = mode === 'DCV' ? acc.dcV(n.V, n.COM) : acc.acV(n.V, n.COM);
        if (v === null) out[part.id] = mk({ mode, value: null, unit: 'V', status: 'needs-tran' });
        else if (Math.abs(v) > (mode === 'DCV' ? DMM_LIMITS.dcv : DMM_LIMITS.acv)) out[part.id] = mk({ mode, value: null, unit: 'V', status: 'OL', detail: 'INPUT_LIMIT' });
        else out[part.id] = mk({ mode, value: v, unit: 'V', status: 'ok' });
      } else if (mode === 'DCA' || mode === 'ACA') {
        if (!n.A || !n.COM) {
          out[part.id] = mk({ mode, value: null, unit: 'A', status: 'open' });
          continue;
        }
        const i = mode === 'DCA' ? acc.dcI(part.id, 'A') : acc.acI(part.id, 'A');
        out[part.id] = i === null ? mk({ mode, value: null, unit: 'A', status: 'needs-tran' }) : mk({ mode, value: i, unit: 'A', status: 'ok' });
      } else if (mode === 'OHM' || mode === 'DIODE') {
        const unit = mode === 'OHM' ? 'Ω' : 'V';
        if (!n.V || !n.COM) {
          out[part.id] = mk({ mode, value: null, unit, status: 'open', basis: 'ohm-test' });
          continue;
        }
        const live = acc.maxAbsV(n.V, n.COM);
        if (live !== null && live > 0.02) {
          out[part.id] = mk({ mode, value: null, unit, status: 'powered', basis: 'ohm-test', detail: `${live.toFixed(3)} V` });
          continue;
        }
        const p = probe();
        if (mode === 'DIODE') {
          const r = p(part.id, 1e-3);
          if (!r.ok) out[part.id] = mk({ mode, value: null, unit, status: 'error', basis: 'ohm-test' });
          else if (r.v > 2) out[part.id] = mk({ mode, value: null, unit, status: 'OL', basis: 'ohm-test' });
          else out[part.id] = mk({ mode, value: r.v, unit, status: 'ok', basis: 'ohm-test', detail: 'I_TEST=1mA' });
          continue;
        }
        let done = false;
        for (const [it, rmax] of OHM_RANGES) {
          const r = p(part.id, it);
          if (!r.ok) {
            out[part.id] = mk({ mode, value: null, unit, status: 'error', basis: 'ohm-test' });
            done = true;
            break;
          }
          const R = r.v / it;
          if (R <= rmax) {
            out[part.id] = mk({ mode, value: R, unit, status: 'ok', basis: 'ohm-test', detail: `I_TEST=${it}` });
            done = true;
            break;
          }
        }
        if (!done) out[part.id] = mk({ mode, value: null, unit, status: 'OL', basis: 'ohm-test' });
      }
    } else if (part.type === 'meter.v') {
      const mode = String(part.params.mode ?? 'DC');
      if (!n['+'] || !n['-']) {
        out[part.id] = mk({ mode, value: null, unit: 'V', status: 'open' });
        continue;
      }
      const v = mode === 'AC' ? acc.acV(n['+'], n['-']) : acc.dcV(n['+'], n['-']);
      out[part.id] = mk({ mode, value: v, unit: 'V', status: v === null ? 'needs-tran' : 'ok' });
    } else if (part.type === 'meter.a') {
      const mode = String(part.params.mode ?? 'DC');
      if (!n['+'] || !n['-']) {
        out[part.id] = mk({ mode, value: null, unit: 'A', status: 'open' });
        continue;
      }
      const i = mode === 'AC' ? acc.acI(part.id, '+') : acc.dcI(part.id, '+');
      out[part.id] = mk({ mode, value: i, unit: 'A', status: i === null ? 'needs-tran' : 'ok' });
    } else if (part.type === 'meter.w') {
      if (!n['I+'] || !n['I-'] || !n['V+'] || !n['V-']) {
        out[part.id] = mk({ mode: 'P', value: null, unit: 'W', status: 'open' });
        continue;
      }
      const p = acc.power(part.id, n['V+'], n['V-'], 'I+');
      out[part.id] = mk({ mode: 'P', value: p, unit: 'W', status: p === null ? 'needs-tran' : 'ok' });
    }
  }
  return out;
}
