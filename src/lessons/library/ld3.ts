// LD-3 — multiplexer 74HCT153 and demultiplexer 74LS139: data routing, a full adder from two MUX4/1 and
// f(A,B,C) = Σm(1,3,4,5,7) with the package wired as one MUX8/1.
import type { Action, Check, Step } from '../schema';
import { all, answer, bus, choiceQ, conn, exercise, exprQ, GND, pin, setting, sig, sigHole, step, tr } from './kit';
import { FIVE, LDSRC, NI_MAN, onBus, powerStep, RAILS, supplyChecks, toRail } from './ld';

const MUX = 'A:e10';
const DMX = 'A:e30';
const INV = 'A:e30';
const NOR = 'A:e40';
const KEEP_RAILS = ['sig:SUPPLY+', 'sig:GROUND', 'BUS'];

function near16(p1: string, n: number, k = 0, pins = 16): string {
  const m = /^([AB]):e(\d+)$/.exec(p1)!;
  const r0 = Number(m[2]);
  const half = pins / 2;
  return n <= half ? `${m[1]}:${'dcba'[k]}${r0 + n - 1}` : `${m[1]}:${'ghij'[k]}${r0 + pins - n}`;
}
const near14 = (p1: string, n: number, k = 0) => near16(p1, n, k, 14);
const w = (a: string, b: string): Action => ({ op: 'wire', a, b });

const FGEN_2HZ: Action[] = [
  { op: 'set', path: 'fgen.shape', value: 'square' },
  { op: 'set', path: 'fgen.freq', value: 2 },
  { op: 'set', path: 'fgen.vpp', value: 5 },
  { op: 'set', path: 'fgen.offset', value: 2.5 },
  { op: 'set', path: 'fgen.on', value: true },
];
const fgenOk: Check = all(
  setting('fgen.shape', { eq: 'square' }),
  setting('fgen.freq', { min: 1, max: 5 }),
  setting('fgen.vpp', { min: 4.8, max: 5.2 }),
  setting('fgen.offset', { min: 2.3, max: 2.7 }),
  setting('fgen.on', { eq: true }),
);
const WIN = 1.0; // two periods at 2 Hz
const blinks = (led: number): Check => ({ kind: 'measure', q: 'Vpp', at: sig(`LED${led}`), expect: { min: 1.5 }, window: WIN });
const steady = (led: number): Check => ({ kind: 'measure', q: 'Vmin', at: sig(`LED${led}`), expect: { min: 1.5 }, window: WIN });
const dark = (led: number): Check => ({ kind: 'measure', q: 'Vmax', at: sig(`LED${led}`), expect: { max: 1.0 }, window: WIN });

/** CD4069 with every input except 1A tied to ground, supplied from the rails */
const inverterChip = (role: string, at: string): Action[] => [
  { op: 'place', role, type: 'ic.CD4069UB', dip: at },
  toRail(at, 14, 14, 0),
  toRail(at, 14, 7, 1),
  ...[3, 5, 9, 11, 13].map((n) => toRail(at, 14, n, 1)),
];
const muxChip = (): Action[] => [{ op: 'place', role: 'U1', type: 'ic.74HC153', params: { family: 'HCT' }, dip: MUX }, toRail(MUX, 16, 16, 0), toRail(MUX, 16, 8, 1)];
const DIO_OUT: Action[] = [0, 1, 2].map((k) => ({ op: 'set', path: `dio.dir.${k}`, value: 'out' }));

const steps: Step[] = [
  // ── task 1: routing
  step({
    id: 'ld3-intro',
    section: 't1',
    kind: 'info',
    text: tr(
      '74HCT153 има две секции MUX4/1 со заеднички селекциони влезови S1 S0 и посебни enable влезови 1E′ и 2E′ (активни на ниско ниво). 74LS139 има две секции DEC2/4 со инвертирани излези; кога enable влезот се користи како податочен влез, секцијата е демултиплексер 1/4.',
      'The 74HCT153 has two MUX4/1 sections with shared select inputs S1 S0 and separate active-low enables 1E′ and 2E′. The 74LS139 has two DEC2/4 sections with inverted outputs; using the enable as the data input turns a section into a 1-to-4 demultiplexer.',
    ),
    evidence: ['LD-3'],
  }),
  step({
    id: 'ld3-rails',
    section: 't1',
    kind: 'set',
    text: tr('VPS на 5 V, SUPPLY+ и GROUND на шините.', 'VPS at 5 V, SUPPLY+ and GROUND on the bus strips.'),
    demo: RAILS,
    check: all(onBus(sig('SUPPLY+')), onBus(GND), setting('vps.vpos', { min: 4.9, max: 5.1 })),
  }),
  step({
    id: 'ld3-mux',
    section: 't1',
    kind: 'place',
    text: tr('Чекор 1: 74HCT153 — пин 8 на маса, пин 16 и пин 1 (1E′) на +5 V, пин 15 (2E′) на маса. Се користи секција 2.', 'Step 1: 74HCT153 — pin 8 to ground, pin 16 and pin 1 (1E′) to +5 V, pin 15 (2E′) to ground. Section 2 is used.'),
    explain: tr('1E′ = 1 ја исклучува секција 1 (излезот 1Y е 0); 2E′ = 0 ја вклучува секција 2.', '1E′ = 1 disables section 1 (1Y = 0); 2E′ = 0 enables section 2.'),
    targets: [{ role: 'U1' }],
    demo: [...muxChip(), toRail(MUX, 16, 1, 0), toRail(MUX, 16, 15, 1)],
    check: all(supplyChecks('U1', 16, 8), FIVE(pin('U1', 1)), conn(pin('U1', 15), GND)),
    evidence: ['LD-3'],
  }),
  step({
    id: 'ld3-mux-leds',
    section: 't1',
    kind: 'connect',
    text: tr('Чекор 2: 2I3 → LED0, 2I2 → LED1, 2I1 → LED2, 2I0 → LED3.', 'Step 2: 2I3 → LED0, 2I2 → LED1, 2I1 → LED2, 2I0 → LED3.'),
    explain: tr('Така LED0–LED3 го покажуваат нивото на секој податочен влез.', 'LED0–LED3 then show the level of each data input.'),
    demo: [w(near16(MUX, 13), sigHole('LED0')), w(near16(MUX, 12), sigHole('LED1')), w(near16(MUX, 11), sigHole('LED2')), w(near16(MUX, 10), sigHole('LED3'))],
    check: all(conn(pin('U1', 13), sig('LED0')), conn(pin('U1', 12), sig('LED1')), conn(pin('U1', 11), sig('LED2')), conn(pin('U1', 10), sig('LED3'))),
  }),
  step({
    id: 'ld3-dmx',
    section: 't1',
    kind: 'place',
    text: tr('Чекор 3: 74LS139 (секција 2 како DMUX1/4) — пин 8 на маса, пин 16 и пин 1 (1EN′) на +5 V; 2Y0 → LED4, 2Y1 → LED5, 2Y2 → LED6, 2Y3 → LED7.', 'Step 3: 74LS139 (section 2 as DMUX1/4) — pin 8 to ground, pin 16 and pin 1 (1EN′) to +5 V; 2Y0 → LED4, 2Y1 → LED5, 2Y2 → LED6, 2Y3 → LED7.'),
    targets: [{ role: 'U2' }],
    demo: [
      { op: 'place', role: 'U2', type: 'ic.74LS139', dip: DMX },
      toRail(DMX, 16, 16, 0),
      toRail(DMX, 16, 8, 1),
      toRail(DMX, 16, 1, 0),
      w(near16(DMX, 12), sigHole('LED4')),
      w(near16(DMX, 11), sigHole('LED5')),
      w(near16(DMX, 10), sigHole('LED6')),
      w(near16(DMX, 9), sigHole('LED7')),
    ],
    check: all(
      supplyChecks('U2', 16, 8),
      FIVE(pin('U2', 1)),
      conn(pin('U2', 12), sig('LED4')),
      conn(pin('U2', 11), sig('LED5')),
      conn(pin('U2', 10), sig('LED6')),
      conn(pin('U2', 9), sig('LED7')),
    ),
  }),
  step({
    id: 'ld3-sel',
    section: 't1',
    kind: 'connect',
    text: tr('Чекор 4: S1 (пин 2 на 153) → 2S1 (пин 13 на 139), S0 (пин 14 на 153) → 2S0 (пин 14 на 139).', 'Step 4: S1 (153 pin 2) → 2S1 (139 pin 13), S0 (153 pin 14) → 2S0 (139 pin 14).'),
    demo: [w(near16(MUX, 2, 1), near16(DMX, 13, 1)), w(near16(MUX, 14, 1), near16(DMX, 14, 1))],
    check: all(conn(pin('U1', 2), pin('U2', 13)), conn(pin('U1', 14), pin('U2', 14))),
  }),
  step({
    id: 'ld3-yen',
    section: 't1',
    kind: 'connect',
    text: tr('Чекор 5: излезот 2Y (пин 9 на 153) → 2E′ (пин 15 на 139). Така 139 станува демултиплексер.', 'Step 5: output 2Y (153 pin 9) → 2E′ (139 pin 15). The 139 now works as a demultiplexer.'),
    demo: [w(near16(MUX, 9, 1), near16(DMX, 15, 1))],
    check: conn(pin('U1', 9), pin('U2', 15)),
  }),
  powerStep('t1', 'ld3-power'),
  step({
    id: 'ld3-00',
    section: 't1',
    kind: 'observe',
    persist: false,
    text: tr('Чекор 6: S1 и S0 на маса (S1S0 = 00). На 2I0 доведете правоаголни импулси 0–5 V, f = 2 Hz од функцискиот генератор. Кои LED трепкаат и зошто?', 'Step 6: S1 and S0 to ground (S1S0 = 00). Feed 0–5 V square pulses at f = 2 Hz from the function generator to 2I0. Which LEDs blink, and why?'),
    explain: tr('MUX го праќа 2I0 на 2Y; 2Y е enable на DMUX: кога е 0, излезот 2Y0 оди на 0 (LED4 се гасне); кога е 1, сите излези се 1.', 'The MUX routes 2I0 to 2Y; 2Y enables the DMUX: when it is 0, output 2Y0 goes low (LED4 off); when it is 1, all outputs are high.'),
    targets: [{ control: 'fgen' }, { role: 'U1', pin: '10' }],
    demo: [w(near16(MUX, 2), bus(1, 1, 11)), w(near16(MUX, 14), bus(2, 1, 12)), ...FGEN_2HZ, w(sigHole('FGEN', 1), near16(MUX, 10, 1))],
    questions: ['q3-00'],
    check: all(conn(pin('U1', 2), GND), conn(pin('U1', 14), GND), conn(pin('U1', 10), sig('FGEN')), fgenOk, blinks(3), blinks(4), steady(5), steady(6), steady(7), answer('q3-00')),
  }),
  step({
    id: 'ld3-high',
    section: 't1',
    kind: 'answer',
    text: tr('Што би се случило со LED ако S1S0 се стават на 1 (на +5 V), а генераторот остане на 2I0?', 'What would the LEDs do if S1S0 were set to 1 (+5 V) while the generator stays on 2I0?'),
    questions: ['q3-high'],
    check: answer('q3-high'),
  }),
  step({
    id: 'ld3-11',
    section: 't1',
    kind: 'observe',
    persist: false,
    text: tr('Чекор 7: S1 = 1, S0 = 1, а генераторот преместете го на 2I3. Кои LED трепкаат?', 'Step 7: S1 = 1, S0 = 1, and move the generator to 2I3. Which LEDs blink?'),
    demo: [
      { op: 'unwire', a: near16(MUX, 2) },
      w(near16(MUX, 2), bus(1, 0, 11)),
      { op: 'unwire', a: near16(MUX, 14) },
      w(near16(MUX, 14), bus(2, 0, 12)),
      { op: 'unwire', a: near16(MUX, 10, 1) },
      w(sigHole('FGEN', 1), near16(MUX, 13, 1)),
    ],
    questions: ['q3-11'],
    check: all(FIVE(pin('U1', 2)), FIVE(pin('U1', 14)), conn(pin('U1', 13), sig('FGEN')), blinks(0), blinks(7), steady(4), steady(5), steady(6), answer('q3-11')),
  }),
  step({
    id: 'ld3-01',
    section: 't1',
    kind: 'observe',
    persist: false,
    text: tr('Задача: тестирајте ја комбинацијата S1S0 = 01. На кој влез треба да оди генераторот?', 'Task: test S1S0 = 01. Which input must the generator feed?'),
    demo: [{ op: 'unwire', a: near16(MUX, 2) }, w(near16(MUX, 2), bus(1, 1, 11)), { op: 'unwire', a: near16(MUX, 13, 1) }, w(sigHole('FGEN', 1), near16(MUX, 11, 1))],
    questions: ['q3-10'],
    check: all(conn(pin('U1', 2), GND), FIVE(pin('U1', 14)), conn(pin('U1', 11), sig('FGEN')), blinks(2), blinks(5), steady(4), steady(6), steady(7), dark(0), answer('q3-10')),
  }),
  // ── task 2: full adder with two MUX4/1
  step({
    id: 'ld3-fa-eq',
    section: 'fa',
    kind: 'answer',
    text: tr('Задача 2, Чекор 1: од комбинационата таблица одредете S(A, B, Cin) и Cout(A, B, Cin). Користете C за Cin.', 'Task 2, step 1: from the truth table find S(A, B, Cin) and Cout(A, B, Cin). Use C for Cin.'),
    questions: ['q3-s', 'q3-co'],
    check: all(answer('q3-s'), answer('q3-co')),
    formula: 'full-adder',
  }),
  step({
    id: 'ld3-fa-data',
    section: 'fa',
    kind: 'answer',
    text: tr('Чекор 2: со A = S1 и B = S0, податочните влезови се функции само од C. Одредете 1I1, 2I0 и 2I1.', 'Step 2: with A = S1 and B = S0 the data inputs are functions of C only. Find 1I1, 2I0 and 2I1.'),
    explain: tr('За AB = 01 сумата е S = 0 ⊕ 1 ⊕ C = C′, па 1I1 = C′. Преносот за AB = 00 е секогаш 0, а за AB = 01 е еднаков на C.', 'For AB = 01 the sum is S = 0 ⊕ 1 ⊕ C = C′, so 1I1 = C′. The carry for AB = 00 is always 0, and for AB = 01 it equals C.'),
    questions: ['q3-1i1', 'q3-2i0', 'q3-2i1'],
    check: all(answer('q3-1i1'), answer('q3-2i0'), answer('q3-2i1')),
  }),
  step({
    id: 'ld3-fa-build',
    section: 'fa',
    kind: 'connect',
    text: tr(
      'Чекор 3–4: ослободете ја плочата и поврзете го собирачот: пин 8 на маса, пин 16 на +5 V, пин 1 и пин 15 на маса. A → S1 (DIO0), B → S0 (DIO1), Cin од DIO2; C′ од CD4069. Секција 1 дава S (1Y → LED0), секција 2 дава Cout (2Y → LED1).',
      'Steps 3–4: clear the board and wire the adder: pin 8 to ground, pin 16 to +5 V, pins 1 and 15 to ground. A → S1 (DIO0), B → S0 (DIO1), Cin from DIO2; C′ from a CD4069. Section 1 gives S (1Y → LED0), section 2 gives Cout (2Y → LED1).',
    ),
    hints: [tr('1I0 = C, 1I1 = C′, 1I2 = C′, 1I3 = C; 2I0 = 0, 2I1 = C, 2I2 = C, 2I3 = 1.', '1I0 = C, 1I1 = C′, 1I2 = C′, 1I3 = C; 2I0 = 0, 2I1 = C, 2I2 = C, 2I3 = 1.')],
    demo: [
      { op: 'set', path: 'fgen.on', value: false },
      { op: 'clear', keep: KEEP_RAILS },
      ...muxChip(),
      toRail(MUX, 16, 1, 1),
      toRail(MUX, 16, 15, 1),
      w(near16(MUX, 2), sigHole('DIO0', 1)),
      w(near16(MUX, 14), sigHole('DIO1', 1)),
      ...inverterChip('N1', INV),
      w(near14(INV, 1), sigHole('DIO2', 2)),
      // Cin node in block B row 1
      w(sigHole('DIO2', 1), 'B:a1'),
      w(near16(MUX, 6), 'B:b1'),
      w(near16(MUX, 3), 'B:c1'),
      w(near16(MUX, 11), 'B:d1'),
      w(near16(MUX, 12), 'B:e1'),
      // C′ from inverter 1 (pin 2)
      w(near16(MUX, 5), near14(INV, 2)),
      w(near16(MUX, 4), near14(INV, 2, 1)),
      toRail(MUX, 16, 10, 1),
      toRail(MUX, 16, 13, 0),
      w(near16(MUX, 7), sigHole('LED0', 1)),
      w(near16(MUX, 9), sigHole('LED1', 1)),
      ...DIO_OUT,
    ],
    check: all(supplyChecks('U1', 16, 8), supplyChecks('N1', 14, 7), conn(pin('U1', 1), GND), conn(pin('U1', 15), GND), conn(pin('U1', 'S1'), sig('DIO0')), conn(pin('U1', 'S0'), sig('DIO1'))),
    evidence: ['LD-3'],
  }),
  step({
    id: 'ld3-fa-tt',
    section: 'fa',
    kind: 'measure',
    text: tr('Потврдете ја комбинационата таблица: менувајте ги DIO0–DIO2 (Digital Writer) и следете ги LED0 (S) и LED1 (Cout).', 'Verify the truth table: step DIO0–DIO2 (Digital Writer) and watch LED0 (S) and LED1 (Cout).'),
    check: {
      kind: 'logic-table',
      inputs: [
        { name: 'A', control: { dio: 0 }, at: pin('U1', 'S1') },
        { name: 'B', control: { dio: 1 }, at: pin('U1', 'S0') },
        { name: 'C', control: { dio: 2 } },
      ],
      outputs: [
        { name: 'S', read: { at: pin('U1', '1Y') } },
        { name: 'CO', read: { at: pin('U1', '2Y') } },
      ],
      expr: { S: 'A⊕B⊕C', CO: 'AB+AC+BC' },
    },
  }),
  // ── task 3: f = Σm(1,3,4,5,7) with MUX8/1
  step({
    id: 'ld3-f-min',
    section: 'f',
    kind: 'answer',
    text: tr('Задача 3: f(A, B, C) = Σm(1, 3, 4, 5, 7). Најдете минимален израз (за проверка на реализацијата).', 'Task 3: f(A, B, C) = Σm(1, 3, 4, 5, 7). Find a minimal expression (to check the realisation).'),
    questions: ['q3-f'],
    check: answer('q3-f'),
    formula: 'kmap',
  }),
  step({
    id: 'ld3-f-build',
    section: 'f',
    kind: 'connect',
    text: tr(
      'Поврзете го 74HCT153 како MUX8/1 (Слика 7): A → 1E′, A′ (CD4069) → 2E′, B → S1, C → S0 (A, B, C од DIO0, DIO1, DIO2). Податоци: секција 1 = 0, 1, 0, 1; секција 2 = 1, 1, 0, 1. ИЛИ од 1Y и 2Y: NOR (CD4001) па NOR како инвертор; излезот f на LED0.',
      'Wire the 74HCT153 as a MUX8/1 (Figure 7): A → 1E′, A′ (CD4069) → 2E′, B → S1, C → S0 (A, B, C from DIO0, DIO1, DIO2). Data: section 1 = 0, 1, 0, 1; section 2 = 1, 1, 0, 1. OR of 1Y and 2Y: a NOR (CD4001) followed by a NOR used as an inverter; output f to LED0.',
    ),
    explain: tr('Оневозможена секција дава 0 на излезот, па ИЛИ од двата излеза ја дава вредноста на вклучената секција.', 'A disabled section outputs 0, so ORing the two outputs gives the value of the enabled section.'),
    demo: [
      { op: 'clear', keep: KEEP_RAILS },
      ...muxChip(),
      w(near16(MUX, 1), sigHole('DIO0', 1)),
      w(near16(MUX, 2), sigHole('DIO1', 1)),
      w(near16(MUX, 14), sigHole('DIO2', 1)),
      ...inverterChip('N1', INV),
      w(near14(INV, 1), sigHole('DIO0', 2)),
      w(near16(MUX, 15), near14(INV, 2)),
      toRail(MUX, 16, 6, 1),
      toRail(MUX, 16, 5, 0),
      toRail(MUX, 16, 4, 1),
      toRail(MUX, 16, 3, 0),
      toRail(MUX, 16, 10, 0),
      toRail(MUX, 16, 11, 0),
      toRail(MUX, 16, 12, 1),
      toRail(MUX, 16, 13, 0),
      { op: 'place', role: 'U3', type: 'ic.CD4001B', dip: NOR },
      toRail(NOR, 14, 14, 0),
      toRail(NOR, 14, 7, 1),
      ...[8, 9, 12, 13].map((n) => toRail(NOR, 14, n, 1)),
      w(near14(NOR, 1), near16(MUX, 7)),
      w(near14(NOR, 2), near16(MUX, 9)),
      w(near14(NOR, 3), near14(NOR, 5)),
      w(near14(NOR, 5, 1), near14(NOR, 6, 1)),
      w(near14(NOR, 4), sigHole('LED0', 1)),
      ...DIO_OUT,
    ],
    check: all(supplyChecks('U1', 16, 8), supplyChecks('N1', 14, 7), supplyChecks('U3', 14, 7), conn(pin('U1', 1), sig('DIO0')), conn(pin('U1', 'S1'), sig('DIO1')), conn(pin('U1', 'S0'), sig('DIO2'))),
  }),
  step({
    id: 'ld3-f-tt',
    section: 'f',
    kind: 'measure',
    text: tr('Чекор 3: потврдете го поврзувањето — менувајте ги A, B, C и следете ја LED0.', 'Step 3: verify the wiring — change A, B, C and watch LED0.'),
    check: {
      kind: 'logic-table',
      inputs: [
        { name: 'A', control: { dio: 0 } },
        { name: 'B', control: { dio: 1 } },
        { name: 'C', control: { dio: 2 } },
      ],
      outputs: [{ name: 'F', read: { boardLed: 0 } }],
      expr: { F: "C+AB'" },
    },
  }),
];

export const ld3 = exercise({
  id: 'ld-3',
  subject: 'LD',
  number: 'ЛВ 3',
  title: tr('Мултиплексери (74HCT153) и демултиплексери (74LS139)', 'Multiplexers (74HCT153) and demultiplexers (74LS139)'),
  summary: tr(
    'Рутирање податоци со MUX4/1 и DMUX1/4, потполн собирач од два MUX4/1 и функција од три променливи со MUX8/1 на NI ELVIS II+.',
    'Data routing with a MUX4/1 and DMUX1/4, a full adder from two MUX4/1, and a 3-variable function with a MUX8/1 on the NI ELVIS II+.',
  ),
  objectives: [
    tr('Работа на мултиплексер и демултиплексер (enable активен на 0)', 'How a multiplexer and demultiplexer work (active-low enable)'),
    tr('Реализација на функции со мултиплексер', 'Realising functions with a multiplexer'),
    tr('Проширување MUX4/1 → MUX8/1 со enable влезовите', 'Expanding MUX4/1 → MUX8/1 with the enable inputs'),
  ],
  topics: ['ld.mux', 'ld.demux', 'ld.adder', 'ld.function-realisation'],
  prerequisites: ['ld-1'],
  sources: [
    { id: 'LD-3', kind: 'lab-sheet', doc: `${LDSRC}/LD2026_LabVezba_br3.pdf`, loc: 'p. 1–9' },
    { id: 'TI-74HC153', kind: 'datasheet', doc: 'TI SN74HC153 / NXP 74HCT153 dual 4-input multiplexer' },
    { id: 'TI-74LS139', kind: 'datasheet', doc: 'TI SN74LS139A dual 2-to-4 decoder/demultiplexer' },
    NI_MAN,
  ],
  sourceBacked: true,
  workspace: 'bench',
  board: 'ni-elvis-2plus',
  instruments: ['vps', 'fgen', 'dio'],
  inventory: [
    { type: 'ic.74HC153', params: { family: 'HCT' }, qty: 1 },
    { type: 'ic.74LS139', qty: 1 },
    { type: 'ic.CD4069UB', qty: 1 },
    { type: 'ic.CD4001B', qty: 1 },
  ],
  roles: [
    { role: 'U1', type: 'ic.74HC153', label: tr('74HCT153 (MUX 2× 4/1)', '74HCT153 (MUX 2× 4/1)') },
    { role: 'U2', type: 'ic.74LS139', label: tr('74LS139 (DEC/DMUX 2× 2/4)', '74LS139 (DEC/DMUX 2× 2/4)') },
    { role: 'N1', type: 'ic.CD4069UB', label: tr('CD4069 (6× НЕ)', 'CD4069 (6× NOT)') },
    { role: 'U3', type: 'ic.CD4001B', label: tr('CD4001 (4× НИЛИ)', 'CD4001 (4× NOR)') },
  ],
  questions: [
    choiceQ(
      'q3-00',
      tr('S1S0 = 00, генератор на 2I0: кои LED трепкаат?', 'S1S0 = 00, generator on 2I0: which LEDs blink?'),
      [
        ['3-4', tr('LED3 (влезот 2I0) и LED4 (излезот 2Y0′)', 'LED3 (input 2I0) and LED4 (output 2Y0′)')],
        ['all', tr('Сите LED4–LED7', 'All of LED4–LED7')],
        ['none', tr('Ниедна', 'None')],
      ],
      ['3-4'],
      tr('LED5–LED7 постојано светат: излезите на 74LS139 се активни на 0, а изборот 00 го менува само 2Y0′.', 'LED5–LED7 stay lit: the 74LS139 outputs are active-low and select 00 only switches 2Y0′.'),
    ),
    choiceQ(
      'q3-high',
      tr('S1S0 = 11, генераторот на 2I0:', 'S1S0 = 11 with the generator on 2I0:'),
      [
        ['only3', tr('Трепка само LED3 (самиот генератор); MUX го бира 2I3 што не е возбуден, па излезите на DMUX стојат', 'Only LED3 blinks (the generator itself); the MUX selects the undriven 2I3, so the DMUX outputs stay put')],
        ['7', tr('Трепка LED7', 'LED7 blinks')],
      ],
      ['only3'],
      tr('Неизбраниот влез не влијае на излезот (конфликт C-14: неповрзаните влезови 2I1–2I3 не се дефинирани).', 'An unselected input does not affect the output (conflict C-14: the open inputs 2I1–2I3 are undefined).'),
    ),
    choiceQ(
      'q3-11',
      tr('S1S0 = 11, генератор на 2I3: кои LED трепкаат?', 'S1S0 = 11, generator on 2I3: which LEDs blink?'),
      [
        ['0-7', tr('LED0 (2I3) и LED7 (2Y3′)', 'LED0 (2I3) and LED7 (2Y3′)')],
        ['3-4', tr('LED3 и LED4', 'LED3 and LED4')],
      ],
      ['0-7'],
    ),
    choiceQ(
      'q3-10',
      tr('За S1S0 = 10 генераторот оди на … и трепкаат …', 'For S1S0 = 10 the generator goes to … and … blink'),
      [
        ['2i2', tr('2I2; LED1 и LED6', '2I2; LED1 and LED6')],
        ['2i1', tr('2I1; LED2 и LED5', '2I1; LED2 and LED5')],
        ['2i3', tr('2I3; LED0 и LED7', '2I3; LED0 and LED7')],
      ],
      ['2i2'],
      tr('Изборот е бинарен број S1S0: 10₂ = 2 → влез 2I2 и излез 2Y2′. (01 → 2I1, LED2 и LED5, како што измеривте.)', 'The select is the binary number S1S0: 10₂ = 2 → input 2I2 and output 2Y2′. (01 → 2I1, LED2 and LED5, as you measured.)'),
    ),
    exprQ('q3-s', tr('S(A, B, C) =', 'S(A, B, C) ='), ['A', 'B', 'C'], 'A⊕B⊕C', 'A⊕B⊕C'),
    exprQ('q3-co', tr('Cout(A, B, C) =', 'Cout(A, B, C) ='), ['A', 'B', 'C'], 'AB+AC+BC', 'AB+AC+BC'),
    exprQ('q3-1i1', tr('1I1 =', '1I1 ='), ['C'], "C'", "C'"),
    exprQ('q3-2i0', tr('2I0 =', '2I0 ='), ['C'], '0', '0'),
    exprQ('q3-2i1', tr('2I1 =', '2I1 ='), ['C'], 'C', 'C'),
    exprQ('q3-f', tr('f(A, B, C) =', 'f(A, B, C) ='), ['A', 'B', 'C'], "A'B'C+A'BC+AB'C'+AB'C+ABC", "C+AB'", undefined, tr('Колоната C = 1 е полна (m1, m3, m5, m7) → C; m4 → AB′. f = C + AB′.', 'The C = 1 column is full (m1, m3, m5, m7) → C; m4 adds AB′. f = C + AB′.')),
  ],
  steps,
  expected: [
    tr('00: трепкаат LED3 и LED4; 11 (генератор на 2I3): LED0 и LED7; 01: LED2 и LED5; 10: LED1 и LED6.', '00: LED3 and LED4 blink; 11 (generator on 2I3): LED0 and LED7; 01: LED2 and LED5; 10: LED1 and LED6.'),
    tr('Собирач: 1I = C, C′, C′, C; 2I = 0, C, C, 1.', 'Adder: 1I = C, C′, C′, C; 2I = 0, C, C, 1.'),
    tr('f = C + AB′; секција 1 = 0101, секција 2 = 1101.', 'f = C + AB′; section 1 = 0101, section 2 = 1101.'),
  ],
  notes: [tr('Влезовите A, B, C се земаат од Digital Writer (DIO0–DIO2) наместо од рачни жици, за да може проверката да ги измине сите комбинации. C-14: неизбраните влезови врзани само на LED0–LED2 се „во воздух“.', 'Inputs A, B, C come from the Digital Writer (DIO0–DIO2) instead of hand-moved wires so the check can walk all combinations. C-14: unselected inputs tied only to LED0–LED2 are floating.')],
  minutes: 120,
});
