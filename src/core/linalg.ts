// Dense LU solvers (real and complex) with partial pivoting.
// Circuit sizes in this app are small (< ~300 unknowns), so dense storage is predictable and fast enough.

export class SingularMatrixError extends Error {
  constructor(public readonly row: number) {
    super(`singular matrix at row ${row}`);
  }
}

/** In-place LU factorization of row-major n×n matrix `a`. Returns pivot permutation. */
export function luFactor(a: Float64Array, n: number, perm: Int32Array): void {
  for (let i = 0; i < n; i++) perm[i] = i;
  for (let k = 0; k < n; k++) {
    let p = k;
    let max = Math.abs(a[k * n + k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(a[i * n + k]);
      if (v > max) {
        max = v;
        p = i;
      }
    }
    if (max < 1e-300 || !Number.isFinite(max)) throw new SingularMatrixError(k);
    if (p !== k) {
      for (let j = 0; j < n; j++) {
        const t = a[k * n + j];
        a[k * n + j] = a[p * n + j];
        a[p * n + j] = t;
      }
      const t = perm[k];
      perm[k] = perm[p];
      perm[p] = t;
    }
    const pivot = a[k * n + k];
    for (let i = k + 1; i < n; i++) {
      const f = a[i * n + k] / pivot;
      if (f === 0) continue;
      a[i * n + k] = f;
      const ri = i * n;
      const rk = k * n;
      for (let j = k + 1; j < n; j++) a[ri + j] -= f * a[rk + j];
    }
  }
}

/** Solve using a factorization from luFactor. `b` is permuted copy target `x`. */
export function luSolve(lu: Float64Array, n: number, perm: Int32Array, b: Float64Array, x: Float64Array): void {
  for (let i = 0; i < n; i++) x[i] = b[perm[i]];
  for (let i = 0; i < n; i++) {
    let s = x[i];
    const ri = i * n;
    for (let j = 0; j < i; j++) s -= lu[ri + j] * x[j];
    x[i] = s;
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = x[i];
    const ri = i * n;
    for (let j = i + 1; j < n; j++) s -= lu[ri + j] * x[j];
    x[i] = s / lu[ri + i];
  }
}

/** Complex system: matrices stored as separate re/im arrays (row-major). Solves in place into xr/xi. */
export function complexSolve(
  ar: Float64Array,
  ai: Float64Array,
  n: number,
  br: Float64Array,
  bi: Float64Array,
  xr: Float64Array,
  xi: Float64Array,
): void {
  const perm = new Int32Array(n);
  for (let i = 0; i < n; i++) perm[i] = i;
  for (let k = 0; k < n; k++) {
    let p = k;
    let max = Math.hypot(ar[k * n + k], ai[k * n + k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.hypot(ar[i * n + k], ai[i * n + k]);
      if (v > max) {
        max = v;
        p = i;
      }
    }
    if (max < 1e-300 || !Number.isFinite(max)) throw new SingularMatrixError(k);
    if (p !== k) {
      for (let j = 0; j < n; j++) {
        let t = ar[k * n + j];
        ar[k * n + j] = ar[p * n + j];
        ar[p * n + j] = t;
        t = ai[k * n + j];
        ai[k * n + j] = ai[p * n + j];
        ai[p * n + j] = t;
      }
      let t = br[k];
      br[k] = br[p];
      br[p] = t;
      t = bi[k];
      bi[k] = bi[p];
      bi[p] = t;
      const tp = perm[k];
      perm[k] = perm[p];
      perm[p] = tp;
    }
    const pr = ar[k * n + k];
    const pi = ai[k * n + k];
    const den = pr * pr + pi * pi;
    for (let i = k + 1; i < n; i++) {
      const er = ar[i * n + k];
      const ei = ai[i * n + k];
      if (er === 0 && ei === 0) continue;
      // f = e / p
      const fr = (er * pr + ei * pi) / den;
      const fi = (ei * pr - er * pi) / den;
      for (let j = k + 1; j < n; j++) {
        const cr = ar[k * n + j];
        const ci = ai[k * n + j];
        ar[i * n + j] -= fr * cr - fi * ci;
        ai[i * n + j] -= fr * ci + fi * cr;
      }
      ar[i * n + k] = 0;
      ai[i * n + k] = 0;
      const ur = br[k];
      const ui = bi[k];
      br[i] -= fr * ur - fi * ui;
      bi[i] -= fr * ui + fi * ur;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let sr = br[i];
    let si = bi[i];
    for (let j = i + 1; j < n; j++) {
      const cr = ar[i * n + j];
      const ci = ai[i * n + j];
      sr -= cr * xr[j] - ci * xi[j];
      si -= cr * xi[j] + ci * xr[j];
    }
    const pr = ar[i * n + i];
    const pi = ai[i * n + i];
    const den = pr * pr + pi * pi;
    xr[i] = (sr * pr + si * pi) / den;
    xi[i] = (si * pr - sr * pi) / den;
  }
}
