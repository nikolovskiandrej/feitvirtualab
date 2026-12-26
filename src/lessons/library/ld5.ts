// LD-5 — D flip-flop (CD4013) and JK flip-flop (CD4027): function tests, a toggle/divider and waveforms.
import type { Action, Check, Endpoint, Step } from '../schema';
import { all, any, answer, bus, choiceQ, conn, exercise, GND, pin, setting, sig, sigHole, step, tr } from './kit';
import { FIVE, LDSRC, ledLoad, NI_MAN, onBus, powerStep, RAILS, supplyChecks, toAnyLed, toRail } from './ld';

const DFF = 'A:e10';
const INV = 'A:e30';
const JK = 'A:e40';

function near(p1: string, pins: number, n: number, k = 0): string {
  const m = /^([AB]):e(\d+)$/.exec(p1)!;
  const r0 = Number(m[2]);
  return n <= pins / 2 ? `${m[1]}:${'dcba'[k]}${r0 + n - 1}` : `${m[1]}:${'ghij'[k]}${r0 + pins - n}`;
}
const w = (a: string, b: string): Action => ({ op: 'wire', a, b });
const fgen = (freq: number): Action[] => [
  { op: 'set', path: 'fgen.shape', value: 'square' },
  { op: 'set', path: 'fgen.freq', value: freq },
  { op: 'set', path: 'fgen.vpp', value: 5 },
  { op: 'set', path: 'fgen.offset', value: 2.5 },
  { op: 'set', path: 'fgen.on', value: true },
];
const fgenAt = (lo: number, hi: number): Check =>
  all(setting('fgen.shape', { eq: 'square' }), setting('fgen.freq', { min: lo, max: hi }), setting('fgen.vpp', { min: 4.8, max: 5.2 }), setting('fgen.offset', { min: 2.3, max: 2.7 }), setting('fgen.on', { eq: true }));
/** an LED indicator on a point: an NI user LED or the learner's own resistor + LED */
const lamp = (e: Endpoint): Check => any(toAnyLed(e), ledLoad(e));

const A = pin('U1', 'Q1');
const B = pin('U1', 'Q2');
const C1 = pin('U1', 'QB2');
const CJ = pin('U2', 'Q2');
const logicAt = (e: Endpoint) => ({ at: e });

const steps: Step[] = [
  step({
    id: 'ld5-intro',
    section: 't1',
    kind: 'info',
    text: tr(
      'CD4013 има два D флип-флопа: на растечки раб на тактот Q го зема D, а Set и Reset се асинхрони и активни на 1. CD4027 има два master-slave JK флип-флопа, исто така со Set/Reset активни на 1.',
      'The CD4013 holds two D flip-flops: on a rising clock edge Q takes D; Set and Reset are asynchronous and active high. The CD4027 holds two master-slave JK flip-flops, also with active-high Set/Reset.',
    ),
    evidence: ['LD-5'],
  }),
  step({
    id: 'ld5-rails',
    section: 't1',
    kind: 'set',
    text: tr('VPS на 5 V, SUPPLY+ и GROUND на шините.', 'VPS at 5 V, SUPPLY+ and GROUND on the bus strips.'),
    demo: RAILS,
    check: all(onBus(sig('SUPPLY+')), onBus(GND), setting('vps.vpos', { min: 4.9, max: 5.1 })),
  }),
  step({
    id: 'ld5-chips',
    section: 't1',
    kind: 'place',
    text: tr('Задача 1: поставете CD4013 и CD4069; кај двата чипа пин 7 на маса, пин 14 на +5 V. Set1 (пин 6) и Reset1 (пин 4) на маса.', 'Task 1: place the CD4013 and CD4069; on both chips pin 7 to ground and pin 14 to +5 V. Set1 (pin 6) and Reset1 (pin 4) to ground.'),
    demo: [
      { op: 'place', role: 'U1', type: 'ic.CD4013B', dip: DFF },
      toRail(DFF, 14, 14, 0),
      toRail(DFF, 14, 7, 1),
      toRail(DFF, 14, 4, 1),
      toRail(DFF, 14, 6, 1),
      { op: 'place', role: 'N1', type: 'ic.CD4069UB', dip: INV },
      toRail(INV, 14, 14, 0),
      toRail(INV, 14, 7, 1),
      ...[3, 5, 9, 11, 13].map((n) => toRail(INV, 14, n, 1)),
    ],
    check: all(supplyChecks('U1', 14, 7), supplyChecks('N1', 14, 7), conn(pin('U1', 'S1'), GND), conn(pin('U1', 'R1'), GND)),
    evidence: ['LD-5', 'TI-CD4013B'],
  }),
  step({
    id: 'ld5-wire1',
    section: 't1',
    kind: 'connect',
    text: tr(
      'Поврзете ја Слика 2: тактот CLK на CLOCK1 (пин 3) и преку инвертор на CLOCK2 (пин 11); D1 (пин 5) на Q̅1 (пин 2); A = Q1 (пин 1) на D2 (пин 9). B = Q2 (пин 13), C = Q̅2 (пин 12).',
      'Wire Figure 2: CLK to CLOCK1 (pin 3) and through an inverter to CLOCK2 (pin 11); D1 (pin 5) to Q̅1 (pin 2); A = Q1 (pin 1) to D2 (pin 9). B = Q2 (pin 13), C = Q̅2 (pin 12).',
    ),
    explain: tr('D1 = Q̅1 го прави првиот флип-флоп T (toggle): A се менува на секој растечки раб. Вториот флип-флоп добива инвертиран такт, па го зема A половина период подоцна.', 'D1 = Q̅1 makes the first flip-flop a toggle: A flips on every rising edge. The second gets the inverted clock, so it samples A half a period later.'),
    demo: [w(sigHole('FGEN', 1), near(DFF, 14, 3)), w(sigHole('FGEN', 2), near(INV, 14, 1)), w(near(INV, 14, 2), near(DFF, 14, 11, 1)), w(near(DFF, 14, 5), near(DFF, 14, 2)), w(near(DFF, 14, 1), near(DFF, 14, 9))],
    check: all(
      conn(pin('U1', 'CK1'), sig('FGEN')),
      conn(pin('N1', 'A', 'i1'), sig('FGEN')),
      conn(pin('N1', 'Y', 'i1'), pin('U1', 'CK2')),
      conn(pin('U1', 'D1'), pin('U1', 'QB1')),
      conn(A, pin('U1', 'D2')),
    ),
  }),
  step({
    id: 'ld5-leds1',
    section: 't1',
    kind: 'connect',
    text: tr('LED (со 220 Ω) во точките A, B и C — може и корисничките LED на NI ELVIS.', 'LEDs (with 220 Ω) at points A, B and C — the NI ELVIS user LEDs are fine too.'),
    demo: [w(near(DFF, 14, 1, 1), sigHole('LED0')), w(near(DFF, 14, 13), sigHole('LED1')), w(near(DFF, 14, 12), sigHole('LED2'))],
    check: all(lamp(A), lamp(B), lamp(C1)),
    evidence: ['LD-5'],
  }),
  step({
    id: 'ld5-sr0',
    section: 't1',
    kind: 'connect',
    persist: false,
    text: tr('Set2 (пин 8) и Reset2 (пин 10) на маса.', 'Set2 (pin 8) and Reset2 (pin 10) to ground.'),
    demo: [toRail(DFF, 14, 8, 1), toRail(DFF, 14, 10, 1)],
    check: all(conn(pin('U1', 'S2'), GND), conn(pin('U1', 'R2'), GND)),
  }),
  powerStep('t1', 'ld5-power'),
  step({
    id: 'ld5-run1',
    section: 't1',
    kind: 'observe',
    persist: false,
    text: tr('Тактот: правоаголни импулси 0–5 V, f = 4 Hz. Набљудувајте ги LED во A, B и C.', 'Clock: 0–5 V square pulses, f = 4 Hz. Watch the LEDs at A, B and C.'),
    demo: fgen(4),
    questions: ['q5-follow', 'q5-bc'],
    check: all(
      fgenAt(3, 5),
      conn(pin('U1', 'S2'), GND),
      conn(pin('U1', 'R2'), GND),
      { kind: 'sequence', outputs: [{ name: 'A', read: logicAt(A) }, { name: 'B', read: logicAt(B) }, { name: 'C', read: logicAt(C1) }], periods: 8, perPeriod: 2, expect: [5, 3, 2, 4] },
      answer('q5-follow'),
      answer('q5-bc'),
    ),
  }),
  step({
    id: 'ld5-sr',
    section: 't1',
    kind: 'measure',
    table: 'sr',
    text: tr('Поврзете Set2 на +5 V; потоа Set2 на маса и Reset2 на +5 V; потоа и двата на +5 V. Секој пат запишете што прават B и C.', 'Connect Set2 to +5 V; then Set2 to ground and Reset2 to +5 V; then both to +5 V. Each time record what B and C do.'),
    explain: tr('Set и Reset се асинхрони: делуваат веднаш, без такт. Кај CD4013 Set = Reset = 1 дава Q = Q̅ = 1 (двете LED светат).', 'Set and Reset are asynchronous: they act at once, without a clock. On the CD4013, Set = Reset = 1 gives Q = Q̅ = 1 (both LEDs lit).'),
    demo: [
      { op: 'unwire', a: near(DFF, 14, 8) },
      toRail(DFF, 14, 8, 0),
      { op: 'record', table: 'sr' },
      { op: 'unwire', a: near(DFF, 14, 8) },
      toRail(DFF, 14, 8, 1),
      { op: 'unwire', a: near(DFF, 14, 10) },
      toRail(DFF, 14, 10, 0),
      { op: 'record', table: 'sr' },
      { op: 'unwire', a: near(DFF, 14, 8) },
      toRail(DFF, 14, 8, 0),
      { op: 'record', table: 'sr' },
    ],
    questions: ['q5-both'],
    check: all({ kind: 'record', table: 'sr' }, answer('q5-both')),
  }),
  // ── task 2: toggle / divider
  step({
    id: 'ld5-t2',
    section: 't2',
    kind: 'connect',
    text: tr(
      'Задача 2 (Слика 3): откачете го CD4069. Set2 и Reset2 на маса; точката A на CLOCK2 (пин 11); D2 (пин 9) на Q̅2 (пин 12) — жицата A → D2 од Задача 1 се вади. LED во CLK, A и B.',
      'Task 2 (Figure 3): disconnect the CD4069. Set2 and Reset2 to ground; point A to CLOCK2 (pin 11); D2 (pin 9) to Q̅2 (pin 12) — the A → D2 wire from Task 1 comes out. LEDs at CLK, A and B.',
    ),
    explain: tr('Секој T флип-флоп ја дели фреквенцијата со 2: A = CLK/2, B = CLK/4.', 'Each toggle flip-flop halves the frequency: A = CLK/2, B = CLK/4.'),
    hints: [tr('Текстот на листот вели „не ја растурајте шемата“, но Слика 3 го носи D2 од Q̅2 (конфликт C-16).', 'The sheet says “keep the previous circuit”, but Figure 3 takes D2 from Q̅2 (conflict C-16).')],
    demo: [
      { op: 'remove', role: 'N1' },
      { op: 'unwire', a: near(INV, 14, 1) },
      { op: 'unwire', a: near(INV, 14, 2) },
      { op: 'unwire', a: near(DFF, 14, 8) },
      toRail(DFF, 14, 8, 1),
      { op: 'unwire', a: near(DFF, 14, 10) },
      toRail(DFF, 14, 10, 1),
      { op: 'unwire', a: near(DFF, 14, 9) },
      w(near(DFF, 14, 9), near(DFF, 14, 12, 1)),
      w(near(DFF, 14, 1), near(DFF, 14, 11, 1)),
      { op: 'unwire', a: near(DFF, 14, 12) },
      w(sigHole('FGEN', 4), sigHole('LED3')),
    ],
    check: all(
      conn(pin('U1', 'S2'), GND),
      conn(pin('U1', 'R2'), GND),
      conn(A, pin('U1', 'CK2')),
      conn(pin('U1', 'D2'), pin('U1', 'QB2')),
      conn(pin('U1', 'D1'), pin('U1', 'QB1')),
      conn(pin('U1', 'CK1'), sig('FGEN')),
      lamp(sig('FGEN')),
      lamp(A),
      lamp(B),
    ),
  }),
  step({
    id: 'ld5-t2-run',
    section: 't2',
    kind: 'observe',
    persist: false,
    text: tr('(2.1) Со f = 4 Hz: по кој редослед светат LED?', '(2.1) At f = 4 Hz: in what order do the LEDs light?'),
    questions: ['q5-order2'],
    check: all(fgenAt(3, 5), { kind: 'sequence', outputs: [{ name: 'A', read: logicAt(A) }, { name: 'B', read: logicAt(B) }], periods: 9, expect: [3, 2, 1, 0] }, answer('q5-order2')),
  }),
  step({
    id: 'ld5-t2-scope',
    section: 't2',
    kind: 'observe',
    persist: false,
    text: tr('(2.2) f = 1 kHz. Со осцилоскопот (AI0 = CLK, AI1 = A, AI2 = B) снимете 4 такт-периоди. Кои се фреквенциите на A и B?', '(2.2) f = 1 kHz. With the scope (AI0 = CLK, AI1 = A, AI2 = B) capture 4 clock periods. What are the frequencies of A and B?'),
    demo: [
      { op: 'set', path: 'fgen.freq', value: 1000 },
      w(sigHole('FGEN', 3), sigHole('AI0+')),
      w(near(DFF, 14, 1, 2), sigHole('AI1+')),
      w(near(DFF, 14, 13, 1), sigHole('AI2+')),
      w(sigHole('AI0-'), sigHole('GROUND#2', 1)),
      w(sigHole('AI1-'), sigHole('GROUND#2', 2)),
      w(sigHole('AI2-'), sigHole('GROUND#2', 3)),
    ],
    questions: ['q5-fa', 'q5-fb'],
    check: all(
      fgenAt(900, 1100),
      conn(sig('AI1+'), A),
      conn(sig('AI2+'), B),
      { kind: 'measure', q: 'freq', at: sig('AI1+'), expect: { value: 500, tolRel: 0.05 }, window: 12e-3 },
      { kind: 'measure', q: 'freq', at: sig('AI2+'), expect: { value: 250, tolRel: 0.05 }, window: 12e-3 },
      answer('q5-fa'),
      answer('q5-fb'),
    ),
  }),
  // ── task 3: JK
  step({
    id: 'ld5-jk',
    section: 't3',
    kind: 'connect',
    text: tr(
      'Задача 3 (Слика 4): CD4027 — пин 8 на маса, пин 16 на +5 V. Во еден JK флип-флоп Set и Reset на маса; J на точката B, K на +5 V; CLOCK од функцискиот генератор. LED од точката A преместете ја на C = Q на JK.',
      'Task 3 (Figure 4): CD4027 — pin 8 to ground, pin 16 to +5 V. In one JK flip-flop tie Set and Reset to ground; J to point B, K to +5 V; CLOCK from the function generator. Move the LED from point A to C = the JK’s Q.',
    ),
    explain: tr('Со K = 1: ако J = 1 излезот се менува (toggle), ако J = 0 се ресетира на 0.', 'With K = 1: if J = 1 the output toggles, if J = 0 it resets to 0.'),
    demo: [
      { op: 'place', role: 'U2', type: 'ic.CD4027B', dip: JK },
      toRail(JK, 16, 16, 0),
      toRail(JK, 16, 8, 1),
      toRail(JK, 16, 7, 1),
      toRail(JK, 16, 4, 1),
      toRail(JK, 16, 5, 0),
      w(near(JK, 16, 6), near(DFF, 14, 13, 2)),
      w(near(JK, 16, 3), sigHole('FGEN', 2)),
      ...[9, 10, 11, 12, 13].map((n) => toRail(JK, 16, n, 1)),
      { op: 'unwire', a: near(DFF, 14, 1, 1) },
      w(near(JK, 16, 1), sigHole('LED0')),
      { op: 'set', path: 'fgen.freq', value: 4 },
    ],
    check: all(
      supplyChecks('U2', 16, 8),
      any(
        all(conn(pin('U2', 'S2'), GND), conn(pin('U2', 'R2'), GND), conn(pin('U2', 'J2'), B), FIVE(pin('U2', 'K2')), conn(pin('U2', 'CK2'), sig('FGEN')), lamp(pin('U2', 'Q2'))),
        all(conn(pin('U2', 'S1'), GND), conn(pin('U2', 'R1'), GND), conn(pin('U2', 'J1'), B), FIVE(pin('U2', 'K1')), conn(pin('U2', 'CK1'), sig('FGEN')), lamp(pin('U2', 'Q1'))),
      ),
    ),
    evidence: ['LD-5', 'TI-CD4027B'],
  }),
  step({
    id: 'ld5-jk-run',
    section: 't3',
    kind: 'observe',
    persist: false,
    text: tr('(3.1) f = 4 Hz: по кој редослед светат трите LED (CLK, B, C)?', '(3.1) f = 4 Hz: in what order do the three LEDs (CLK, B, C) light?'),
    questions: ['q5-order3'],
    check: all(
      fgenAt(3, 5),
      any(
        { kind: 'sequence', outputs: [{ name: 'A', read: logicAt(A) }, { name: 'B', read: logicAt(B) }, { name: 'C', read: logicAt(CJ) }], periods: 9, expect: [3, 6, 1, 0] },
        { kind: 'sequence', outputs: [{ name: 'A', read: logicAt(A) }, { name: 'B', read: logicAt(B) }, { name: 'C', read: logicAt(pin('U2', 'Q1')) }], periods: 9, expect: [3, 6, 1, 0] },
      ),
      answer('q5-order3'),
    ),
  }),
  step({
    id: 'ld5-jk-scope',
    section: 't3',
    kind: 'observe',
    persist: false,
    text: tr('(3.2) f = 1 kHz: снимете CLK, B и C за 4 такт-периоди (AI0, AI2, AI3).', '(3.2) f = 1 kHz: capture CLK, B and C over 4 clock periods (AI0, AI2, AI3).'),
    demo: [{ op: 'set', path: 'fgen.freq', value: 1000 }, w(near(JK, 16, 1, 1), sigHole('AI3+')), w(sigHole('AI3-'), sigHole('GROUND#2', 4))],
    questions: ['q5-c'],
    check: all(fgenAt(900, 1100), { kind: 'measure', q: 'freq', at: sig('AI3+'), expect: { value: 250, tolRel: 0.05 }, window: 12e-3 }, answer('q5-c')),
  }),
];

export const ld5 = exercise({
  id: 'ld-5',
  subject: 'LD',
  number: 'ЛВ 5',
  title: tr('D флип-флоп (CD4013) и JK флип-флоп (CD4027)', 'D flip-flop (CD4013) and JK flip-flop (CD4027)'),
  summary: tr(
    'Функционални тестови на D и JK флип-флоп, асинхрони Set/Reset, T флип-флоп како делител на фреквенција и временски дијаграми на NI ELVIS II+.',
    'Function tests of D and JK flip-flops, asynchronous Set/Reset, a toggle flip-flop as a frequency divider, and timing diagrams on the NI ELVIS II+.',
  ),
  objectives: [
    tr('Растечки раб, асинхрони Set/Reset', 'Rising-edge clocking, asynchronous Set/Reset'),
    tr('D → T флип-флоп и делење на фреквенција', 'D → toggle flip-flop and frequency division'),
    tr('JK флип-флоп со K = 1', 'A JK flip-flop with K = 1'),
  ],
  topics: ['ld.flipflop', 'ld.dff', 'ld.jkff', 'ld.divider', 'ld.timing'],
  prerequisites: ['ld-1', 'ld-4'],
  sources: [
    { id: 'LD-5', kind: 'lab-sheet', doc: `${LDSRC}/LD2026_LabVezba_br5.pdf`, loc: 'p. 1–5' },
    { id: 'TI-CD4013B', kind: 'datasheet', doc: 'TI CD4013B dual D flip-flop (SCHS023)' },
    { id: 'TI-CD4027B', kind: 'datasheet', doc: 'TI CD4027B dual J-K master-slave flip-flop (SCHS030)' },
    NI_MAN,
  ],
  sourceBacked: true,
  workspace: 'bench',
  board: 'ni-elvis-2plus',
  instruments: ['vps', 'fgen', 'scope'],
  inventory: [
    { type: 'ic.CD4013B', qty: 1 },
    { type: 'ic.CD4069UB', qty: 1 },
    { type: 'ic.CD4027B', qty: 1 },
  ],
  roles: [
    { role: 'U1', type: 'ic.CD4013B', label: tr('CD4013 (2× D-FF)', 'CD4013 (2× D-FF)') },
    { role: 'N1', type: 'ic.CD4069UB', label: tr('CD4069 (6× НЕ)', 'CD4069 (6× NOT)') },
    { role: 'i1', slotOf: 'N1' },
    { role: 'U2', type: 'ic.CD4027B', label: tr('CD4027 (2× JK-FF)', 'CD4027 (2× JK-FF)') },
  ],
  tables: [
    {
      id: 'sr',
      title: tr('Асинхрони Set2 / Reset2', 'Asynchronous Set2 / Reset2'),
      inputs: [
        { name: 'S2', at: pin('U1', 'S2') },
        { name: 'R2', at: pin('U1', 'R2') },
      ],
      outputs: [
        { name: 'B', q: 'logic', at: B },
        { name: 'C', q: 'logic', at: C1 },
      ],
      rows: [
        { in: { S2: 1, R2: 0 }, expect: { B: 1, C: 0 } },
        { in: { S2: 0, R2: 1 }, expect: { B: 0, C: 1 } },
        { in: { S2: 1, R2: 1 }, expect: { B: 1, C: 1 } },
      ],
    },
  ],
  questions: [
    choiceQ(
      'q5-follow',
      tr('Дали LED во B ги следи промените на LED во A?', 'Does the LED at B follow the LED at A?'),
      [
        ['half', tr('Да, со задоцнување од половина такт-период', 'Yes, delayed by half a clock period')],
        ['same', tr('Да, истовремено', 'Yes, at the same time')],
        ['no', tr('Не', 'No')],
      ],
      ['half'],
    ),
    choiceQ(
      'q5-bc',
      tr('Дали LED во B и C светат истовремено?', 'Do the LEDs at B and C light at the same time?'),
      [
        ['never', tr('Никогаш — C = Q̅2 е инверзно од B = Q2', 'Never — C = Q̅2 is the inverse of B = Q2')],
        ['always', tr('Секогаш', 'Always')],
      ],
      ['never'],
    ),
    choiceQ(
      'q5-both',
      tr('Set2 = Reset2 = 1: што прават B и C?', 'Set2 = Reset2 = 1: what do B and C do?'),
      [
        ['both', tr('Двете светат постојано (Q = Q̅ = 1 кај CD4013); A продолжува да трепка', 'Both stay lit (Q = Q̅ = 1 on the CD4013); A keeps blinking')],
        ['none', tr('Двете се гасат', 'Both go dark')],
        ['toggle', tr('Продолжуваат да се менуваат', 'They keep switching')],
      ],
      ['both'],
      tr('Податочен лист на TI CD4013B, табела на вистинитост: Set = Reset = 1 → Q = Q̅ = 1 (забранета комбинација за нормална работа).', 'TI CD4013B datasheet truth table: Set = Reset = 1 → Q = Q̅ = 1 (not a valid operating state).'),
    ),
    choiceQ(
      'q5-order2',
      tr('Редослед на LED (CLK, A, B) при 4 Hz:', 'LED order (CLK, A, B) at 4 Hz:'),
      [
        ['div', tr('CLK трепка најбрзо, A двапати побавно, B четирипати побавно; (B, A) брои 3, 2, 1, 0', 'CLK blinks fastest, A at half and B at a quarter of the rate; (B, A) counts 3, 2, 1, 0')],
        ['same', tr('Сите трепкаат исто', 'All blink together')],
      ],
      ['div'],
      tr('A го такта вториот флип-флоп, па B се менува на секој растечки раб на A. Со Q (а не Q̅) како такт, бројачот брои наназад.', 'A clocks the second flip-flop, so B flips on every rising edge of A. With Q (not Q̅) as its clock the counter counts down.'),
    ),
    { id: 'q5-fa', prompt: tr('Фреквенција на A при CLK = 1 kHz', 'Frequency of A with CLK = 1 kHz'), type: 'number', unit: 'Hz', expect: { value: 500, tolRel: 0.02 }, demo: '500' },
    { id: 'q5-fb', prompt: tr('Фреквенција на B', 'Frequency of B'), type: 'number', unit: 'Hz', expect: { value: 250, tolRel: 0.02 }, demo: '250' },
    choiceQ(
      'q5-order3',
      tr('Состојба (A, B, C) по секој такт при 4 Hz (A = Q1 од Задача 2, сега без LED):', 'State (A, B, C) after each clock at 4 Hz (A = Q1 from Task 2, now without an LED):'),
      [
        ['seq', tr('110 → 011 → 100 → 000 → … (C светнува само кога B бил 1 пред тактот)', '110 → 011 → 100 → 000 → … (C lights only when B was 1 before the clock)')],
        ['all', tr('C секогаш е еднакво на B', 'C always equals B')],
      ],
      ['seq'],
    ),
    choiceQ(
      'q5-c',
      tr('Каков е сигналот C при 1 kHz?', 'What does C look like at 1 kHz?'),
      [
        ['250', tr('250 Hz, високо само еден од четири такта (25 %)', '250 Hz, high for one clock in four (25 %)')],
        ['500', tr('500 Hz, 50 %', '500 Hz, 50 %')],
      ],
      ['250'],
    ),
  ],
  steps,
  expected: [
    tr('Задача 1: A трепка со CLK/2; B = A задоцнето за половина период; B и C никогаш заедно. Set2 = 1 → B = 1, C = 0; Reset2 = 1 → B = 0, C = 1; двата = 1 → B = C = 1.', 'Task 1: A blinks at CLK/2; B = A delayed by half a period; B and C never together. Set2 = 1 → B = 1, C = 0; Reset2 = 1 → B = 0, C = 1; both = 1 → B = C = 1.'),
    tr('Задача 2: A = 500 Hz, B = 250 Hz при CLK = 1 kHz.', 'Task 2: A = 500 Hz, B = 250 Hz at CLK = 1 kHz.'),
    tr('Задача 3: (A, B, C) = 110, 011, 100, 000 …; C = 250 Hz со 25 % работен циклус.', 'Task 3: (A, B, C) = 110, 011, 100, 000 …; C = 250 Hz at 25 % duty.'),
  ],
  notes: [tr('C-16: Задача 2 вели „не ја растурајте претходната шема“, но Слика 3 го поврзува D2 на Q̅2 наместо на A.', 'C-16: Task 2 says “keep the previous circuit”, but Figure 3 connects D2 to Q̅2 instead of A.')],
  minutes: 120,
});

void bus;
