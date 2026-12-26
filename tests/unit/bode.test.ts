// The −3 dB frequencies shown under the Bode plot, against the closed forms of the classic filters.
import { describe, expect, it } from 'vitest';
import { cutoffs } from '../../src/measure/bode';
import { mean, rms, waveStats } from '../../src/measure/waveform';

const freq = Float64Array.from({ length: 301 }, (_, i) => 10 ** (i / 50)); // 1 Hz … 1 MHz, 50 per decade
const db = (h: (f: number) => number) => Float64Array.from(freq, (f) => 20 * Math.log10(h(f)));
const near = (a: number, b: number) => expect(Math.abs(a / b - 1)).toBeLessThan(0.01);

describe('−3 dB frequencies', () => {
  it('low-pass: one frequency, below the gain at low frequencies', () => {
    const r = cutoffs(freq, db((f) => 5 / Math.hypot(1, f / 1591.5)));
    expect(r).toHaveLength(1);
    near(r[0], 1591.5);
  });
  it('high-pass: relative to the gain at high frequencies (it was not shown at all)', () => {
    const r = cutoffs(freq, db((f) => f / 1591.5 / Math.hypot(1, f / 1591.5)));
    expect(r).toHaveLength(1);
    near(r[0], 1591.5);
  });
  it('band-pass: both edges, relative to the maximum (it showed a frequency far outside the band)', () => {
    const f0 = 10_000;
    const Q = 4;
    const r = cutoffs(freq, db((f) => 1 / Math.hypot(1, Q * (f / f0 - f0 / f))));
    expect(r).toHaveLength(2);
    const w = Math.sqrt(1 + 1 / (4 * Q * Q));
    near(r[0], f0 * (w - 1 / (2 * Q)));
    near(r[1], f0 * (w + 1 / (2 * Q)));
  });
  it('coupling capacitor and gain-bandwidth limit: an amplifier has a lower and an upper frequency', () => {
    const r = cutoffs(freq, db((f) => (10 * (f / 20)) / Math.hypot(1, f / 20) / Math.hypot(1, f / 100_000)));
    expect(r).toHaveLength(2);
    near(r[0], 20);
    near(r[1], 100_000);
  });
  it('a resonant low-pass keeps its reference at low frequencies', () => {
    const f0 = 1000;
    const r = cutoffs(freq, db((f) => 1 / Math.hypot(1 - (f / f0) ** 2, f / f0 / 3)));
    expect(r).toHaveLength(1);
    // |H|² = 1/2 → x⁴ − (2 − 1/9)x² − 1 = 0
    const b = 2 - 1 / 9;
    near(r[0], f0 * Math.sqrt((b + Math.sqrt(b * b + 4)) / 2));
  });
  it('a flat response has none', () => {
    expect(cutoffs(freq, db(() => 2))).toEqual([]);
  });
});

describe('measurements of a periodic waveform', () => {
  it('mean and RMS are taken over whole periods, whatever part of the last period the window cuts', () => {
    const n = 5301;
    const t = Float64Array.from({ length: n }, (_, i) => i * 1e-6); // 5.3 ms of a 1 kHz sine
    const y = Float64Array.from(t, (x) => Math.sin(2 * Math.PI * 1000 * x));
    const s = waveStats(t, y);
    expect(Math.abs(s.avg)).toBeLessThan(1e-3);
    expect(Math.abs(s.rms - Math.SQRT1_2)).toBeLessThan(1e-3);
    // over the cut window both are off (mean (1 − cos 0.6π)/(10.6π) = 0.039, RMS 0.7102), so this case tells them apart
    expect(mean(t, y)).toBeCloseTo((1 - Math.cos(0.6 * Math.PI)) / (10.6 * Math.PI), 4);
    expect(rms(t, y)).toBeCloseTo(0.7102, 3);
  });
});
