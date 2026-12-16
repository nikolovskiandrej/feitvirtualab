// LD-7 — a 3×3 LED matrix driven by two CD4017 decade (Johnson) counters. Each counter is reset by its own Q3, so it
// counts 0, 1, 2 (modulo 3). Counter U1 takes the generator clock (3–5 Hz) and drives the rows R1…R3 (Q0…Q2 → LED
// anodes); its Q0 (= R1) is the clock of counter U2, whose Q0…Q2 switch the columns C1…C3 to ground through three
// NPN inverters (10 kΩ in the base). One LED is lit at a time, in the order D11-D21-D31-D12-D22-D32-D13-D23-D33.
//
// Board plan (NI ELVIS II+): U1 and U2 in block A; in block B the nine LEDs straddle the centre gap (anode in column e,
// cathode in column f), grouped by column (rows 4/6/8, 12/14/16, 20/22/24); the rows are joined by jumpers on the left
// half, the columns by jumpers on the right half; column resistors below each group; the three transistors further
// down (rows 30–32, 35–37, 40–42) with their 10 kΩ base resistors across the gap.
import type { Action, Check, Endpoint, Read, Step, TimingSpec } from '../schema';
import { all, any, answer, choiceQ, conn, exercise, GND, notConn, numQ, pin, setting, sig, sigHole, step, tr, bus } from './kit';
import { FIVE, LDSRC, NI_MAN, onBus, powerStep, RAILS, RAILS_B, supplyChecks, toRail } from './ld';

const U1P = 'A:e10'; // CD4017B #1 (rows), 16 pins: rows 10–17
const U2P = 'A:e30'; // CD4017B #2 (columns), 16 pins: rows 30–37

/** a free hole in the strip row of DIP pin n of the 16-pin chip at `p1` (k: 0 = next to the chip) */
function near(p1: string, n: number, k = 0): string {
  const m = /^([AB]):e(\d+)$/.exec(p1)!;
  const r0 = Number(m[2]);
  return n <= 8 ? `${m[1]}:${'dcba'[k]}${r0 + n - 1}` : `${m[1]}:${'ghij'[k]}${r0 + 16 - n}`;
}
const w = (a: string, b: string, color?: string): Action => (color ? { op: 'wire', a, b, color } : { op: 'wire', a, b });

/** CD4017B pins (TI SCHS027): Q0 3, Q1 2, Q2 4, Q3 7, VSS 8, INH 13, CLK 14, RESET 15, VDD 16 */
const QPIN = [3, 2, 4] as const;
const Q3PIN = 7;

// ───────────── the matrix ─────────────
const I3 = [1, 2, 3] as const;
const led = (i: number, j: number) => `D${i}${j}`;
/** block-B row of LED Dij: column groups of three, two rows apart */
const ledRow = (i: number, j: number) => 4 + 8 * (j - 1) + 2 * (i - 1);
/** jumper columns of the three row nets on the left half (R1 c, R2 b, R3 a) */
const ROWCOL = ['', 'c', 'b', 'a'];
const ROWWIRE = ['', '#9e9e9e', '#fb8c00', '#6d4c41']; // as in Figure 1: grey R1, orange R2, brown R3
const COLWIRE = ['', '#1e88e5', '#fdd835', '#00897b']; // blue C1, yellow C2, teal C3
/** the transistor of column j: C, B, E in column h, rows 30/35/40 + 0, 1, 2 */
const qRow = (j: number) => 25 + 5 * j;

const placeLeds: Action[] = I3.flatMap((j) =>
  I3.map((i): Action => ({ op: 'place', role: led(i, j), type: 'led', params: { model: 'LED_RED' }, pins: { A: `B:e${ledRow(i, j)}`, K: `B:f${ledRow(i, j)}` } })),
);
/** cathodes of one column joined on the right half (g) */
const colJumpers: Action[] = I3.flatMap((j) => [w(`B:g${ledRow(1, j)}`, `B:g${ledRow(2, j)}`, COLWIRE[j]), w(`B:h${ledRow(2, j)}`, `B:g${ledRow(3, j)}`, COLWIRE[j])]);
/** anodes of one row joined on the left half (one hole per wire end: the second jumper starts one column further in) */
const NEXT: Record<string, string> = { a: 'b', b: 'c', c: 'd' };
const rowJumpers: Action[] = I3.flatMap((i) => [
  w(`B:${ROWCOL[i]}${ledRow(i, 1)}`, `B:${ROWCOL[i]}${ledRow(i, 2)}`, ROWWIRE[i]),
  w(`B:${NEXT[ROWCOL[i]]}${ledRow(i, 2)}`, `B:${ROWCOL[i]}${ledRow(i, 3)}`, ROWWIRE[i]),
]);
/** column resistor RCj from the column's last cathode strip (j, row of D3j) to the strip two rows below */
const placeRc: Action[] = I3.map((j): Action => ({ op: 'place', role: `RC${j}`, type: 'resistor', params: { R: '330' }, pins: { '1': `B:j${ledRow(3, j)}`, '2': `B:j${ledRow(3, j) + 2}` } }));

const A = (i: number, j: number): Endpoint => pin(led(i, j), 'A');
const K = (i: number, j: number): Endpoint => pin(led(i, j), 'K');
/** the row net Ri / the column net (cathodes) of column j */
const ROW = (i: number) => A(i, 1);
const COL = (j: number) => K(1, j);

const R_COL = { R: { min: 150, max: 1100, unit: 'Ω' } };
const R_BASE = { R: { min: 3300, max: 47000, unit: 'Ω' } };

/** every column's cathodes on one net, the three column nets apart; no LED shorted */
const columnsOk: Check = all(
  ...I3.flatMap((j) => [conn(K(2, j), K(1, j)), conn(K(3, j), K(1, j))]),
  notConn(COL(1), COL(2)),
  notConn(COL(2), COL(3)),
  notConn(COL(1), COL(3)),
  ...I3.flatMap((j) => I3.map((i) => notConn(A(i, j), K(i, j)))),
);
/** every row's anodes on one net, the three rows apart and apart from the columns */
const rowsOk: Check = all(
  ...I3.flatMap((i) => [conn(A(i, 2), A(i, 1)), conn(A(i, 3), A(i, 1))]),
  notConn(ROW(1), ROW(2)),
  notConn(ROW(2), ROW(3)),
  notConn(ROW(1), ROW(3)),
  ...I3.flatMap((i) => I3.map((j) => notConn(ROW(i), COL(j)))),
);
/** a column resistor on each column net (either way round) */
const rcOk: Check = all(...I3.map((j) => any(conn(pin(`RC${j}`, '1'), COL(j)), conn(pin(`RC${j}`, '2'), COL(j)))));

// ───────────── counters ─────────────
const counterBase = (u: 'U1' | 'U2'): Check => all(supplyChecks(u, 16, 8), conn(pin(u, 'INH'), GND), conn(pin(u, 'RST'), pin(u, 'Q3')));
const u1Rows: Check = all(conn(pin('U1', 'CLK'), sig('FGEN')), ...I3.map((i) => conn(pin('U1', `Q${i - 1}`), ROW(i))));
const u2Clock: Check = conn(pin('U2', 'CLK'), pin('U1', 'Q0'));
/** Qk of U2 → 10 kΩ → base of Tj; emitter to ground; column j → RCj → collector */
const driversOk: Check = all(
  ...I3.flatMap((j) => [
    { kind: 'series', a: pin('U2', `Q${j - 1}`), b: pin(`T${j}`, 'B'), chain: [{ type: 'resistor', params: R_BASE }] } as Check,
    conn(pin(`T${j}`, 'E'), GND),
    { kind: 'series', a: COL(j), b: pin(`T${j}`, 'C'), chain: [{ type: 'resistor', params: R_COL }] } as Check,
  ]),
);

const fgen = (freq: number): Action[] => [
  { op: 'set', path: 'fgen.shape', value: 'square' },
  { op: 'set', path: 'fgen.freq', value: freq },
  { op: 'set', path: 'fgen.vpp', value: 5 },
  { op: 'set', path: 'fgen.offset', value: 2.5 },
  { op: 'set', path: 'fgen.on', value: true },
];
const fgenOk = (min: number, max: number): Check =>
  all(setting('fgen.shape', { eq: 'square' }), setting('fgen.freq', { min, max }), setting('fgen.vpp', { min: 4.8, max: 5.2 }), setting('fgen.offset', { min: 2.3, max: 2.7 }), setting('fgen.on', { eq: true }));

// ───────────── expected behaviour ─────────────
/** lighting order of the sheet; LED k of this list is bit k of the observed number */
const ORDER: Array<[number, number]> = [
  [1, 1],
  [2, 1],
  [3, 1],
  [1, 2],
  [2, 2],
  [3, 2],
  [1, 3],
  [2, 3],
  [3, 3],
];
const LEDS = ORDER.map(([i, j]) => ({ name: led(i, j), read: { led: led(i, j) } as Read }));
/** one LED at a time, in the order of the sheet */
const ONE_AT_A_TIME = ORDER.map((_, k) => 1 << k);

/** clock period k of the 9-clock cycle: row counter s = k mod 3, column counter c = ⌊k/3⌋ */
const perSample = (fn: (k: number) => number, per = 2): number[] => Array.from({ length: 9 * per }, (_, n) => fn(Math.floor(n / per)));
const rowLane = (i: number) => perSample((k) => (k % 3 === i - 1 ? 1 : 0));
const colLane = (j: number) => perSample((k) => (Math.floor(k / 3) === j - 1 ? 1 : 0));
const ck = Array.from({ length: 18 }, (_, n) => (n % 2 === 0 ? 1 : 0));

/** the sheet's timing diagram (page 2): CK1, R1…R3, CK2 = R1, C1′…C3′ (counter-2 outputs before the inverters) */
export const LD7_TIMING: TimingSpec = {
  title: tr('Временски дијаграм (стр. 2 од листот)', 'Timing diagram (sheet page 2)'),
  perPeriod: 2,
  periods: 18,
  lanes: [
    { name: 'CK1', expect: ck, note: tr('такт од FGEN, f = 3–5 Hz', 'clock from FGEN, f = 3–5 Hz') },
    { name: 'R1', expect: rowLane(1), note: tr('Q0 на U1', 'Q0 of U1') },
    { name: 'R2', expect: rowLane(2), note: tr('Q1 на U1', 'Q1 of U1') },
    { name: 'R3', expect: rowLane(3), note: tr('Q2 на U1', 'Q2 of U1') },
    { name: 'CK2', expect: rowLane(1), note: tr('= R1', '= R1') },
    { name: 'C1′', expect: colLane(1), note: tr('Q0 на U2', 'Q0 of U2') },
    { name: 'C2′', expect: colLane(2), note: tr('Q1 на U2', 'Q1 of U2') },
    { name: 'C3′', expect: colLane(3), note: tr('Q2 на U2', 'Q2 of U2') },
  ],
};
const logicAt = (e: Endpoint): Read => ({ at: e, vil: 1.5, vih: 2.5 });
const TRACE: Array<{ name: string; read: Read }> = [
  { name: 'CK1', read: logicAt(sig('FGEN')) },
  { name: 'R1', read: logicAt(pin('U1', 'Q0')) },
  { name: 'R2', read: logicAt(pin('U1', 'Q1')) },
  { name: 'R3', read: logicAt(pin('U1', 'Q2')) },
  { name: 'CK2', read: logicAt(pin('U2', 'CLK')) },
  { name: 'C1′', read: logicAt(pin('U2', 'Q0')) },
  { name: 'C2′', read: logicAt(pin('U2', 'Q1')) },
  { name: 'C3′', read: logicAt(pin('U2', 'Q2')) },
];
/** rows (bits 0–2) and counter-2 outputs (bits 3–5), two samples per clock period */
const STATES = perSample((k) => (1 << k % 3) | (8 << Math.floor(k / 3)));

const steps: Step[] = [
  // ── preparation: how the matrix and the counters work
  step({
    id: 'ld7-matrix',
    section: 't0',
    kind: 'answer',
    persist: false,
    text: tr(
      'LED матрица 3×3 (Слика 1): анодите на LED во иста редица се поврзани заедно (линии R1, R2, R3), а катодите на LED во иста колона — заедно, преку отпорник (линии C1, C2, C3). Диодата Dij свети кога редицата Ri е на високо ниво, а колоната Cj е поврзана на маса. Така 3 + 3 = 6 линии управуваат 9 LED (кај 8×8 точкаст дисплеј: 16 линии наместо 64).',
      'A 3×3 LED matrix (Figure 1): the anodes of the LEDs in one row are joined (lines R1, R2, R3), the cathodes of the LEDs in one column are joined through a resistor (lines C1, C2, C3). LED Dij is lit when row Ri is high and column Cj is connected to ground. So 3 + 3 = 6 lines drive 9 LEDs (an 8×8 dot-matrix display: 16 lines instead of 64).',
    ),
    explain: tr(
      'Ако истовремено се активни две редици и две колони, светат сите четири пресеци — не може да се прикаже која било слика одеднаш. Затоа во даден момент е активна само една редица и само една колона (мултиплексирање): LED се палат една по една, доволно брзо окото ги гледа сите (кај дисплеите), а бавно (3–5 Hz) се гледа редоследот.',
      'If two rows and two columns are active at once, all four crossings light — an arbitrary pattern cannot be shown at once. So only one row and one column are active at a time (multiplexing): the LEDs light one after another; fast enough the eye sees them all (displays), slowly (3–5 Hz) the order is visible.',
    ),
    questions: ['q7-d22', 'q7-lines'],
    check: all(answer('q7-d22'), answer('q7-lines')),
    evidence: ['LD-7'],
    refs: [{ src: 'LD-7', page: 1 }],
  }),
  step({
    id: 'ld7-4017',
    section: 't0',
    kind: 'answer',
    persist: false,
    text: tr(
      'CD4017B е декаден Џонсонов бројач: петстепен Џонсонов бројач и декодер со 10 излези Q0…Q9; во секоја состојба точно еден излез е 1. На секој растечки раб на CLK (пин 14), кога CLOCK INHIBIT (пин 13) е 0, единицата преминува на следниот излез: Q0 → Q1 → … → Q9 → Q0. RESET (пин 15) = 1 асинхроно го враќа бројачот во состојба 0 (Q0 = 1). Пинови: Q0 3, Q1 2, Q2 4, Q3 7, VSS 8, VDD 16.',
      'The CD4017B is a decade Johnson counter: a five-stage Johnson counter and a decoder with 10 outputs Q0…Q9; in every state exactly one output is 1. On every rising CLK edge (pin 14), while CLOCK INHIBIT (pin 13) is 0, the 1 moves to the next output: Q0 → Q1 → … → Q9 → Q0. RESET (pin 15) = 1 returns the counter to state 0 (Q0 = 1) asynchronously. Pins: Q0 3, Q1 2, Q2 4, Q3 7, VSS 8, VDD 16.',
    ),
    explain: tr(
      'Q3 поврзан на RESET: бројачот брои 0 → 1 → 2, а штом ќе премине во 3, Q3 = 1 веднаш го ресетира во 0. Состојбата 3 трае само стотина наносекунди — тоа се тесните импулси Rst1 и Rst2 на временскиот дијаграм. Така CD4017 станува бројач по модул 3: Q0, Q1, Q2 се три импулси, секој долг еден такт, еден по друг.',
      'Q3 tied to RESET: the counter goes 0 → 1 → 2, and as soon as it enters 3, Q3 = 1 resets it to 0 at once. State 3 lasts only about a hundred nanoseconds — these are the narrow pulses Rst1 and Rst2 in the timing diagram. The CD4017 becomes a modulo-3 counter: Q0, Q1, Q2 are three pulses, one clock long each, one after another.',
    ),
    questions: ['q7-mod', 'q7-inh'],
    check: all(answer('q7-mod'), answer('q7-inh')),
    evidence: ['LD-7', 'TI-CD4017B'],
    refs: [{ src: 'LD-7', page: 2 }],
  }),
  step({
    id: 'ld7-plan',
    section: 't0',
    kind: 'answer',
    persist: false,
    text: tr(
      'Временски дијаграм (стр. 2): бројачот U1 го брои тактот CK1 и ги управува редиците (R1 = Q0, R2 = Q1, R3 = Q2). Неговиот Q0 (R1) е тактот CK2 на бројачот U2: U2 напредува еднаш на секои три такта, кога U1 се враќа во 0. Излезите на U2, C1′ = Q0, C2′ = Q1, C3′ = Q2, преку инвертори ги поврзуваат колоните на маса. Пресметајте ги фреквенциите за f(CK1) = 3 Hz.',
      'Timing diagram (page 2): counter U1 counts clock CK1 and drives the rows (R1 = Q0, R2 = Q1, R3 = Q2). Its Q0 (R1) is clock CK2 of counter U2: U2 advances once every three clocks, when U1 returns to 0. The outputs of U2, C1′ = Q0, C2′ = Q1, C3′ = Q2, connect the columns to ground through inverters. Work out the frequencies for f(CK1) = 3 Hz.',
    ),
    explain: tr(
      'f(CK2) = f(R1) = f(CK1)/3; f(C1′) = f(CK2)/3 = f(CK1)/9. Секоја LED свети еден такт од девет (1/9 од времето); целиот круг D11 … D33 трае 9 такта = 3 s при 3 Hz.',
      'f(CK2) = f(R1) = f(CK1)/3; f(C1′) = f(CK2)/3 = f(CK1)/9. Each LED is lit one clock in nine (1/9 of the time); the whole round D11 … D33 takes 9 clocks = 3 s at 3 Hz.',
    ),
    timing: LD7_TIMING,
    questions: ['q7-fck2', 'q7-fc1', 'q7-inv'],
    check: all(answer('q7-fck2'), answer('q7-fc1'), answer('q7-inv')),
    evidence: ['LD-7'],
    refs: [{ src: 'LD-7', page: 2 }, { src: 'LD-7', page: 3 }],
  }),
  // ── the matrix (Figure 1)
  step({
    id: 'ld7-rails',
    section: 't1',
    kind: 'set',
    text: tr(
      'VPS на 5 V; SUPPLY+ и GROUND на шините лево од блокот A, меѓу блоковите и десно од блокот B.',
      'VPS at 5 V; SUPPLY+ and GROUND on the bus strips left of block A, between the blocks and right of block B.',
    ),
    demo: [...RAILS, ...RAILS_B],
    check: all(onBus(sig('SUPPLY+')), onBus(GND), setting('vps.vpos', { min: 4.9, max: 5.1 })),
  }),
  step({
    id: 'ld7-leds',
    section: 't1',
    kind: 'place',
    text: tr(
      'Поставете ги деветте LED (Слика 1) во три групи, по една група за секоја колона: D11, D21, D31 — колона 1; D12, D22, D32 — колона 2; D13, D23, D33 — колона 3. Секоја LED премостува преку средината на плочата: анодата (подолгата нога) лево, катодата десно. Катодите на LED од иста колона поврзете ги меѓусебно (сина, жолта, тиркизна жица).',
      'Place the nine LEDs (Figure 1) in three groups, one per column: D11, D21, D31 — column 1; D12, D22, D32 — column 2; D13, D23, D33 — column 3. Each LED bridges the centre of the board: anode (the longer leg) on the left, cathode on the right. Join the cathodes of the LEDs of one column (blue, yellow, teal wires).',
    ),
    explain: tr(
      'Катодите на една колона се еден јазол (линијата Cj); трите колони мора да останат одвоени — инаку истовремено ќе светат LED од повеќе колони.',
      'The cathodes of one column are one node (line Cj); the three columns must stay apart — otherwise LEDs of several columns light at once.',
    ),
    hints: [tr('Секоја LED има своја редица од пет дупки на секоја страна; со жица се поврзуваат катодните редици од иста колона.', 'Each LED has its own five-hole strip on each side; a wire joins the cathode strips of one column.')],
    demo: [...placeLeds, ...colJumpers],
    check: columnsOk,
    evidence: ['LD-7'],
    refs: [{ src: 'LD-7', page: 1 }],
  }),
  step({
    id: 'ld7-rows',
    section: 't1',
    kind: 'connect',
    text: tr(
      'Поврзете ги анодите по редици: D11–D12–D13 (R1, сива), D21–D22–D23 (R2, портокалова), D31–D32–D33 (R3, кафеава). Редиците меѓусебно и со колоните не смеат да се допираат.',
      'Join the anodes by rows: D11–D12–D13 (R1, grey), D21–D22–D23 (R2, orange), D31–D32–D33 (R3, brown). The rows must not touch each other or the columns.',
    ),
    demo: rowJumpers,
    check: rowsOk,
    evidence: ['LD-7'],
    refs: [{ src: 'LD-7', page: 1 }],
  }),
  step({
    id: 'ld7-rc',
    section: 't1',
    kind: 'place',
    text: tr(
      'Отпорник во секоја колона (Слика 1): RC1, RC2, RC3 = 330 Ω (220 Ω – 1 kΩ), со едниот крај на катодите на колоната. Другиот крај е линијата C1, C2, C3.',
      'A resistor in every column (Figure 1): RC1, RC2, RC3 = 330 Ω (220 Ω – 1 kΩ), one end on the column’s cathodes. The other end is line C1, C2, C3.',
    ),
    explain: tr(
      'Отпорникот ја ограничува струјата на LED: I ≈ (VOH − VF − VCE,sat) / (Rизлез + RC) ≈ (5 − 1,8 − 0,1) V / (≈ 400 Ω + 330 Ω) ≈ 4 mA. Еден отпорник по колона е доволен, бидејќи во колоната во секој момент свети најмногу една LED.',
      'The resistor limits the LED current: I ≈ (VOH − VF − VCE,sat) / (Rout + RC) ≈ (5 − 1.8 − 0.1) V / (≈ 400 Ω + 330 Ω) ≈ 4 mA. One resistor per column is enough, since at most one LED of the column is lit at any time.',
    ),
    demo: placeRc,
    check: rcOk,
    evidence: ['LD-7'],
  }),
  // ── counter U1: the rows
  step({
    id: 'ld7-u1',
    section: 't2',
    kind: 'place',
    text: tr(
      'Првиот CD4017 (U1, бројач на редиците) во блокот A: пин 16 (VDD) на +5 V, пин 8 (VSS) на маса, CLOCK INHIBIT (пин 13) на маса.',
      'The first CD4017 (U1, the row counter) in block A: pin 16 (VDD) to +5 V, pin 8 (VSS) to ground, CLOCK INHIBIT (pin 13) to ground.',
    ),
    explain: tr('Влезовите на CMOS не смеат да лебдат: INH што лебди може да го блокира тактот или да го прави непредвидлив.', 'CMOS inputs must not float: a floating INH may block the clock or make it unpredictable.'),
    demo: [{ op: 'place', role: 'U1', type: 'ic.CD4017B', dip: U1P }, toRail(U1P, 16, 16, 0), toRail(U1P, 16, 8, 1), toRail(U1P, 16, 13, 1)],
    check: all(supplyChecks('U1', 16, 8), conn(pin('U1', 'INH'), GND)),
    evidence: ['LD-7', 'TI-CD4017B'],
  }),
  step({
    id: 'ld7-u1-wire',
    section: 't2',
    kind: 'connect',
    text: tr(
      'U1: RESET (пин 15) на Q3 (пин 7); CLK (пин 14) на FGEN; Q0 (пин 3) на редицата R1, Q1 (пин 2) на R2, Q2 (пин 4) на R3 (анодите).',
      'U1: RESET (pin 15) to Q3 (pin 7); CLK (pin 14) to FGEN; Q0 (pin 3) to row R1, Q1 (pin 2) to R2, Q2 (pin 4) to R3 (the anodes).',
    ),
    explain: tr('Со Q3 на RESET бројачот брои по модул 3, па излезите Q0, Q1, Q2 ги палат редиците една по една.', 'With Q3 on RESET the counter counts modulo 3, so outputs Q0, Q1, Q2 activate the rows one by one.'),
    demo: [
      w(near(U1P, Q3PIN), near(U1P, 15)),
      w(sigHole('FGEN', 1), near(U1P, 14, 1)),
      ...I3.map((i) => w(near(U1P, QPIN[i - 1], 1), `B:d${ledRow(i, 1)}`, ROWWIRE[i])),
    ],
    check: all(counterBase('U1'), u1Rows),
    evidence: ['LD-7', 'TI-CD4017B'],
    refs: [{ src: 'LD-7', page: 2 }],
  }),
  // ── counter U2 and the inverters: the columns
  step({
    id: 'ld7-u2',
    section: 't3',
    kind: 'connect',
    text: tr(
      'Вториот CD4017 (U2, бројач на колоните): пин 16 на +5 V, пин 8 и CLOCK INHIBIT (пин 13) на маса, RESET (пин 15) на Q3 (пин 7). CLK (пин 14) на Q0 (пин 3) од U1 — тоа е CK2 = R1.',
      'The second CD4017 (U2, the column counter): pin 16 to +5 V, pin 8 and CLOCK INHIBIT (pin 13) to ground, RESET (pin 15) to Q3 (pin 7). CLK (pin 14) to Q0 (pin 3) of U1 — this is CK2 = R1.',
    ),
    explain: tr(
      'U2 напредува на растечкиот раб на R1, т.е. кога U1 ќе се врати од 2 во 0: една колона трае три такта, додека U1 ги поминува трите редици.',
      'U2 advances on the rising edge of R1, i.e. when U1 returns from 2 to 0: one column lasts three clocks while U1 passes the three rows.',
    ),
    demo: [
      { op: 'place', role: 'U2', type: 'ic.CD4017B', dip: U2P },
      toRail(U2P, 16, 16, 0),
      toRail(U2P, 16, 8, 1),
      toRail(U2P, 16, 13, 1),
      w(near(U2P, Q3PIN), near(U2P, 15)),
      w(near(U1P, 3, 2), near(U2P, 14, 1), ROWWIRE[1]),
    ],
    check: all(counterBase('U2'), u2Clock),
    evidence: ['LD-7', 'TI-CD4017B'],
    refs: [{ src: 'LD-7', page: 2 }],
  }),
  step({
    id: 'ld7-drivers',
    section: 't3',
    kind: 'place',
    text: tr(
      'Инверторите (стр. 3): три NPN транзистори (BC109C, 2N3904 или сличен). За секоја колона j: Qj−1 на U2 (C1′ = Q0 пин 3, C2′ = Q1 пин 2, C3′ = Q2 пин 4) преку 10 kΩ во базата на Tj; емитерот на маса; колекторот на слободниот крај на RCj (линијата Cj).',
      'The inverters (page 3): three NPN transistors (BC109C, 2N3904 or similar). For each column j: Qj−1 of U2 (C1′ = Q0 pin 3, C2′ = Q1 pin 2, C3′ = Q2 pin 4) through 10 kΩ into the base of Tj; the emitter to ground; the collector to the free end of RCj (line Cj).',
    ),
    explain: tr(
      'Активниот излез на CD4017 е 1, а колоната треба да биде на маса (0) за LED да спроведува — затоа инвертор. Кога Q = 1, базната струја е ≈ (5 − 0,7) V / 10 kΩ ≈ 0,4 mA; со β ≥ 100 транзисторот е заситен (VCE ≈ 0,1 V) и ја носи струјата на LED. Кога Q = 0 транзисторот не води и колоната е отворена. Отпорникот од 10 kΩ ја ограничува базната струја (без него излезот на CD4017 би бил краток спој кон маса преку спојот база–емитер).',
      'The active CD4017 output is 1, but the column must be at ground (0) for an LED to conduct — hence an inverter. With Q = 1 the base current is ≈ (5 − 0.7) V / 10 kΩ ≈ 0.4 mA; with β ≥ 100 the transistor saturates (VCE ≈ 0.1 V) and carries the LED current. With Q = 0 the transistor is off and the column is open. The 10 kΩ limits the base current (without it the CD4017 output would be shorted to ground through the base–emitter junction).',
    ),
    demo: I3.flatMap((j): Action[] => [
      { op: 'place', role: `T${j}`, type: 'npn', params: { model: 'BC109C' }, pins: { C: `B:h${qRow(j)}`, B: `B:h${qRow(j) + 1}`, E: `B:h${qRow(j) + 2}` } },
      { op: 'place', role: `RB${j}`, type: 'resistor', params: { R: '10k' }, pins: { '1': `B:e${qRow(j) + 1}`, '2': `B:f${qRow(j) + 1}` } },
      w(near(U2P, QPIN[j - 1], 1), `B:d${qRow(j) + 1}`, COLWIRE[j]),
      w(`B:j${qRow(j) + 2}`, bus(3, 1, qRow(j) + 2)),
      w(`B:g${qRow(j)}`, `B:i${ledRow(3, j) + 2}`, COLWIRE[j]),
    ]),
    check: driversOk,
    evidence: ['LD-7'],
    refs: [{ src: 'LD-7', page: 3 }],
  }),
  powerStep('t3', 'ld7-power'),
  // ── running the matrix
  step({
    id: 'ld7-run',
    section: 't4',
    kind: 'observe',
    persist: false,
    text: tr(
      'Функциски генератор: правоаголен сигнал 0–5 V (Vpp = 5 V, DC offset = 2,5 V), f = 3 Hz (3–5 Hz по листот), на CK1. Следете ја матрицата: по кој редослед светат LED?',
      'Function generator: 0–5 V square wave (Vpp = 5 V, DC offset = 2.5 V), f = 3 Hz (3–5 Hz on the sheet), on CK1. Watch the matrix: in what order do the LEDs light?',
    ),
    explain: tr(
      'Во секој такт свети точно една LED: онаа во пресекот на активната редица (U1) и активната колона (U2). По девет такта кругот се повторува.',
      'In every clock exactly one LED is lit: the one at the crossing of the active row (U1) and the active column (U2). After nine clocks the round repeats.',
    ),
    targets: [{ control: 'fgen' }],
    demo: fgen(3),
    questions: ['q7-order'],
    check: all(fgenOk(0.5, 10), { kind: 'sequence', outputs: LEDS, periods: 18, expect: ONE_AT_A_TIME }, answer('q7-order')),
    evidence: ['LD-7'],
    refs: [{ src: 'LD-7', page: 2 }],
  }),
  step({
    id: 'ld7-timing',
    section: 't4',
    kind: 'compare',
    persist: false,
    text: tr(
      'Споредете ги сигналите во колото со временскиот дијаграм од листот: CK1, R1…R3 (излезите на U1), CK2 и C1′…C3′ (излезите на U2 пред инверторите). „Провери“ ги снима од симулацијата и ги црта под очекуваните.',
      'Compare the signals of the circuit with the sheet’s timing diagram: CK1, R1…R3 (outputs of U1), CK2 and C1′…C3′ (outputs of U2 before the inverters). “Check” records them from the simulation and draws them under the expected ones.',
    ),
    explain: tr(
      'Секоја редица е 1 еден такт од три; секоја C′ е 1 три такта од девет. Ресет-импулсите (Rst1, Rst2) се пократки од микросекунда и не се гледаат на оваа временска скала.',
      'Each row is 1 one clock in three; each C′ is 1 three clocks in nine. The reset pulses (Rst1, Rst2) are shorter than a microsecond and are not visible on this time scale.',
    ),
    timing: LD7_TIMING,
    check: all(fgenOk(0.5, 10), { kind: 'sequence', outputs: TRACE.slice(1, 4).concat(TRACE.slice(5)), perPeriod: 2, periods: 18, expect: STATES, trace: TRACE }),
    evidence: ['LD-7'],
    refs: [{ src: 'LD-7', page: 2 }],
  }),
  step({
    id: 'ld7-scope',
    section: 't4',
    kind: 'measure',
    persist: false,
    text: tr(
      'Зголемете ја фреквенцијата на f = 900 Hz. Со осцилоскопот (AI0 = CK1, AI1 = R1 = CK2, AI2 = C1′) измерете ги фреквенциите на R1 и C1′. Како изгледа матрицата сега?',
      'Raise the frequency to f = 900 Hz. With the scope (AI0 = CK1, AI1 = R1 = CK2, AI2 = C1′) measure the frequencies of R1 and C1′. What does the matrix look like now?',
    ),
    explain: tr(
      'f(R1) = 900/3 = 300 Hz, f(C1′) = 900/9 = 100 Hz. Секоја LED се пали 100 пати во секунда — побрзо отколку што окото може да следи, па изгледа дека сите девет светат истовремено (со околу 1/9 од јачината). Така работат точкастите дисплеи (Слика 2).',
      'f(R1) = 900/3 = 300 Hz, f(C1′) = 900/9 = 100 Hz. Each LED flashes 100 times a second — faster than the eye can follow, so all nine seem lit at once (at about 1/9 of the brightness). This is how dot-matrix displays work (Figure 2).',
    ),
    demo: [
      { op: 'set', path: 'fgen.freq', value: 900 },
      w(sigHole('FGEN', 3), sigHole('AI0+')),
      w(near(U1P, 3, 3), sigHole('AI1+')),
      w(near(U2P, 3, 3), sigHole('AI2+')),
      w(sigHole('AI0-'), sigHole('GROUND#2', 1)),
      w(sigHole('AI1-'), sigHole('GROUND#2', 2)),
      w(sigHole('AI2-'), sigHole('GROUND#2', 3)),
    ],
    questions: ['q7-f300', 'q7-f100', 'q7-fast'],
    check: all(
      fgenOk(800, 1000),
      conn(sig('AI1+'), pin('U1', 'Q0')),
      conn(sig('AI2+'), pin('U2', 'Q0')),
      { kind: 'measure', q: 'freq', at: sig('AI1+'), expect: { value: 300, tolRel: 0.05 }, window: 40e-3 },
      { kind: 'measure', q: 'freq', at: sig('AI2+'), expect: { value: 100, tolRel: 0.05 }, window: 40e-3 },
      answer('q7-f300'),
      answer('q7-f100'),
      answer('q7-fast'),
    ),
    evidence: ['LD-7'],
    refs: [{ src: 'LD-7', page: 1 }],
  }),
  step({
    id: 'ld7-think',
    section: 't4',
    kind: 'answer',
    persist: false,
    text: tr('За размислување: што би се случило ако RESET на U1 остане на маса (без повратна врска од Q3)?', 'To think about: what would happen if RESET of U1 stayed at ground (no feedback from Q3)?'),
    questions: ['q7-noreset'],
    check: answer('q7-noreset'),
    evidence: ['LD-7', 'TI-CD4017B'],
  }),
];

export const ld7 = exercise({
  id: 'ld-7',
  subject: 'LD',
  number: 'ЛВ 7',
  title: tr('Управување на LED матрица со бројачи (CD4017)', 'Driving an LED matrix with counters (CD4017)'),
  summary: tr(
    'LED матрица 3×3 управувана со два декадни Џонсонови бројачи CD4017 (по модул 3, со Q3 на RESET) и три NPN инвертори: редоследот D11-D21-D31-D12-D22-D32-D13-D23-D33, временски дијаграм и мултиплексирање, на NI ELVIS II+.',
    'A 3×3 LED matrix driven by two CD4017 decade Johnson counters (modulo 3, Q3 on RESET) and three NPN inverters: the order D11-D21-D31-D12-D22-D32-D13-D23-D33, the timing diagram and multiplexing, on the NI ELVIS II+.',
  ),
  objectives: [
    tr('Адресирање на LED во матрица преку редица и колона', 'Addressing an LED in a matrix by row and column'),
    tr('CD4017 како бројач по модул 3 (Q3 → RESET)', 'The CD4017 as a modulo-3 counter (Q3 → RESET)'),
    tr('Каскадни бројачи: Q0 на првиот како такт на вториот', 'Cascaded counters: Q0 of the first clocks the second'),
    tr('NPN транзистор како инвертор (прекинувач кон маса)', 'An NPN transistor as an inverter (switch to ground)'),
    tr('Временски дијаграм и мултиплексирање', 'Timing diagram and multiplexing'),
  ],
  topics: ['ld.counter', 'ld.timing', 'ld.led-matrix', 'ld.multiplexing'],
  prerequisites: ['ld-6'],
  sources: [
    { id: 'LD-7', kind: 'lab-sheet', doc: `${LDSRC}/LD2026_LabVezba_br7.pdf`, loc: 'p. 1–3' },
    { id: 'TI-CD4017B', kind: 'datasheet', doc: 'TI CD4017B decade counter/divider with 10 decoded outputs (SCHS027)' },
    NI_MAN,
  ],
  sourceBacked: true,
  workspace: 'bench',
  board: 'ni-elvis-2plus',
  instruments: ['vps', 'fgen', 'scope'],
  inventory: [
    { type: 'ic.CD4017B', qty: 2 },
    { type: 'led', params: { model: 'LED_RED' }, qty: 9 },
    { type: 'resistor', params: { R: '330' }, qty: 3, note: tr('отпорници во колоните (220 Ω – 1 kΩ)', 'column resistors (220 Ω – 1 kΩ)') },
    { type: 'resistor', params: { R: '10k' }, qty: 3, note: tr('во базите на транзисторите', 'in the transistor bases') },
    { type: 'npn', params: { model: 'BC109C' }, qty: 3 },
  ],
  roles: [
    { role: 'U1', type: 'ic.CD4017B', label: tr('CD4017 U1 (бројач на редиците)', 'CD4017 U1 (row counter)') },
    { role: 'U2', type: 'ic.CD4017B', label: tr('CD4017 U2 (бројач на колоните)', 'CD4017 U2 (column counter)') },
    ...I3.flatMap((i) => I3.map((j) => ({ role: led(i, j), type: 'led', label: tr(`LED ${led(i, j)} (редица ${i}, колона ${j})`, `LED ${led(i, j)} (row ${i}, column ${j})`) }))),
    ...I3.map((j) => ({ role: `RC${j}`, type: 'resistor', params: R_COL, label: tr(`RC${j} (отпорник во колона ${j})`, `RC${j} (column ${j} resistor)`) })),
    ...I3.map((j) => ({ role: `RB${j}`, type: 'resistor', params: R_BASE, label: tr(`RB${j} = 10 kΩ (база на T${j})`, `RB${j} = 10 kΩ (base of T${j})`) })),
    ...I3.map((j) => ({ role: `T${j}`, type: 'npn', label: tr(`T${j} (NPN инвертор на колона ${j})`, `T${j} (NPN inverter of column ${j})`) })),
  ],
  questions: [
    choiceQ(
      'q7-d22',
      tr('Што треба за да свети само D22?', 'What is needed to light only D22?'),
      [
        ['r2c2', tr('R2 на високо ниво (1) и C2 на маса; R1, R3 на 0, C1 и C3 отворени', 'R2 high (1) and C2 at ground; R1, R3 at 0, C1 and C3 open')],
        ['c2r2', tr('R2 на маса и C2 на високо ниво', 'R2 at ground and C2 high')],
        ['all', tr('Сите редици на 1 и C2 на маса', 'All rows at 1 and C2 at ground')],
      ],
      ['r2c2'],
      tr('Струјата тече од анодата (редицата) кон катодата (колоната): LED спроведува само кога анодата е позитивна во однос на катодата за ≈ 1,8 V. Сите редици на 1 со C2 на маса би ги запалиле D12, D22 и D32.', 'Current flows from the anode (row) to the cathode (column): an LED conducts only when its anode is ≈ 1.8 V above its cathode. All rows at 1 with C2 at ground would light D12, D22 and D32.'),
    ),
    numQ('q7-lines', tr('Колку линии (редици + колони) се потребни за матрица од 8×8 LED?', 'How many lines (rows + columns) does an 8×8 LED matrix need?'), '', { value: 16, tolAbs: 0 }, '16', tr('8 редици + 8 колони = 16, наместо 64 одделни линии.', '8 rows + 8 columns = 16, instead of 64 separate lines.')),
    numQ('q7-mod', tr('Колку различни состојби минува CD4017 кога Q3 е поврзан на RESET?', 'How many different states does the CD4017 go through with Q3 tied to RESET?'), '', { value: 3, tolAbs: 0 }, '3', tr('0, 1, 2 — состојбата 3 веднаш се ресетира во 0 (бројач по модул 3).', '0, 1, 2 — state 3 is reset to 0 at once (a modulo-3 counter).')),
    choiceQ(
      'q7-inh',
      tr('Зошто CLOCK INHIBIT (пин 13) е на маса?', 'Why is CLOCK INHIBIT (pin 13) at ground?'),
      [
        ['count', tr('INH = 0 му дозволува на бројачот да брои на секој растечки раб; INH = 1 го запира', 'INH = 0 lets the counter count on every rising edge; INH = 1 stops it')],
        ['reset', tr('INH = 0 го ресетира бројачот', 'INH = 0 resets the counter')],
        ['none', tr('Пинот не е важен и може да лебди', 'The pin does not matter and may float')],
      ],
      ['count'],
      tr('Кај CMOS ниту еден влез не смее да лебди; INH на маса = тактот е секогаш дозволен.', 'No CMOS input may float; INH at ground = the clock is always enabled.'),
    ),
    numQ('q7-fck2', tr('f(CK2) = f(R1) при f(CK1) = 3 Hz', 'f(CK2) = f(R1) at f(CK1) = 3 Hz'), 'Hz', { value: 1, tolRel: 0.02 }, '1', tr('R1 е 1 еден такт од три: f(CK1)/3 = 1 Hz.', 'R1 is 1 one clock in three: f(CK1)/3 = 1 Hz.')),
    numQ('q7-fc1', tr('f(C1′) при f(CK1) = 3 Hz', 'f(C1′) at f(CK1) = 3 Hz'), 'Hz', { value: 1 / 3, tolRel: 0.03 }, '0.333', tr('C1′ се повторува на секои 9 такта: 3 Hz / 9 ≈ 0,333 Hz (период 3 s).', 'C1′ repeats every 9 clocks: 3 Hz / 9 ≈ 0.333 Hz (period 3 s).')),
    choiceQ(
      'q7-inv',
      tr('Зошто меѓу U2 и колоните има инвертори?', 'Why are there inverters between U2 and the columns?'),
      [
        ['low', tr('Активниот излез на CD4017 е 1, а колоната треба да е на маса (0) за LED да свети', 'The active CD4017 output is 1, while the column must be at ground (0) for the LED to light')],
        ['fast', tr('За да се зголеми фреквенцијата на тактот', 'To raise the clock frequency')],
        ['none', tr('Не се потребни; колоните може директно на Q0…Q2', 'They are not needed; the columns can go straight to Q0…Q2')],
      ],
      ['low'],
      tr('Без инвертор активната колона би била на 1 — LED во неа нема да спроведува, а LED во другите две колони би светеле.', 'Without the inverter the active column would be at 1 — its LEDs would not conduct, while LEDs in the other two columns would.'),
    ),
    choiceQ(
      'q7-order',
      tr('По кој редослед светат LED?', 'In what order do the LEDs light?'),
      [
        ['cols', tr('D11-D21-D31-D12-D22-D32-D13-D23-D33: колоната стои три такта, а редиците се менуваат на секој такт', 'D11-D21-D31-D12-D22-D32-D13-D23-D33: the column stays for three clocks while the rows change every clock')],
        ['rows', tr('D11-D12-D13-D21-D22-D23-D31-D32-D33', 'D11-D12-D13-D21-D22-D23-D31-D32-D33')],
        ['all', tr('Сите светат истовремено', 'All are lit at once')],
      ],
      ['cols'],
      tr('U1 (редици) се менува на секој такт, а U2 (колони) на секој трет — кога R1 повторно станува 1.', 'U1 (rows) changes every clock and U2 (columns) every third — when R1 becomes 1 again.'),
    ),
    numQ('q7-f300', tr('f(R1) при f(CK1) = 900 Hz', 'f(R1) at f(CK1) = 900 Hz'), 'Hz', { value: 300, tolRel: 0.02 }, '300'),
    numQ('q7-f100', tr('f(C1′) при f(CK1) = 900 Hz', 'f(C1′) at f(CK1) = 900 Hz'), 'Hz', { value: 100, tolRel: 0.02 }, '100'),
    choiceQ(
      'q7-fast',
      tr('Што се гледа на матрицата при 900 Hz?', 'What does the matrix show at 900 Hz?'),
      [
        ['all', tr('Сите девет LED изгледаат како да светат истовремено, послабо', 'All nine LEDs seem lit at once, dimmer')],
        ['one', tr('Се гледа како светлото патува по редоследот', 'The light can be seen travelling in order')],
        ['none', tr('Ниедна LED не свети', 'No LED is lit')],
      ],
      ['all'],
      tr('Секоја LED свети 1/9 од времето, 100 пати во секунда: окото ги усреднува блесоците (инертност на видот).', 'Each LED is lit 1/9 of the time, 100 times a second: the eye averages the flashes (persistence of vision).'),
    ),
    choiceQ(
      'q7-noreset',
      tr('RESET на U1 на маса наместо на Q3:', 'RESET of U1 at ground instead of Q3:'),
      [
        ['ten', tr('U1 брои 0…9: редиците светат три такта од десет, седум такта матрицата е темна, а колоната се менува на секои 10 такта', 'U1 counts 0…9: the rows light three clocks in ten, the matrix is dark for seven clocks, and the column changes every 10 clocks')],
        ['same', tr('Ништо не се менува', 'Nothing changes')],
        ['stop', tr('Бројачот запира', 'The counter stops')],
      ],
      ['ten'],
      tr('Без повратна врска CD4017 е декаден бројач: Q3…Q9 не се поврзани на ниедна редица, а Q0 (CK2) се појавува на секои 10 такта.', 'Without feedback the CD4017 is a decade counter: Q3…Q9 drive no row, and Q0 (CK2) comes every 10 clocks.'),
    ),
  ],
  steps,
  expected: [
    tr('Во секој момент свети само една LED; редоследот е D11-D21-D31-D12-D22-D32-D13-D23-D33 и се повторува на секои 9 такта.', 'Exactly one LED is lit at a time; the order is D11-D21-D31-D12-D22-D32-D13-D23-D33, repeating every 9 clocks.'),
    tr('R1, R2, R3: импулси долги еден такт, еден по друг, со f(CK1)/3; C1′, C2′, C3′: импулси долги три такта, со f(CK1)/9.', 'R1, R2, R3: one-clock pulses one after another at f(CK1)/3; C1′, C2′, C3′: three-clock pulses at f(CK1)/9.'),
    tr('При 900 Hz: f(R1) = 300 Hz, f(C1′) = 100 Hz; матрицата изгледа целосно запалена (мултиплексирање).', 'At 900 Hz: f(R1) = 300 Hz, f(C1′) = 100 Hz; the matrix looks fully lit (multiplexing).'),
  ],
  notes: [
    tr('Листот не ги наведува вредностите на отпорниците во колоните и типот на транзисторите: овде 330 Ω (прифатени 150 Ω – 1,1 kΩ) и BC109C (секој NPN транзистор за мал сигнал).', 'The sheet gives neither the column resistor values nor the transistor type: here 330 Ω (150 Ω – 1.1 kΩ accepted) and BC109C (any small-signal NPN).'),
    tr('На временскиот дијаграм C1′, C2′, C3′ се излезите на U2 пред инверторите; самите колони C1, C2, C3 се нивни инверзии.', 'In the timing diagram C1′, C2′, C3′ are the outputs of U2 before the inverters; the columns C1, C2, C3 themselves are their inverses.'),
  ],
  minutes: 120,
});
