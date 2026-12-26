// Read-only helpers that turn an analysis result into what the views display: node voltages and pin currents at
// a time point (or the operating point), LED brightness, 7-segment digits, logic levels and device states.
// Every value shown in the schematic, on the board, in 3D and in the panels comes through these functions.
import type { AnalysisResult, OpRes, TranRes } from '../sim/run';
import { sampleAt, mean } from '../measure/waveform';
import type { Tr } from '../catalog/types';

export type Basis = 'op' | 'at-time' | 'average' | 'final' | 'none';

export function timeIndex(res: TranRes, t: number): number {
  const T = res.time;
  let lo = 0;
  let hi = T.length - 1;
  if (t <= T[0]) return 0;
  if (t >= T[hi]) return hi;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (T[m] <= t) lo = m;
    else hi = m;
  }
  return t - T[lo] < T[hi] - t ? lo : hi;
}

/** node voltage vs ground: OP value, value at time t, or the window average */
export function nodeV(res: AnalysisResult | null, net: string | null | undefined, t: number | null = null): number | null {
  if (!res || !res.ok || !net) return null;
  if (net === '0') return 0;
  if (res.kind === 'op') return res.v[net] ?? null;
  if (res.kind === 'tran') {
    const y = res.v[net];
    if (!y) return null;
    if (t !== null) return sampleAt(res.time, y, t);
    return mean(res.time, y, res.t0, res.time[res.time.length - 1]);
  }
  return null;
}

/** current into a part pin (A) */
export function pinI(res: AnalysisResult | null, part: string, pin: string, t: number | null = null): number | null {
  if (!res || !res.ok) return null;
  if (res.kind === 'op') return res.i[part]?.[pin] ?? null;
  if (res.kind === 'tran') {
    const y = res.i[part]?.[pin];
    if (!y) return null;
    if (t !== null) return sampleAt(res.time, y, t);
    return mean(res.time, y, res.t0, res.time[res.time.length - 1]);
  }
  return null;
}

/** current from which an LED is seen lit, and the smallest average that a flashing one needs (2 % of it is a glitch) */
const I_LIT = 0.5e-3;
const I_GLITCH = 0.02e-3;

/**
 * Magnitude of the current through a light-emitting part, or 0 when it is seen dark. In the average of a fast signal
 * (multiplexed LEDs) the eye sees flashes that are themselves bright enough: the part is lit, dimmed by their average.
 */
function glowCurrent(res: AnalysisResult | null, part: string, pin: string, t: number | null, sign: 1 | 0): number | null {
  const mag = (x: number) => (sign ? x : Math.abs(x));
  const avg = pinI(res, part, pin, t);
  if (avg === null) return null;
  const i = mag(avg);
  if (i > I_LIT) return i;
  if (t !== null || res?.kind !== 'tran' || i < I_GLITCH) return 0;
  const y = res.i[part][pin];
  for (let k = y.length - 1; k >= 0 && res.time[k] >= res.t0; k--) if (mag(y[k]) > I_LIT) return i;
  return 0;
}

/** LED brightness 0…1 (anode current relative to 10 mA); null when unknown */
export function ledLevel(res: AnalysisResult | null, part: string, t: number | null = null, pin = 'A'): number | null {
  const i = glowCurrent(res, part, pin, t, 1);
  return i === null || i === 0 ? i : Math.min(1, 0.25 + i / 13e-3);
}

const SEG_PINS: Record<string, string> = { a: '7', b: '6', c: '4', d: '2', e: '1', f: '9', g: '10', dp: '5' };

/** lit segments of a common-cathode SC56-11 display */
export function segmentsLit(res: AnalysisResult | null, part: string, t: number | null = null): Set<string> {
  const lit = new Set<string>();
  for (const [s, pin] of Object.entries(SEG_PINS)) {
    if (glowCurrent(res, part, pin, t, 0)) lit.add(s);
  }
  return lit;
}

export function logicLevel(v: number | null, vil = 0.8, vih = 2.0): 0 | 1 | null {
  if (v === null || !Number.isFinite(v)) return null;
  return v >= vih ? 1 : v <= vil ? 0 : null;
}

/** device state of a part at time t (tran) or at the operating point */
export function partState(res: AnalysisResult | null, part: string, t: number | null = null): string | null {
  if (!res || !res.ok) return null;
  if (res.kind === 'op') return (res as OpRes).parts[part]?.[0]?.state ?? null;
  if (res.kind === 'tran') {
    const s = (res as TranRes).states[part];
    if (!s || !s.length) return null;
    const k = t === null ? s.length - 1 : timeIndex(res, t);
    return s[Math.min(k, s.length - 1)] ?? null;
  }
  if (res.kind === 'dcsweep') return null;
  return null;
}

export const STATE_TEXT: Record<string, Tr> = {
  forward: { mk: 'проводи', en: 'conducting' },
  reverse: { mk: 'не проводи', en: 'reverse (off)' },
  off: { mk: 'не проводи', en: 'off' },
  breakdown: { mk: 'пробој', en: 'breakdown' },
  active: { mk: 'активна област', en: 'active' },
  saturation: { mk: 'заситување', en: 'saturation' },
  cutoff: { mk: 'закочен', en: 'cut-off' },
  triode: { mk: 'триодна област', en: 'triode' },
  linear: { mk: 'линеарно', en: 'linear' },
  'sat+': { mk: 'заситен (+)', en: 'saturated (+)' },
  'sat-': { mk: 'заситен (−)', en: 'saturated (−)' },
  unpowered: { mk: 'без напојување', en: 'unpowered' },
  powered: { mk: 'напојуван', en: 'powered' },
  'output-high': { mk: 'излез HIGH', en: 'output HIGH' },
  'output-low': { mk: 'излез LOW', en: 'output LOW' },
  'output-open': { mk: 'излез отворен', en: 'output open' },
  regulating: { mk: 'регулира', en: 'regulating' },
  dropout: { mk: 'пад под минимумот', en: 'dropout' },
  closed: { mk: 'затворен', en: 'closed' },
  open: { mk: 'отворен', en: 'open' },
};

/** time window of a transient result as displayed (bench runs exclude the settling pre-roll) */
export function tranWindow(res: TranRes): [number, number] {
  return [res.t0, res.time[res.time.length - 1]];
}
