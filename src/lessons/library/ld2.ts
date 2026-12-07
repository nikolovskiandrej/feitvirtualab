// LD-2 — 4-bit magnitude comparator (CD4063) and 4-bit full adder (74HC283) with an 8× SPST DIP switch.
import type { Action, Check, Endpoint, MeasureTable, Step } from '../schema';
import { all, any, answer, bus, choiceQ, conn, exercise, exprQ, GND, notConn, numQ, part, pin, setting, sig, sigHole, step, tr } from './kit';
import { FIVE, LDSRC, NI_MAN, onBus, powerStep, RAILS, RAILS_B, supplyChecks, toAnyLed, toRail } from './ld';

// DIP switch with pin 1 at A:e3: switch k joins pin k (A:e(2+k)) and pin 17−k (A:f(2+k)).
const SW_AT = 'A:e3';
const swRow = (k: number) => 2 + k;
const CMP = 'B:e20';
const ADD = 'B:e35';

const R_PULL = { type: 'resistor', params: { R: { min: 330, max: 100e3, unit: 'Ω' } } };
const pulled = (x: Endpoint, to: Endpoint): Check => ({ kind: 'series', a: x, b: to, chain: [R_PULL] });
const toFive = (x: Endpoint): Check => any(pulled(x, sig('SUPPLY+')), pulled(x, sig('+5V')));

/** switch k between +5 V and a pull-down (or between ground and a pull-up), either orientation */
function swWired(k: number): Check {
  const p = pin('SW', k);
  const q = pin('SW', 17 - k);
  return any(all(FIVE(p), pulled(q, GND)), all(FIVE(q), pulled(p, GND)), all(conn(p, GND), toFive(q)), all(conn(q, GND), toFive(p)));
}

/** a logic input fed from a switch node (not tied straight to a rail) */
const fromSwitch = (e: Endpoint): Check =>
  all(any(...Array.from({ length: 16 }, (_, n) => conn(e, pin('SW', n + 1)))), { kind: 'not', check: FIVE(e) }, notConn(e, GND));

const nib = (x: number) => [3, 2, 1, 0].map((b) => (x >> b) & 1);
/** demo: switch levels for A (switches 1–4, MSB first) and B (switches 5–8) with pull-down wiring (ON = 1) */
const setAB = (a: number, b: number): Action[] => [...nib(a), ...nib(b)].map((v, i) => ({ op: 'param', role: 'SW', key: `s${i + 1}`, value: v === 1 }));

const DIP_ACTIONS: Action[] = [
  { op: 'place', role: 'SW', type: 'dipswitch8', dip: SW_AT },
  ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((k): Action[] => [
    { op: 'wire', a: `A:d${swRow(k)}`, b: bus(1, 0, swRow(k)) },
    { op: 'place', role: `RP${k}`, type: 'resistor', params: { R: '1k' }, pins: { '1': `A:j${swRow(k)}`, '2': bus(2, 1, swRow(k)) } },
  ]),
];

const bitNames = (p: string) => [3, 2, 1, 0].map((b) => `${p}${b}`);
const inRow = (a: number, b: number, extra: Record<string, number> = {}) => {
  const r: Record<string, number> = {};
  nib(a).forEach((v, i) => (r[`A${3 - i}`] = v));
  nib(b).forEach((v, i) => (r[`B${3 - i}`] = v));
  return { ...r, ...extra };
};

const CMP_ROWS: Array<[number, number]> = [
  [0, 0],
  [10, 4],
  [11, 12],
  [15, 15],
  [3, 15],
];
const cmpTable: MeasureTable = {
  id: 'cmp',
  title: tr('Тестирање на CD4063', 'Testing the CD4063'),
  inputs: [...bitNames('A'), ...bitNames('B')].map((n) => ({ name: n, at: pin('U1', n) })),
  outputs: [
    { name: 'GT', q: 'logic', at: pin('U1', 'GTO') },
    { name: 'EQ', q: 'logic', at: pin('U1', 'EQO') },
    { name: 'LT', q: 'logic', at: pin('U1', 'LTO') },
  ],
  rows: CMP_ROWS.map(([a, b]) => ({ in: inRow(a, b), expect: { GT: a > b ? 1 : 0, EQ: a === b ? 1 : 0, LT: a < b ? 1 : 0 } })),
};

const ADD_ROWS: Array<[number, number, number]> = [
  [4, 9, 0],
  [4, 9, 1],
  [12, 15, 1],
  [15, 15, 0],
  [15, 15, 1],
];
const addTable: MeasureTable = {
  id: 'add',
  title: tr('Тестирање на 74HC283', 'Testing the 74HC283'),
  inputs: [...bitNames('A'), ...bitNames('B'), 'CIN'].map((n) => ({ name: n === 'CIN' ? 'C' : n, at: pin('U2', n) })),
  outputs: [...['S3', 'S2', 'S1', 'S0'].map((n) => ({ name: n, q: 'logic' as const, at: pin('U2', n) })), { name: 'CO', q: 'logic', at: pin('U2', 'COUT') }],
  rows: ADD_ROWS.map(([a, b, c]) => {
    const s = a + b + c;
    const exp: Record<string, number> = { CO: s >> 4 };
    nib(s & 15).forEach((v, i) => (exp[`S${3 - i}`] = v));
    return { in: inRow(a, b, { C: c }), expect: exp };
  }),
};

// adder wiring: A3 A2 A1 A0 B3 B2 B1 B0 from switches 1…8 (holes in column h of the switch rows)
const ADD_PINS: Array<[string, number]> = [
  ['A3', 12],
  ['A2', 14],
  ['A1', 3],
  ['A0', 5],
  ['B3', 11],
  ['B2', 15],
  ['B1', 2],
  ['B0', 6],
];
const CMP_PINS: Array<[string, number]> = [
  ['A3', 15],
  ['A2', 13],
  ['A1', 12],
  ['A0', 10],
  ['B3', 1],
  ['B2', 14],
  ['B1', 11],
  ['B0', 9],
];
// a free hole in the row of DIP-16 pin n (pin 1 at `p1`), k-th hole outward from the chip
function near16(p1: string, n: number, k = 0): string {
  const m = /^([AB]):e(\d+)$/.exec(p1)!;
  const r0 = Number(m[2]);
  return n <= 8 ? `${m[1]}:${'dcba'[k]}${r0 + n - 1}` : `${m[1]}:${'ghij'[k]}${r0 + 16 - n}`;
}

const steps: Step[] = [
  step({
    id: 'ld2-intro',
    section: 'dip',
    kind: 'info',
    text: tr(
      'DIP прекинувачот има 8 одделни SPST прекинувачи во едно пакување. Прекинувачот k ги поврзува пиновите k и 17−k (спротивните пинови во ист ред). Секој прекинувач се врзува меѓу +5 V и влезот, а pull-down отпорник го држи влезот на маса кога прекинувачот е отворен.',
      'The DIP switch packs 8 separate SPST switches. Switch k joins pins k and 17−k (opposite pins in the same row). Each switch goes between +5 V and the input; a pull-down resistor holds the input at ground while the switch is open.',
    ),
    explain: tr(
      'Без pull-down отпорник отворениот прекинувач го остава влезот „во воздух“ (недефинирано ниво). Без отпорникот, пак, затворениот прекинувач би направил куса врска +5 V – маса.',
      'Without the pull-down an open switch leaves the input floating (undefined level); and without any resistor a closed switch would short +5 V to ground.',
    ),
    evidence: ['LD-2'],
  }),
  step({
    id: 'ld2-rails',
    section: 'dip',
    kind: 'set',
    text: tr('Поставете VPS (SUPPLY+) на 5 V и доведете SUPPLY+ и GROUND до шините лево, во средина и десно од протобордот.', 'Set the VPS (SUPPLY+) to 5 V and bring SUPPLY+ and GROUND to the bus strips on the left, centre and right of the breadboard.'),
    targets: [{ signal: 'SUPPLY+' }, { signal: 'GROUND' }, { control: 'vps.vpos' }],
    demo: [...RAILS, ...RAILS_B],
    check: all(onBus(sig('SUPPLY+')), onBus(GND), setting('vps.vpos', { min: 4.9, max: 5.1 })),
  }),
  step({
    id: 'ld2-dip',
    section: 'dip',
    kind: 'place',
    text: tr('Поставете го DIP прекинувачот преку централниот процеп на блокот.', 'Place the DIP switch across the centre gap of the block.'),
    targets: [{ role: 'SW' }],
    demo: [DIP_ACTIONS[0]],
    check: part('SW'),
  }),
  step({
    id: 'ld2-dip-wire',
    section: 'dip',
    kind: 'connect',
    text: tr('Поврзете ги сите 8 прекинувачи како на Слика 2: едниот контакт на +5 V, другиот на маса преку pull-down отпорник (1 kΩ). Тој контакт е излезот на прекинувачот.', 'Wire all 8 switches as in Figure 2: one contact to +5 V, the other to ground through a pull-down resistor (1 kΩ). That contact is the switch output.'),
    hints: [tr('Конфигурација со pull-up отпорник (прекинувач кон маса) исто така е прифатлива — тогаш ON = 0.', 'A pull-up configuration (switch to ground) is also accepted — then ON = 0.')],
    demo: DIP_ACTIONS.slice(1),
    check: all(...[1, 2, 3, 4, 5, 6, 7, 8].map(swWired)),
    evidence: ['LD-2'],
  }),
  powerStep('dip', 'ld2-power'),
  step({
    id: 'ld2-pull',
    section: 'dip',
    kind: 'answer',
    text: tr('Проверете го разбирањето на pull-down отпорникот.', 'Check your understanding of the pull-down resistor.'),
    questions: ['q2-pull'],
    check: answer('q2-pull'),
  }),
  // ── comparator
  step({
    id: 'ld2-cmp-place',
    section: 'cmp',
    kind: 'place',
    text: tr('Поставете го CD4063 и напојте го: VSS (пин 8) на маса, VDD (пин 16) на +5 V.', 'Place the CD4063 and supply it: VSS (pin 8) to ground, VDD (pin 16) to +5 V.'),
    targets: [{ role: 'U1' }],
    demo: [{ op: 'place', role: 'U1', type: 'ic.CD4063B', dip: CMP }, toRail(CMP, 16, 16, 0), toRail(CMP, 16, 8, 1)],
    check: supplyChecks('U1', 16, 8),
    evidence: ['LD-2', 'TI-CD4063B'],
  }),
  step({
    id: 'ld2-cmp-cascade',
    section: 'cmp',
    kind: 'connect',
    text: tr('Влезови за каскадирање (еден чип = 4-битно споредување): пин 2 (A<B IN) = LOW, пин 3 (A=B IN) = HIGH, пин 4 (A>B IN) = LOW.', 'Cascade inputs (one chip = 4-bit comparison): pin 2 (A<B IN) = LOW, pin 3 (A=B IN) = HIGH, pin 4 (A>B IN) = LOW.'),
    explain: tr('Каскадните влезови го кажуваат резултатот од „помалку значајниот“ чип. Кога нема таков, велиме дека тој дал A=B.', 'The cascade inputs carry the result of a less significant chip. With none, we pretend it reported A=B.'),
    questions: ['q2-cascade'],
    demo: [toRail(CMP, 16, 2, 1), toRail(CMP, 16, 3, 0), toRail(CMP, 16, 4, 1)],
    check: all(conn(pin('U1', 'LTI'), GND), FIVE(pin('U1', 'EQI')), conn(pin('U1', 'GTI'), GND), answer('q2-cascade')),
  }),
  step({
    id: 'ld2-cmp-inputs',
    section: 'cmp',
    kind: 'connect',
    text: tr('Поврзете ги A3…A0 и B3…B0 на излезите на прекинувачите (A3 – прекинувач 1, A2 – 2, A1 – 3, A0 – 4, B3 – 5, B2 – 6, B1 – 7, B0 – 8).', 'Connect A3…A0 and B3…B0 to the switch outputs (A3 – switch 1, A2 – 2, A1 – 3, A0 – 4, B3 – 5, B2 – 6, B1 – 7, B0 – 8).'),
    explain: tr('Редоследот не мора да е ваков — проверката го чита вистинското ниво на секој пин — но вака најлесно се поставува бројот.', 'Any order works — the check reads the real level of each pin — but this order makes setting the numbers easiest.'),
    demo: CMP_PINS.map(([, n], i): Action => ({ op: 'wire', a: `A:g${swRow(i + 1)}`, b: near16(CMP, n) })),
    check: all(...CMP_PINS.map(([name]) => fromSwitch(pin('U1', name)))),
  }),
  step({
    id: 'ld2-cmp-leds',
    section: 'cmp',
    kind: 'connect',
    text: tr('Излезите A>B (пин 5), A=B (пин 6) и A<B (пин 7) поврзете ги на корисничките LED на NI ELVIS (десно).', 'Connect outputs A>B (pin 5), A=B (pin 6) and A<B (pin 7) to the NI ELVIS user LEDs (right side).'),
    explain: tr('Корисничките LED на плочата веќе имаат отпорник кон маса.', 'The board user LEDs already have a series resistor to ground.'),
    demo: [
      { op: 'wire', a: near16(CMP, 5), b: sigHole('LED0') },
      { op: 'wire', a: near16(CMP, 6), b: sigHole('LED1') },
      { op: 'wire', a: near16(CMP, 7), b: sigHole('LED2') },
    ],
    check: all(toAnyLed(pin('U1', 'GTO')), toAnyLed(pin('U1', 'EQO')), toAnyLed(pin('U1', 'LTO'))),
  }),
  step({
    id: 'ld2-cmp-table',
    section: 'cmp',
    kind: 'measure',
    table: 'cmp',
    text: tr('Пополнете ја табелата: за секој пар (A, B) поставете ги прекинувачите и запишете ги излезите.', 'Fill in the table: for each pair (A, B) set the switches and record the outputs.'),
    demo: CMP_ROWS.flatMap(([a, b]): Action[] => [...setAB(a, b), { op: 'record', table: 'cmp' }]),
    check: { kind: 'record', table: 'cmp' },
  }),
  // ── adder
  step({
    id: 'ld2-cout',
    section: 'add',
    kind: 'answer',
    text: tr('За дома: со Карноова мапа определете го преносот на излез Co(A, B, C) на еднобитниот потполн собирач (C = Ci).', 'Homework: use a Karnaugh map to find the carry-out Co(A, B, C) of a 1-bit full adder (C = Ci).'),
    questions: ['q2-cout'],
    check: answer('q2-cout'),
    formula: 'full-adder',
  }),
  step({
    id: 'ld2-add-place',
    section: 'add',
    kind: 'place',
    text: tr('Самостојно: поставете го 74HC283 и напојте го (GND пин 8, VCC пин 16). Прекинувачите остануваат поврзани.', 'On your own: place the 74HC283 and supply it (GND pin 8, VCC pin 16). Keep the switch wiring.'),
    demo: [{ op: 'place', role: 'U2', type: 'ic.74HC283', dip: ADD }, toRail(ADD, 16, 16, 0), toRail(ADD, 16, 8, 1)],
    check: supplyChecks('U2', 16, 8),
    evidence: ['LD-2'],
  }),
  step({
    id: 'ld2-add-inputs',
    section: 'add',
    kind: 'connect',
    text: tr('Поврзете ги A3…A0 и B3…B0 на 74HC283 на излезите на прекинувачите, а Cin (пин 7) на маса (Cin = 0).', 'Connect A3…A0 and B3…B0 of the 74HC283 to the switch outputs, and Cin (pin 7) to ground (Cin = 0).'),
    hints: [tr('74HC283: A0 пин 5, A1 пин 3, A2 пин 14, A3 пин 12; B0 пин 6, B1 пин 2, B2 пин 15, B3 пин 11.', '74HC283: A0 pin 5, A1 pin 3, A2 pin 14, A3 pin 12; B0 pin 6, B1 pin 2, B2 pin 15, B3 pin 11.')],
    demo: [...ADD_PINS.map(([, n], i): Action => ({ op: 'wire', a: `A:h${swRow(i + 1)}`, b: near16(ADD, n) })), toRail(ADD, 16, 7, 1)],
    check: all(...ADD_PINS.map(([name]) => fromSwitch(pin('U2', name))), any(conn(pin('U2', 'CIN'), GND), FIVE(pin('U2', 'CIN')))),
  }),
  step({
    id: 'ld2-add-leds',
    section: 'add',
    kind: 'connect',
    text: tr('Излезите S3…S0 и Cout поврзете ги на LED на NI ELVIS.', 'Connect outputs S3…S0 and Cout to NI ELVIS LEDs.'),
    demo: [
      { op: 'wire', a: near16(ADD, 4), b: sigHole('LED3') },
      { op: 'wire', a: near16(ADD, 1), b: sigHole('LED4') },
      { op: 'wire', a: near16(ADD, 13), b: sigHole('LED5') },
      { op: 'wire', a: near16(ADD, 10), b: sigHole('LED6') },
      { op: 'wire', a: near16(ADD, 9), b: sigHole('LED7') },
    ],
    check: all(...['S0', 'S1', 'S2', 'S3', 'COUT'].map((n) => toAnyLed(pin('U2', n)))),
  }),
  step({
    id: 'ld2-add-table',
    section: 'add',
    kind: 'measure',
    table: 'add',
    text: tr('Пополнете ја табелата за собирачот. Cin го менувате со преместување на жицата од пин 7 на +5 V или на маса.', 'Fill in the adder table. Change Cin by moving the pin 7 wire to +5 V or ground.'),
    demo: (() => {
      const cin = near16(ADD, 7);
      const toOne: Action[] = [{ op: 'unwire', a: cin }, { op: 'wire', a: cin, b: bus(2, 0, 41) }];
      const toZero: Action[] = [{ op: 'unwire', a: cin }, { op: 'wire', a: cin, b: bus(2, 1, 41) }];
      return [
        ...setAB(4, 9),
        { op: 'record', table: 'add' },
        ...toOne,
        { op: 'record', table: 'add' },
        ...setAB(12, 15),
        { op: 'record', table: 'add' },
        ...toZero,
        ...setAB(15, 15),
        { op: 'record', table: 'add' },
        ...toOne,
        { op: 'record', table: 'add' },
      ] as Action[];
    })(),
    check: { kind: 'record', table: 'add' },
  }),
  step({
    id: 'ld2-sum',
    section: 'add',
    kind: 'answer',
    text: tr('За A = 12, B = 15, Cin = 1: колку е S декадно и колку е Cout?', 'For A = 12, B = 15, Cin = 1: what is S in decimal, and Cout?'),
    questions: ['q2-s', 'q2-co'],
    check: all(answer('q2-s'), answer('q2-co')),
  }),
];

export const ld2 = exercise({
  id: 'ld-2',
  subject: 'LD',
  number: 'ЛВ 2',
  title: tr('Магнитуден компаратор (CD4063) и потполн собирач (74HC283)', 'Magnitude comparator (CD4063) and full adder (74HC283)'),
  summary: tr(
    'DIP прекинувач со pull-down отпорници, споредба на 4-битни броеви со CD4063 и собирање со 74HC283 на NI ELVIS II+.',
    'A DIP switch with pull-down resistors, comparing 4-bit numbers with the CD4063 and adding them with the 74HC283 on the NI ELVIS II+.',
  ),
  objectives: [
    tr('Поврзување на DIP прекинувач со pull-down отпорници', 'Wiring a DIP switch with pull-down resistors'),
    tr('Улога на каскадните влезови на компараторот', 'Role of the comparator cascade inputs'),
    tr('Тестирање на 4-битен собирач и пренос', 'Testing a 4-bit adder and its carry'),
  ],
  topics: ['ld.comparator', 'ld.adder', 'ld.dip-switch', 'ld.pull-down'],
  prerequisites: ['ld-1'],
  sources: [
    { id: 'LD-2', kind: 'lab-sheet', doc: `${LDSRC}/LD2025_LabVezba_br2.pdf`, loc: 'p. 1–7' },
    { id: 'TI-CD4063B', kind: 'datasheet', doc: 'TI CD4063B CMOS 4-bit magnitude comparator (SCHS050)' },
    NI_MAN,
  ],
  sourceBacked: true,
  workspace: 'bench',
  board: 'ni-elvis-2plus',
  instruments: ['vps', 'dmm'],
  inventory: [
    { type: 'dipswitch8', qty: 1 },
    { type: 'resistor', params: { R: '1k' }, qty: 8 },
    { type: 'ic.CD4063B', qty: 1 },
    { type: 'ic.74HC283', qty: 1 },
  ],
  roles: [
    { role: 'SW', type: 'dipswitch8', label: tr('DIP прекинувач 8× SPST', 'DIP switch 8× SPST') },
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((k) => ({ role: `RP${k}`, type: 'resistor' })),
    { role: 'U1', type: 'ic.CD4063B', label: tr('CD4063 компаратор', 'CD4063 comparator') },
    { role: 'U2', type: 'ic.74HC283', label: tr('74HC283 собирач', '74HC283 adder') },
  ],
  tables: [cmpTable, addTable],
  questions: [
    choiceQ(
      'q2-pull',
      tr('Зошто е потребен pull-down отпорникот?', 'Why is the pull-down resistor needed?'),
      [
        ['both', tr('Го држи влезот на 0 кога прекинувачот е отворен и спречува куса врска кога е затворен', 'It holds the input at 0 while the switch is open and prevents a short when it is closed')],
        ['speed', tr('Го забрзува префрлањето', 'It speeds up switching')],
        ['none', tr('Не е потребен за CMOS', 'It is not needed for CMOS')],
      ],
      ['both'],
    ),
    choiceQ(
      'q2-cascade',
      tr('Зошто A=B(IN) се поврзува на HIGH кога се користи само еден чип?', 'Why is A=B(IN) tied HIGH when only one chip is used?'),
      [
        ['eq', tr('За еднакви 4-битни зборови излезот A=B(OUT) да биде 1 — нема помалку значаен чип', 'So equal 4-bit words give A=B(OUT) = 1 — there is no less significant chip')],
        ['power', tr('Тоа е напојување на чипот', 'It supplies the chip')],
        ['gt', tr('За да се добие A>B', 'To force A>B')],
      ],
      ['eq'],
    ),
    exprQ('q2-cout', tr('Co(A, B, C) =', 'Co(A, B, C) ='), ['A', 'B', 'C'], 'AB+AC+BC', 'AB+C(A⊕B)', undefined, tr('Co = AB + C(A ⊕ B) = AB + AC + BC (мнозинска функција).', 'Co = AB + C(A ⊕ B) = AB + AC + BC (majority function).')),
    numQ('q2-s', tr('S (декадно)', 'S (decimal)'), '', { value: 12, tolAbs: 0 }, '12', tr('12 + 15 + 1 = 28 = 16 + 12: S = 1100₂ = 12, Cout = 1.', '12 + 15 + 1 = 28 = 16 + 12: S = 1100₂ = 12, Cout = 1.')),
    numQ('q2-co', tr('Cout', 'Cout'), '', { value: 1, tolAbs: 0 }, '1'),
  ],
  steps,
  expected: [
    tr('Компаратор: (0,0) и (15,15) → A=B; (10,4) → A>B; (11,12) и (3,15) → A<B.', 'Comparator: (0,0) and (15,15) → A=B; (10,4) → A>B; (11,12) and (3,15) → A<B.'),
    tr('Собирач: 4+9+0 = 13; 4+9+1 = 14; 12+15+1 = 28 (S = 12, Cout = 1); 15+15 = 30 (S = 14, Cout = 1); 15+15+1 = 31 (S = 15, Cout = 1).', 'Adder: 4+9+0 = 13; 4+9+1 = 14; 12+15+1 = 28 (S = 12, Cout = 1); 15+15 = 30 (S = 14, Cout = 1); 15+15+1 = 31 (S = 15, Cout = 1).'),
  ],
  notes: [tr('Листот го наведува 1 kΩ за pull-down и 220 Ω за LED; корисничките LED на NI ELVIS веќе имаат отпорник (претпоставка A-04).', 'The sheet lists 1 kΩ pull-downs and 220 Ω for LEDs; the NI ELVIS user LEDs already include a resistor (assumption A-04).')],
  minutes: 90,
});

