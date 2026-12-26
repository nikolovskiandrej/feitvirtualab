// Waveform measurements on non-uniformly sampled, piecewise-linear signals (simulation output).
// All integrals are exact for the piecewise-linear interpolation of the samples.

export type Arr = ArrayLike<number>;

function range(t: Arr, t0?: number, t1?: number): [number, number] {
  const n = t.length;
  let i0 = 0;
  let i1 = n - 1;
  if (t0 !== undefined) while (i0 < n - 1 && t[i0 + 1] <= t0) i0++;
  if (t1 !== undefined) while (i1 > 0 && t[i1 - 1] >= t1) i1--;
  return [i0, i1];
}

export function sampleAt(t: Arr, y: Arr, tq: number): number {
  const n = t.length;
  if (n === 0) return NaN;
  if (tq <= t[0]) return y[0];
  if (tq >= t[n - 1]) return y[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t[mid] <= tq) lo = mid;
    else hi = mid;
  }
  const dt = t[hi] - t[lo];
  if (dt <= 0) return y[hi];
  return y[lo] + ((y[hi] - y[lo]) * (tq - t[lo])) / dt;
}

/** clip the signal to [t0, t1] with interpolated end points */
export function window(t: Arr, y: Arr, t0: number, t1: number): { t: number[]; y: number[] } {
  const ot: number[] = [t0];
  const oy: number[] = [sampleAt(t, y, t0)];
  for (let i = 0; i < t.length; i++) {
    if (t[i] > t0 && t[i] < t1) {
      ot.push(t[i]);
      oy.push(y[i]);
    }
  }
  ot.push(t1);
  oy.push(sampleAt(t, y, t1));
  return { t: ot, y: oy };
}

export function vmax(y: Arr): number {
  let m = -Infinity;
  for (let i = 0; i < y.length; i++) if (y[i] > m) m = y[i];
  return m;
}
export function vmin(y: Arr): number {
  let m = Infinity;
  for (let i = 0; i < y.length; i++) if (y[i] < m) m = y[i];
  return m;
}
export function vpp(y: Arr): number {
  return vmax(y) - vmin(y);
}

/** time-weighted mean over [t0, t1] */
export function mean(t: Arr, y: Arr, t0 = t[0], t1 = t[t.length - 1]): number {
  const w = window(t, y, t0, t1);
  let s = 0;
  for (let i = 1; i < w.t.length; i++) s += 0.5 * (w.y[i] + w.y[i - 1]) * (w.t[i] - w.t[i - 1]);
  return s / (t1 - t0);
}

/** RMS over [t0, t1] (exact for linear segments) */
export function rms(t: Arr, y: Arr, t0 = t[0], t1 = t[t.length - 1]): number {
  const w = window(t, y, t0, t1);
  let s = 0;
  for (let i = 1; i < w.t.length; i++) {
    const a = w.y[i - 1];
    const b = w.y[i];
    s += ((a * a + a * b + b * b) / 3) * (w.t[i] - w.t[i - 1]);
  }
  return Math.sqrt(s / (t1 - t0));
}

/** mean of the product of two signals sampled on the same time base (average power) */
export function meanProduct(t: Arr, u: Arr, i: Arr, t0 = t[0], t1 = t[t.length - 1]): number {
  const [a, b] = range(t, t0, t1);
  let s = 0;
  for (let k = a + 1; k <= b; k++) {
    const ta = Math.max(t[k - 1], t0);
    const tb = Math.min(t[k], t1);
    if (tb <= ta) continue;
    const u0 = sampleAt(t, u, ta);
    const u1 = sampleAt(t, u, tb);
    const i0 = sampleAt(t, i, ta);
    const i1 = sampleAt(t, i, tb);
    // ∫ (u0 + du s)(i0 + di s) ds over [0,1]
    s += (u0 * i0 + (u0 * (i1 - i0) + i0 * (u1 - u0)) / 2 + ((u1 - u0) * (i1 - i0)) / 3) * (tb - ta);
  }
  return s / (t1 - t0);
}

/** time integral over [t0, t1] */
export function integral(t: Arr, y: Arr, t0 = t[0], t1 = t[t.length - 1]): number {
  return mean(t, y, t0, t1) * (t1 - t0);
}

export interface Crossing {
  t: number;
  dir: 1 | -1;
}

/** level crossings with hysteresis (Schmitt-style), interpolated */
export function crossings(t: Arr, y: Arr, level: number, hyst = 0): Crossing[] {
  const out: Crossing[] = [];
  const hi = level + hyst / 2;
  const lo = level - hyst / 2;
  let state: 0 | 1 | -1 = 0;
  for (let i = 0; i < y.length; i++) {
    if (state === 0) {
      state = y[i] >= level ? 1 : -1;
      continue;
    }
    if (state === -1 && y[i] >= hi) {
      // find the exact level crossing between i-1 and i (search back to the last sample below level)
      let k = i;
      while (k > 0 && y[k - 1] >= level) k--;
      const ta = t[k - 1] ?? t[k];
      const tb = t[k];
      const ya = y[k - 1] ?? y[k];
      const yb = y[k];
      out.push({ t: yb === ya ? tb : ta + ((level - ya) * (tb - ta)) / (yb - ya), dir: 1 });
      state = 1;
    } else if (state === 1 && y[i] <= lo) {
      let k = i;
      while (k > 0 && y[k - 1] <= level) k--;
      const ta = t[k - 1] ?? t[k];
      const tb = t[k];
      const ya = y[k - 1] ?? y[k];
      const yb = y[k];
      out.push({ t: yb === ya ? tb : ta + ((level - ya) * (tb - ta)) / (yb - ya), dir: -1 });
      state = -1;
    }
  }
  return out;
}

export interface PeriodicInfo {
  period: number;
  freq: number;
  duty: number;
  cycles: number;
  /** start/end of the last whole number of periods */
  t0: number;
  t1: number;
}

/** frequency and duty cycle from mid-level rising/falling crossings (needs ≥ 2 rising edges) */
export function periodic(t: Arr, y: Arr, level?: number, hystFrac = 0.1): PeriodicInfo | null {
  const mx = vmax(y);
  const mn = vmin(y);
  if (!(mx > mn)) return null;
  const lvl = level ?? (mx + mn) / 2;
  const cr = crossings(t, y, lvl, (mx - mn) * hystFrac);
  const rises = cr.filter((c) => c.dir === 1).map((c) => c.t);
  if (rises.length < 2) return null;
  const cycles = rises.length - 1;
  const period = (rises[rises.length - 1] - rises[0]) / cycles;
  // duty from the last full cycle
  const tr0 = rises[rises.length - 2];
  const tr1 = rises[rises.length - 1];
  const fall = cr.find((c) => c.dir === -1 && c.t > tr0 && c.t < tr1);
  const duty = fall ? (fall.t - tr0) / (tr1 - tr0) : NaN;
  return { period, freq: 1 / period, duty, cycles, t0: rises[0], t1: rises[rises.length - 1] };
}

export interface WaveStats {
  vpp: number;
  vmax: number;
  vmin: number;
  avg: number;
  rms: number;
  freq: number | null;
  duty: number | null;
}

/** what a scope reads from a trace. Mean and RMS of a periodic signal are taken over its whole periods: over a window
 *  that cuts the last one a pure sine would show a DC value (2.5 periods of 1 V: 0.13 V). */
export function waveStats(t: Arr, y: Arr): WaveStats {
  const p = periodic(t, y);
  const t0 = p ? p.t0 : t[0];
  const t1 = p ? p.t1 : t[t.length - 1];
  return { vpp: vpp(y), vmax: vmax(y), vmin: vmin(y), avg: mean(t, y, t0, t1), rms: rms(t, y, t0, t1), freq: p?.freq ?? null, duty: p ? p.duty : null };
}

/** 10–90 % rise time of the first rising edge after tFrom */
export function riseTime(t: Arr, y: Arr, low: number, high: number, tFrom = t[0]): number | null {
  const l10 = low + 0.1 * (high - low);
  const l90 = low + 0.9 * (high - low);
  const a = crossings(t, y, l10).find((c) => c.dir === 1 && c.t >= tFrom);
  if (!a) return null;
  const b = crossings(t, y, l90).find((c) => c.dir === 1 && c.t >= a.t);
  return b ? b.t - a.t : null;
}

/**
 * Fundamental component at frequency f over a whole number of periods ending at tEnd:
 * y ≈ A·sin(ωt + φ) + offset. Returns amplitude (peak) and phase in degrees (sine reference).
 */
export function fundamental(t: Arr, y: Arr, f: number, periods: number, tEnd = t[t.length - 1]): { amp: number; phaseDeg: number; offset: number } {
  const T = periods / f;
  const t0 = tEnd - T;
  const w = window(t, y, t0, tEnd);
  const om = 2 * Math.PI * f;
  // trapezoid on a fine uniform resample for the projection integrals
  const N = Math.max(2000, w.t.length * 4);
  let s = 0;
  let c = 0;
  let m = 0;
  for (let k = 0; k <= N; k++) {
    const tt = t0 + (T * k) / N;
    const v = sampleAt(w.t, w.y, tt);
    const wgt = k === 0 || k === N ? 0.5 : 1;
    s += wgt * v * Math.sin(om * tt);
    c += wgt * v * Math.cos(om * tt);
    m += wgt * v;
  }
  s *= 2 / N;
  c *= 2 / N;
  m /= N;
  // y = a sin + b cos = A sin(ωt + φ), a = A cos φ, b = A sin φ
  return { amp: Math.hypot(s, c), phaseDeg: (Math.atan2(c, s) * 180) / Math.PI, offset: m };
}

/** phase of b relative to a (degrees, wrapped to (−180, 180]) at frequency f */
export function phaseDifference(t: Arr, a: Arr, b: Arr, f: number, periods: number): number {
  const pa = fundamental(t, a, f, periods).phaseDeg;
  const pb = fundamental(t, b, f, periods).phaseDeg;
  let d = pb - pa;
  while (d <= -180) d += 360;
  while (d > 180) d -= 360;
  return d;
}

/** min/max envelope decimation for plotting: keeps extremes per bucket */
export function decimateMinMax(t: Arr, y: Arr, t0: number, t1: number, buckets: number): { t: Float64Array; y: Float64Array } {
  const n = t.length;
  if (n <= buckets * 2) return { t: Float64Array.from(t as ArrayLike<number>), y: Float64Array.from(y as ArrayLike<number>) };
  const ot: number[] = [];
  const oy: number[] = [];
  const bw = (t1 - t0) / buckets;
  let i = 0;
  while (i < n && t[i] < t0) i++;
  if (i > 0) {
    ot.push(t[i - 1]);
    oy.push(y[i - 1]);
  }
  for (let b = 0; b < buckets && i < n; b++) {
    const end = t0 + (b + 1) * bw;
    let iMin = -1;
    let iMax = -1;
    while (i < n && t[i] <= end) {
      if (iMin < 0 || y[i] < y[iMin]) iMin = i;
      if (iMax < 0 || y[i] > y[iMax]) iMax = i;
      i++;
    }
    if (iMin < 0) continue;
    const [p, q] = iMin < iMax ? [iMin, iMax] : [iMax, iMin];
    ot.push(t[p]);
    oy.push(y[p]);
    if (q !== p) {
      ot.push(t[q]);
      oy.push(y[q]);
    }
  }
  if (i < n) {
    ot.push(t[i]);
    oy.push(y[i]);
  }
  return { t: Float64Array.from(ot), y: Float64Array.from(oy) };
}
