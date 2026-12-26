// Source waveforms used by independent sources and the virtual function generator.
// Amplitude semantics are explicit: `amp` is always the PEAK amplitude (Vp) of the AC part;
// UI layers convert from Vpp or Vrms and label the convention.

export type WaveShape = 'dc' | 'sine' | 'square' | 'triangle' | 'sawtooth' | 'pulse' | 'pwl' | 'step';

export interface Waveform {
  shape: WaveShape;
  /** DC value for 'dc'; DC offset for periodic shapes. */
  offset: number;
  /** Peak amplitude of the AC part (V or A). */
  amp: number;
  freq: number;
  /** Phase in degrees (sine: sin(ωt + φ); other shapes: time shift of φ/360 period). */
  phase: number;
  /** Duty cycle 0..1 for square/pulse. */
  duty: number;
  /** pulse/step: low and high levels, delay, rise, fall, width, period */
  v1?: number;
  v2?: number;
  delay?: number;
  rise?: number;
  fall?: number;
  width?: number;
  period?: number;
  /** piecewise linear points [t, v] */
  points?: Array<[number, number]>;
  /** small-signal AC stimulus magnitude/phase (AC analysis), independent of the time waveform */
  acMag?: number;
  acPhase?: number;
  /** output enabled (generators); a disabled source is 0 V/0 A */
  enabled?: boolean;
}

export const dcWave = (v: number): Waveform => ({ shape: 'dc', offset: v, amp: 0, freq: 0, phase: 0, duty: 0.5 });

export function sineWave(amp: number, freq: number, offset = 0, phase = 0): Waveform {
  return { shape: 'sine', offset, amp, freq, phase, duty: 0.5 };
}

/** Edge time used for "ideal" square/pulse edges so the integrator sees a finite slope. */
export function edgeTime(w: Waveform): number {
  if (w.shape === 'pulse') return Math.max(w.rise ?? 0, 1e-12);
  const T = w.freq > 0 ? 1 / w.freq : 1;
  return Math.min(T * 1e-4, 1e-7);
}

/** Value of the waveform at time t (t ≥ 0). */
export function waveValue(w: Waveform, t: number): number {
  if (w.enabled === false) return 0;
  switch (w.shape) {
    case 'dc':
      return w.offset;
    case 'step': {
      const d = w.delay ?? 0;
      const tr = Math.max(w.rise ?? 1e-9, 1e-12);
      const a = w.v1 ?? 0;
      const b = w.v2 ?? w.offset;
      if (t <= d) return a;
      if (t >= d + tr) return b;
      return a + ((b - a) * (t - d)) / tr;
    }
    case 'sine':
      return w.offset + w.amp * Math.sin(2 * Math.PI * w.freq * t + (w.phase * Math.PI) / 180);
    case 'square':
    case 'triangle':
    case 'sawtooth': {
      if (w.freq <= 0) return w.offset;
      const T = 1 / w.freq;
      let u = (t / T + w.phase / 360) % 1;
      if (u < 0) u += 1;
      if (w.shape === 'square') {
        const e = edgeTime(w) / T;
        const d = Math.min(Math.max(w.duty, 0.001), 0.999);
        // rising edge centred at u=0, falling edge at u=d; linear edges of width e
        if (u < e / 2) return w.offset + w.amp * (u / (e / 2) - 0); // 0 → +amp at start: smooth ramp from 0
        if (u < d - e / 2) return w.offset + w.amp;
        if (u < d + e / 2) return w.offset + w.amp * (1 - (2 * (u - (d - e / 2))) / e);
        if (u < 1 - e / 2) return w.offset - w.amp;
        return w.offset - w.amp + w.amp * ((u - (1 - e / 2)) / (e / 2));
      }
      if (w.shape === 'triangle') {
        // starts at offset, rises to +amp at T/4, falls to −amp at 3T/4 (sine-like phase)
        let v: number;
        if (u < 0.25) v = 4 * u;
        else if (u < 0.75) v = 2 - 4 * u;
        else v = 4 * u - 4;
        return w.offset + w.amp * v;
      }
      // sawtooth: ramps −amp → +amp over the period
      return w.offset + w.amp * (2 * u - 1);
    }
    case 'pulse': {
      const v1 = w.v1 ?? 0;
      const v2 = w.v2 ?? 1;
      const td = w.delay ?? 0;
      const tr = Math.max(w.rise ?? 1e-9, 1e-12);
      const tf = Math.max(w.fall ?? 1e-9, 1e-12);
      const pw = w.width ?? 0.5e-3;
      const per = w.period ?? 1e-3;
      if (t < td) return v1;
      let tt = (t - td) % per;
      if (tt < tr) return v1 + ((v2 - v1) * tt) / tr;
      tt -= tr;
      if (tt < pw) return v2;
      tt -= pw;
      if (tt < tf) return v2 + ((v1 - v2) * tt) / tf;
      return v1;
    }
    case 'pwl': {
      const p = w.points ?? [];
      if (p.length === 0) return 0;
      if (t <= p[0][0]) return p[0][1];
      for (let i = 1; i < p.length; i++) {
        if (t <= p[i][0]) {
          const [t0, v0] = p[i - 1];
          const [t1, v1] = p[i];
          return t1 === t0 ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
        }
      }
      return p[p.length - 1][1];
    }
  }
}

/** Quiescent value: the DC offset of a periodic shape (its phase does not move the bias point), otherwise the value at t = 0. */
export function waveBias(w: Waveform): number {
  if (w.enabled === false) return 0;
  return w.shape === 'sine' || w.shape === 'square' || w.shape === 'triangle' || w.shape === 'sawtooth' ? w.offset : waveValue(w, 0);
}

/** Breakpoints (corners) of the waveform in [t0, t1]. Sorted, may contain duplicates. */
export function waveBreakpoints(w: Waveform, t0: number, t1: number): number[] {
  const out: number[] = [];
  if (w.enabled === false) return out;
  const push = (t: number) => {
    if (t > t0 && t <= t1) out.push(t);
  };
  switch (w.shape) {
    case 'dc':
    case 'sine':
      return out;
    case 'step': {
      const d = w.delay ?? 0;
      push(d);
      push(d + Math.max(w.rise ?? 1e-9, 1e-12));
      return out;
    }
    case 'square':
    case 'triangle':
    case 'sawtooth': {
      if (w.freq <= 0) return out;
      const T = 1 / w.freq;
      const shift = (w.phase / 360) * T;
      const e = edgeTime(w);
      const d = Math.min(Math.max(w.duty, 0.001), 0.999);
      const marks =
        w.shape === 'square'
          ? [-e / 2, e / 2, d * T - e / 2, d * T + e / 2]
          : w.shape === 'triangle'
            ? [0.25 * T, 0.75 * T]
            : [0, 1e-12];
      const kStart = Math.floor((t0 + shift) / T) - 1;
      const kEnd = Math.ceil((t1 + shift) / T) + 1;
      if (kEnd - kStart > 200000) return out; // bounded
      for (let k = kStart; k <= kEnd; k++) for (const m of marks) push(k * T + m - shift);
      out.sort((a, b) => a - b);
      return out;
    }
    case 'pulse': {
      const td = w.delay ?? 0;
      const tr = Math.max(w.rise ?? 1e-9, 1e-12);
      const tf = Math.max(w.fall ?? 1e-9, 1e-12);
      const pw = w.width ?? 0.5e-3;
      const per = w.period ?? 1e-3;
      push(td);
      const kStart = Math.max(0, Math.floor((t0 - td) / per) - 1);
      const kEnd = Math.ceil((t1 - td) / per) + 1;
      if (kEnd - kStart > 200000) return out;
      for (let k = kStart; k <= kEnd; k++) {
        const b = td + k * per;
        push(b);
        push(b + tr);
        push(b + tr + pw);
        push(b + tr + pw + tf);
      }
      out.sort((a, b) => a - b);
      return out;
    }
    case 'pwl':
      for (const [t] of w.points ?? []) push(t);
      return out;
  }
}

/** Natural maximum time step to resolve the waveform shape. */
export function waveMaxStep(w: Waveform): number {
  if (w.enabled === false) return Infinity;
  switch (w.shape) {
    case 'sine':
      return w.freq > 0 ? 1 / (w.freq * 60) : Infinity;
    case 'triangle':
    case 'sawtooth':
    case 'square':
      return w.freq > 0 ? 1 / (w.freq * 40) : Infinity;
    case 'pulse':
      return (w.period ?? 1e-3) / 40;
    default:
      return Infinity;
  }
}

/** Fundamental period if periodic (for scope/auto-timebase); 0 otherwise. */
export function wavePeriod(w: Waveform): number {
  if (w.shape === 'pulse') return w.period ?? 0;
  if (w.shape === 'dc' || w.shape === 'step' || w.shape === 'pwl') return 0;
  return w.freq > 0 ? 1 / w.freq : 0;
}

export function describeWave(w: Waveform): string {
  if (w.enabled === false) return 'исклучен';
  switch (w.shape) {
    case 'dc':
      return `DC ${w.offset} `;
    case 'sine':
    case 'square':
    case 'triangle':
    case 'sawtooth':
      return `${w.shape} ${w.amp} Vp, ${w.freq} Hz, offset ${w.offset}`;
    default:
      return w.shape;
  }
}
