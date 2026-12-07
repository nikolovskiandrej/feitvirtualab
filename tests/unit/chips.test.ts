// §14.2 — MUX/DEMUX/encoders/decoders, display decoder, comparators, adders (exact function tables
// written from the manufacturers' data sheets, independent of the chip behaviour code), plus
// open-collector / pull-up / contention / tri-state and the IC → resistor → LED path.
import { describe, it, expect } from 'vitest';
import { op, PartSpec } from './helpers';
import { CHIP_BY_ID } from '../../src/catalog/chips';
import { FAMILIES, FamilyId } from '../../src/catalog/families';

type Lv = 0 | 1 | 'Z';

interface ChipRun {
  v: (pin: string | number) => number;
  logic: (pin: string | number) => 0 | 1 | 'X';
  flags: string[];
  views: ReturnType<typeof op>;
}

/**
 * Put one chip on a 5 V (or vcc) supply, drive named inputs with ideal sources (0 V / VCC),
 * leave 'Z' inputs unconnected, optionally add extra parts on nets n<pin>.
 */
function runChip(chipId: string, inputs: Record<string, Lv>, o: { family?: FamilyId; vcc?: number; extra?: PartSpec[] } = {}): ChipRun {
  const def = CHIP_BY_ID[chipId];
  const vcc = o.vcc ?? 5;
  const pins: Record<string, string> = {};
  const specs: PartSpec[] = [];
  for (const p of def.pins) {
    if (p.role === 'vcc') pins[String(p.num)] = 'VCC';
    else if (p.role === 'gnd') pins[String(p.num)] = '0';
    else pins[String(p.num)] = `n${p.num}`;
  }
  specs.push({ type: `ic.${chipId}`, ref: 'U1', params: o.family ? { family: o.family } : {}, pins });
  specs.push({ type: 'vdc', ref: 'VS', params: { V: String(vcc) }, pins: { '+': 'VCC', '-': '0' } });
  let k = 0;
  for (const [name, val] of Object.entries(inputs)) {
    const p = findPin(chipId, name);
    if (val === 'Z') continue;
    specs.push({ type: 'vdc', ref: `VI${k++}`, params: { V: String(val ? vcc : 0) }, pins: { '+': `n${p.num}`, '-': '0' } });
  }
  for (const e of o.extra ?? []) specs.push(e);
  const s = op(specs);
  const fam = FAMILIES[o.family ?? def.family];
  const pinNum = (pin: string | number) => (typeof pin === 'number' ? pin : findPin(chipId, pin).num);
  const v = (pin: string | number) => s.v(`n${pinNum(pin)}`);
  return {
    v,
    logic: (pin) => {
      const x = v(pin);
      return x >= fam.vih(vcc) ? 1 : x <= fam.vil(vcc) ? 0 : 'X';
    },
    flags: s.r.info['p_U1'].flags ?? [],
    views: s,
  };
}

/** pin by name; a leading "~" addresses an active-low (barred) pin */
function findPin(chipId: string, name: string) {
  const def = CHIP_BY_ID[chipId];
  const bar = name.startsWith('~');
  const bare = bar ? name.slice(1) : name;
  const p = def.pins.find((x) => x.name === bare && !!x.bar === bar) ?? def.pins.find((x) => x.name === name);
  if (!p) throw new Error(`${chipId}: no pin ${name} (have ${def.pins.map((x) => (x.bar ? '~' : '') + x.name).join(' ')})`);
  return p;
}

const bits = (n: number, w: number) => Array.from({ length: w }, (_, i) => ((n >> i) & 1) as 0 | 1);

describe('74HC153 dual 4-input multiplexer (function table)', () => {
  it('selects I[S1S0] when ~E = 0 and outputs 0 when ~E = 1 — both halves, all selects', () => {
    for (let sel = 0; sel < 4; sel++)
      for (const data of [0b0001 << sel, 0b1111 ^ (1 << sel)]) {
        for (const en of [0, 1] as const) {
          const [s0, s1] = bits(sel, 2);
          const d = bits(data, 4);
          const r = runChip('74HC153', {
            '~1E': en,
            '~2E': en,
            S0: s0,
            S1: s1,
            '1I0': d[0],
            '1I1': d[1],
            '1I2': d[2],
            '1I3': d[3],
            '2I0': (1 - d[0]) as 0 | 1,
            '2I1': (1 - d[1]) as 0 | 1,
            '2I2': (1 - d[2]) as 0 | 1,
            '2I3': (1 - d[3]) as 0 | 1,
          });
          const exp1 = en ? 0 : d[sel];
          const exp2 = en ? 0 : 1 - d[sel];
          expect(r.logic('1Y'), `sel=${sel} data=${data} ~E=${en}`).toBe(exp1);
          expect(r.logic('2Y'), `sel=${sel} data=${data} ~E=${en}`).toBe(exp2);
        }
      }
  });
  it('physical pins: S0 is pin 14, S1 pin 2, 1Y pin 7, 2Y pin 9, VCC 16, GND 8', () => {
    const num = (n: string) => findPin('74HC153', n).num;
    expect([num('S0'), num('S1'), num('1Y'), num('2Y'), num('VCC'), num('GND'), num('~1E'), num('~2E')]).toEqual([14, 2, 7, 9, 16, 8, 1, 15]);
  });
});

describe('74LS139 dual 2-to-4 decoder (active-low outputs)', () => {
  it('exactly one output low when enabled; all high when disabled', () => {
    for (let a = 0; a < 4; a++)
      for (const en of [0, 1] as const) {
        const [A, B] = bits(a, 2);
        const r = runChip('74LS139', { '~1E': en, '1A': A, '1B': B, '~2E': en, '2A': A, '2B': B });
        for (let k = 0; k < 4; k++) {
          const exp = en === 0 && k === a ? 0 : 1;
          expect(r.logic(`~1Y${k}`), `a=${a} en=${en} k=${k}`).toBe(exp);
          expect(r.logic(`~2Y${k}`), `a=${a} en=${en} k=${k}`).toBe(exp);
        }
      }
  });
});

describe('74LS138 3-to-8 decoder', () => {
  it('enable G1·~G2A·~G2B and all 8 addresses', () => {
    for (let a = 0; a < 8; a++) {
      const [A, B, C] = bits(a, 3);
      const r = runChip('74LS138', { A, B, C, G1: 1, '~G2A': 0, '~G2B': 0 });
      for (let k = 0; k < 8; k++) expect(r.logic(`~Y${k}`)).toBe(k === a ? 0 : 1);
    }
    for (const [g1, g2a, g2b] of [
      [0, 0, 0],
      [1, 1, 0],
      [1, 0, 1],
    ] as const) {
      const r = runChip('74LS138', { A: 0, B: 0, C: 0, G1: g1, '~G2A': g2a, '~G2B': g2b });
      for (let k = 0; k < 8; k++) expect(r.logic(`~Y${k}`)).toBe(1);
    }
  });
});

describe('74LS151 8-to-1 multiplexer and 74LS148 priority encoder', () => {
  it('74LS151: Y = D[CBA], ~W = ¬Y, strobe forces Y = 0', () => {
    for (let a = 0; a < 8; a++) {
      const [A, B, C] = bits(a, 3);
      const data = 0b10110010;
      const D = bits(data, 8);
      const r = runChip('74LS151', { A, B, C, '~G': 0, D0: D[0], D1: D[1], D2: D[2], D3: D[3], D4: D[4], D5: D[5], D6: D[6], D7: D[7] });
      expect(r.logic('Y')).toBe(D[a]);
      expect(r.logic('~W')).toBe(1 - D[a]);
    }
    const r = runChip('74LS151', { A: 0, B: 0, C: 0, '~G': 1, D0: 1, D1: 1, D2: 1, D3: 1, D4: 1, D5: 1, D6: 1, D7: 1 });
    expect(r.logic('Y')).toBe(0);
    expect(r.logic('~W')).toBe(1);
  });
  it('74LS148: highest active (low) input wins, outputs active-low; GS/EO behaviour', () => {
    for (let hi = 0; hi < 8; hi++) {
      const ins: Record<string, Lv> = { '~EI': 0 };
      for (let k = 0; k < 8; k++) ins[`~I${k}`] = k === hi || k === 0 ? 0 : 1; // I0 also active: lower priority
      const r = runChip('74LS148', ins);
      const code = bits(hi, 3).map((b) => 1 - b);
      expect([r.logic('~A0'), r.logic('~A1'), r.logic('~A2')], `hi=${hi}`).toEqual(code);
      expect(r.logic('~GS')).toBe(0);
      expect(r.logic('~EO')).toBe(1);
    }
    const idle: Record<string, Lv> = { '~EI': 0 };
    for (let k = 0; k < 8; k++) idle[`~I${k}`] = 1;
    const r = runChip('74LS148', idle);
    expect([r.logic('~A0'), r.logic('~A1'), r.logic('~A2'), r.logic('~GS'), r.logic('~EO')]).toEqual([1, 1, 1, 1, 0]);
    const dis = runChip('74LS148', { ...idle, '~EI': 1, '~I7': 0 });
    expect([r.logic('~A0'), dis.logic('~A2'), dis.logic('~GS'), dis.logic('~EO')]).toEqual([1, 1, 1, 1]);
  });
});

describe('CD4511B BCD-to-7-segment latch/decoder/driver (TI SCHS072B)', () => {
  // TI font: 6 and 9 are drawn without tails (6 = c d e f g, 9 = a b c f g)
  const FONT: Record<number, string> = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'cdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcfg' };
  it('digits 0–9 light the documented segments; codes 10–15 blank', () => {
    for (let d = 0; d < 16; d++) {
      const [A0, A1, A2, A3] = bits(d, 4);
      const r = runChip('CD4511B', { A0, A1, A2, A3, '~LT': 1, '~BI': 1, LE: 0 });
      const lit = 'abcdefg'
        .split('')
        .filter((s) => r.logic(s) === 1)
        .join('');
      expect(lit, `digit ${d}`).toBe(d < 10 ? FONT[d] : '');
    }
  });
  it('lamp test overrides, blanking blanks', () => {
    const lt = runChip('CD4511B', { A0: 1, A1: 0, A2: 0, A3: 0, '~LT': 0, '~BI': 1, LE: 0 });
    expect('abcdefg'.split('').every((s) => lt.logic(s) === 1)).toBe(true);
    const bi = runChip('CD4511B', { A0: 0, A1: 0, A2: 0, A3: 1, '~LT': 1, '~BI': 0, LE: 0 });
    expect('abcdefg'.split('').every((s) => bi.logic(s) === 0)).toBe(true);
  });
});

describe('4-bit magnitude comparators', () => {
  it('CD4063B single stage (A<B in = 0, A=B in = 1): exhaustive 256 cases', () => {
    for (let a = 0; a < 16; a++)
      for (let b = 0; b < 16; b++) {
        const A = bits(a, 4);
        const B = bits(b, 4);
        const r = runChip('CD4063B', { A0: A[0], A1: A[1], A2: A[2], A3: A[3], B0: B[0], B1: B[1], B2: B[2], B3: B[3], LTI: 0, EQI: 1, GTI: (a + b) % 2 as 0 | 1 });
        expect([r.logic('GTO'), r.logic('EQO'), r.logic('LTO')], `A=${a} B=${b}`).toEqual([a > b ? 1 : 0, a === b ? 1 : 0, a < b ? 1 : 0]);
      }
  });
  it('74LS85 cascade inputs decide when A = B', () => {
    const eq = (gti: 0 | 1, eqi: 0 | 1, lti: 0 | 1) => runChip('74LS85', { A0: 1, A1: 0, A2: 1, A3: 0, B0: 1, B1: 0, B2: 1, B3: 0, GTI: gti, EQI: eqi, LTI: lti });
    let r = eq(0, 1, 0);
    expect([r.logic('GTO'), r.logic('EQO'), r.logic('LTO')]).toEqual([0, 1, 0]);
    r = eq(1, 0, 0);
    expect([r.logic('GTO'), r.logic('EQO'), r.logic('LTO')]).toEqual([1, 0, 0]);
    r = eq(0, 0, 1);
    expect([r.logic('GTO'), r.logic('EQO'), r.logic('LTO')]).toEqual([0, 0, 1]);
  });
});

describe('74HC283 4-bit full adder', () => {
  it('S + 16·COUT = A + B + CIN for all 512 inputs', () => {
    for (let a = 0; a < 16; a++)
      for (let b = 0; b < 16; b++)
        for (const cin of [0, 1] as const) {
          const A = bits(a, 4);
          const B = bits(b, 4);
          const r = runChip('74HC283', { A0: A[0], A1: A[1], A2: A[2], A3: A[3], B0: B[0], B1: B[1], B2: B[2], B3: B[3], CIN: cin });
          const sum = [0, 1, 2, 3].reduce((acc, i) => acc + ((r.logic(`S${i}`) as number) << i), 0) + 16 * (r.logic('COUT') as number);
          expect(sum, `${a}+${b}+${cin}`).toBe(a + b + cin);
        }
  });
});

describe('Open collector, pull-up, tri-state and contention', () => {
  it('74LS05 output: low when input high; floating without pull-up; high with 4.7 kΩ pull-up', () => {
    const low = runChip('74LS05', { '1A': 1 }, { extra: [{ type: 'resistor', ref: 'RP', params: { R: '4.7k' }, pins: { '1': 'n2', '2': 'VCC' } }] });
    expect(low.logic('1Y')).toBe(0);
    const pulled = runChip('74LS05', { '1A': 0 }, { extra: [{ type: 'resistor', ref: 'RP', params: { R: '4.7k' }, pins: { '1': 'n2', '2': 'VCC' } }] });
    expect(pulled.v('1Y')).toBeGreaterThan(4.9);
    // no pull-up: a CMOS input on that net sees a floating node (X) and the chip flags it
    const floating = runChip('74LS05', { '1A': 0 }, {
      extra: [
        { type: 'ic.CD4069UB', ref: 'U2', pins: { '1': 'n2', '7': '0', '14': 'VCC' } },
      ],
    });
    const u2 = floating.views.r.info['p_U2'];
    expect(u2.flags).toContain('FLOATING_INPUT:1');
  });
  it('wired-AND: two open-collector outputs share one pull-up', () => {
    for (const [a, b] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ] as const) {
      const r = runChip('74LS05', { '1A': a, '2A': b }, {
        extra: [
          { type: 'resistor', ref: 'RP', params: { R: '4.7k' }, pins: { '1': 'n2', '2': 'VCC' } },
          { type: 'resistor', ref: 'RW', params: { R: '1m' }, pins: { '1': 'n2', '2': 'n4' } },
        ],
      });
      expect(r.logic('1Y'), `${a}${b}`).toBe(a === 0 && b === 0 ? 1 : 0);
    }
  });
  it('74HC125: ~OE high puts the output in high impedance', () => {
    const on = runChip('74HC125', { '~1OE': 0, '1A': 1 }, { extra: [{ type: 'resistor', ref: 'RL', params: { R: '10k' }, pins: { '1': 'n3', '2': '0' } }] });
    expect(on.logic('1Y')).toBe(1);
    const off = runChip('74HC125', { '~1OE': 1, '1A': 1 }, { extra: [{ type: 'resistor', ref: 'RL', params: { R: '10k' }, pins: { '1': 'n3', '2': '0' } }] });
    expect(off.v('1Y')).toBeLessThan(1e-3);
  });
  it('contention: two 74HC04 outputs driving opposite levels give a mid voltage and an overload flag', () => {
    const r = runChip('74LS04', { '1A': 0, '2A': 1 }, { family: 'HC', extra: [{ type: 'resistor', ref: 'RW', params: { R: '1m' }, pins: { '1': 'n2', '2': 'n4' } }] });
    const v = r.v('1Y');
    expect(v).toBeGreaterThan(1);
    expect(v).toBeLessThan(4);
    expect(r.flags.some((f) => f.startsWith('OUTPUT_OVERLOAD'))).toBe(true);
  });
});

describe('Mixed-signal: IC output → resistor → LED', () => {
  const led = (input: 0 | 1, reversed = false, vcc = 5) =>
    runChip('74LS04', { '1A': input }, {
      family: 'HC',
      vcc,
      extra: [
        { type: 'resistor', ref: 'R1', params: { R: '330' }, pins: { '1': 'n2', '2': 'la' } },
        { type: 'led', ref: 'D1', params: { model: 'LED_RED' }, pins: reversed ? { A: '0', K: 'la' } : { A: 'la', K: '0' } },
      ],
    });
  it('input low → output high → LED lit with ≈ 8–10 mA', () => {
    const r = led(0);
    const i = r.views.i('D1', 'A');
    expect(i).toBeGreaterThan(7e-3);
    expect(i).toBeLessThan(11e-3);
    expect(r.views.r.info['p_D1'].state).toBe('forward');
  });
  it('input high → LED off; reversed LED never lights', () => {
    expect(Math.abs(led(1).views.i('D1', 'A'))).toBeLessThan(1e-6);
    // reversed at ≈5 V the LED sits at its rated reverse voltage (model BV = 5 V, IBV = 10 µA, as in
    // typical LED data sheets: VR = 5 V, IR ≤ 10 µA): dark, only a few µA of reverse leakage
    const rev = led(0, true);
    const ir = rev.views.i('D1', 'A');
    expect(ir).toBeLessThanOrEqual(0);
    expect(Math.abs(ir)).toBeLessThan(15e-6);
    expect(rev.views.r.info['p_D1'].state).not.toBe('forward');
    expect(rev.views.r.info['p_D1'].values?.brightness ?? 0).toBe(0);
  });
  it('chip without supply: flagged, LED dark', () => {
    const r = runChip('74LS04', { '1A': 0 }, {
      family: 'HC',
      vcc: 0,
      extra: [
        { type: 'resistor', ref: 'R1', params: { R: '330' }, pins: { '1': 'n2', '2': 'la' } },
        { type: 'led', ref: 'D1', params: { model: 'LED_RED' }, pins: { A: 'la', K: '0' } },
      ],
    });
    expect(r.flags).toContain('NO_POWER');
    expect(Math.abs(r.views.i('D1', 'A'))).toBeLessThan(1e-6);
  });
});
