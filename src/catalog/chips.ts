// Digital IC catalog: exact package pinouts + 4-state behaviour.
// The same behaviour functions drive the mixed-signal analog engine (physical bench) and the pure
// event-driven digital engine (2D logic workbench), so lab circuits and freeform circuits share code.
import { L, LX, land, lor, lnot, lnand, lnor, lxor, lmux, lnum, lbits, lin } from '../logic/values';
import { FamilyId } from './families';

export type PinRole = 'in' | 'out' | 'oc' | 'tri' | 'vcc' | 'gnd' | 'nc';

export interface ChipPin {
  num: number;
  name: string;
  role: PinRole;
  /** active-low / inverted signal: displayed with an overline */
  bar?: boolean;
  /** Schmitt-trigger input */
  schmitt?: boolean;
}

export interface ChipIO {
  i(name: string): L;
  p(name: string): L;
  rise(name: string): boolean;
  fall(name: string): boolean;
  /** possible rising edge involving X */
  maybeRise(name: string): boolean;
  maybeFall(name: string): boolean;
  o(name: string, v: L): void;
  s: Record<string, any>;
  startup: L;
}

export interface ChipDef {
  id: string;
  title: { mk: string; en: string };
  family: FamilyId;
  /** alternative family variants offered with the identical pinout */
  variants?: FamilyId[];
  pins: ChipPin[];
  behavior(io: ChipIO): void;
  kind: string;
  pinoutEvidence: 'datasheet' | 'lab-sheet' | 'standard';
  evidence: string[];
  notes?: { mk: string; en: string };
  tpd?: number;
  abstract?: boolean;
  /** Schmitt thresholds as fraction of supply (VT+, VT−) */
  schmitt?: [number, number];
}

const ROLE: Record<string, PinRole> = { i: 'in', o: 'out', oc: 'oc', t: 'tri', v: 'vcc', g: 'gnd', n: 'nc' };

/** Compact pin list: "1A 1B 1Y:o ~1E ..." in pin-number order. Default role: in; GND/VSS→gnd, VCC/VDD→vcc, NC→nc. */
export function P(spec: string): ChipPin[] {
  return spec
    .trim()
    .split(/\s+/)
    .map((tok, idx) => {
      let [name, r] = tok.split(':');
      let bar = false;
      if (name.startsWith('~')) {
        bar = true;
        name = name.slice(1);
      }
      let role: PinRole = r ? ROLE[r] : 'in';
      if (!r) {
        if (name === 'GND' || name === 'VSS') role = 'gnd';
        else if (name === 'VCC' || name === 'VDD') role = 'vcc';
        else if (name === 'NC') role = 'nc';
      }
      return { num: idx + 1, name, role, bar };
    });
}

const out2 = (fn: (a: L, b: L) => L, n: number) => (io: ChipIO) => {
  for (let k = 1; k <= n; k++) io.o(`${k}Y`, fn(io.i(`${k}A`), io.i(`${k}B`)));
};
const out1 = (fn: (a: L) => L, n: number) => (io: ChipIO) => {
  for (let k = 1; k <= n; k++) io.o(`${k}Y`, fn(io.i(`${k}A`)));
};

const QUAD_74 = (y: string) =>
  `1A 1B 1Y:${y} 2A 2B 2Y:${y} GND 3Y:${y} 3A 3B 4Y:${y} 4A 4B VCC`;
const HEX_74 = (y: string) =>
  `1A 1Y:${y} 2A 2Y:${y} 3A 3Y:${y} GND 4Y:${y} 4A 5Y:${y} 5A 6Y:${y} 6A VCC`;
const QUAD_4000 = '1A 1B 1Y:o 2Y:o 2A 2B VSS 3A 3B 3Y:o 4Y:o 4A 4B VDD';
const HEX_4000 = '1A 1Y:o 2A 2Y:o 3A 3Y:o VSS 4Y:o 4A 5Y:o 5A 6Y:o 6A VDD';

// ---------- sequential helpers ----------
function dff(io: ChipIO, key: string, clkRise: boolean, clkMaybe: boolean, d: L): L {
  let q: L = io.s[key] ?? io.startup;
  if (clkRise) q = lin(d);
  else if (clkMaybe && lin(d) !== q) q = LX;
  io.s[key] = q;
  return q;
}

export const CHIPS: ChipDef[] = [];
const def = (d: ChipDef) => {
  CHIPS.push(d);
  return d;
};

// ───────── 74xx gates ─────────
def({
  id: '74LS00',
  title: { mk: '4× двовлезно НИ (NAND)', en: 'Quad 2-input NAND' },
  family: 'LS',
  variants: ['LS', 'HC', 'HCT'],
  pins: P(QUAD_74('o')),
  behavior: out2((a, b) => lnand(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'lab-sheet',
  evidence: ['LD-1 p.1 (7400 pinout)'],
});
def({
  id: '74LS08',
  title: { mk: '4× двовлезно И (AND)', en: 'Quad 2-input AND' },
  family: 'LS',
  variants: ['LS', 'HC', 'HCT'],
  pins: P(QUAD_74('o')),
  behavior: out2((a, b) => land(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74LS32',
  title: { mk: '4× двовлезно ИЛИ (OR)', en: 'Quad 2-input OR' },
  family: 'LS',
  variants: ['LS', 'HC', 'HCT'],
  pins: P(QUAD_74('o')),
  behavior: out2((a, b) => lor(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74LS86',
  title: { mk: '4× ексклузивно ИЛИ (XOR)', en: 'Quad 2-input XOR' },
  family: 'LS',
  variants: ['LS', 'HC', 'HCT'],
  pins: P(QUAD_74('o')),
  behavior: out2((a, b) => lxor(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74LS02',
  title: { mk: '4× двовлезно НИЛИ (NOR)', en: 'Quad 2-input NOR' },
  family: 'LS',
  variants: ['LS', 'HC', 'HCT'],
  pins: P('1Y:o 1A 1B 2Y:o 2A 2B GND 3A 3B 3Y:o 4A 4B 4Y:o VCC'),
  behavior: out2((a, b) => lnor(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74LS04',
  title: { mk: '6× инвертор (NOT)', en: 'Hex inverter' },
  family: 'LS',
  variants: ['LS', 'HC', 'HCT'],
  pins: P(HEX_74('o')),
  behavior: out1(lnot, 6),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74LS05',
  title: { mk: '6× инвертор, отворен колектор', en: 'Hex inverter, open collector' },
  family: 'LS',
  pins: P(HEX_74('oc')),
  behavior: out1(lnot, 6),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
  notes: {
    mk: 'Излезот може само да ја спушти линијата на маса; за HIGH потребен е надворешен pull-up отпорник.',
    en: 'Outputs can only pull low; an external pull-up resistor provides HIGH.',
  },
});
def({
  id: '74HC14',
  title: { mk: '6× Шмитов инвертор', en: 'Hex Schmitt-trigger inverter' },
  family: 'HC',
  pins: P(HEX_74('o')).map((p) => (p.role === 'in' ? { ...p, schmitt: true } : p)),
  behavior: out1(lnot, 6),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
  schmitt: [0.6, 0.36],
});
def({
  id: '74HC125',
  title: { mk: '4× бафер со три состојби', en: 'Quad tri-state buffer' },
  family: 'HC',
  pins: P('~1OE 1A 1Y:t ~2OE 2A 2Y:t GND 3Y:t 3A ~3OE 4Y:t 4A ~4OE VCC'),
  behavior: (io) => {
    for (let k = 1; k <= 4; k++) {
      const oe = io.i(`${k}OE`);
      io.o(`${k}Y`, oe === 1 ? 3 : oe === 0 ? lin(io.i(`${k}A`)) : LX);
    }
  },
  kind: 'buffer',
  pinoutEvidence: 'standard',
  evidence: [],
});

// ───────── CD4000 gates ─────────
def({
  id: 'CD4001B',
  title: { mk: '4× двовлезно НИЛИ (CMOS)', en: 'Quad 2-input NOR (CMOS)' },
  family: 'CD4000',
  pins: P(QUAD_4000),
  behavior: out2((a, b) => lnor(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'lab-sheet',
  evidence: ['LD-3 p.9 (CD4001 used as OR)'],
});
def({
  id: 'CD4011B',
  title: { mk: '4× двовлезно НИ (CMOS)', en: 'Quad 2-input NAND (CMOS)' },
  family: 'CD4000',
  pins: P(QUAD_4000),
  behavior: out2((a, b) => lnand(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'CD4071B',
  title: { mk: '4× двовлезно ИЛИ (CMOS)', en: 'Quad 2-input OR (CMOS)' },
  family: 'CD4000',
  pins: P(QUAD_4000),
  behavior: out2((a, b) => lor(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'lab-sheet',
  evidence: ['LD-1 p.3 (CD4071B pinout, OR2)'],
});
def({
  id: 'CD4081B',
  title: { mk: '4× двовлезно И (CMOS)', en: 'Quad 2-input AND (CMOS)' },
  family: 'CD4000',
  pins: P(QUAD_4000),
  behavior: out2((a, b) => land(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'CD4070B',
  title: { mk: '4× XOR (CMOS)', en: 'Quad XOR (CMOS)' },
  family: 'CD4000',
  pins: P(QUAD_4000),
  behavior: out2((a, b) => lxor(a, b), 4),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'CD4069UB',
  title: { mk: '6× инвертор (CMOS)', en: 'Hex inverter (CMOS)' },
  family: 'CD4000',
  pins: P(HEX_4000),
  behavior: out1(lnot, 6),
  kind: 'gates',
  pinoutEvidence: 'lab-sheet',
  evidence: ['LD-1 p.3 (CD4069UB pinout)'],
});
def({
  id: 'CD40106B',
  title: { mk: '6× Шмитов инвертор (CMOS)', en: 'Hex Schmitt inverter (CMOS)' },
  family: 'CD4000',
  pins: P(HEX_4000).map((p) => (p.role === 'in' ? { ...p, schmitt: true } : p)),
  behavior: out1(lnot, 6),
  kind: 'gates',
  pinoutEvidence: 'standard',
  evidence: [],
  schmitt: [0.6, 0.38],
});

// ───────── combinational MSI ─────────
def({
  id: '74HC153',
  title: { mk: 'Двоен мултиплексер 4/1', en: 'Dual 4-to-1 multiplexer' },
  family: 'HCT',
  variants: ['HCT', 'HC', 'LS'],
  pins: P('~1E S1 1I3 1I2 1I1 1I0 1Y:o GND 2Y:o 2I0 2I1 2I2 2I3 S0 ~2E VCC'),
  behavior: (io) => {
    const sel = [io.i('S0'), io.i('S1')];
    for (const g of [1, 2]) {
      const e = io.i(`${g}E`);
      const d = [0, 1, 2, 3].map((k) => io.i(`${g}I${k}`));
      io.o(`${g}Y`, e === 1 ? 0 : e === 0 ? lmux(d, sel) : land(lmux(d, sel), LX));
    }
  },
  kind: 'mux',
  pinoutEvidence: 'lab-sheet',
  evidence: ['LD-3 p.2 (74HC(T)153 pinout and function table)'],
});
def({
  id: '74LS139',
  title: { mk: 'Двоен декодер/демултиплексер 2/4', en: 'Dual 2-to-4 decoder/demultiplexer' },
  family: 'LS',
  variants: ['LS', 'HC', 'HCT'],
  pins: P('~1E 1A 1B ~1Y0:o ~1Y1:o ~1Y2:o ~1Y3:o GND ~2Y3:o ~2Y2:o ~2Y1:o ~2Y0:o 2B 2A ~2E VCC'),
  behavior: (io) => {
    for (const g of [1, 2]) {
      const e = io.i(`${g}E`);
      const a = lnum([io.i(`${g}A`), io.i(`${g}B`)]);
      for (let k = 0; k < 4; k++) {
        let v: L;
        if (e === 1) v = 1;
        else if (e === 0 && a !== null) v = a === k ? 0 : 1;
        else v = LX;
        io.o(`${g}Y${k}`, v);
      }
    }
  },
  kind: 'decoder',
  pinoutEvidence: 'lab-sheet',
  evidence: ['LD-3 p.3 (74LS139 pinout)'],
});
def({
  id: '74LS138',
  title: { mk: 'Декодер 3/8', en: '3-to-8 decoder' },
  family: 'LS',
  variants: ['LS', 'HC'],
  pins: P('A B C ~G2A ~G2B G1 ~Y7:o GND ~Y6:o ~Y5:o ~Y4:o ~Y3:o ~Y2:o ~Y1:o ~Y0:o VCC'),
  behavior: (io) => {
    const en = land(io.i('G1'), lnot(io.i('G2A')), lnot(io.i('G2B')));
    const a = lnum([io.i('A'), io.i('B'), io.i('C')]);
    for (let k = 0; k < 8; k++) io.o(`Y${k}`, en === 0 ? 1 : en === 1 && a !== null ? (a === k ? 0 : 1) : LX);
  },
  kind: 'decoder',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74LS151',
  title: { mk: 'Мултиплексер 8/1', en: '8-to-1 multiplexer' },
  family: 'LS',
  variants: ['LS', 'HC'],
  pins: P('D3 D2 D1 D0 Y:o ~W:o ~G GND C B A D7 D6 D5 D4 VCC'),
  behavior: (io) => {
    const g = io.i('G');
    const d = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => io.i(`D${k}`));
    const y = g === 1 ? 0 : g === 0 ? lmux(d, [io.i('A'), io.i('B'), io.i('C')]) : LX;
    io.o('Y', y);
    io.o('W', lnot(y));
  },
  kind: 'mux',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74LS148',
  title: { mk: 'Приоритетен кодер 8/3', en: '8-to-3 priority encoder' },
  family: 'LS',
  pins: P('~I4 ~I5 ~I6 ~I7 ~EI ~A2:o ~A1:o GND ~A0:o ~I0 ~I1 ~I2 ~I3 ~GS:o ~EO:o VCC'),
  behavior: (io) => {
    const ei = io.i('EI');
    const ins = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => io.i(`I${k}`));
    if (ei === 1) {
      ['A2', 'A1', 'A0', 'GS', 'EO'].forEach((n) => io.o(n, 1));
      return;
    }
    if (ei !== 0 || ins.some((v) => lin(v) === 2)) {
      ['A2', 'A1', 'A0', 'GS', 'EO'].forEach((n) => io.o(n, LX));
      return;
    }
    let top = -1;
    for (let k = 7; k >= 0; k--)
      if (ins[k] === 0) {
        top = k;
        break;
      }
    if (top < 0) {
      ['A2', 'A1', 'A0', 'GS'].forEach((n) => io.o(n, 1));
      io.o('EO', 0);
      return;
    }
    const code = 7 - top; // active-low outputs: A = complement of index
    io.o('A0', (code & 1) as L);
    io.o('A1', ((code >> 1) & 1) as L);
    io.o('A2', ((code >> 2) & 1) as L);
    io.o('GS', 0);
    io.o('EO', 1);
  },
  kind: 'encoder',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74HC283',
  title: { mk: '4-битен бинарен собирач', en: '4-bit binary full adder' },
  family: 'HC',
  variants: ['HC', 'LS'],
  pins: P('S1:o B1 A1 S0:o A0 B0 CIN GND COUT:o S3:o B3 A3 S2:o A2 B2 VCC'),
  behavior: (io) => {
    const a = lnum([0, 1, 2, 3].map((k) => io.i(`A${k}`)));
    const b = lnum([0, 1, 2, 3].map((k) => io.i(`B${k}`)));
    const c = lnum([io.i('CIN')]);
    const sum = a === null || b === null || c === null ? null : a + b + c;
    const bits = lbits(sum, 5);
    for (let k = 0; k < 4; k++) io.o(`S${k}`, bits[k]);
    io.o('COUT', bits[4]);
  },
  kind: 'adder',
  pinoutEvidence: 'lab-sheet',
  evidence: ['LD-2 p.6 (74HC283 pinout)'],
});
const cmpBehavior = (variant: 'cd4063' | 'ls85') => (io: ChipIO) => {
  const a = lnum([0, 1, 2, 3].map((k) => io.i(`A${k}`)));
  const b = lnum([0, 1, 2, 3].map((k) => io.i(`B${k}`)));
  const lt = io.i('LTI');
  const eq = io.i('EQI');
  const gt = io.i('GTI');
  if (a === null || b === null) {
    ['LTO', 'EQO', 'GTO'].forEach((n) => io.o(n, LX));
    return;
  }
  if (a > b) {
    io.o('GTO', 1);
    io.o('EQO', 0);
    io.o('LTO', 0);
    return;
  }
  if (a < b) {
    io.o('GTO', 0);
    io.o('EQO', 0);
    io.o('LTO', 1);
    return;
  }
  if (variant === 'cd4063') {
    // TI CD4063B truth table (equal words): outputs follow the cascading inputs; A>B out is modelled as
    // NOT((A<B)in OR (A=B)in) for combinations the table does not list (documented assumption).
    io.o('LTO', lin(lt));
    io.o('EQO', lin(eq));
    io.o('GTO', lnot(lor(lt, eq)));
  } else {
    // SN74LS85 function table for equal words
    if (eq === 1) {
      io.o('GTO', 0);
      io.o('LTO', 0);
      io.o('EQO', 1);
    } else if (eq === 0) {
      io.o('GTO', lnot(lin(lt)));
      io.o('LTO', lnot(lin(gt)));
      io.o('EQO', 0);
    } else ['LTO', 'EQO', 'GTO'].forEach((n) => io.o(n, LX));
    void gt;
  }
};
const CMP_PINS = (g: string, v: string) =>
  `B3 LTI EQI GTI GTO:o EQO:o LTO:o ${g} B0 A0 B1 A1 A2 B2 A3 ${v}`;
def({
  id: 'CD4063B',
  title: { mk: '4-битен компаратор на величина', en: '4-bit magnitude comparator' },
  family: 'CD4000',
  pins: P(CMP_PINS('VSS', 'VDD')),
  behavior: cmpBehavior('cd4063'),
  kind: 'comparator',
  pinoutEvidence: 'datasheet',
  evidence: ['TI-SCHS050C p.1, p.3', 'LD-2 p.3'],
  notes: {
    mk: 'Каскадни влезови за еден чип: A<B=0 (пин 2), A=B=1 (пин 3), A>B=0 (пин 4).',
    en: 'Single-chip cascade inputs: A<B=L (pin 2), A=B=H (pin 3), A>B=L (pin 4).',
  },
});
def({
  id: '74LS85',
  title: { mk: '4-битен компаратор (TTL)', en: '4-bit magnitude comparator (TTL)' },
  family: 'LS',
  pins: P(CMP_PINS('GND', 'VCC')),
  behavior: cmpBehavior('ls85'),
  kind: 'comparator',
  pinoutEvidence: 'standard',
  evidence: [],
});

// CD4511B segment font per TI SCHS072B (6 without segment a, 9 without segment d)
export const CD4511_FONT: Record<number, string> = {
  0: 'abcdef',
  1: 'bc',
  2: 'abdeg',
  3: 'abcdg',
  4: 'bcfg',
  5: 'acdfg',
  6: 'cdefg',
  7: 'abc',
  8: 'abcdefg',
  9: 'abcfg',
};
def({
  id: 'CD4511B',
  title: { mk: 'BCD во 7-сегментен декодер/драјвер со леч', en: 'BCD-to-7-segment latch/decoder/driver' },
  family: 'CD4511OUT',
  pins: P('A1 A2 ~LT ~BI LE A3 A0 VSS e:o d:o c:o b:o a:o g:o f:o VDD'),
  behavior: (io) => {
    const lt = io.i('LT');
    const bi = io.i('BI');
    const le = io.i('LE');
    const data = lnum([io.i('A0'), io.i('A1'), io.i('A2'), io.i('A3')]);
    if (le === 0) io.s.latch = data;
    else if (le !== 1) io.s.latch = null;
    if (!('latch' in io.s)) io.s.latch = io.startup === 0 ? 0 : null;
    const segs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    if (lt === 0) return segs.forEach((s) => io.o(s, 1));
    if (lt !== 1) return segs.forEach((s) => io.o(s, LX));
    if (bi === 0) return segs.forEach((s) => io.o(s, 0));
    if (bi !== 1) return segs.forEach((s) => io.o(s, LX));
    const code: number | null = io.s.latch;
    if (code === null) return segs.forEach((s) => io.o(s, LX));
    const on = code <= 9 ? CD4511_FONT[code] : '';
    segs.forEach((s) => io.o(s, on.includes(s) ? 1 : 0));
  },
  kind: 'display-driver',
  pinoutEvidence: 'datasheet',
  evidence: ['TI-SCHS072B p.1, p.4', 'LD-4 p.2'],
  notes: {
    mk: 'Според TI податочниот лист цифрата 6 е без сегмент a, а 9 без сегмент d (табелата во упатството ги прикажува со „опашка“).',
    en: 'Per TI datasheet digit 6 has no segment a and 9 has no segment d (the worksheet table shows tails).',
  },
});

// ───────── sequential ─────────
def({
  id: 'CD4013B',
  title: { mk: 'Двоен D флип-флоп (CMOS)', en: 'Dual D flip-flop (CMOS)' },
  family: 'CD4000',
  pins: P('Q1:o ~QB1:o CK1 R1 D1 S1 VSS S2 D2 R2 CK2 ~QB2:o Q2:o VDD'),
  behavior: (io) => {
    for (const k of [1, 2]) {
      const S = io.i(`S${k}`);
      const R = io.i(`R${k}`);
      const key = `q${k}`;
      let q: L = io.s[key] ?? io.startup;
      if (S === 1 && R === 1) {
        // TI SCHS023E Table 1: SET = RESET = 1 ⇒ Q = 1 and Q̅ = 1
        io.s[key] = 1;
        io.o(`Q${k}`, 1);
        io.o(`QB${k}`, 1);
        continue;
      }
      if (S === 1) q = 1;
      else if (R === 1) q = 0;
      else if (S === 2 || R === 2) {
        if ((S === 2 && q !== 1) || (R === 2 && q !== 0)) q = LX;
      } else {
        io.s[key] = q;
        q = dff(io, key, io.rise(`CK${k}`), io.maybeRise(`CK${k}`), io.i(`D${k}`));
      }
      io.s[key] = q;
      io.o(`Q${k}`, q);
      io.o(`QB${k}`, lnot(q));
    }
  },
  kind: 'flipflop',
  pinoutEvidence: 'datasheet',
  evidence: ['TI-SCHS023E Table 1', 'LD-5 p.1'],
});
def({
  id: 'CD4027B',
  title: { mk: 'Двоен JK флип-флоп (CMOS)', en: 'Dual JK flip-flop (CMOS)' },
  family: 'CD4000',
  pins: P('Q2:o ~QB2:o CK2 R2 K2 J2 S2 VSS S1 J1 K1 R1 CK1 ~QB1:o Q1:o VDD'),
  behavior: (io) => {
    for (const k of [1, 2]) {
      const S = io.i(`S${k}`);
      const R = io.i(`R${k}`);
      const key = `q${k}`;
      let q: L = io.s[key] ?? io.startup;
      if (S === 1 && R === 1) {
        io.s[key] = 1;
        io.o(`Q${k}`, 1);
        io.o(`QB${k}`, 1);
        continue;
      }
      if (S === 1) q = 1;
      else if (R === 1) q = 0;
      else if (S === 2 || R === 2) {
        if ((S === 2 && q !== 1) || (R === 2 && q !== 0)) q = LX;
      } else {
        const J = io.i(`J${k}`);
        const K = io.i(`K${k}`);
        const next = lor(land(J, lnot(q)), land(lnot(K), q));
        if (io.rise(`CK${k}`)) q = next;
        else if (io.maybeRise(`CK${k}`) && next !== q) q = LX;
      }
      io.s[key] = q;
      io.o(`Q${k}`, q);
      io.o(`QB${k}`, lnot(q));
    }
  },
  kind: 'flipflop',
  pinoutEvidence: 'lab-sheet',
  evidence: ['LD-5 p.4 (CD4027 pinout)'],
});
def({
  id: '74LS74',
  title: { mk: 'Двоен D флип-флоп со PRESET/CLEAR', en: 'Dual D flip-flop with preset/clear' },
  family: 'LS',
  variants: ['LS', 'HC'],
  pins: P('~1CLR 1D 1CLK ~1PRE 1Q:o ~1QB:o GND ~2QB:o 2Q:o ~2PRE 2CLK 2D ~2CLR VCC'),
  behavior: (io) => {
    for (const k of [1, 2]) {
      const pre = io.i(`${k}PRE`);
      const clr = io.i(`${k}CLR`);
      const key = `q${k}`;
      let q: L = io.s[key] ?? io.startup;
      if (pre === 0 && clr === 0) {
        io.o(`${k}Q`, 1);
        io.o(`${k}QB`, 1);
        io.s[key] = 1;
        continue;
      }
      if (pre === 0) q = 1;
      else if (clr === 0) q = 0;
      else if (pre === 2 || clr === 2) q = LX;
      else {
        io.s[key] = q;
        q = dff(io, key, io.rise(`${k}CLK`), io.maybeRise(`${k}CLK`), io.i(`${k}D`));
      }
      io.s[key] = q;
      io.o(`${k}Q`, q);
      io.o(`${k}QB`, lnot(q));
    }
  },
  kind: 'flipflop',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74LS112',
  title: { mk: 'Двоен JK флип-флоп (опаѓачки раб)', en: 'Dual JK flip-flop (negative edge)' },
  family: 'LS',
  pins: P('~1CLK 1K 1J ~1PRE 1Q:o ~1QB:o ~2QB:o GND 2Q:o ~2PRE 2J 2K ~2CLK ~2CLR ~1CLR VCC'),
  behavior: (io) => {
    for (const k of [1, 2]) {
      const pre = io.i(`${k}PRE`);
      const clr = io.i(`${k}CLR`);
      const key = `q${k}`;
      let q: L = io.s[key] ?? io.startup;
      if (pre === 0 && clr === 0) {
        io.o(`${k}Q`, 1);
        io.o(`${k}QB`, 1);
        io.s[key] = 1;
        continue;
      }
      if (pre === 0) q = 1;
      else if (clr === 0) q = 0;
      else if (pre === 2 || clr === 2) q = LX;
      else {
        const J = io.i(`${k}J`);
        const K = io.i(`${k}K`);
        const next = lor(land(J, lnot(q)), land(lnot(K), q));
        if (io.fall(`${k}CLK`)) q = next;
        else if (io.maybeFall(`${k}CLK`) && next !== q) q = LX;
      }
      io.s[key] = q;
      io.o(`${k}Q`, q);
      io.o(`${k}QB`, lnot(q));
    }
  },
  kind: 'flipflop',
  pinoutEvidence: 'standard',
  evidence: [],
});
const udCounter = (modulo: number) => (io: ChipIO) => {
  let cnt: number | null = 'cnt' in io.s ? io.s.cnt : io.startup === 0 ? 0 : null;
  const clr = io.i('CLR');
  const load = io.i('LOAD');
  const up = io.i('UP');
  const down = io.i('DOWN');
  const data = lnum([io.i('A'), io.i('B'), io.i('C'), io.i('D')]);
  // a decade counter loaded with 10…15 steps through the binary codes until it is back in 0…9
  const m = modulo === 10 && cnt !== null && cnt > 9 ? 16 : modulo;
  if (clr === 1) cnt = 0;
  else if (clr === 2) cnt = null;
  else if (load === 0) cnt = data;
  else if (load === 2) cnt = null;
  else if (io.rise('UP') && down === 1) cnt = cnt === null ? null : (cnt + 1) % m;
  else if (io.rise('DOWN') && up === 1) cnt = cnt === null ? null : (cnt - 1 + m) % m;
  else if (io.maybeRise('UP') || io.maybeRise('DOWN')) cnt = null;
  io.s.cnt = cnt;
  const bits = lbits(cnt, 4);
  io.o('QA', bits[0]);
  io.o('QB', bits[1]);
  io.o('QC', bits[2]);
  io.o('QD', bits[3]);
  const max = modulo - 1;
  io.o('CO', cnt === null ? LX : cnt === max && up === 0 ? 0 : up === 2 && cnt === max ? LX : 1);
  io.o('BO', cnt === null ? LX : cnt === 0 && down === 0 ? 0 : down === 2 && cnt === 0 ? LX : 1);
};
// Datasheet pin order (SDLS074 p.1): 1 B, 2 QB, 3 QA, 4 DOWN, 5 UP, 6 QC, 7 QD, 8 GND, 9 D, 10 C, 11 LOAD, 12 CO, 13 BO, 14 CLR, 15 A, 16 VCC
const UD_PINS_DS = 'B QB:o QA:o DOWN UP QC:o QD:o GND D C ~LOAD ~CO:o ~BO:o CLR A VCC';
def({
  id: '74LS193',
  title: { mk: '4-битен синхрон бинарен бројач нагоре/надолу', en: 'Synchronous 4-bit up/down binary counter' },
  family: 'LS',
  pins: P(UD_PINS_DS),
  behavior: udCounter(16),
  kind: 'counter',
  pinoutEvidence: 'datasheet',
  evidence: ['TI-SDLS074 p.1', 'LD-4 p.3'],
});
def({
  id: '74LS192',
  title: { mk: 'Синхрон декаден бројач нагоре/надолу', en: 'Synchronous decade up/down counter' },
  family: 'LS',
  pins: P(UD_PINS_DS),
  behavior: udCounter(10),
  kind: 'counter',
  pinoutEvidence: 'datasheet',
  evidence: ['TI-SDLS074 p.1'],
});
const ripple = (mod5: boolean) => (io: ChipIO) => {
  let qa: L = io.s.qa ?? io.startup;
  let hi: number | null = 'hi' in io.s ? io.s.hi : io.startup === 0 ? 0 : null; // QB..QD as a number
  const r0 = land(io.i('R01'), io.i('R02'));
  const r9 = mod5 ? land(io.i('R91'), io.i('R92')) : 0;
  if (r9 === 1) {
    qa = 1;
    hi = 4; // 9 = 1001 → QD=1, QC=0, QB=0
  } else if (r0 === 1) {
    qa = 0;
    hi = 0;
  } else if (r0 === 2 || r9 === 2) {
    qa = LX;
    hi = null;
  } else {
    if (io.fall('CKA')) qa = lnot(qa);
    else if (io.maybeFall('CKA')) qa = LX;
    if (io.fall('CKB')) hi = hi === null ? null : (hi + 1) % (mod5 ? 5 : 8);
    else if (io.maybeFall('CKB')) hi = null;
  }
  io.s.qa = qa;
  io.s.hi = hi;
  io.o('QA', qa);
  const b = lbits(hi, 3);
  io.o('QB', b[0]);
  io.o('QC', b[1]);
  io.o('QD', b[2]);
};
def({
  id: '74LS90',
  title: { mk: 'Асинхрон декаден бројач', en: 'Asynchronous decade counter' },
  family: 'LS',
  pins: P('~CKB R01 R02 NC VCC R91 R92 QC:o QB:o GND QD:o QA:o NC ~CKA'),
  behavior: ripple(true),
  kind: 'counter',
  pinoutEvidence: 'standard',
  evidence: [],
  notes: {
    mk: 'За броење 0–9 поврзете QA со CKB (пин 12 → пин 1). Бројачот е асинхрон (каскадно доцнење).',
    en: 'For 0–9 counting connect QA to CKB (pin 12 → pin 1). Ripple counter.',
  },
});
def({
  id: '74LS93',
  title: { mk: 'Асинхрон 4-битен бинарен бројач', en: 'Asynchronous 4-bit binary counter' },
  family: 'LS',
  pins: P('~CKB R01 R02 NC VCC NC NC QC:o QB:o GND QD:o QA:o NC ~CKA'),
  behavior: ripple(false),
  kind: 'counter',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: '74HC164',
  title: { mk: '8-битен шифт регистар (сериски влез, паралелен излез)', en: '8-bit serial-in parallel-out shift register' },
  family: 'HC',
  pins: P('A B QA:o QB:o QC:o QD:o GND CLK ~CLR QE:o QF:o QG:o QH:o VCC'),
  behavior: (io) => {
    let q: L[] = io.s.q ?? new Array(8).fill(io.startup);
    const clr = io.i('CLR');
    if (clr === 0) q = new Array(8).fill(0);
    else if (clr === 2) q = new Array(8).fill(LX);
    else if (io.rise('CLK')) q = [land(io.i('A'), io.i('B')), ...q.slice(0, 7)];
    else if (io.maybeRise('CLK')) q = q.map(() => LX);
    io.s.q = q;
    'ABCDEFGH'.split('').forEach((ch, k) => io.o(`Q${ch}`, q[k]));
  },
  kind: 'register',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'CD4017B',
  title: { mk: 'Декаден бројач со 10 декодирани излези', en: 'Decade counter with 10 decoded outputs' },
  family: 'CD4000',
  pins: P('Q5:o Q1:o Q0:o Q2:o Q6:o Q7:o Q3:o VSS Q8:o Q4:o Q9:o CO:o INH CLK RST VDD'),
  behavior: (io) => {
    let c: number | null = 'c' in io.s ? io.s.c : io.startup === 0 ? 0 : null;
    const rst = io.i('RST');
    // the count without a reset
    let n = c;
    // the counter is clocked by CLK·¬INH: a rising CLK while INH is low, or a falling INH while CLK is high
    const g0 = land(io.p('CLK'), lnot(io.p('INH')));
    const g1 = land(io.i('CLK'), lnot(io.i('INH')));
    if (g0 === 0 && g1 === 1) n = c === null ? null : (c + 1) % 10;
    else if ((g0 === 0 && g1 === 2) || (g0 === 2 && g1 === 1)) n = null;
    // RESET unknown (e.g. fed back from the counter's own Q3 while the outputs power up): the result is known only
    // when counting and resetting agree, i.e. when the count is 0 anyway
    if (rst === 1) c = 0;
    else if (rst === 2) c = n === 0 ? 0 : null;
    else c = n;
    io.s.c = c;
    for (let k = 0; k < 10; k++) io.o(`Q${k}`, c === null ? LX : c === k ? 1 : 0);
    io.o('CO', c === null ? LX : c < 5 ? 1 : 0);
  },
  kind: 'counter',
  pinoutEvidence: 'standard',
  evidence: [],
});

// ───────── abstract 2D logic blocks (no power pins, ideal levels) ─────────
function gate(id: string, mk: string, en: string, n: number, fn: (...xs: L[]) => L): void {
  const names = Array.from({ length: n }, (_, k) => String.fromCharCode(65 + k));
  def({
    id,
    title: { mk, en },
    family: 'IDEAL',
    abstract: true,
    pins: [...names.map((nm, k) => ({ num: k + 1, name: nm, role: 'in' as PinRole })), { num: n + 1, name: 'Y', role: 'out' }],
    behavior: (io) => io.o('Y', fn(...names.map((nm) => io.i(nm)))),
    kind: 'gate',
    pinoutEvidence: 'standard',
    evidence: [],
  });
}
for (const n of [2, 3, 4]) {
  gate(`gate.and${n}`, `И (AND) ${n} влеза`, `AND ${n}-input`, n, land);
  gate(`gate.or${n}`, `ИЛИ (OR) ${n} влеза`, `OR ${n}-input`, n, lor);
  gate(`gate.nand${n}`, `НИ (NAND) ${n} влеза`, `NAND ${n}-input`, n, lnand);
  gate(`gate.nor${n}`, `НИЛИ (NOR) ${n} влеза`, `NOR ${n}-input`, n, lnor);
}
gate('gate.xor2', 'Ексклузивно ИЛИ (XOR)', 'XOR', 2, lxor);
gate('gate.xnor2', 'Ексклузивно НИЛИ (XNOR)', 'XNOR', 2, (a, b) => lnot(lxor(a, b)));
gate('gate.not', 'НЕ (инвертор)', 'NOT (inverter)', 1, lnot);
gate('gate.buf', 'Бафер', 'Buffer', 1, (a) => lin(a));
def({
  id: 'gate.tribuf',
  title: { mk: 'Бафер со три состојби (EN активен HIGH)', en: 'Tri-state buffer (EN active high)' },
  family: 'IDEAL',
  abstract: true,
  pins: [
    { num: 1, name: 'A', role: 'in' },
    { num: 2, name: 'EN', role: 'in' },
    { num: 3, name: 'Y', role: 'tri' },
  ],
  behavior: (io) => {
    const en = io.i('EN');
    io.o('Y', en === 0 ? 3 : en === 1 ? lin(io.i('A')) : LX);
  },
  kind: 'buffer',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'gate.ocnot',
  title: { mk: 'Инвертор со отворен колектор/дрејн', en: 'Open-collector/drain inverter' },
  family: 'IDEAL',
  abstract: true,
  pins: [
    { num: 1, name: 'A', role: 'in' },
    { num: 2, name: 'Y', role: 'oc' },
  ],
  behavior: (io) => io.o('Y', lnot(io.i('A'))),
  kind: 'gate',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'ff.d',
  title: { mk: 'D флип-флоп (растечки раб)', en: 'D flip-flop (rising edge)' },
  family: 'IDEAL',
  abstract: true,
  pins: P('D CLK ~S ~R Q:o ~QB:o'),
  behavior: (io) => {
    const s = io.i('S');
    const r = io.i('R');
    let q: L = io.s.q ?? io.startup;
    if (s === 0 && r === 0) q = 1;
    else if (s === 0) q = 1;
    else if (r === 0) q = 0;
    else if (s === 2 || r === 2) q = LX;
    else {
      io.s.q = q;
      q = dff(io, 'q', io.rise('CLK'), io.maybeRise('CLK'), io.i('D'));
    }
    io.s.q = q;
    io.o('Q', q);
    io.o('QB', s === 0 && r === 0 ? 1 : lnot(q));
  },
  kind: 'flipflop',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'ff.jk',
  title: { mk: 'JK флип-флоп (растечки раб)', en: 'JK flip-flop (rising edge)' },
  family: 'IDEAL',
  abstract: true,
  pins: P('J CLK K Q:o ~QB:o'),
  behavior: (io) => {
    let q: L = io.s.q ?? io.startup;
    const next = lor(land(io.i('J'), lnot(q)), land(lnot(io.i('K')), q));
    if (io.rise('CLK')) q = next;
    else if (io.maybeRise('CLK') && next !== q) q = LX;
    io.s.q = q;
    io.o('Q', q);
    io.o('QB', lnot(q));
  },
  kind: 'flipflop',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'ff.t',
  title: { mk: 'T флип-флоп (растечки раб)', en: 'T flip-flop (rising edge)' },
  family: 'IDEAL',
  abstract: true,
  pins: P('T CLK Q:o ~QB:o'),
  behavior: (io) => {
    let q: L = io.s.q ?? io.startup;
    const next = lxor(io.i('T'), q);
    if (io.rise('CLK')) q = next;
    else if (io.maybeRise('CLK') && next !== q) q = LX;
    io.s.q = q;
    io.o('Q', q);
    io.o('QB', lnot(q));
  },
  kind: 'flipflop',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'latch.d',
  title: { mk: 'D леч (ниво-активен, EN=1 провиден)', en: 'D latch (level-sensitive, transparent when EN=1)' },
  family: 'IDEAL',
  abstract: true,
  pins: P('D EN Q:o ~QB:o'),
  behavior: (io) => {
    let q: L = io.s.q ?? io.startup;
    const en = io.i('EN');
    const d = lin(io.i('D'));
    if (en === 1) q = d;
    else if (en === 2 && d !== q) q = LX;
    io.s.q = q;
    io.o('Q', q);
    io.o('QB', lnot(q));
  },
  kind: 'latch',
  pinoutEvidence: 'standard',
  evidence: [],
});
def({
  id: 'latch.sr',
  title: { mk: 'SR леч со НИЛИ (S, R активни HIGH)', en: 'SR latch (NOR, S/R active high)' },
  family: 'IDEAL',
  abstract: true,
  pins: P('S R Q:o ~QB:o'),
  behavior: (io) => {
    let q: L = io.s.q ?? io.startup;
    const s = io.i('S');
    const r = io.i('R');
    if (s === 1 && r === 1) {
      io.s.q = LX; // forbidden: both outputs LOW in a NOR latch; next state undefined on release
      io.o('Q', 0);
      io.o('QB', 0);
      return;
    }
    if (s === 1) q = 1;
    else if (r === 1) q = 0;
    else if (s === 2 || r === 2) q = LX;
    io.s.q = q;
    io.o('Q', q);
    io.o('QB', lnot(q));
  },
  kind: 'latch',
  pinoutEvidence: 'standard',
  evidence: [],
});

export const CHIP_BY_ID: Record<string, ChipDef> = Object.fromEntries(CHIPS.map((c) => [c.id, c]));

export function chipPin(def: ChipDef, name: string): ChipPin | undefined {
  return def.pins.find((p) => p.name === name);
}
