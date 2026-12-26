// A multimeter averages over whole periods of the signal: its reading must not depend on how much of the signal the
// scope's time base happens to show.
import { describe, expect, it } from 'vitest';
import { docFrom } from './helpers';
import { runAnalysis, type TranRes } from '../../src/sim/run';

const doc = (freq: number, offset = 0) =>
  docFrom([
    { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: 1, freq, offset }, pins: { '+': 'in', '-': '0' } },
    { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'in', '2': '0' } },
    { type: 'dmm', ref: 'DMM1', params: { mode: 'DCV', loading: false }, pins: { V: 'in', COM: '0' } },
    { type: 'dmm', ref: 'DMM2', params: { mode: 'ACV', loading: false }, pins: { V: 'in', COM: '0' } },
  ]);

describe('DMM on an alternating voltage', () => {
  for (const [freq, window, what] of [
    [1300, 2e-3, '2.6 periods on the screen'],
    [1000, 1.5e-3, '1.5 periods on the screen'],
    [1000, 1e-4, 'a tenth of a period on the screen'],
    [50, 1e-3, 'a twentieth of a period on the screen'],
  ] as const)
    it(`DC part and RMS do not depend on the time base: ${what}`, () => {
      const d = doc(freq, 0.5);
      const res = runAnalysis({ reqId: 1, kind: 'bench', doc: d, window }) as TranRes;
      expect(res.ok).toBe(true);
      const by = (ref: string) => res.meters[`p_${ref}`].value!;
      expect(Math.abs(by('DMM1') - 0.5)).toBeLessThan(2e-3);
      expect(Math.abs(by('DMM2') / Math.SQRT1_2 - 1)).toBeLessThan(3e-3);
    });
});
