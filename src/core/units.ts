// Engineering notation parsing/formatting.
// Convention (case-sensitive, as on schematics): m = milli, M = mega, "meg" = mega (SPICE habit),
// u or µ = micro, n = nano, p = pico, f = femto, k/K = kilo, G = giga, T = tera.
// Unit symbols after the prefix are allowed and ignored if they match the expected unit.

export interface ParseResult {
  ok: boolean;
  value: number;
  error?: string;
}

const PREFIX: Record<string, number> = {
  T: 1e12,
  G: 1e9,
  M: 1e6,
  meg: 1e6,
  Meg: 1e6,
  MEG: 1e6,
  k: 1e3,
  K: 1e3,
  '': 1,
  m: 1e-3,
  u: 1e-6,
  'µ': 1e-6,
  'μ': 1e-6,
  n: 1e-9,
  p: 1e-12,
  f: 1e-15,
};

const UNIT_WORDS = ['Ω', 'ohm', 'Ohm', 'R', 'F', 'H', 'V', 'A', 'Hz', 's', 'S', 'W', 'VA', 'var', '%', '°', 'deg', 'dB'];

/**
 * Parse values like "4.7k", "4k7", "1M", "1 MΩ", "100µF", "2.5 mA", "-12", "1e-3", "10meg".
 * Rejects empty strings, NaN, and trailing garbage.
 */
export function parseEng(input: string, expectedUnit?: string): ParseResult {
  if (typeof input !== 'string') return { ok: false, value: NaN, error: 'not a string' };
  // the minus sign the formatter prints (U+2212) and dashes pasted from documents read as a hyphen-minus
  let s = input.trim().replace(/,/g, '.').replace(/\s+/g, '').replace(/^[\u2212\u2012\u2013]/, '-');
  if (s.length === 0) return { ok: false, value: NaN, error: 'empty' };
  if (s.length > 40) return { ok: false, value: NaN, error: 'too long' };
  // "4k7" style (prefix used as decimal point)
  const infix = /^([+-]?\d+)(k|K|M|m|u|µ|μ|n|p|R)(\d+)(.*)$/.exec(s);
  if (infix) {
    const [, a, p, b, rest] = infix;
    const mult = p === 'R' ? 1 : PREFIX[p];
    const unitOk = rest === '' || isUnit(rest, expectedUnit);
    if (unitOk && mult !== undefined) {
      return { ok: true, value: parseFloat(`${a}.${b}`) * mult };
    }
  }
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(meg|Meg|MEG|[TGMkKmuµμnpf]?)(.*)$/.exec(s);
  if (!m) return { ok: false, value: NaN, error: 'not a number' };
  const num = parseFloat(m[1]);
  let prefix = m[2];
  let rest = m[3];
  // Ambiguity: "1m" could be milli or "1 m(eter)" — we always read milli. "1M" is mega.
  // A bare unit like "F" right after the number must not be read as a prefix ("1F" = 1 farad).
  if (prefix === 'f' && rest === '' && expectedUnit === 'F') {
    // lower-case f alone after a number is femto, keep
  }
  if (rest !== '' && !isUnit(rest, expectedUnit)) {
    // e.g. "10mF": prefix m, unit F — ok. "10Mohm" handled by isUnit.
    return { ok: false, value: NaN, error: `unknown unit "${rest}"` };
  }
  const mult = PREFIX[prefix];
  if (mult === undefined) return { ok: false, value: NaN, error: 'bad prefix' };
  const value = num * mult;
  if (!Number.isFinite(value)) return { ok: false, value: NaN, error: 'not finite' };
  return { ok: true, value };
}

const UNIT_ALIASES: Record<string, string[]> = {
  'Ω': ['Ω', 'ohm', 'Ohm', 'ohms', 'Ohms', 'R'],
  '°': ['°', 'deg'],
  Hz: ['Hz', 'hz', 'HZ'],
  V: ['V', 'v'],
  A: ['A'],
  F: ['F'],
  H: ['H'],
  s: ['s', 'sec'],
  S: ['S'],
  W: ['W'],
  '%': ['%'],
  dB: ['dB', 'db'],
};

/** A trailing unit must match the expected unit (or one of its aliases) when one is expected. */
function isUnit(rest: string, expected?: string): boolean {
  if (expected) return (UNIT_ALIASES[expected] ?? [expected]).includes(rest);
  return UNIT_WORDS.includes(rest) || Object.values(UNIT_ALIASES).some((a) => a.includes(rest));
}

const FMT_PREFIX: Array<[number, string]> = [
  [1e12, 'T'],
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
  [1e-15, 'f'],
];

/** Format with an SI prefix and a fixed number of significant digits. */
export function formatEng(value: number, unit = '', digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (!Number.isFinite(value)) return value > 0 ? `+∞ ${unit}`.trim() : `−∞ ${unit}`.trim();
  if (value === 0) return `0 ${unit}`.trim();
  const abs = Math.abs(value);
  // below a thousandth of the smallest prefix the value is numerical noise
  if (abs < FMT_PREFIX[FMT_PREFIX.length - 1][0] * 1e-3) return `0 ${unit}`.trim();
  let chosen = FMT_PREFIX[FMT_PREFIX.length - 1];
  for (const p of FMT_PREFIX) {
    if (abs >= p[0] * 0.9995) {
      chosen = p;
      break;
    }
  }
  const scaled = value / chosen[0];
  const s = toSig(scaled, digits);
  const sign = s.startsWith('-') ? '−' + s.slice(1) : s;
  return `${sign} ${chosen[1]}${unit}`.trim();
}

/**
 * The shortest engineering notation with at least `minDigits` significant digits that reads back (parseEng) as the
 * same number, so an edit field can show 159.15 Hz as typed instead of a rounded 159.2 Hz.
 */
export function formatEngExact(value: number, unit = '', minDigits = 4): string {
  if (!Number.isFinite(value)) return formatEng(value, unit, minDigits);
  for (let d = minDigits; d <= 9; d++) {
    const s = formatEng(value, unit, d);
    const r = parseEng(s.replace(/\s+/g, ''), unit || undefined);
    if (r.ok && Math.abs(r.value - value) <= Math.abs(value) * 1e-9) return s;
  }
  return formatEng(value, unit, 9);
}

function toSig(x: number, digits: number): string {
  const abs = Math.abs(x);
  if (abs === 0) return '0';
  const intDigits = Math.floor(Math.log10(abs)) + 1;
  const dec = Math.max(0, digits - intDigits);
  return x.toFixed(Math.min(dec, 6));
}

/** Fixed-resolution display like a meter: value rounded to `resolution` (e.g. 0.001 V). */
export function formatResolution(value: number, resolution: number, unit: string): string {
  if (!Number.isFinite(value)) return '—';
  const decimals = Math.max(0, Math.round(-Math.log10(resolution)));
  const v = Math.round(value / resolution) * resolution;
  const s = v.toFixed(decimals);
  return `${s.startsWith('-') ? '−' + s.slice(1) : s} ${unit}`;
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export const RAD2DEG = 180 / Math.PI;
export const DEG2RAD = Math.PI / 180;

/** Wrap a phase in degrees to (−180, 180]. */
export function wrapDeg(d: number): number {
  let x = ((d + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}
