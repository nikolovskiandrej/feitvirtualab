// Логички дизајн — the five supplied NI ELVIS II+ lab sheets (LD-1 … LD-5) as guided bench lessons.
// Procedures follow the sheets (sources listed per exercise); texts are original summaries. Board holes in the
// demos are one valid placement; checks accept any electrically equivalent wiring unless a step says otherwise.
import type { Action, Check, Endpoint, Exercise, Step } from '../schema';
import { all, any, answer, bus, choiceQ, conn, dipPinHole, exercise, exprQ, GND, nearPin, numQ, part, pin, power, record, rowHole, setting, sig, sigHole, step, textQ, tr } from './kit';

export const LDSRC = 'materijali/Лабораториски вежби-практикум-20261206';
export const NI_MAN = { id: 'NI-374629C', kind: 'manual' as const, doc: 'NI ELVIS II Series User Manual 374629C-01 (June 2011)', loc: 'Table 2-2, p. 2-9…2-16' };

// ───────────── shared bench fragments ─────────────

/** VPS set to +5 V and wired to the bus strips left of block A (BUS1) and between the blocks (BUS2) */
const RAILS: Action[] = [
  { op: 'set', path: 'vps.vpos', value: 5 },
  { op: 'wire', a: sigHole('SUPPLY+', 1), b: bus(1, 0, 1) },
  { op: 'wire', a: sigHole('GROUND', 1), b: bus(1, 1, 1) },
  { op: 'wire', a: sigHole('SUPPLY+', 2), b: bus(2, 0, 1) },
  { op: 'wire', a: sigHole('GROUND', 2), b: bus(2, 1, 1) },
];
const RAILS_B: Action[] = [
  { op: 'wire', a: sigHole('SUPPLY+', 3), b: bus(3, 0, 1) },
  { op: 'wire', a: sigHole('GROUND', 3), b: bus(3, 1, 1) },
];
const POWER_ON: Action[] = [
  { op: 'power', workstation: true, board: true },
  { op: 'set', path: 'vps.on', value: true },
];

/** bus hole next to a DIP pin: '+' column 0, '−' column 1 of the bus on that side of the block */
function railHole(pin1: string, pins: number, n: number, rail: 0 | 1, rowOffset = 0): string {
  const h = dipPinHole(pin1, pins, n);
  const m = /^([AB]):([ef])(\d+)$/.exec(h)!;
  const left = m[2] === 'e';
  const busN = (m[1] === 'A' ? (left ? 1 : 2) : left ? 2 : 3) as 1 | 2 | 3;
  return bus(busN, rail, Number(m[3]) + rowOffset);
}
const toRail = (pin1: string, pins: number, n: number, rail: 0 | 1, k = 0): Action => ({ op: 'wire', a: nearPin(pin1, pins, n, k), b: railHole(pin1, pins, n, rail) });

/** +5 V from either the variable supply (VPS) or the fixed +5 V terminal */
const FIVE = (e: Endpoint): Check => any(conn(e, sig('SUPPLY+')), conn(e, sig('+5V')));
const supplyChecks = (role: string, vcc: number | string, gnd: number | string): Check => all(FIVE(pin(role, vcc)), conn(pin(role, gnd), GND));
/** the endpoint reaches one of the six bus columns (each column is continuous over the board) */
const onBus = (e: Endpoint): Check => any(...([1, 2, 3] as const).flatMap((n) => ([0, 1] as const).map((c) => conn(e, { hole: bus(n, c, 1) }))));
const toAnyLed = (e: Endpoint): Check => any(...Array.from({ length: 8 }, (_, k) => conn(e, sig(`LED${k}`))));
const nandIn = (role: string, slot: string, e: Endpoint): Check => any(conn(pin(role, 'A', slot), e), conn(pin(role, 'B', slot), e));
const ledLoad = (from: Endpoint): Check => ({ kind: 'series', a: from, b: GND, chain: [{ type: 'resistor', params: { R: { min: 150, max: 1100, unit: 'Ω' } } }, { type: 'led', forward: true }] });
const powerText = tr(
  'Вклучете го NI ELVIS II+ (прекинувачот на работната станица и „Prototyping Board Power“) и пуштете го VPS (RUN).',
  'Turn on the NI ELVIS II+ (workstation switch and “Prototyping Board Power”) and run the VPS.',
);
const powerStep = (section: string, id: string): Step =>
  step({
    id,
    section,
    kind: 'power',
    text: powerText,
    explain: tr('Без напојување на плочата редовите +5V/SUPPLY+ се без напон; чипот не работи и LED не светат.', 'Without board power the +5V/SUPPLY+ rows carry no voltage; the chip does not work and LEDs stay dark.'),
    targets: [{ control: 'power.workstation' }, { control: 'power.board' }, { control: 'vps.on' }],
    demo: POWER_ON,
    check: all(power(true, true), setting('vps.on', { eq: true })),
    evidence: ['NI-374629C'],
  });

// ───────────── LD-1 ─────────────
const U1 = 'A:e10';
// 7400 slots: gate 1 pins 1,2→3; gate 2 pins 4,5→6; gate 3 pins 9,10→8; gate 4 pins 12,13→11
const ld1 = exercise({
  id: 'ld-1',
  subject: 'LD',
  number: 'ЛВ 1',
  title: tr('Булови изрази со основни логички порти (7400, CD4071, CD4069)', 'Boolean expressions with basic gates (7400, CD4071, CD4069)'),
  summary: tr(
    'Таблица на вистинитост на НИ порта (без и со LED товар), F = ((A′)(B′))′ само со 7400, временски дијаграми со функциски генератор и CMOS реализација на (A+B)·C.',
    'NAND truth table (unloaded and with an LED load), F = ((A′)(B′))′ with 7400 only, waveforms with the function generator, and a CMOS realisation of (A+B)·C.',
  ),
  objectives: [
    tr('Поврзување на напојување (VCC пин 14, GND пин 7) на TTL чип', 'Supplying a TTL chip (VCC pin 14, GND pin 7)'),
    tr('Мерење логички нивоа со волтметар со и без товар', 'Measuring logic levels with a voltmeter, with and without load'),
    tr('NAND-реализација на функција и проверка со таблица', 'NAND realisation of a function and verification by table'),
    tr('Набљудување на влез/излез со осцилоскоп (AI0/AI1)', 'Observing input/output with the scope (AI0/AI1)'),
  ],
  topics: ['ld.gates', 'ld.nand-only', 'ld.de-morgan', 'die.logic-levels', 'ld.cmos'],
  sources: [
    { id: 'LD-1', kind: 'lab-sheet', doc: `${LDSRC}/LD2026_LabVezba_br1.pdf`, loc: 'p. 1–4' },
    NI_MAN,
    { id: 'TI-CD4071B', kind: 'datasheet', doc: 'TI CD4071B (quad 2-input OR)', note: tr('Листот на вежбата погрешно пишува NOR2 (конфликт C-01).', 'The sheet says NOR2 by mistake (conflict C-01).') },
  ],
  sourceBacked: true,
  workspace: 'bench',
  board: 'ni-elvis-2plus',
  instruments: ['vps', 'dmm', 'fgen', 'scope', 'dio'],
  inventory: [
    { type: 'ic.74LS00', qty: 1, note: tr('7400 (NAND2)', '7400 (NAND2)') },
    { type: 'ic.CD4071B', qty: 1 },
    { type: 'ic.CD4069UB', qty: 1 },
    { type: 'resistor', params: { R: '220' }, qty: 1 },
    { type: 'led', qty: 1 },
  ],
  roles: [
    { role: 'U1', type: 'ic.74LS00', label: tr('7400 (4× NAND2)', '7400 (4× NAND2)') },
    { role: 'g1', slotOf: 'U1' },
    { role: 'g2', slotOf: 'U1' },
    { role: 'g3', slotOf: 'U1' },
    { role: 'R1', type: 'resistor', params: { R: { min: 150, max: 1100, unit: 'Ω' } } },
    { role: 'D1', type: 'led' },
    { role: 'U2', type: 'ic.CD4071B', label: tr('CD4071 (4× OR2)', 'CD4071 (4× OR2)') },
    { role: 'U3', type: 'ic.CD4069UB', label: tr('CD4069 (6× NOT)', 'CD4069 (6× NOT)') },
  ],
  tables: [
    {
      id: 't1u',
      title: tr('Табела 1 — НИ порта, излез без товар', 'Table 1 — NAND gate, unloaded output'),
      inputs: [
        { name: 'A', at: pin('U1', 'A', 'g1') },
        { name: 'B', at: pin('U1', 'B', 'g1') },
      ],
      outputs: [
        { name: 'VY', q: 'V', at: pin('U1', 'Y', 'g1') },
        { name: 'Y', q: 'logic', at: pin('U1', 'Y', 'g1') },
      ],
      rows: [
        { in: { A: 0, B: 0 }, expect: { Y: 1 } },
        { in: { A: 0, B: 1 }, expect: { Y: 1 } },
        { in: { A: 1, B: 0 }, expect: { Y: 1 } },
        { in: { A: 1, B: 1 }, expect: { Y: 0 } },
      ],
    },
    {
      id: 't1l',
      title: tr('Табела 1 — НИ порта, излез со отпорник и LED', 'Table 1 — NAND gate, output with resistor and LED'),
      inputs: [
        { name: 'A', at: pin('U1', 'A', 'g1') },
        { name: 'B', at: pin('U1', 'B', 'g1') },
      ],
      outputs: [
        { name: 'VY', q: 'V', at: pin('U1', 'Y', 'g1') },
        { name: 'Y', q: 'logic', at: pin('U1', 'Y', 'g1') },
        { name: 'LED', q: 'led', read: { led: 'D1' } },
      ],
      rows: [
        { in: { A: 0, B: 0 }, expect: { Y: 1, LED: 1 } },
        { in: { A: 0, B: 1 }, expect: { Y: 1, LED: 1 } },
        { in: { A: 1, B: 0 }, expect: { Y: 1, LED: 1 } },
        { in: { A: 1, B: 1 }, expect: { Y: 0, LED: 0 } },
      ],
    },
    {
      id: 't2',
      title: tr('Табела 2 — F = ((A′)·(B′))′', 'Table 2 — F = ((A′)·(B′))′'),
      inputs: [
        { name: 'A', at: pin('U1', 'A', 'g1') },
        { name: 'B', at: pin('U1', 'A', 'g2') },
      ],
      outputs: [
        { name: 'VF', q: 'V', at: pin('U1', 'Y', 'g3') },
        { name: 'F', q: 'logic', at: pin('U1', 'Y', 'g3') },
      ],
      rows: [
        { in: { A: 0, B: 0 }, expect: { F: 0 } },
        { in: { A: 0, B: 1 }, expect: { F: 1 } },
        { in: { A: 1, B: 0 }, expect: { F: 1 } },
        { in: { A: 1, B: 1 }, expect: { F: 1 } },
      ],
    },
  ],
  questions: [
    choiceQ(
      'q-load',
      tr('Што се случува со VY за Y = 1 кога ќе се приклучат отпорникот и LED?', 'What happens to VY for Y = 1 when the resistor and LED are connected?'),
      [
        ['lower', tr('Се намалува (излезот дава струја низ товарот)', 'It drops (the output sources current into the load)')],
        ['same', tr('Останува ист', 'It stays the same')],
        ['higher', tr('Се зголемува', 'It rises')],
      ],
      ['lower'],
      tr('Излезниот степен на TTL има внатрешен отпор: струјата низ LED (≈ 5–10 mA) прави пад на напон, па VOH паѓа.', 'A TTL output stage has internal resistance: the LED current (≈ 5–10 mA) causes a voltage drop, so VOH falls.'),
    ),
    exprQ('q-f', tr('Поедноставете F = ((A′)·(B′))′.', 'Simplify F = ((A′)·(B′))′.'), ['A', 'B'], "((A')(B'))'", 'A+B', undefined, tr('Де Морган: ((A′)(B′))′ = A + B, т.е. ИЛИ.', 'De Morgan: ((A′)(B′))′ = A + B, i.e. OR.')),
    choiceQ(
      'q-shape',
      tr('(а) Каков е излезниот сигнал во однос на влезниот правоаголен сигнал?', '(a) How does the output compare with the square-wave input?'),
      [
        ['inv', tr('Правоаголен, инвертиран (по првата порта)', 'Square, inverted (after the first gate)')],
        ['same', tr('Ист облик и фаза', 'Same shape and phase')],
        ['tri', tr('Триаголен', 'Triangular')],
      ],
      ['inv'],
    ),
    numQ('q-vi1', tr('VI(1) — високо ниво на влезот', 'VI(1) — input high level'), 'V', { min: 4.5, max: 5.2 }, '5'),
    numQ('q-vi0', tr('VI(0) — ниско ниво на влезот', 'VI(0) — input low level'), 'V', { min: -0.2, max: 0.5 }, '0'),
    numQ('q-vo1', tr('VO(1) — високо ниво на излезот', 'VO(1) — output high level'), 'V', { min: 2.7, max: 5.2 }, '3.5'),
    numQ('q-vo0', tr('VO(0) — ниско ниво на излезот', 'VO(0) — output low level'), 'V', { min: -0.1, max: 0.5 }, '0.1'),
    choiceQ(
      'q-tri',
      tr('(б) Со триаголен влез, каков е излезот?', '(b) With a triangular input, what is the output?'),
      [
        ['square', tr('Правоаголен: портата го споредува влезот со прагот (≈ 1,3 V кај LS)', 'Square: the gate compares the input with its threshold (≈ 1.3 V for LS)')],
        ['tri', tr('Триаголен', 'Triangular')],
      ],
      ['square'],
    ),
    exprQ('q-cmos', tr('Напишете (A+B)·C само со ИЛИ и НЕ операции.', 'Write (A+B)·C using only OR and NOT.'), ['A', 'B', 'C'], '(A+B)C', "((A+B)'+C')'", undefined, tr('(A+B)·C = ((A+B)′ + C′)′ — две ИЛИ порти и три инвертори.', '(A+B)·C = ((A+B)′ + C′)′ — two OR gates and three inverters.')),
  ],
  steps: [
    step({
      id: 'ld1-intro',
      section: 't1',
      kind: 'info',
      text: tr(
        'NI ELVIS II+: лево се редовите со сигнали (AI, FGEN, SUPPLY+, GROUND, +5V …), во средина протобордот со шини (bus) и редови од по 5 поврзани дупки, десно DIO и LED0–7. Секој ред од 4 дупки во сигналната лента е ист сигнал.',
        'NI ELVIS II+: signal rows on the left (AI, FGEN, SUPPLY+, GROUND, +5V …), the breadboard with bus strips and 5-hole rows in the middle, DIO and LED0–7 on the right. Each 4-hole signal row is one signal.',
      ),
      explain: tr('Дупките a–e од еден ред се спроени; f–j се друга група. Централниот процеп ги одвојува.', 'Holes a–e of one row are joined; f–j form another group. The centre gap separates them.'),
      evidence: ['NI-374629C'],
    }),
    step({
      id: 'ld1-vps',
      section: 't1',
      kind: 'set',
      text: tr('Со VPS (SUPPLY+) доведете 5 V во една колона на шината, а маса (GROUND) во соседната. Поставете SUPPLY+ на 5 V, но не го пуштајте уште (STOP).', 'Bring 5 V from the VPS (SUPPLY+) to one bus column and GROUND to the neighbouring column. Set SUPPLY+ to 5 V but do not run it yet (STOP).'),
      targets: [{ signal: 'SUPPLY+' }, { signal: 'GROUND' }, { control: 'vps.vpos' }],
      demo: RAILS,
      check: all(onBus(sig('SUPPLY+')), onBus(GND), setting('vps.vpos', { min: 4.9, max: 5.1 })),
      evidence: ['LD-1'],
    }),
    step({
      id: 'ld1-chip',
      section: 't1',
      kind: 'place',
      text: tr('Поставете го 7400 преку централниот процеп (засекот нагоре, пин 1 горе лево).', 'Place the 7400 across the centre gap (notch up, pin 1 top left).'),
      explain: tr('Пиновите се бројат спротивно од стрелките на часовникот почнувајќи од засекот/точката.', 'Pins are numbered counter-clockwise starting next to the notch/dot.'),
      targets: [{ role: 'U1' }],
      demo: [{ op: 'place', role: 'U1', type: 'ic.74LS00', params: { family: 'LS' }, dip: U1 }],
      check: part('U1'),
    }),
    step({
      id: 'ld1-supply',
      section: 't1',
      kind: 'connect',
      text: tr('Поврзете пин 14 (VCC) на +5 V и пин 7 (GND) на маса.', 'Connect pin 14 (VCC) to +5 V and pin 7 (GND) to ground.'),
      explain: tr('Без напојување интегрираното коло не работи; излезите тогаш не се ни 0 ни 1.', 'Without supply the IC does not work; its outputs are then neither 0 nor 1.'),
      targets: [{ role: 'U1', pin: '14' }, { role: 'U1', pin: '7' }],
      demo: [toRail(U1, 14, 14, 0), toRail(U1, 14, 7, 1)],
      check: supplyChecks('U1', 14, 7),
      evidence: ['LD-1'],
    }),
    step({
      id: 'ld1-inputs',
      section: 't1',
      kind: 'connect',
      persist: false,
      text: tr('Изберете една порта. Поврзете ги двата нејзини влеза на маса (прв ред од Табела 1: A = 0, B = 0).', 'Choose one gate. Connect both of its inputs to ground (first row of Table 1: A = 0, B = 0).'),
      hints: [tr('Порта 1: влезови пин 1 и 2, излез пин 3.', 'Gate 1: inputs pins 1 and 2, output pin 3.')],
      targets: [{ role: 'U1', pin: '1' }, { role: 'U1', pin: '2' }],
      demo: [
        { op: 'wire', a: nearPin(U1, 14, 1), b: bus(1, 1, 10) },
        { op: 'wire', a: nearPin(U1, 14, 2), b: bus(1, 1, 11) },
      ],
      check: all(conn(pin('U1', 'A', 'g1'), GND), conn(pin('U1', 'B', 'g1'), GND)),
    }),
    powerStep('t1', 'ld1-power'),
    step({
      id: 'ld1-dmm',
      section: 't1',
      kind: 'connect',
      text: tr('Поврзете го DMM (DCV): VΩ на излезот на портата, COM на маса.', 'Connect the DMM (DCV): VΩ to the gate output, COM to ground.'),
      explain: tr('DMM-приклучоците се на работната станица и не се спроведени до плочата: потребни се кабли (упатство NI стр. 2-5).', 'The DMM jacks are on the workstation and not routed to the board: use leads (NI manual p. 2-5).'),
      targets: [{ role: 'U1', pin: '3' }],
      demo: [
        { op: 'set', path: 'dmm.mode', value: 'DCV' },
        { op: 'wire', a: 'T:DMM_V', b: nearPin(U1, 14, 3, 1) },
        { op: 'wire', a: 'T:DMM_COM', b: bus(1, 1, 40) },
      ],
      check: all(conn(sig('DMM_V'), pin('U1', 'Y', 'g1')), conn(sig('DMM_COM'), GND), setting('dmm.mode', { eq: 'DCV' })),
      evidence: ['NI-374629C'],
    }),
    step({
      id: 'ld1-t1u',
      section: 't1',
      kind: 'measure',
      table: 't1u',
      text: tr('Пополнете ја Табела 1 (без товар): за секоја комбинација поврзете ги слободните краеви на +5 V или маса и запишете го VY.', 'Fill in Table 1 (unloaded): for each combination move the free wire ends to +5 V or ground and record VY.'),
      explain: tr('Влезната комбинација се чита од колото; табелата го препознава редот сама.', 'The input combination is read from the circuit; the table recognises the row itself.'),
      demo: [
        { op: 'record', table: 't1u' },
        { op: 'unwire', a: nearPin(U1, 14, 2), b: bus(1, 1, 11) },
        { op: 'wire', a: nearPin(U1, 14, 2), b: bus(1, 0, 11) },
        { op: 'record', table: 't1u' },
        { op: 'unwire', a: nearPin(U1, 14, 1), b: bus(1, 1, 10) },
        { op: 'wire', a: nearPin(U1, 14, 1), b: bus(1, 0, 10) },
        { op: 'record', table: 't1u' },
        { op: 'unwire', a: nearPin(U1, 14, 2), b: bus(1, 0, 11) },
        { op: 'wire', a: nearPin(U1, 14, 2), b: bus(1, 1, 11) },
        { op: 'record', table: 't1u' },
      ],
      check: record('t1u'),
    }),
    step({
      id: 'ld1-load',
      section: 't1',
      kind: 'place',
      text: tr('Направете STOP на VPS, па на излезот поврзете отпорник 220 Ω и LED во серија кон маса (анодата кон отпорникот). Потоа пак RUN.', 'STOP the VPS, then connect a 220 Ω resistor and an LED in series from the output to ground (anode towards the resistor). Then RUN again.'),
      explain: tr('Внимавај: излезот не смее директно на маса или на 5 V. Отпорникот ја ограничува струјата низ LED.', 'Careful: never tie the output directly to ground or 5 V. The resistor limits the LED current.'),
      targets: [{ role: 'U1', pin: '3' }],
      demo: [
        { op: 'set', path: 'vps.on', value: false },
        { op: 'place', role: 'R1', type: 'resistor', params: { R: '220' }, pins: { '1': nearPin(U1, 14, 3, 2), '2': 'A:b30' } },
        { op: 'place', role: 'D1', type: 'led', params: { model: 'LED_RED' }, pins: { A: 'A:a30', K: bus(1, 1, 30) } },
        { op: 'set', path: 'vps.on', value: true },
      ],
      check: all(ledLoad(pin('U1', 'Y', 'g1')), setting('vps.on', { eq: true })),
    }),
    step({
      id: 'ld1-t1l',
      section: 't1',
      kind: 'measure',
      table: 't1l',
      text: tr('Повторно пополнете ја Табела 1, сега со товар (VY со D).', 'Fill in Table 1 again, now with the load (VY with D).'),
      demo: [
        { op: 'record', table: 't1l' },
        { op: 'unwire', a: nearPin(U1, 14, 1), b: bus(1, 0, 10) },
        { op: 'wire', a: nearPin(U1, 14, 1), b: bus(1, 1, 10) },
        { op: 'record', table: 't1l' },
        { op: 'unwire', a: nearPin(U1, 14, 2), b: bus(1, 1, 11) },
        { op: 'wire', a: nearPin(U1, 14, 2), b: bus(1, 0, 11) },
        { op: 'record', table: 't1l' },
        { op: 'unwire', a: nearPin(U1, 14, 1), b: bus(1, 1, 10) },
        { op: 'wire', a: nearPin(U1, 14, 1), b: bus(1, 0, 10) },
        { op: 'record', table: 't1l' },
      ],
      check: record('t1l'),
      questions: ['q-load'],
    }),
    step({ id: 'ld1-qload', section: 't1', kind: 'answer', text: tr('Споредете ги двете табели.', 'Compare the two tables.'), questions: ['q-load'], check: answer('q-load') }),
    // ── task 2
    step({
      id: 'ld1-f',
      section: 't2',
      kind: 'answer',
      text: tr('Задача 2: F = ((A′)·(B′))′ треба да се реализира само со 7400. Прво поедноставете го изразот.', 'Task 2: realise F = ((A′)·(B′))′ with the 7400 only. First simplify the expression.'),
      questions: ['q-f'],
      check: answer('q-f'),
      formula: 'demorgan',
    }),
    step({
      id: 'ld1-f-wire',
      section: 't2',
      kind: 'connect',
      text: tr('Реализирајте A′ = (A·A)′ и B′ = (B·B)′ со две NAND порти (кратко споени влезови), па F = (A′·B′)′ со трета. На излезот F поврзете ги отпорникот 220 Ω и LED како на Слика 1б, а DMM на F. Приклучете ги A и B на маса.', 'Build A′ = (A·A)′ and B′ = (B·B)′ with two NAND gates (inputs tied together), then F = (A′·B′)′ with a third. Connect the 220 Ω resistor and the LED to the output F as in Figure 1b, and the DMM to F. Tie A and B to ground.'),
      explain: tr('NAND со споени влезови е инвертор: (X·X)′ = X′.', 'A NAND with tied inputs is an inverter: (X·X)′ = X′.'),
      targets: [{ role: 'U1' }],
      demo: [
        { op: 'remove', role: 'R1' },
        { op: 'remove', role: 'D1' },
        { op: 'unwire', a: nearPin(U1, 14, 1) },
        { op: 'unwire', a: nearPin(U1, 14, 2) },
        { op: 'unwire', a: 'T:DMM_V' },
        { op: 'wire', a: nearPin(U1, 14, 1, 1), b: nearPin(U1, 14, 2, 1) },
        { op: 'wire', a: nearPin(U1, 14, 1), b: bus(1, 1, 10) },
        { op: 'wire', a: nearPin(U1, 14, 4, 1), b: nearPin(U1, 14, 5, 1) },
        { op: 'wire', a: nearPin(U1, 14, 4), b: bus(1, 1, 13) },
        { op: 'wire', a: nearPin(U1, 14, 3), b: nearPin(U1, 14, 9, 1) },
        { op: 'wire', a: nearPin(U1, 14, 6), b: nearPin(U1, 14, 10, 1) },
        { op: 'place', role: 'R1', type: 'resistor', params: { R: '220' }, pins: { '1': nearPin(U1, 14, 8, 2), '2': 'A:i30' } },
        { op: 'place', role: 'D1', type: 'led', params: { model: 'LED_RED' }, pins: { A: 'A:j30', K: bus(2, 1, 30) } },
        { op: 'wire', a: 'T:DMM_V', b: nearPin(U1, 14, 8, 3) },
      ],
      check: all(
        conn(pin('U1', 'A', 'g1'), pin('U1', 'B', 'g1')),
        conn(pin('U1', 'A', 'g2'), pin('U1', 'B', 'g2')),
        nandIn('U1', 'g3', pin('U1', 'Y', 'g1')),
        nandIn('U1', 'g3', pin('U1', 'Y', 'g2')),
        ledLoad(pin('U1', 'Y', 'g3')),
      ),
    }),
    step({
      id: 'ld1-t2',
      section: 't2',
      kind: 'measure',
      table: 't2',
      text: tr('Пополнете ја Табела 2 со мерења за сите четири комбинации на A и B.', 'Fill in Table 2 by measuring all four combinations of A and B.'),
      demo: [
        { op: 'record', table: 't2' },
        { op: 'unwire', a: nearPin(U1, 14, 4), b: bus(1, 1, 13) },
        { op: 'wire', a: nearPin(U1, 14, 4), b: bus(1, 0, 13) },
        { op: 'record', table: 't2' },
        { op: 'unwire', a: nearPin(U1, 14, 1), b: bus(1, 1, 10) },
        { op: 'wire', a: nearPin(U1, 14, 1), b: bus(1, 0, 10) },
        { op: 'record', table: 't2' },
        { op: 'unwire', a: nearPin(U1, 14, 4), b: bus(1, 0, 13) },
        { op: 'wire', a: nearPin(U1, 14, 4), b: bus(1, 1, 13) },
        { op: 'record', table: 't2' },
      ],
      check: record('t2'),
    }),
    // ── task 3: waveforms
    step({
      id: 'ld1-fgen',
      section: 't3',
      kind: 'set',
      text: tr('Функциски генератор: правоаголен, f = 1 kHz, Vpp = 5 V, DC offset = 2,5 V (сигнал од 0 до 5 V). Вклучете го и проверете го на AI0 пред да го приклучите на колото.', 'Function generator: square, f = 1 kHz, Vpp = 5 V, DC offset = 2.5 V (0 to 5 V). Turn it on and check it on AI0 before connecting it to the circuit.'),
      explain: tr('Офсетот 2,5 V го поместува сигналот ±2,5 V во опсег 0…5 V; без офсет влезот би одел до −2,5 V, што е надвор од дозволеното за TTL.', 'The 2.5 V offset moves the ±2.5 V signal into 0…5 V; without it the input would go to −2.5 V, outside the TTL input range.'),
      targets: [{ control: 'fgen' }, { signal: 'FGEN' }, { signal: 'AI0+' }],
      demo: [
        { op: 'set', path: 'fgen.shape', value: 'square' },
        { op: 'set', path: 'fgen.freq', value: 1000 },
        { op: 'set', path: 'fgen.vpp', value: 5 },
        { op: 'set', path: 'fgen.offset', value: 2.5 },
        { op: 'set', path: 'fgen.on', value: true },
        { op: 'wire', a: sigHole('FGEN', 1), b: sigHole('AI0+', 1) },
        { op: 'wire', a: sigHole('AI0-', 1), b: sigHole('GROUND#2', 1) },
      ],
      check: all(
        setting('fgen.shape', { eq: 'square' }),
        setting('fgen.freq', { min: 990, max: 1010 }),
        setting('fgen.vpp', { min: 4.9, max: 5.1 }),
        setting('fgen.offset', { min: 2.4, max: 2.6 }),
        setting('fgen.on', { eq: true }),
        { kind: 'measure', q: 'Vmax', at: sig('AI0+'), ref: sig('AI0-'), expect: { min: 4.6, max: 5.2 }, window: 4e-3 },
        { kind: 'measure', q: 'Vmin', at: sig('AI0+'), ref: sig('AI0-'), expect: { min: -0.2, max: 0.3 }, window: 4e-3 },
      ),
    }),
    step({
      id: 'ld1-fig2',
      section: 't3',
      kind: 'connect',
      text: tr('Поврзете го колото од Слика 2: FGEN на едниот влез на првата NAND порта, другиот влез на +5 V; излезот на првата порта на влез на втората, чиј друг влез е на +5 V. AI1 на излезот на првата порта.', 'Wire Figure 2: FGEN to one input of the first NAND, the other input to +5 V; the first output to an input of the second NAND whose other input is at +5 V. AI1 on the first gate output.'),
      explain: tr('NAND со едниот влез на 1 се однесува како инвертор: Y = (X·1)′ = X′.', 'A NAND with one input at 1 acts as an inverter: Y = (X·1)′ = X′.'),
      demo: [
        { op: 'remove', role: 'R1' },
        { op: 'remove', role: 'D1' },
        { op: 'unwire', a: nearPin(U1, 14, 1) },
        { op: 'unwire', a: nearPin(U1, 14, 1, 1) },
        { op: 'unwire', a: nearPin(U1, 14, 4) },
        { op: 'unwire', a: nearPin(U1, 14, 4, 1) },
        { op: 'unwire', a: nearPin(U1, 14, 3) },
        { op: 'unwire', a: nearPin(U1, 14, 6) },
        { op: 'unwire', a: 'T:DMM_V' },
        { op: 'wire', a: sigHole('FGEN', 2), b: nearPin(U1, 14, 1) },
        { op: 'wire', a: nearPin(U1, 14, 2), b: bus(1, 0, 11) },
        { op: 'wire', a: nearPin(U1, 14, 3), b: nearPin(U1, 14, 4) },
        { op: 'wire', a: nearPin(U1, 14, 5), b: bus(1, 0, 14) },
        { op: 'wire', a: nearPin(U1, 14, 3, 1), b: sigHole('AI1+', 1) },
        { op: 'wire', a: sigHole('AI1-', 1), b: sigHole('GROUND#2', 2) },
      ],
      check: all(
        nandIn('U1', 'g1', sig('FGEN')),
        nandIn('U1', 'g1', sig('SUPPLY+')),
        nandIn('U1', 'g2', pin('U1', 'Y', 'g1')),
        nandIn('U1', 'g2', sig('SUPPLY+')),
        conn(sig('AI1+'), pin('U1', 'Y', 'g1')),
      ),
      evidence: ['LD-1'],
    }),
    step({
      id: 'ld1-scope',
      section: 't3',
      kind: 'observe',
      text: tr('Набљудувајте ги AI0 (влез) и AI1 (излез на првата порта) на осцилоскопот и одговорете.', 'Observe AI0 (input) and AI1 (first gate output) on the scope and answer.'),
      questions: ['q-shape', 'q-vi1', 'q-vi0', 'q-vo1', 'q-vo0'],
      check: all(
        { kind: 'measure', q: 'gain', at: sig('AI1+'), ref: sig('AI0+'), expect: { max: -0.4 }, window: 4e-3 },
        answer('q-shape'),
        answer('q-vi1'),
        answer('q-vi0'),
        answer('q-vo1'),
        answer('q-vo0'),
      ),
    }),
    step({
      id: 'ld1-tri',
      section: 't3',
      kind: 'observe',
      text: tr('(б) Поставете триаголен сигнал (1 kHz, 5 Vpp, офсет 2,5 V) и споредете го излезот.', '(b) Switch to a triangular signal (1 kHz, 5 Vpp, offset 2.5 V) and compare the output.'),
      demo: [{ op: 'set', path: 'fgen.shape', value: 'triangle' }],
      questions: ['q-tri'],
      check: all(setting('fgen.shape', { eq: 'triangle' }), { kind: 'measure', q: 'Vpp', at: sig('AI1+'), ref: sig('AI1-'), expect: { min: 2.5 }, window: 4e-3 }, answer('q-tri')),
    }),
    // ── part II: CMOS
    step({
      id: 'ld1-cmos-expr',
      section: 'cmos',
      kind: 'answer',
      text: tr('Дел II: (A+B)·C со CD4071 (4× ИЛИ) и CD4069 (6× НЕ). Трансформирајте го изразот.', 'Part II: (A+B)·C with CD4071 (4× OR) and CD4069 (6× NOT). Transform the expression.'),
      questions: ['q-cmos'],
      check: answer('q-cmos'),
      formula: 'demorgan',
    }),
    step({
      id: 'ld1-cmos-chips',
      section: 'cmos',
      kind: 'place',
      text: tr('Поставете ги CD4071 и CD4069 и напојте ги (VDD пин 14 на +5 V, VSS пин 7 на маса).', 'Place the CD4071 and CD4069 and supply them (VDD pin 14 to +5 V, VSS pin 7 to ground).'),
      explain: tr('CMOS влезовите немаат внатрешен pull-up: неповрзан влез е недефиниран (X) и мора да се поврзе.', 'CMOS inputs have no internal pull-up: an unconnected input is undefined (X) and must be tied.'),
      demo: [
        { op: 'remove', role: 'U1' },
        { op: 'set', path: 'fgen.on', value: false },
        { op: 'place', role: 'U2', type: 'ic.CD4071B', dip: 'A:e30' },
        { op: 'place', role: 'U3', type: 'ic.CD4069UB', dip: 'A:e40' },
        toRail('A:e30', 14, 14, 0),
        toRail('A:e30', 14, 7, 1),
        toRail('A:e40', 14, 14, 0),
        toRail('A:e40', 14, 7, 1),
        // unused CMOS inputs are tied to ground
        ...[8, 9, 12, 13].map((n) => toRail('A:e30', 14, n, 1)),
        ...[9, 11, 13].map((n) => toRail('A:e40', 14, n, 1)),
      ],
      check: all(supplyChecks('U2', 14, 7), supplyChecks('U3', 14, 7)),
    }),
    step({
      id: 'ld1-cmos-wire',
      section: 'cmos',
      kind: 'connect',
      text: tr('Реализирајте ја вашата шема. Влезовите A, B, C земете ги од DIO0, DIO1, DIO2 (Digital Writer), а излезот F поврзете го на LED0.', 'Wire your design. Take inputs A, B, C from DIO0, DIO1, DIO2 (Digital Writer) and connect output F to LED0.'),
      hints: [
        tr('U2 порта 1: A + B (пин 1, 2 → 3). U3: (A+B)′ на пин 1→2, C′ на пин 3→4. U2 порта 2: (A+B)′ + C′ (пин 5, 6 → 4). U3 пин 5→6 ја дава F.', 'U2 gate 1: A + B (pins 1, 2 → 3). U3: (A+B)′ on pins 1→2, C′ on pins 3→4. U2 gate 2: (A+B)′ + C′ (pins 5, 6 → 4). U3 pins 5→6 give F.'),
      ],
      demo: [
        { op: 'wire', a: sigHole('DIO0', 1), b: nearPin('A:e30', 14, 1) },
        { op: 'wire', a: sigHole('DIO1', 1), b: nearPin('A:e30', 14, 2) },
        { op: 'wire', a: nearPin('A:e30', 14, 3), b: nearPin('A:e40', 14, 1) },
        { op: 'wire', a: sigHole('DIO2', 1), b: nearPin('A:e40', 14, 3) },
        { op: 'wire', a: nearPin('A:e40', 14, 2), b: nearPin('A:e30', 14, 5) },
        { op: 'wire', a: nearPin('A:e40', 14, 4), b: nearPin('A:e30', 14, 6) },
        { op: 'wire', a: nearPin('A:e30', 14, 4), b: nearPin('A:e40', 14, 5) },
        { op: 'wire', a: nearPin('A:e40', 14, 6), b: sigHole('LED0', 1) },
        { op: 'set', path: 'dio.dir.0', value: 'out' },
        { op: 'set', path: 'dio.dir.1', value: 'out' },
        { op: 'set', path: 'dio.dir.2', value: 'out' },
      ],
      check: any(...[1, 2, 3, 4, 5, 6].map((k) => conn(pin('U3', `${k}Y`), sig('LED0'))), ...[1, 2, 3, 4].map((k) => conn(pin('U2', `${k}Y`), sig('LED0')))),
    }),
    step({
      id: 'ld1-cmos-tt',
      section: 'cmos',
      kind: 'measure',
      text: tr('Проверете ја таблицата на вистинитост: сменете ги DIO0–DIO2 низ сите 8 комбинации и следете ја LED0.', 'Verify the truth table: step DIO0–DIO2 through all 8 combinations and watch LED0.'),
      check: {
        kind: 'logic-table',
        inputs: [
          { name: 'A', control: { dio: 0 } },
          { name: 'B', control: { dio: 1 } },
          { name: 'C', control: { dio: 2 } },
        ],
        outputs: [{ name: 'F', read: { boardLed: 0 } }],
        expr: { F: '(A+B)C' },
      },
    }),
  ],
  expected: [
    tr('NAND: Y = 0 само за A = B = 1; VOH без товар ≈ 3,4–4 V, со LED товар пониско; VOL ≈ 0,1–0,3 V.', 'NAND: Y = 0 only for A = B = 1; unloaded VOH ≈ 3.4–4 V, lower with the LED load; VOL ≈ 0.1–0.3 V.'),
    tr('F = ((A′)(B′))′ = A + B.', 'F = ((A′)(B′))′ = A + B.'),
    tr('Излезот по првата порта е инвертиран правоаголен сигнал; триаголниот влез дава правоаголен излез.', 'After the first gate the square wave is inverted; a triangular input gives a square output.'),
  ],
  notes: [tr('C-01: CD4071 е ИЛИ (OR2), не NOR2 како во заглавието. C-02: „220W“ = 220 Ω. C-13: CH1 = влез (FGEN), CH2 = излез на првата порта.', 'C-01: CD4071 is OR2, not NOR2 as in the header. C-02: “220W” = 220 Ω. C-13: CH1 = input (FGEN), CH2 = first gate output.')],
  minutes: 90,
});

export const LD_LESSONS: Exercise[] = [ld1];
export { RAILS, RAILS_B, POWER_ON, railHole, toRail, FIVE, supplyChecks, toAnyLed, ledLoad, powerStep, onBus, rowHole, textQ };
