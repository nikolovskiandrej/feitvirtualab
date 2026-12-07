// Measurement uncertainty (GUM-style) for the Measurements in Electrical Engineering course.
// Type A: statistics of repeated readings. Type B: from specifications / resolution.

export interface TypeA {
  n: number;
  mean: number;
  /** experimental standard deviation s (n−1) */
  s: number;
  /** standard uncertainty of the mean u_A = s/√n */
  uA: number;
  dof: number;
}

export function typeA(readings: number[]): TypeA {
  const n = readings.length;
  if (n === 0) return { n, mean: NaN, s: NaN, uA: NaN, dof: 0 };
  const mean = readings.reduce((a, b) => a + b, 0) / n;
  if (n === 1) return { n, mean, s: NaN, uA: NaN, dof: 0 };
  const ss = readings.reduce((a, b) => a + (b - mean) ** 2, 0);
  const s = Math.sqrt(ss / (n - 1));
  return { n, mean, s, uA: s / Math.sqrt(n), dof: n - 1 };
}

export type Distribution = 'rectangular' | 'triangular' | 'normal' | 'u-shaped';

/** standard uncertainty from a half-width a (or expanded U with factor k for normal) */
export function typeB(halfWidth: number, dist: Distribution = 'rectangular', k = 2): number {
  switch (dist) {
    case 'rectangular':
      return halfWidth / Math.sqrt(3);
    case 'triangular':
      return halfWidth / Math.sqrt(6);
    case 'u-shaped':
      return halfWidth / Math.SQRT2;
    case 'normal':
      return halfWidth / k;
  }
}

/** instrument accuracy ±(pct % of reading + counts × resolution) as a half-width */
export function specHalfWidth(reading: number, pctOfReading: number, counts: number, resolution: number, pctOfRange = 0, range = 0): number {
  return (Math.abs(reading) * pctOfReading) / 100 + counts * resolution + (range * pctOfRange) / 100;
}

/** resolution of a digital display: half-width = resolution/2 */
export function resolutionHalfWidth(resolution: number): number {
  return resolution / 2;
}

export function combine(...u: number[]): number {
  return Math.sqrt(u.reduce((a, b) => a + b * b, 0));
}

/** Welch–Satterthwaite effective degrees of freedom; Infinity entries for type B components */
export function effectiveDof(components: Array<{ u: number; dof: number }>): number {
  const uc = combine(...components.map((c) => c.u));
  let den = 0;
  for (const c of components) if (Number.isFinite(c.dof) && c.dof > 0) den += c.u ** 4 / c.dof;
  return den === 0 ? Infinity : uc ** 4 / den;
}

/** two-sided Student t for 95.45 % (k≈2) coverage, tabulated (GUM Table G.2) */
export function tFactor95(dof: number): number {
  const table: Array<[number, number]> = [
    [1, 13.97],
    [2, 4.53],
    [3, 3.31],
    [4, 2.87],
    [5, 2.65],
    [6, 2.52],
    [7, 2.43],
    [8, 2.37],
    [9, 2.32],
    [10, 2.28],
    [15, 2.18],
    [20, 2.13],
    [30, 2.09],
    [50, 2.05],
    [100, 2.025],
  ];
  if (!Number.isFinite(dof) || dof > 100) return 2;
  for (let i = 0; i < table.length; i++) {
    const [d, t] = table[i];
    if (dof <= d) {
      if (i === 0 || dof === d) return t;
      const [d0, t0] = table[i - 1];
      return t0 + ((t - t0) * (dof - d0)) / (d - d0);
    }
  }
  return 2;
}

/** round U to 2 significant digits and the value to the same decimal place */
export function formatWithUncertainty(value: number, U: number): { value: string; U: string; decimals: number } {
  if (!(U > 0) || !Number.isFinite(U)) return { value: String(value), U: '—', decimals: 0 };
  const e = Math.floor(Math.log10(U));
  const decimals = Math.max(0, -(e - 1));
  const scale = 10 ** (e - 1);
  const Ur = Math.ceil(U / scale - 1e-9) * scale; // round uncertainty up
  return { value: value.toFixed(decimals), U: Ur.toFixed(decimals), decimals };
}
