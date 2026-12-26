// Kirchhoff's current law and the power balance hold for the currents the program REPORTS (meters, the Inspector and
// the plots read them), for every component of the catalog: each part is connected through random resistors to a
// ±5 V supply and a sine source, and the currents of all parts are summed at every net.
import { describe, it, expect } from 'vitest';
import { COMPONENTS } from '../../src/catalog/components';
import { runAnalysis, OpRes, PhasorRes, TranRes } from '../../src/sim/run';
import { docFrom, PartSpec } from './helpers';

const rng = (seed: number) => () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

function around(type: string, trial: number) {
  const def = COMPONENTS.find((c) => c.type === type)!;
  const rnd = rng(trial * 7919 + type.length * 131 + 1);
  const pins = def.pins(Object.fromEntries(def.params.map((p) => [p.key, p.default])));
  const specs: PartSpec[] = [
    { type: 'ground', ref: 'G', pins: { G: '0' } },
    { type: 'vdc', ref: 'VP', params: { V: '5' }, pins: { '+': 'vp', '-': '0' } },
    { type: 'vdc', ref: 'VN', params: { V: '-5' }, pins: { '+': 'vn', '-': '0' } },
    { type: 'vsrc', ref: 'VS', params: { shape: 'sine', amp: '1', offset: '1', freq: '1k' }, pins: { '+': 'vs', '-': '0' } },
  ];
  const map: Record<string, string> = {};
  pins.forEach((p, k) => {
    map[p.id] = `n${k}`;
    const up = p.role === 'power' || p.id === 'V+';
    const down = p.role === 'ground' || p.id === 'GND';
    const net = up ? 'vp' : down ? '0' : p.id === 'V-' ? 'vn' : ['0', 'vp', 'vs'][Math.floor(rnd() * 3)];
    specs.push({ type: 'resistor', ref: `R${k}`, params: { R: up || down || p.id === 'V-' ? '1' : String(Math.round(500 + rnd() * 5000)) }, pins: { '1': map[p.id], '2': net } });
  });
  specs.push({ type, ref: 'X', pins: map });
  return docFrom(specs);
}

/** per net (without ground): the sum of the currents into all parts and the largest single current */
function residuals<T>(i: Record<string, Record<string, T>>, pinNet: Record<string, Record<string, string>>, n: number, at: (x: T, k: number) => number): string[] {
  const sum = new Map<string, Float64Array>();
  const big = new Map<string, number>();
  for (const [pid, pins] of Object.entries(i))
    for (const [pin, c] of Object.entries(pins)) {
      const net = pinNet[pid][pin];
      if (net === '0') continue;
      const s = sum.get(net) ?? sum.set(net, new Float64Array(n)).get(net)!;
      for (let k = 0; k < n; k++) {
        const x = at(c, k);
        s[k] += x;
        big.set(net, Math.max(big.get(net) ?? 0, Math.abs(x)));
      }
    }
  const bad: string[] = [];
  for (const [net, s] of sum) {
    const e = s.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    if (e > 1e-3 * big.get(net)! + 1e-8) bad.push(`${net}: ${e.toExponential(2)} A left of ${big.get(net)!.toExponential(2)} A`);
  }
  return bad;
}

describe('KCL and power balance of the reported currents', () => {
  for (const type of COMPONENTS.map((c) => c.type).filter((t) => t !== 'ground' && t !== 'rail'))
    it(type, () => {
      for (const trial of [0, 1]) {
        const doc = around(type, trial);
        const o = runAnalysis({ reqId: 1, kind: 'op', doc }) as OpRes;
        expect(o.ok, o.error).toBe(true);
        expect(residuals(o.i, o.pinNet, 1, (x) => x), `op ${trial}`).toEqual([]);
        const p = Object.values(o.power);
        const total = p.reduce((a, b) => a + b, 0);
        expect(Math.abs(total), `power ${trial}`).toBeLessThan(1e-3 * Math.max(...p.map(Math.abs)) + 1e-8);
        const t = runAnalysis({ reqId: 1, kind: 'tran', doc, settings: { tran: { tstop: 2e-3, tstep: 1e-5, uic: false } } }) as TranRes;
        expect(t.ok, t.error).toBe(true);
        expect(residuals(t.i, t.pinNet, t.time.length, (x, k) => x[k]), `tran ${trial}`).toEqual([]);
        const f = runAnalysis({ reqId: 1, kind: 'phasor', doc, settings: { phasor: { freq: 1000, rms: false } } }) as PhasorRes;
        expect(f.ok, f.error).toBe(true);
        expect(residuals(f.i, f.pinNet, 2, (x, k) => (k ? x.im : x.re)), `phasor ${trial}`).toEqual([]);
      }
    });
});
