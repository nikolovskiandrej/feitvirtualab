// LD-4 — driving a common-cathode 7-segment display (SC56-11EWA) with the CD4511 BCD decoder/driver and the
// 74LS193 up/down counter; then 0–9 and 9–0 counters.
import type { Action, Check, Endpoint, Step } from '../schema';
import { all, any, answer, bus, choiceQ, conn, exercise, GND, part, pin, setting, sig, sigHole, step, tr } from './kit';
import { FIVE, LDSRC, NI_MAN, onBus, powerStep, RAILS, RAILS_B, supplyChecks, toRail } from './ld';

const DISP = 'B:e5';
const DEC = 'A:e20';
const CNT = 'A:e40';
const AND = 'A:e48';

function near(p1: string, pins: number, n: number, k = 0): string {
  const m = /^([AB]):e(\d+)$/.exec(p1)!;
  const r0 = Number(m[2]);
  return n <= pins / 2 ? `${m[1]}:${'dcba'[k]}${r0 + n - 1}` : `${m[1]}:${'ghij'[k]}${r0 + pins - n}`;
}
const w = (a: string, b: string): Action => ({ op: 'wire', a, b });

/** display pin of each segment (SC56-11EWA) and CD4511 output pin of each segment */
const SEG: Array<{ s: string; disp: number; dec: number }> = [
  { s: 'a', disp: 7, dec: 13 },
  { s: 'b', disp: 6, dec: 12 },
  { s: 'c', disp: 4, dec: 11 },
  { s: 'd', disp: 2, dec: 10 },
  { s: 'e', disp: 1, dec: 9 },
  { s: 'f', disp: 9, dec: 15 },
  { s: 'g', disp: 10, dec: 14 },
];
const R_SEG = { type: 'resistor', params: { R: { min: 150, max: 1100, unit: 'Ω' } } };
const viaR = (a: Endpoint, b: Endpoint): Check => ({ kind: 'series', a, b, chain: [R_SEG] });

// decoder BCD inputs A0…A3 and counter outputs QA…QD
const BCD: Array<{ a: string; dec: number; q: string; cnt: number; dio: number }> = [
  { a: 'A0', dec: 7, q: 'QA', cnt: 3, dio: 0 },
  { a: 'A1', dec: 1, q: 'QB', cnt: 2, dio: 1 },
  { a: 'A2', dec: 2, q: 'QC', cnt: 6, dio: 2 },
  { a: 'A3', dec: 6, q: 'QD', cnt: 7, dio: 3 },
];

const FGEN_4HZ: Action[] = [
  { op: 'set', path: 'fgen.shape', value: 'square' },
  { op: 'set', path: 'fgen.freq', value: 4 },
  { op: 'set', path: 'fgen.vpp', value: 5 },
  { op: 'set', path: 'fgen.offset', value: 2.5 },
  { op: 'set', path: 'fgen.on', value: true },
];
const fgenOk: Check = all(setting('fgen.shape', { eq: 'square' }), setting('fgen.freq', { min: 2, max: 6 }), setting('fgen.vpp', { min: 4.8, max: 5.2 }), setting('fgen.offset', { min: 2.3, max: 2.7 }), setting('fgen.on', { eq: true }));
const digits = (outs = [{ name: 'D', read: { seg7: 'DS1' } }]) => outs;
const BLANK = -1;

const steps: Step[] = [
  step({
    id: 'ld4-intro',
    section: 'disp',
    kind: 'info',
    text: tr(
      '7-сегментниот дисплеј има 7 LED (a–g) и децимална точка. Кај дисплејот со заедничка катода (SC56-11EWA) катодата е на маса, а сегментот свети кога неговата анода добие логичка 1 преку отпорник.',
      'A 7-segment display has 7 LEDs (a–g) and a decimal point. With a common cathode (SC56-11EWA) the cathode goes to ground and a segment lights when its anode gets logic 1 through a resistor.',
    ),
    explain: tr('Кај заедничка анода (SA56-11EWA) е обратно: анодата на +5 V, сегментот свети со логичка 0.', 'With a common anode (SA56-11EWA) it is the other way round: anode to +5 V, a segment lights on logic 0.'),
    evidence: ['LD-4'],
  }),
  step({
    id: 'ld4-rails',
    section: 'disp',
    kind: 'set',
    text: tr('VPS на 5 V; SUPPLY+ и GROUND на шините (лево, средина и десно).', 'VPS at 5 V; SUPPLY+ and GROUND on the bus strips (left, centre and right).'),
    demo: [...RAILS, ...RAILS_B],
    check: all(onBus(sig('SUPPLY+')), onBus(GND), setting('vps.vpos', { min: 4.9, max: 5.1 })),
  }),
  step({
    id: 'ld4-disp',
    section: 'disp',
    kind: 'place',
    text: tr('Поставете го SC56-11EWA и поврзете ги неговите заеднички катоди (пин 3 и пин 8) на маса.', 'Place the SC56-11EWA and connect its common cathodes (pins 3 and 8) to ground.'),
    targets: [{ role: 'DS1' }],
    demo: [{ op: 'place', role: 'DS1', type: 'display.7seg', dip: DISP }, toRail(DISP, 10, 3, 1), toRail(DISP, 10, 8, 1)],
    check: all(part('DS1'), conn(pin('DS1', 3), GND), conn(pin('DS1', 8), GND)),
    evidence: ['LD-4', 'Kingbright SC56-11EWA'],
  }),
  powerStep('disp', 'ld4-power'),
  step({
    id: 'ld4-seg',
    section: 'disp',
    kind: 'connect',
    persist: false,
    text: tr('Чекор 1: на секој сегмент ставете отпорник (220–330 Ω) и на слободниот крај доведете +5 V. Проверете ги сегментите еден по еден.', 'Step 1: put a resistor (220–330 Ω) on a segment and bring +5 V to its free end. Test the segments one by one.'),
    explain: tr('Отпорникот ја ограничува струјата низ LED сегментот (≈ 10 mA). Без него сегментот може да прегори.', 'The resistor limits the segment LED current (≈ 10 mA). Without it the segment may burn out.'),
    demo: [{ op: 'place', role: 'RT', type: 'resistor', params: { R: '330' }, pins: { '1': bus(3, 0, 8), '2': near(DISP, 10, 7, 1) } }],
    questions: ['q4-cc'],
    check: all(any(...SEG.flatMap(({ disp }) => [viaR(sig('SUPPLY+'), pin('DS1', disp)), viaR(sig('+5V'), pin('DS1', disp))])), answer('q4-cc')),
  }),
  // ── decoder
  step({
    id: 'ld4-dec',
    section: 'dec',
    kind: 'place',
    text: tr('Чекор 2: тргнете го тест-отпорникот. Поставете го CD4511: VSS (пин 8) на маса, VDD (пин 16) на +5 V; LT′ (пин 3) и BI′ (пин 4) на +5 V, LE (пин 5) на маса.', 'Step 2: remove the test resistor. Place the CD4511: VSS (pin 8) to ground, VDD (pin 16) to +5 V; LT′ (pin 3) and BI′ (pin 4) to +5 V, LE (pin 5) to ground.'),
    explain: tr('LT′ = 0 ги пали сите сегменти (тест), BI′ = 0 го гаси дисплејот, LE = 1 ја „замрзнува“ последната цифра. За нормална работа: LT′ = BI′ = 1, LE = 0.', 'LT′ = 0 lights every segment (lamp test), BI′ = 0 blanks the display, LE = 1 freezes the last digit. Normal operation: LT′ = BI′ = 1, LE = 0.'),
    demo: [
      { op: 'remove', role: 'RT' },
      { op: 'place', role: 'U1', type: 'ic.CD4511B', dip: DEC },
      toRail(DEC, 16, 16, 0),
      toRail(DEC, 16, 8, 1),
      toRail(DEC, 16, 3, 0),
      toRail(DEC, 16, 4, 0),
      toRail(DEC, 16, 5, 1),
    ],
    check: all(supplyChecks('U1', 16, 8), FIVE(pin('U1', 3)), FIVE(pin('U1', 4)), conn(pin('U1', 5), GND)),
    evidence: ['LD-4', 'TI-CD4511B'],
  }),
  step({
    id: 'ld4-segwire',
    section: 'dec',
    kind: 'connect',
    text: tr('Излезите a–g на CD4511 поврзете ги преку отпорници (220–330 Ω) со соодветните сегменти на дисплејот.', 'Connect CD4511 outputs a–g through resistors (220–330 Ω) to the matching display segments.'),
    hints: [tr('CD4511: a 13, b 12, c 11, d 10, e 9, f 15, g 14. SC56-11EWA: a 7, b 6, c 4, d 2, e 1, f 9, g 10.', 'CD4511: a 13, b 12, c 11, d 10, e 9, f 15, g 14. SC56-11EWA: a 7, b 6, c 4, d 2, e 1, f 9, g 10.')],
    demo: SEG.flatMap(({ s, disp, dec }, k): Action[] => [
      { op: 'place', role: `R${s}`, type: 'resistor', params: { R: '330' }, pins: { '1': near(DEC, 16, dec, 2), '2': `A:i${30 + k}` } },
      w(`A:h${30 + k}`, near(DISP, 10, disp)),
    ]),
    check: all(...SEG.map(({ disp, dec }) => viaR(pin('U1', dec), pin('DS1', disp)))),
  }),
  step({
    id: 'ld4-bcdin',
    section: 'dec',
    kind: 'connect',
    text: tr('Влезовите A0 (LSB) … A3 (MSB) на CD4511 поврзете ги на DIO0 … DIO3 и поставете ги како излези во Digital Writer.', 'Connect CD4511 inputs A0 (LSB) … A3 (MSB) to DIO0 … DIO3 and set them as outputs in the Digital Writer.'),
    demo: [...BCD.map(({ dec, dio }) => w(near(DEC, 16, dec), sigHole(`DIO${dio}`))), ...BCD.map(({ dio }): Action => ({ op: 'set', path: `dio.dir.${dio}`, value: 'out' }))],
    check: all(...BCD.map(({ a, dio }) => conn(pin('U1', a), sig(`DIO${dio}`)))),
  }),
  step({
    id: 'ld4-bcd',
    section: 'dec',
    kind: 'measure',
    table: 'bcd',
    text: tr('За секоја влезна комбинација 0000 … 1001 запишете ја цифрата на дисплејот.', 'For each input combination 0000 … 1001 record the digit on the display.'),
    demo: Array.from({ length: 10 }, (_, d) => d).flatMap((d): Action[] => [
      ...BCD.map(({ dio }, b): Action => ({ op: 'set', path: `dio.out.${dio}`, value: (d >> b) & 1 })),
      { op: 'record', table: 'bcd' },
    ]),
    check: { kind: 'record', table: 'bcd' },
  }),
  step({
    id: 'ld4-font',
    section: 'dec',
    kind: 'answer',
    text: tr('Споредете ги цифрите 6 и 9 со табелата на страна 2 од листот.', 'Compare digits 6 and 9 with the table on page 2 of the sheet.'),
    questions: ['q4-69', 'q4-blank'],
    check: all(answer('q4-69'), answer('q4-blank')),
  }),
  // ── counter
  step({
    id: 'ld4-cnt',
    section: 'cnt',
    kind: 'place',
    text: tr(
      'Чекор 3: поставете го 74LS193 (VCC пин 16, GND пин 8). Излезите QA, QB, QC, QD поврзете ги на A0, A1, A2, A3 на CD4511 (LSB на LSB). За броење нанапред: DOWN (пин 4) на +5 V, CLR (пин 14) на маса, LOAD′ (пин 11) на +5 V.',
      'Step 3: place the 74LS193 (VCC pin 16, GND pin 8). Connect outputs QA, QB, QC, QD to CD4511 A0, A1, A2, A3 (LSB to LSB). To count up: DOWN (pin 4) to +5 V, CLR (pin 14) to ground, LOAD′ (pin 11) to +5 V.',
    ),
    explain: tr('74LS193 брои нагоре на растечки раб на UP додека DOWN е 1, и надолу на растечки раб на DOWN додека UP е 1. CLR е асинхрон и активен на 1.', 'The 74LS193 counts up on a rising edge of UP while DOWN is high, and down on a rising edge of DOWN while UP is high. CLR is asynchronous and active high.'),
    demo: [
      ...BCD.map(({ dec }) => ({ op: 'unwire', a: near(DEC, 16, dec) }) as Action),
      ...BCD.map(({ dio }): Action => ({ op: 'set', path: `dio.dir.${dio}`, value: 'in' })),
      { op: 'place', role: 'U2', type: 'ic.74LS193', dip: CNT },
      toRail(CNT, 16, 16, 0),
      toRail(CNT, 16, 8, 1),
      ...BCD.map(({ dec, cnt }) => w(near(CNT, 16, cnt), near(DEC, 16, dec, 1))),
      toRail(CNT, 16, 4, 0),
      toRail(CNT, 16, 14, 1),
      toRail(CNT, 16, 11, 0),
      ...[15, 1, 10, 9].map((n) => toRail(CNT, 16, n, 1)),
    ],
    check: all(supplyChecks('U2', 16, 8), ...BCD.map(({ a, q }) => conn(pin('U2', q), pin('U1', a))), conn(pin('U2', 'CLR'), GND), FIVE(pin('U2', 'LOAD'))),
    evidence: ['LD-4', 'TI-SN74LS193'],
  }),
  step({
    id: 'ld4-up',
    section: 'cnt',
    kind: 'observe',
    persist: false,
    text: tr('Функцискиот генератор: правоаголни импулси 0–5 V, 3–5 Hz, на UP (пин 5). Набљудувајте го дисплејот.', 'Function generator: 0–5 V square pulses at 3–5 Hz on UP (pin 5). Watch the display.'),
    demo: [...FGEN_4HZ, w(sigHole('FGEN'), near(CNT, 16, 5))],
    questions: ['q4-up'],
    check: all(conn(pin('U2', 'UP'), sig('FGEN')), FIVE(pin('U2', 'DOWN')), fgenOk, { kind: 'sequence', outputs: digits(), decode: 'seg7', periods: 18, expect: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, BLANK, BLANK, BLANK, BLANK, BLANK, BLANK] }, answer('q4-up')),
  }),
  step({
    id: 'ld4-down',
    section: 'cnt',
    kind: 'observe',
    persist: false,
    text: tr('Броење наназад: генераторот на DOWN (пин 4), а UP (пин 5) на +5 V.', 'Counting down: generator on DOWN (pin 4), UP (pin 5) to +5 V.'),
    demo: [{ op: 'unwire', a: near(CNT, 16, 4) }, { op: 'unwire', a: near(CNT, 16, 5) }, w(sigHole('FGEN'), near(CNT, 16, 4)), toRail(CNT, 16, 5, 0)],
    check: all(conn(pin('U2', 'DOWN'), sig('FGEN')), FIVE(pin('U2', 'UP')), { kind: 'sequence', outputs: digits(), decode: 'seg7', periods: 18, expect: [BLANK, BLANK, BLANK, BLANK, BLANK, BLANK, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0] }),
  }),
  // ── task: 0–9 and 9–0
  step({
    id: 'ld4-mod10',
    section: 'mod',
    kind: 'connect',
    text: tr(
      'Задача (а): бројачот да брои од 0 до 9. Кога ќе стигне до 10 (1010), CLR треба да добие 1: употребете И порта (на пр. 74LS08) за QB · QD → CLR. Генераторот на UP, DOWN на +5 V.',
      'Task (a): make the counter count 0 to 9. When it reaches 10 (1010), CLR must go high: use an AND gate (e.g. 74LS08) for QB · QD → CLR. Generator on UP, DOWN to +5 V.',
    ),
    explain: tr('CLR е асинхрон: состојбата 10 трае само неколку наносекунди и не се гледа на дисплејот.', 'CLR is asynchronous: state 10 lasts only nanoseconds and never shows on the display.'),
    hints: [tr('74LS08 не е во листата компоненти на листот; може и друга логика што дава 1 само за 1010.', 'The 74LS08 is not in the sheet’s parts list; any logic that is 1 only for 1010 works.')],
    demo: [
      { op: 'unwire', a: near(CNT, 16, 4) },
      { op: 'unwire', a: near(CNT, 16, 5) },
      w(sigHole('FGEN'), near(CNT, 16, 5)),
      toRail(CNT, 16, 4, 0),
      { op: 'unwire', a: near(CNT, 16, 14) },
      { op: 'place', role: 'U3', type: 'ic.74LS08', dip: AND },
      toRail(AND, 14, 14, 0),
      toRail(AND, 14, 7, 1),
      w(near(AND, 14, 1), near(CNT, 16, 2, 2)),
      w(near(AND, 14, 2), near(CNT, 16, 7, 2)),
      w(near(AND, 14, 3), near(CNT, 16, 14, 1)),
    ],
    check: all(
      supplyChecks('U3', 14, 7),
      any(all(conn(pin('U3', 'A', 'g1'), pin('U2', 'QB')), conn(pin('U3', 'B', 'g1'), pin('U2', 'QD'))), all(conn(pin('U3', 'A', 'g1'), pin('U2', 'QD')), conn(pin('U3', 'B', 'g1'), pin('U2', 'QB')))),
      conn(pin('U3', 'Y', 'g1'), pin('U2', 'CLR')),
      { kind: 'sequence', outputs: digits(), decode: 'seg7', periods: 14, expect: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
    ),
    questions: ['q4-mod10'],
  }),
  step({
    id: 'ld4-mod10q',
    section: 'mod',
    kind: 'answer',
    text: tr('Кои излези на бројачот мора да бидат 1 за првата недозволена состојба 10?', 'Which counter outputs are 1 in the first unwanted state, 10?'),
    questions: ['q4-mod10'],
    check: answer('q4-mod10'),
  }),
  step({
    id: 'ld4-9to0',
    section: 'down',
    kind: 'connect',
    text: tr(
      'Задача (б): бројачот да брои од 9 до 0. Отстранете ја И портата (CLR на маса), генераторот на DOWN, UP на +5 V. BO′ (пин 13) поврзете го на LOAD′ (пин 11), а на паралелните влезови D C B A ставете 1001.',
      'Task (b): count from 9 to 0. Remove the AND gate (CLR to ground), generator on DOWN, UP to +5 V. Connect BO′ (pin 13) to LOAD′ (pin 11) and set the parallel inputs D C B A to 1001.',
    ),
    explain: tr('BO′ оди на 0 кога бројачот е на 0 и тактот DOWN е низок; тогаш асинхроното LOAD′ ја внесува 9. Затоа 0 и 9 траат по половина период.', 'BO′ goes low when the count is 0 and DOWN is low; the asynchronous LOAD′ then loads 9. So 0 and 9 each last half a period.'),
    demo: [
      { op: 'remove', role: 'U3' },
      { op: 'unwire', a: near(AND, 14, 14) },
      { op: 'unwire', a: near(AND, 14, 7) },
      { op: 'unwire', a: near(AND, 14, 1) },
      { op: 'unwire', a: near(AND, 14, 2) },
      { op: 'unwire', a: near(AND, 14, 3) },
      toRail(CNT, 16, 14, 1),
      { op: 'unwire', a: near(CNT, 16, 4) },
      { op: 'unwire', a: near(CNT, 16, 5) },
      w(sigHole('FGEN'), near(CNT, 16, 4)),
      toRail(CNT, 16, 5, 0),
      { op: 'unwire', a: near(CNT, 16, 11) },
      w(near(CNT, 16, 13), near(CNT, 16, 11)),
      // D (9) = 1, C (10) = 0, B (1) = 0, A (15) = 1
      { op: 'unwire', a: near(CNT, 16, 9) },
      toRail(CNT, 16, 9, 0),
      { op: 'unwire', a: near(CNT, 16, 15) },
      toRail(CNT, 16, 15, 0),
    ],
    check: all(
      conn(pin('U2', 'BO'), pin('U2', 'LOAD')),
      FIVE(pin('U2', 'D')),
      conn(pin('U2', 'C'), GND),
      conn(pin('U2', 'B'), GND),
      FIVE(pin('U2', 'A')),
      conn(pin('U2', 'CLR'), GND),
      conn(pin('U2', 'DOWN'), sig('FGEN')),
      { kind: 'sequence', outputs: digits(), decode: 'seg7', periods: 14, perPeriod: 2, collapse: true, expect: [9, 8, 7, 6, 5, 4, 3, 2, 1, 0] },
    ),
  }),
];

export const ld4 = exercise({
  id: 'ld-4',
  subject: 'LD',
  number: 'ЛВ 4',
  title: tr('Управување 7-сегментен дисплеј (CD4511, 74LS193)', 'Driving a 7-segment display (CD4511, 74LS193)'),
  summary: tr(
    'Тест на сегментите, BCD-во-7-сегментен декодер CD4511, бројач 74LS193 нанапред и наназад, и бројачи 0–9 и 9–0 на NI ELVIS II+.',
    'Segment test, the CD4511 BCD-to-7-segment decoder, the 74LS193 counting up and down, and 0–9 and 9–0 counters on the NI ELVIS II+.',
  ),
  objectives: [
    tr('Заедничка катода наспроти заедничка анода', 'Common cathode versus common anode'),
    tr('Контролни влезови LT′, BI′, LE на CD4511', 'CD4511 control inputs LT′, BI′, LE'),
    tr('Асинхрони CLR и LOAD′ за скратување на циклусот на бројачот', 'Asynchronous CLR and LOAD′ to shorten a counter cycle'),
  ],
  topics: ['ld.7seg', 'ld.decoder', 'ld.counter', 'ld.async-reset'],
  prerequisites: ['ld-1', 'ld-3'],
  sources: [
    { id: 'LD-4', kind: 'lab-sheet', doc: `${LDSRC}/LD2026_LabVezba_br4.pdf`, loc: 'p. 1–5' },
    { id: 'TI-CD4511B', kind: 'datasheet', doc: 'TI CD4511B BCD-to-7-segment latch/decoder/driver (SCHS073)' },
    { id: 'TI-SN74LS193', kind: 'datasheet', doc: 'TI SN74LS193 synchronous 4-bit up/down binary counter (SDLS074)' },
    { id: 'Kingbright SC56-11EWA', kind: 'datasheet', doc: 'Kingbright SC56-11EWA 14.2 mm common-cathode display' },
    NI_MAN,
  ],
  sourceBacked: true,
  workspace: 'bench',
  board: 'ni-elvis-2plus',
  instruments: ['vps', 'fgen', 'dio'],
  inventory: [
    { type: 'display.7seg', qty: 1 },
    { type: 'ic.CD4511B', qty: 1 },
    { type: 'ic.74LS193', qty: 1 },
    { type: 'resistor', params: { R: '330' }, qty: 8 },
    { type: 'ic.74LS08', qty: 1, note: tr('за задачата 0–9; не е во листата на листот', 'for the 0–9 task; not in the sheet’s parts list') },
  ],
  roles: [
    { role: 'DS1', type: 'display.7seg', label: tr('SC56-11EWA', 'SC56-11EWA') },
    { role: 'RT', type: 'resistor' },
    ...SEG.map(({ s }) => ({ role: `R${s}`, type: 'resistor' })),
    { role: 'U1', type: 'ic.CD4511B', label: tr('CD4511 декодер/драјвер', 'CD4511 decoder/driver') },
    { role: 'U2', type: 'ic.74LS193', label: tr('74LS193 бројач', '74LS193 counter') },
    { role: 'U3', type: 'ic.74LS08', label: tr('74LS08 (4× И)', '74LS08 (4× AND)') },
    { role: 'g1', slotOf: 'U3' },
  ],
  tables: [
    {
      id: 'bcd',
      title: tr('BCD влез → цифра', 'BCD input → digit'),
      inputs: BCD.slice()
        .reverse()
        .map(({ a }) => ({ name: a, at: pin('U1', a) })),
      outputs: [{ name: 'D', q: 'logic', read: { seg7: 'DS1' } }],
      rows: Array.from({ length: 10 }, (_, d) => ({ in: { A3: (d >> 3) & 1, A2: (d >> 2) & 1, A1: (d >> 1) & 1, A0: d & 1 }, expect: { D: d } })),
    },
  ],
  questions: [
    choiceQ(
      'q4-cc',
      tr('На кое ниво мора да е заедничката катода за да светат сегментите?', 'At what level must the common cathode be for segments to light?'),
      [
        ['gnd', tr('На маса (логичка 0)', 'Ground (logic 0)')],
        ['vcc', tr('На +5 V', '+5 V')],
        ['open', tr('Неповрзана', 'Unconnected')],
      ],
      ['gnd'],
    ),
    choiceQ(
      'q4-69',
      tr('Колку сегменти пали CD4511 за 6 и за 9?', 'How many segments does the CD4511 light for 6 and for 9?'),
      [
        ['5', tr('По 5 — цифрите се без „опашка“ (6 без a, 9 без d)', '5 each — the digits have no tail (6 without a, 9 without d)')],
        ['6', tr('По 6, како во табелата на листот', '6 each, as in the sheet’s table')],
      ],
      ['5'],
      tr('Табелата на листот покажува 6 и 9 со опашка; CD4511 (податочен лист на TI) ги прикажува без опашка. Види конфликт C-10.', 'The sheet’s table shows tailed 6 and 9; the CD4511 (TI datasheet) shows them without tails. See conflict C-10.'),
    ),
    choiceQ(
      'q4-blank',
      tr('Што прикажува CD4511 за влезови 1010 … 1111?', 'What does the CD4511 show for inputs 1010 … 1111?'),
      [
        ['blank', tr('Ништо — дисплејот е изгаснат', 'Nothing — the display is blank')],
        ['hex', tr('A … F', 'A … F')],
        ['9', tr('9', '9')],
      ],
      ['blank'],
    ),
    choiceQ(
      'q4-up',
      tr('Што се гледа при броење нанапред без дополнителна логика?', 'What do you see when counting up with no extra logic?'),
      [
        ['0-9-blank', tr('0 … 9, па шест такта празно (10 … 15), па пак 0', '0 … 9, then six blank clocks (10 … 15), then 0 again')],
        ['0-9', tr('0 … 9 па веднаш 0', '0 … 9 then straight to 0')],
      ],
      ['0-9-blank'],
    ),
    choiceQ(
      'q4-mod10',
      tr('Излези кои се 1 за состојбата 10 (1010):', 'Outputs that are 1 in state 10 (1010):'),
      [
        ['qbqd', tr('QB и QD', 'QB and QD')],
        ['qaqc', tr('QA и QC', 'QA and QC')],
        ['qd', tr('Само QD', 'Only QD')],
      ],
      ['qbqd'],
      tr('10 = 1010₂: QD = 1, QC = 0, QB = 1, QA = 0. QB·QD е 1 првпат токму во 10 (11, 14, 15 не се достигнуваат).', '10 = 1010₂: QD = 1, QC = 0, QB = 1, QA = 0. QB·QD first becomes 1 exactly at 10 (11, 14, 15 are never reached).'),
    ),
  ],
  steps,
  expected: [
    tr('BCD 0000 … 1001 → 0 … 9; 1010 … 1111 → празно. 6 и 9 се без опашка.', 'BCD 0000 … 1001 → 0 … 9; 1010 … 1111 → blank. 6 and 9 have no tail.'),
    tr('Нанапред: 0 … 9 и шест празни такта; наназад: шест празни, 9 … 0.', 'Up: 0 … 9 and six blank clocks; down: six blank, 9 … 0.'),
    tr('0–9: QB·QD → CLR. 9–0: BO′ → LOAD′ со DCBA = 1001.', '0–9: QB·QD → CLR. 9–0: BO′ → LOAD′ with DCBA = 1001.'),
  ],
  notes: [
    tr('Влезовите на CD4511 во Чекор 2 се земаат од Digital Writer (DIO0–DIO3). За задачата 0–9 потребна е И порта која не е во листата компоненти.', 'In Step 2 the CD4511 inputs come from the Digital Writer (DIO0–DIO3). The 0–9 task needs an AND gate that is not in the parts list.'),
    tr('C-10: листот ги црта 6 и 9 со опашка; CD4511 ги прикажува без опашка.', 'C-10: the sheet draws 6 and 9 with tails; the CD4511 shows them without.'),
  ],
  minutes: 120,
});
