// The −3 dB frequencies of a sampled magnitude response. The level they refer to is the gain in the pass band, not
// the gain at the first frequency of the sweep: a high-pass has its pass band at the end of the sweep, a band-pass at
// its maximum (two frequencies).

const DROP = 20 * Math.log10(Math.SQRT2); // 3.0103 dB

/** @param freq increasing frequencies; @param mag magnitude in dB */
export function cutoffs(freq: ArrayLike<number>, mag: ArrayLike<number>): number[] {
  const n = freq.length;
  if (n < 3) return [];
  let top = 0;
  for (let i = 1; i < n; i++) if (mag[i] > mag[top]) top = i;
  /** crossing of the level between samples i−1 and i, interpolated on the logarithmic frequency axis */
  const at = (i: number, level: number) => {
    const k = (mag[i - 1] - level) / (mag[i - 1] - mag[i]);
    return 10 ** (Math.log10(freq[i - 1]) + k * (Math.log10(freq[i]) - Math.log10(freq[i - 1])));
  };
  const falling = (from: number, level: number) => {
    for (let i = Math.max(1, from + 1); i < n; i++) if (mag[i - 1] >= level && mag[i] < level) return at(i, level);
    return null;
  };
  const rising = (from: number, level: number) => {
    for (let i = Math.min(n - 1, from); i > 0; i--) if (mag[i] >= level && mag[i - 1] < level) return at(i, level);
    return null;
  };
  // an end of the sweep lies in a pass band when the response is flat there (< 0.5 dB over a twentieth of the
  // sweep) and it is not a stop band (within 20 dB of the maximum)
  const m = Math.max(1, Math.round(n / 20));
  const flat = (a: number, b: number) => Math.abs(mag[a] - mag[b]) < 0.5 && mag[top] - mag[a] < 20;
  const low = flat(0, m);
  const high = flat(n - 1, n - 1 - m);
  const out = low || high ? [low ? falling(0, mag[0] - DROP) : null, high ? rising(n - 1, mag[n - 1] - DROP) : null] : [rising(top, mag[top] - DROP), falling(top, mag[top] - DROP)];
  return out.filter((f): f is number => f !== null).sort((a, b) => a - b);
}
