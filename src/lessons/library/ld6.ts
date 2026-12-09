// LD-6 — shift registers: the 74HC164 (74LS164) 8-bit serial-in parallel-out register with a push button and a
// clear, a ring counter (QH fed back to the serial input through an OR gate) and the CD4017 decade (Johnson)
// counter that injects a 1 every ten clocks.
import type { Action, Check, Step } from '../schema';
import { all, any, answer, choiceQ, conn, exercise, GND, pin, setting, sig, sigHole, step, tr } from './kit';
import { FIVE, LDSRC, NI_MAN, onBus, powerStep, RAILS, supplyChecks, toRail } from './ld';

const SR = 'A:e10'; // 74HC164, 14 pins: rows 10–16
const CNT = 'A:e30'; // CD4017B, 16 pins: rows 30–37
const OR = 'A:e45'; // CD4071B, 14 pins: rows 45–51

function near(p1: string, pins: number, n: number, k = 0): string {
  const m = /^([AB]):e(\d+)$/.exec(p1)!;
  const r0 = Number(m[2]);
  return n <= pins / 2 ? `${m[1]}:${'dcba'[k]}${r0 + n - 1}` : `${m[1]}:${'ghij'[k]}${r0 + pins - n}`;
}
const w = (a: string, b: string): Action => ({ op: 'wire', a, b });
const dioDir = (k: number): Action => ({ op: 'set', path: `dio.dir.${k}`, value: 'out' });
const dio = (k: number, v: 0 | 1): Action => ({ op: 'set', path: `dio.out.${k}`, value: v });

/** register outputs QA…QH (pins) and the user LED each one drives */
const Q = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'];
const QPIN = [3, 4, 5, 6, 10, 11, 12, 13];
/** QA is bit 0 … QH bit 7 of the observed number */
const OUTS = Q.map((q) => ({ name: q, read: { at: pin('U1', q) } }));
/** button held: one more 1 enters on every clock until all eight outputs are 1 */
const FILL = [0, 1, 3, 7, 15, 31, 63, 127, ...Array<number>(16).fill(255)];
/** CD4017 Q0 → A: a single 1 walks QA … QH, then two empty clocks (10-clock cycle) */
const WALK10 = [1, 2, 4, 8, 16, 32, 64, 128, 0, 0];

const fgen = (freq: number): Action[] => [
  { op: 'set', path: 'fgen.shape', value: 'square' },
  { op: 'set', path: 'fgen.freq', value: freq },
  { op: 'set', path: 'fgen.vpp', value: 5 },
  { op: 'set', path: 'fgen.offset', value: 2.5 },
  { op: 'set', path: 'fgen.on', value: true },
];
const fgenOk: Check = all(setting('fgen.shape', { eq: 'square' }), setting('fgen.freq', { min: 0.5, max: 5 }), setting('fgen.vpp', { min: 4.8, max: 5.2 }), setting('fgen.offset', { min: 2.3, max: 2.7 }), setting('fgen.on', { eq: true }));
const dioIs = (k: number, v: 0 | 1): Check => all(setting(`dio.dir.${k}`, { eq: 'out' }), setting(`dio.out.${k}`, { eq: v }));
/** QH on one OR input and the button (DIO0) on the other, in either order */
const orInputs: Check = any(
  all(conn(pin('N1', 'A', 'o1'), pin('U1', 'QH')), conn(pin('N1', 'B', 'o1'), sig('DIO0'))),
  all(conn(pin('N1', 'B', 'o1'), pin('U1', 'QH')), conn(pin('N1', 'A', 'o1'), sig('DIO0'))),
);

const steps: Step[] = [
  // ── task 1 (home): the register drawn and simulated in CircuitVerse
  step({
    id: 'ld6-intro',
    section: 't1',
    kind: 'info',
    text: tr(
      '74HC164 (74LS164) е 8-битен поместувачки регистар: осум D флип-флопови во низа. Серискиот влез е S = A·B. На секој растечки раб на CK: QA ← S, QB ← QA, …, QH ← QG. CLR′ (пин 9) е асинхрон и активен на 0: ги брише сите флип-флопови.',
      'The 74HC164 (74LS164) is an 8-bit shift register: eight D flip-flops in a chain. The serial input is S = A·B. On every rising CK edge: QA ← S, QB ← QA, …, QH ← QG. CLR′ (pin 9) is asynchronous and active low: it clears every flip-flop.',
    ),
    explain: tr(
      '74LS164 и 74HC164 имаат исти пинови. Кај 74LS164 (TTL) влезот што лебди се чита како 1; кај 74HC164 (CMOS) влезот мора да има дефинирано ниво — затоа тастер со отпорник од 10 kΩ кон маса.',
      'The 74LS164 and 74HC164 share the pinout. On the 74LS164 (TTL) a floating input reads as 1; on the 74HC164 (CMOS) an input needs a defined level — hence a button with a 10 kΩ resistor to ground.',
    ),
    evidence: ['LD-6', 'TI-74HC164'],
  }),
  step({
    id: 'ld6-home',
    section: 't1',
    kind: 'observe',
    persist: false,
    text: tr(
      'Задача 1 (за дома, CircuitVerse): нацртајте го регистарот со D флип-флопови (SerialIn ≡ A), ресетирајте ги, задржете A = 1 само до првиот растечки раб, па A = 0. Со Flag на CK, A и QA…QH симулирајте 14 такта. Што покажуваат брановите облици?',
      'Task 1 (home, CircuitVerse): draw the register with D flip-flops (SerialIn ≡ A), clear them, keep A = 1 only until the first rising edge, then A = 0. With Flags on CK, A and QA…QH simulate 14 clocks. What do the waveforms show?',
    ),
    questions: ['q6-home'],
    check: answer('q6-home'),
    evidence: ['LD-6'],
  }),
  // ── task 2: the SIPO register with a button and a clear
  step({
    id: 'ld6-rails',
    section: 't2',
    kind: 'set',
    text: tr('VPS на 5 V, SUPPLY+ и GROUND на шините.', 'VPS at 5 V, SUPPLY+ and GROUND on the bus strips.'),
    demo: RAILS,
    check: all(onBus(sig('SUPPLY+')), onBus(GND), setting('vps.vpos', { min: 4.9, max: 5.1 })),
  }),
  step({
    id: 'ld6-chip',
    section: 't2',
    kind: 'place',
    text: tr(
      'Задача 2: поставете го 74HC164 (74LS164 има исти пинови): пин 14 на +5 V, пин 7 на маса. Серискиот влез B (пин 2) на +5 V, па S = A·B = A.',
      'Task 2: place the 74HC164 (the 74LS164 has the same pins): pin 14 to +5 V, pin 7 to ground. Serial input B (pin 2) to +5 V, so S = A·B = A.',
    ),
    demo: [{ op: 'place', role: 'U1', type: 'ic.74HC164', dip: SR }, toRail(SR, 14, 14, 0), toRail(SR, 14, 7, 1), toRail(SR, 14, 2, 0)],
    check: all(supplyChecks('U1', 14, 7), FIVE(pin('U1', 'B'))),
    evidence: ['LD-6', 'TI-74HC164'],
  }),
  step({
    id: 'ld6-wire',
    section: 't2',
    kind: 'connect',
    text: tr(
      'Тактот CK (пин 8) од FGEN. Тастерот е DIO0 (Digital Writer: 1 = притиснат) на A (пин 1); CLR′ (пин 9) на DIO1. Излезите QA…QH (пинови 3, 4, 5, 6, 10, 11, 12, 13) на LED0…LED7.',
      'Clock CK (pin 8) from FGEN. The button is DIO0 (Digital Writer: 1 = pressed) on A (pin 1); CLR′ (pin 9) on DIO1. Outputs QA…QH (pins 3, 4, 5, 6, 10, 11, 12, 13) to LED0…LED7.',
    ),
    explain: tr(
      'DIO0 ја игра улогата на тастерот со 10 kΩ од Слика 2: дава јасна 1 кога е „притиснат“ и 0 кога е пуштен. Може и вистински тастер од +5 V со 10 kΩ кон маса.',
      'DIO0 plays the button with the 10 kΩ of Figure 2: a clean 1 when “pressed” and 0 when released. A real button from +5 V with 10 kΩ to ground works the same.',
    ),
    demo: [
      w(sigHole('FGEN', 1), near(SR, 14, 8)),
      w(sigHole('DIO0', 1), near(SR, 14, 1)),
      w(sigHole('DIO1', 1), near(SR, 14, 9)),
      ...QPIN.map((p, k) => w(near(SR, 14, p), sigHole(`LED${k}`))),
      dioDir(0),
      dioDir(1),
    ],
    check: all(conn(pin('U1', 'CLK'), sig('FGEN')), conn(pin('U1', 'A'), sig('DIO0')), conn(pin('U1', 'CLR'), sig('DIO1')), ...Q.map((q, k) => conn(pin('U1', q), sig(`LED${k}`)))),
    evidence: ['LD-6', 'NI-374629C'],
  }),
  powerStep('t2', 'ld6-power'),
  step({
    id: 'ld6-clear',
    section: 't2',
    kind: 'observe',
    persist: false,
    text: tr(
      'CLR′ = 0 (DIO1 = 0): сите флип-флопови се ресетираат и сите LED се гасат, без оглед на тактот. Тактот: правоаголни импулси 0–5 V, f = 1 Hz.',
      'CLR′ = 0 (DIO1 = 0): every flip-flop is cleared and all LEDs go dark, whatever the clock does. Clock: 0–5 V square pulses, f = 1 Hz.',
    ),
    demo: [dio(0, 0), dio(1, 0), ...fgen(1)],
    check: all(fgenOk, dioIs(1, 0), { kind: 'sequence', outputs: OUTS, periods: 3, expect: [0] }),
  }),
  step({
    id: 'ld6-hold',
    section: 't2',
    kind: 'observe',
    persist: false,
    text: tr(
      'CLR′ неактивен (DIO1 = 1). Држете го тастерот притиснат (DIO0 = 1) неколку такта и следете ги LED0…LED7.',
      'CLR′ inactive (DIO1 = 1). Hold the button down (DIO0 = 1) for several clocks and watch LED0…LED7.',
    ),
    demo: [dio(1, 1), dio(0, 1)],
    questions: ['q6-hold'],
    check: all(fgenOk, dioIs(1, 1), dioIs(0, 1), { kind: 'sequence', outputs: OUTS, periods: 11, expect: FILL }, answer('q6-hold')),
  }),
  step({
    id: 'ld6-pulse',
    section: 't2',
    kind: 'observe',
    persist: false,
    text: tr(
      'Пуштете го тастерот (DIO0 = 0) и ресетирајте (DIO1 = 0, па 1). Потоа притиснете го кратко — околу еден такт — и пуштете го. Што се случува во колото?',
      'Release the button (DIO0 = 0) and clear (DIO1 = 0, then 1). Then press it briefly — about one clock — and release it. What happens in the circuit?',
    ),
    demo: [dio(0, 0), dio(1, 1)],
    questions: ['q6-pulse'],
    check: all(fgenOk, dioIs(1, 1), dioIs(0, 0), { kind: 'sequence', outputs: OUTS, periods: 3, expect: [0] }, answer('q6-pulse')),
  }),
  // ── task 3: ring counter (QH back to the serial input)
  step({
    id: 'ld6-ring',
    section: 't3',
    kind: 'connect',
    text: tr(
      'Задача 3 (кружен регистар): кај 74HC164 влезот е A = QH + тастер, со ИЛИ коло CD4071 (пин 14 на +5 V, пин 7 на маса, неупотребените влезови на маса). QH (пин 13) на едниот влез, DIO0 на другиот, излезот на A (пин 1); жицата DIO0 → A се вади. Кај 74LS164 QH оди директно на A.',
      'Task 3 (ring register): on the 74HC164 the input is A = QH + button, with a CD4071 OR gate (pin 14 to +5 V, pin 7 to ground, unused inputs to ground). QH (pin 13) on one input, DIO0 on the other, the output to A (pin 1); the DIO0 → A wire comes out. On the 74LS164 QH goes straight to A.',
    ),
    explain: tr('Излезот на последниот флип-флоп се враќа на влезот: она што е во регистарот кружи наместо да излезе.', 'The last flip-flop’s output returns to the input: whatever is in the register circulates instead of leaving it.'),
    demo: [
      { op: 'unwire', a: near(SR, 14, 1) },
      { op: 'place', role: 'N1', type: 'ic.CD4071B', dip: OR },
      toRail(OR, 14, 14, 0),
      toRail(OR, 14, 7, 1),
      ...[5, 6, 8, 9, 12, 13].map((n) => toRail(OR, 14, n, 1)),
      w(near(SR, 14, 13, 1), near(OR, 14, 1)),
      w(sigHole('DIO0', 1), near(OR, 14, 2)),
      w(near(OR, 14, 3), near(SR, 14, 1)),
    ],
    check: all(supplyChecks('N1', 14, 7), conn(pin('N1', 'Y', 'o1'), pin('U1', 'A')), orInputs, FIVE(pin('U1', 'B')), conn(pin('U1', 'CLK'), sig('FGEN')), conn(pin('U1', 'CLR'), sig('DIO1'))),
    evidence: ['LD-6', 'TI-CD4071B'],
  }),
  step({
    id: 'ld6-ring-hold',
    section: 't3',
    kind: 'observe',
    persist: false,
    text: tr(
      'f = 1 Hz, CLR′ = 1. Држете го тастерот (DIO0 = 1) додека не светнат сите LED, па пуштете го. Што прават LED потоа?',
      'f = 1 Hz, CLR′ = 1. Hold the button (DIO0 = 1) until all LEDs are lit, then release it. What do the LEDs do afterwards?',
    ),
    demo: [...fgen(1), dio(1, 1), dio(0, 1)],
    questions: ['q6-ring-all'],
    check: all(fgenOk, dioIs(1, 1), dioIs(0, 1), { kind: 'sequence', outputs: OUTS, periods: 11, expect: FILL }, answer('q6-ring-all')),
  }),
  step({
    id: 'ld6-ring-one',
    section: 't3',
    kind: 'observe',
    persist: false,
    text: tr(
      'Ресетирајте (DIO1 = 0, па 1), па притиснете го тастерот кратко (еден такт) и пуштете го. Што прават LED?',
      'Clear (DIO1 = 0, then 1), then press the button briefly (one clock) and release it. What do the LEDs do?',
    ),
    demo: [dio(0, 0), dio(1, 1)],
    questions: ['q6-ring'],
    check: all(fgenOk, dioIs(1, 1), dioIs(0, 0), answer('q6-ring')),
  }),
  // ── task 4: CD4017 decade counter feeding the register
  step({
    id: 'ld6-cnt',
    section: 't4',
    kind: 'connect',
    text: tr(
      'Задача 4: ИЛИ колото се вади. CD4017 (декаден Џонсонов бројач): пин 16 (VDD) на +5 V, пин 8 (VSS) на маса, INH (пин 13) и RESET (пин 15) на маса, CLK (пин 14) на истиот такт (FGEN). Излезот Q0 (пин 3) на A (пин 1) на 74HC164; B останува на +5 V.',
      'Task 4: the OR gate comes out. CD4017 (decade Johnson counter): pin 16 (VDD) to +5 V, pin 8 (VSS) to ground, INH (pin 13) and RESET (pin 15) to ground, CLK (pin 14) on the same clock (FGEN). Output Q0 (pin 3) to A (pin 1) of the 74HC164; B stays at +5 V.',
    ),
    explain: tr('CD4017 брои 0…9; секој излез Q0…Q9 е 1 точно еден такт од десет. Q0 = 1 внесува една единица на секои 10 такта.', 'The CD4017 counts 0…9; each output Q0…Q9 is 1 for exactly one clock in ten. Q0 = 1 feeds one 1 into the register every 10 clocks.'),
    demo: [
      { op: 'remove', role: 'N1' },
      { op: 'unwire', a: near(OR, 14, 1) },
      { op: 'unwire', a: near(OR, 14, 2) },
      { op: 'unwire', a: near(OR, 14, 3) },
      { op: 'place', role: 'U2', type: 'ic.CD4017B', dip: CNT },
      toRail(CNT, 16, 16, 0),
      toRail(CNT, 16, 8, 1),
      toRail(CNT, 16, 13, 1),
      toRail(CNT, 16, 15, 1),
      w(sigHole('FGEN', 2), near(CNT, 16, 14)),
      w(near(CNT, 16, 3), near(SR, 14, 1)),
    ],
    check: all(supplyChecks('U2', 16, 8), conn(pin('U2', 'INH'), GND), conn(pin('U2', 'RST'), GND), conn(pin('U2', 'CLK'), sig('FGEN')), conn(pin('U2', 'Q0'), pin('U1', 'A')), FIVE(pin('U1', 'B')), conn(pin('U1', 'CLK'), sig('FGEN'))),
    evidence: ['LD-6', 'TI-CD4017B'],
  }),
  step({
    id: 'ld6-cnt-run',
    section: 't4',
    kind: 'observe',
    persist: false,
    text: tr('f = 1 Hz, CLR′ = 1 (DIO1 = 1). По кој редослед светат LED0…LED7?', 'f = 1 Hz, CLR′ = 1 (DIO1 = 1). In what order do LED0…LED7 light?'),
    demo: [...fgen(1), dio(1, 1)],
    questions: ['q6-cnt'],
    check: all(fgenOk, dioIs(1, 1), { kind: 'sequence', outputs: OUTS, periods: 14, expect: WALK10 }, answer('q6-cnt')),
  }),
];

export const ld6 = exercise({
  id: 'ld-6',
  subject: 'LD',
  number: 'ЛВ 6',
  title: tr('Поместувачки регистри (74HC164 / 74LS164) и CD4017', 'Shift registers (74HC164 / 74LS164) and the CD4017'),
  summary: tr(
    '8-битен поместувачки регистар со сериски влез и паралелни излези (тастер, CLR′), кружен регистар со QH назад на влезот и декаден Џонсонов бројач CD4017 што внесува единица на секои 10 такта, на NI ELVIS II+.',
    'An 8-bit serial-in parallel-out shift register (button, CLR′), a ring register with QH fed back to the input, and the CD4017 decade Johnson counter feeding a 1 every 10 clocks, on the NI ELVIS II+.',
  ),
  objectives: [
    tr('Поместување на секој растечки раб и асинхрон CLR′', 'Shifting on every rising edge and the asynchronous CLR′'),
    tr('Кружен регистар: повратна врска од QH на серискиот влез', 'A ring register: feedback from QH to the serial input'),
    tr('CD4017 како извор на една единица на секои 10 такта', 'The CD4017 as a source of one 1 every 10 clocks'),
  ],
  topics: ['ld.shift-register', 'ld.ring-counter', 'ld.counter', 'ld.timing'],
  prerequisites: ['ld-5'],
  sources: [
    { id: 'LD-6', kind: 'lab-sheet', doc: `${LDSRC}/LD2026_LabVezba_br6.pdf`, loc: 'p. 1–3' },
    { id: 'TI-74HC164', kind: 'datasheet', doc: 'TI SN74HC164 8-bit parallel-out serial shift register (SCLS115)' },
    { id: 'TI-CD4071B', kind: 'datasheet', doc: 'TI CD4071B quad 2-input OR gate (SCHS056)' },
    { id: 'TI-CD4017B', kind: 'datasheet', doc: 'TI CD4017B decade counter/divider with 10 decoded outputs (SCHS027)' },
    NI_MAN,
  ],
  sourceBacked: true,
  workspace: 'bench',
  board: 'ni-elvis-2plus',
  instruments: ['vps', 'fgen', 'dio'],
  inventory: [
    { type: 'ic.74HC164', qty: 1 },
    { type: 'ic.CD4071B', qty: 1 },
    { type: 'ic.CD4017B', qty: 1 },
  ],
  roles: [
    { role: 'U1', type: 'ic.74HC164', label: tr('74HC164 (8-битен поместувачки регистар)', '74HC164 (8-bit shift register)') },
    { role: 'N1', type: 'ic.CD4071B', label: tr('CD4071 (4× ИЛИ)', 'CD4071 (4× OR)') },
    { role: 'o1', slotOf: 'N1' },
    { role: 'U2', type: 'ic.CD4017B', label: tr('CD4017 (декаден бројач)', 'CD4017 (decade counter)') },
  ],
  questions: [
    choiceQ(
      'q6-home',
      tr('Брановите облици по ресет, со A = 1 само за првиот такт:', 'The waveforms after a clear, with A = 1 for the first clock only:'),
      [
        ['walk', tr('Единицата се поместува: QA = 1 по 1. такт, QB по 2., … QH по 8.; потоа сите излези се 0', 'The 1 moves along: QA = 1 after clock 1, QB after clock 2, … QH after clock 8; then every output is 0')],
        ['all', tr('Сите излези стануваат 1 и остануваат 1', 'Every output becomes 1 and stays 1')],
        ['same', tr('Сите излези се менуваат истовремено со A', 'Every output changes together with A')],
      ],
      ['walk'],
      tr('На секој растечки раб секој флип-флоп ја зема вредноста од претходниот: единицата „патува“ по една позиција за такт и по 8 такта излегува од QH. Бидејќи A = 0, во регистарот остануваат нули.', 'On every rising edge each flip-flop takes the value of the one before it: the 1 travels one place per clock and leaves through QH after 8 clocks. Since A = 0, zeros remain.'),
    ),
    choiceQ(
      'q6-hold',
      tr('Што се случува ако тастерот се држи подолго притиснат?', 'What happens if the button is held down longer?'),
      [
        ['fill', tr('Со секој такт светнува уште една LED (QA, QB, … QH) додека не светат сите осум', 'Each clock lights one more LED (QA, QB, … QH) until all eight are lit')],
        ['one', tr('Свети само една LED што се поместува', 'Only one LED is lit and it moves')],
        ['none', tr('Ништо — LED остануваат изгаснати', 'Nothing — the LEDs stay dark')],
      ],
      ['fill'],
      tr('Додека A = 1, на секој такт во QA влегува нова единица, а претходните се поместуваат кон QH.', 'While A = 1 every clock puts a new 1 into QA and pushes the earlier ones towards QH.'),
    ),
    choiceQ(
      'q6-pulse',
      tr('Кратко притискање (околу еден такт), па пуштање:', 'A brief press (about one clock), then release:'),
      [
        ['walk', tr('Една светната LED се поместува QA → QB → … → QH, по една позиција на секој такт, и излегува од регистарот', 'One lit LED moves QA → QB → … → QH, one place per clock, and leaves the register')],
        ['stay', tr('Само QA останува да свети', 'Only QA stays lit')],
        ['all', tr('Сите LED светнуваат', 'All LEDs light')],
      ],
      ['walk'],
      tr('Во регистарот влегува една единица; потоа A = 0 внесува нули.', 'A single 1 enters the register; after that A = 0 brings in zeros.'),
    ),
    choiceQ(
      'q6-ring-all',
      tr('Кружен регистар: откако ќе светнат сите LED и ќе го пуштите тастерот:', 'Ring register: once all LEDs are lit and the button is released:'),
      [
        ['stay', tr('Сите остануваат да светат: QH = 1 се враќа на A, па во регистарот кружат осум единици', 'All stay lit: QH = 1 returns to A, so eight ones circulate')],
        ['off', tr('Се гасат една по една', 'They go dark one by one')],
      ],
      ['stay'],
    ),
    choiceQ(
      'q6-ring',
      tr('Кружен регистар: по кратко притискање на тастерот:', 'Ring register: after a brief press of the button:'),
      [
        ['ring', tr('Една светната LED кружи QA → … → QH → QA без крај, со период од 8 такта', 'One lit LED circulates QA → … → QH → QA forever, with a period of 8 clocks')],
        ['out', tr('LED излегува од QH и сите се гасат', 'The LED leaves through QH and all go dark')],
        ['fill', tr('Сите LED светнуваат една по една', 'All LEDs light one by one')],
      ],
      ['ring'],
      tr('Единицата што излегува од QH преку ИЛИ колото повторно влегува во QA.', 'The 1 leaving QH re-enters QA through the OR gate.'),
    ),
    choiceQ(
      'q6-cnt',
      tr('CD4017 Q0 → A: по кој редослед светат LED?', 'CD4017 Q0 → A: in what order do the LEDs light?'),
      [
        ['ten', tr('Една LED поминува QA → … → QH, потоа два такта сите се изгаснати; се повторува на секои 10 такта', 'One LED goes QA → … → QH, then all are dark for two clocks; it repeats every 10 clocks')],
        ['eight', tr('Една LED кружи со период од 8 такта', 'One LED circulates with a period of 8 clocks')],
        ['fill', tr('LED се палат една по една и остануваат да светат', 'The LEDs light one by one and stay lit')],
      ],
      ['ten'],
      tr('Q0 е 1 еден такт од десет: во регистарот влегува една единица на секои 10 такта, а таа излегува од QH по 8 такта.', 'Q0 is 1 for one clock in ten: one 1 enters every 10 clocks and leaves through QH after 8.'),
    ),
  ],
  steps,
  expected: [
    tr('Задача 1: по ресет и A = 1 за првиот такт, единицата се појавува на QA, QB, … QH во тактовите 1…8, потоа сите излези се 0.', 'Task 1: after a clear and A = 1 for the first clock, the 1 appears on QA, QB, … QH in clocks 1…8, then every output is 0.'),
    tr('Задача 2: CLR′ = 0 ги гаси сите LED; држен тастер ги пали една по една; кратко притискање поместува една светната LED до QH.', 'Task 2: CLR′ = 0 turns every LED off; a held button lights them one by one; a brief press moves one lit LED out through QH.'),
    tr('Задача 3: една единица кружи QA → … → QH → QA со период од 8 такта.', 'Task 3: one 1 circulates QA → … → QH → QA with a period of 8 clocks.'),
    tr('Задача 4: единица на секои 10 такта: QA, QB, … QH, па два такта без LED.', 'Task 4: a 1 every 10 clocks: QA, QB, … QH, then two clocks with no LED.'),
  ],
  notes: [
    tr('Листот користи 74LS164; симулаторот го има 74HC164 (исти пинови). Кај 74LS164 Задача 3 нема ИЛИ коло (QH директно на A), а тастерот не е потребен бидејќи влезот што лебди е 1.', 'The sheet uses the 74LS164; the simulator has the 74HC164 (same pins). With the 74LS164, Task 3 needs no OR gate (QH straight to A) and no button, as a floating input reads 1.'),
    tr('Тастерот од Слика 2 и 3 е DIO0 на NI ELVIS (1 = притиснат); CLR′ е на DIO1 за да се менува без пресврзување.', 'The button of Figures 2 and 3 is DIO0 on the NI ELVIS (1 = pressed); CLR′ is on DIO1 so it can change without rewiring.'),
  ],
  minutes: 120,
});
