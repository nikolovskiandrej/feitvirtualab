// Engineering notation as typed and shown in edit fields: what is shown must read back as the same number.
import { describe, it, expect } from 'vitest';
import { formatEng, formatEngExact, parseEng } from '../../src/core/units';

describe('engineering notation round trip', () => {
  it('accepts the minus sign the formatter prints', () => {
    expect(formatEng(-12, 'V', 4)).toBe('−12.00 V');
    expect(parseEng('−12.00', 'V')).toEqual({ ok: true, value: -12 });
    expect(parseEng('−4.7k')).toMatchObject({ ok: true, value: -4700 });
    expect(parseEng('–3,3')).toMatchObject({ ok: true, value: -3.3 });
  });

  it('shows the shortest exact form, never a rounded one', () => {
    expect(formatEngExact(159.15, 'Hz')).toBe('159.15 Hz');
    expect(formatEngExact(159.2, 'Hz')).toBe('159.2 Hz');
    expect(formatEngExact(1000)).toBe('1.000 k');
    expect(formatEngExact(5e-6, 's')).toBe('5.000 µs');
    expect(formatEngExact(5 * 1e-6, 's')).toBe('5.000 µs'); // 4.999…e-6 from “5u”
    expect(formatEngExact(-12.5, 'V')).toBe('−12.50 V');
    expect(formatEngExact(0.70710678, 'V')).toBe('707.10678 mV');
  });

  it('round-trips arbitrary values through what is shown', () => {
    for (const v of [159.15, 1 / 3, 2.2e-9, -9.0385, 4.7e3, 1e6, 123456.7, -0.000125, 50]) {
      const r = parseEng(formatEngExact(v).replace(/\s+/g, ''));
      expect(r.ok).toBe(true);
      expect(Math.abs(r.value - v)).toBeLessThanOrEqual(Math.abs(v) * 1e-6);
    }
  });
});
