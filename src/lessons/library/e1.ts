// Electronics 1 laboratory exercises LV1–LV4 on the classic E1 bench: a separate dual supply, function
// generator, two-channel oscilloscope and a floating DMM around a generic 830-point breadboard. Supply COM,
// generator ground and both scope grounds are chassis-tied (LV1 notes, conflict A-05).
import type { Action, Check, Endpoint, Expect, Quantity, Step } from '../schema';
import { all, any, answer, choiceQ, conn, exercise, GND, near, notConn, numQ, part, pin, setting, sig, step, tr } from './kit';

export const E1SRC = 'materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)';
export const E1_BOARD = 'breadboard-830' as const;

// ───────────── shared helpers (also used by e1b.ts) ─────────────
export const w = (a: string, b: string): Action => ({ op: 'wire', a, b });
export const set = (path: string, value: string | number | boolean): Action => ({ op: 'set', path, value });
export const put = (role: string, type: string, pins: Record<string, string>, params?: Record<string, string>): Action => ({ op: 'place', role, type, pins, params });
export const PSP = sig('PS+');
export const PSN = sig('PS-');
export const FG = sig('FG+');
export const CH1 = sig('CH1');
export const CH2 = sig('CH2');
export const DV = sig('DMM_V');
export const DCOM = sig('DMM_COM');

/** a two-terminal part between a and b, in either orientation */
export const between = (role: string, a: Endpoint, b: Endpoint, p1 = '1', p2 = '2'): Check =>
  any(all(conn(pin(role, p1), a), conn(pin(role, p2), b)), all(conn(pin(role, p1), b), conn(pin(role, p2), a)));
export const meter = (e: Expect): Check => ({ kind: 'measure', q: 'meter', expect: e });
export const wave = (q: Quantity, at: Endpoint, expect: Expect, ref?: Endpoint, window?: number, settle?: number): Check => ({ kind: 'measure', q, at, ref, expect, window, settle });
export const range = (min: number, max: number): Expect => ({ min, max });
export const supplyOn = (vpos: number, vneg = -12): Action[] => [set('ps.vpos', vpos), set('ps.vneg', vneg), set('ps.on', true)];
export const fgSet = (shape: 'sine' | 'square' | 'triangle', vpp: number, freq: number, offset = 0): Action[] => [
  set('fgen.shape', shape),
  set('fgen.vpp', vpp),
  set('fgen.freq', freq),
  set('fgen.offset', offset),
  set('fgen.on', true),
];
export const fgIs = (shape: string, vpp: [number, number], freq: [number, number], offset: [number, number] = [-0.05, 0.05]): Check =>
  all(
    setting('fgen.shape', { eq: shape }),
    setting('fgen.vpp', { min: vpp[0], max: vpp[1] }),
    setting('fgen.freq', { min: freq[0], max: freq[1] }),
    setting('fgen.offset', { min: offset[0], max: offset[1] }),
    setting('fgen.on', { eq: true }),
  );
export const psIs = (vpos: number, vneg?: number): Check =>
  all(setting('ps.vpos', { min: vpos - 0.1, max: vpos + 0.1 }), ...(vneg === undefined ? [] : [setting('ps.vneg', { min: vneg - 0.1, max: vneg + 0.1 })]), setting('ps.on', { eq: true }));
export const dcv = setting('dmm.mode', { eq: 'DCV' });
/** supply COM to the left blue rail, + to the left red rail */
export const RAIL: Action[] = [w('T:PS+', 'P1:1:1'), w('T:PSCOM', 'P1:0:1')];
export const NEG_RAIL: Action[] = [w('T:PS-', 'P2:1:1')];
export const GND_RAIL: Action[] = [w('T:PSCOM', 'P1:0:1')];
/** DMM leads onto two holes (no leads connected before) */
export const dmmAt = (v: string, com: string): Action[] => [w('T:DMM_V', v), w('T:DMM_COM', com)];
/** move the DMM leads (they are connected) */
export const dmmTo = (v: string, com?: string): Action[] => [{ op: 'unwire', a: 'T:DMM_V' }, ...(com ? [{ op: 'unwire', a: 'T:DMM_COM' } as Action, w('T:DMM_COM', com)] : []), w('T:DMM_V', v)];
const R = (lo: number, hi: number) => ({ R: { min: lo, max: hi, unit: 'Ω' } });
const kohm = (v: number, tol = 0.05) => R(v * (1 - tol), v * (1 + tol));

const LV1 = { id: 'LV1', kind: 'lab-sheet' as const, doc: `${E1SRC}/LV1-E1(+LKDA)-Lab instrumentacija.pdf`, loc: 'p. 1–3' };
const LV2 = { id: 'LV2', kind: 'lab-sheet' as const, doc: `${E1SRC}/LV2-E1-Primena na OZ.pdf`, loc: 'p. 1–5' };
const LV3 = { id: 'LV3', kind: 'lab-sheet' as const, doc: `${E1SRC}/LV3-E1-Staticki k-ki na diodi.pdf`, loc: 'p. 1–4' };
const LV4 = { id: 'LV4', kind: 'lab-sheet' as const, doc: `${E1SRC}/LV4-E1-Ogranicuvaci.pdf`, loc: 'p. 1–3' };

const CLASSIC_NOTE = tr(
  'Класична E1 маса: масите на изворот (COM), генераторот и двата канали на осцилоскопот се споени преку шасијата; мултиметарот е изолиран (пловечки).',
  'Classic E1 bench: the supply COM, generator ground and both scope grounds are joined through the chassis; the multimeter is isolated (floating).',
);

// ═════════════ LV1 — instruments, voltage dividers ═════════════
const V1a = (5 * 1) / 3.2;
const V2a = (5 * 2.2) / 3.2;
const R23 = (2.2 * 3.3) / 5.5;
const V1b = (10 * 1) / (1 + R23);
const V2b = (10 * R23) / (1 + R23);

const lv1Steps: Step[] = [
  step({ id: 'lv1-intro', section: 'ps', kind: 'info', text: tr('Вежба 1: запознавање со инструментацијата на масата — извор за напојување, функциски генератор, осцилоскоп, дигитален мултиметар и протоборд.', 'Exercise 1: get to know the bench instruments — power supply, function generator, oscilloscope, digital multimeter and breadboard.'), explain: CLASSIC_NOTE, evidence: ['LV1'] }),
  step({
    id: 'lv1-ps',
    section: 'ps',
    kind: 'measure',
    text: tr('Постави го позитивниот излез на изворот на 12 V и вклучи го. Со DMM (DCV) измери го: црвениот вод (V) на +, црниот (COM) на COM.', 'Set the positive supply output to 12 V and switch it on. Measure it with the DMM (DCV): red lead (V) on +, black lead (COM) on COM.'),
    demo: [set('dmm.mode', 'DCV'), ...supplyOn(12, -12), w('T:DMM_V', 'T:PS+'), w('T:DMM_COM', 'T:PSCOM')],
    check: all(conn(DV, PSP), conn(DCOM, GND), dcv, psIs(12), meter(near(12, 0.005))),
    evidence: ['LV1'],
  }),
  step({
    id: 'lv1-psn',
    section: 'ps',
    kind: 'measure',
    text: tr('Премести го црвениот вод на негативниот излез (−12 V).', 'Move the red lead to the negative output (−12 V).'),
    demo: dmmTo('T:PS-'),
    questions: ['q1-sign'],
    check: all(conn(DV, PSN), conn(DCOM, GND), dcv, meter(near(-12, 0.005)), answer('q1-sign')),
  }),
  step({
    id: 'lv1-fg',
    section: 'fg',
    kind: 'observe',
    text: tr('На функцискиот генератор постави синусен сигнал со амплитуда 1 V (2 Vpp) и f = 1 kHz. Генераторот и CH1 на осцилоскопот поврзи ги во иста редица на протобордот; измери Vpp и периода.', 'Set the function generator to a sine wave with 1 V amplitude (2 Vpp) and f = 1 kHz. Connect the generator and scope CH1 to the same breadboard row; measure Vpp and the period.'),
    explain: tr('Vpp = (број поделоци) × (V/поделок), T = (број поделоци) × (време/поделок), f = 1/T.', 'Vpp = (divisions) × (V/div), T = (divisions) × (time/div), f = 1/T.'),
    demo: [{ op: 'unwire', a: 'T:DMM_V' }, { op: 'unwire', a: 'T:DMM_COM' }, ...fgSet('sine', 2, 1000), w('T:FG+', 'M:a40'), w('T:CH1', 'M:b40'), set('scope.v1', 0.5), set('scope.tdiv', 0.2e-3)],
    questions: ['q1-vpp', 'q1-div', 'q1-T'],
    check: all(fgIs('sine', [1.95, 2.05], [990, 1010]), conn(CH1, FG), wave('Vpp', CH1, near(2, 0.02)), wave('freq', CH1, near(1000, 0.01)), answer('q1-vpp'), answer('q1-div'), answer('q1-T')),
    evidence: ['LV1'],
  }),
  step({
    id: 'lv1-tri',
    section: 'fg',
    kind: 'observe',
    text: tr('Со помош на осцилоскопот постави триаголен напон: долните врвови на 0 V, Vpp = 4 V, f = 200 Hz.', 'Using the scope, set a triangle wave: lower peaks at 0 V, Vpp = 4 V, f = 200 Hz.'),
    hints: [tr('Долните врвови на 0 V значи DC offset = Vpp/2.', 'Lower peaks at 0 V means a DC offset of Vpp/2.')],
    demo: [...fgSet('triangle', 4, 200, 2), set('scope.v1', 1), set('scope.tdiv', 1e-3)],
    questions: ['q1-off'],
    check: all(fgIs('triangle', [3.9, 4.1], [196, 204], [1.9, 2.1]), wave('Vmin', CH1, { value: 0, tolAbs: 0.1 }), wave('Vmax', CH1, { value: 4, tolAbs: 0.1 }), wave('freq', CH1, near(200, 0.02)), answer('q1-off')),
  }),
  step({
    id: 'lv1-a-build',
    section: 'div-a',
    kind: 'connect',
    text: tr('Делител а): на протобордот состави R1 = 1 kΩ и R2 = 2,2 kΩ во серија меѓу + од изворот (VA) и COM. Вредностите отчитај ги од боите на прстените.', 'Divider a): on the breadboard connect R1 = 1 kΩ and R2 = 2.2 kΩ in series between the supply + (VA) and COM. Read the values from the colour bands.'),
    demo: [set('fgen.on', false), { op: 'unwire', a: 'T:FG+' }, { op: 'unwire', a: 'T:CH1' }, ...RAIL, put('R1', 'resistor', { '1': 'M:a10', '2': 'M:a14' }, { R: '1k' }), put('R2', 'resistor', { '1': 'M:b14', '2': 'M:a18' }, { R: '2.2k' }), w('P1:1:10', 'M:b10'), w('M:b18', 'P1:0:18')],
    questions: ['q1-c1', 'q1-c2'],
    check: all({ kind: 'series', a: PSP, b: GND, chain: [{ type: 'resistor', params: kohm(1000) }, { type: 'resistor', params: kohm(2200) }] }, part('R1'), part('R2'), answer('q1-c1'), answer('q1-c2')),
    evidence: ['LV1'],
  }),
  step({
    id: 'lv1-a-v1',
    section: 'div-a',
    kind: 'measure',
    text: tr('VA = 5 V. Со DMM измери го напонот V1 на R1 (V на страната кон VA).', 'VA = 5 V. Measure the voltage V1 across R1 with the DMM (V on the VA side).'),
    demo: [...supplyOn(5), ...dmmAt('M:c10', 'M:c14')],
    check: all(between('R1', DV, DCOM), psIs(5), dcv, meter(near(V1a, 0.01))),
  }),
  step({
    id: 'lv1-a-v2',
    section: 'div-a',
    kind: 'measure',
    text: tr('Измери го V2 на R2.', 'Measure V2 across R2.'),
    demo: dmmTo('M:d14', 'M:c18'),
    check: all(between('R2', DV, DCOM), psIs(5), dcv, meter(near(V2a, 0.01))),
  }),
  step({
    id: 'lv1-a-calc',
    section: 'div-a',
    kind: 'answer',
    text: tr('Пресметај ја струјата и теоретските вредности, па отстапувањата ∆x = (x − x′)/x′ · 100 %.', 'Compute the current and the theoretical values, then the deviations ∆x = (x − x′)/x′ · 100 %.'),
    formula: 'divider',
    questions: ['q1-a-i', 'q1-a-v1t', 'q1-a-v2t', 'q1-a-dev'],
    check: all(answer('q1-a-i'), answer('q1-a-v1t'), answer('q1-a-v2t'), answer('q1-a-dev')),
  }),
  step({
    id: 'lv1-b-build',
    section: 'div-b',
    kind: 'connect',
    text: tr('Делител б): додај R3 = 3,3 kΩ паралелно на R2 и постави VA = 10 V.', 'Divider b): add R3 = 3.3 kΩ in parallel with R2 and set VA = 10 V.'),
    demo: [{ op: 'unwire', a: 'T:DMM_V' }, { op: 'unwire', a: 'T:DMM_COM' }, put('R3', 'resistor', { '1': 'M:e14', '2': 'M:d18' }, { R: '3.3k' }), ...supplyOn(10)],
    check: all(
      any(conn(pin('R1', '1'), PSP), conn(pin('R1', '2'), PSP)),
      any(conn(pin('R2', '1'), GND), conn(pin('R2', '2'), GND)),
      between('R3', pin('R2', '1'), pin('R2', '2')),
      notConn(PSP, GND),
      notConn(pin('R2', '1'), pin('R2', '2')),
      psIs(10),
    ),
  }),
  step({
    id: 'lv1-b-v1',
    section: 'div-b',
    kind: 'measure',
    text: tr('Измери V1 на R1.', 'Measure V1 across R1.'),
    demo: dmmAt('M:c10', 'M:c14'),
    check: all(between('R1', DV, DCOM), dcv, meter(near(V1b, 0.01))),
  }),
  step({
    id: 'lv1-b-v2',
    section: 'div-b',
    kind: 'measure',
    text: tr('Измери V2 на паралелната врска R2 ∥ R3.', 'Measure V2 across the parallel pair R2 ∥ R3.'),
    demo: dmmTo('M:c14', 'M:c18'),
    check: all(between('R2', DV, DCOM), dcv, meter(near(V2b, 0.01))),
  }),
  step({
    id: 'lv1-b-calc',
    section: 'div-b',
    kind: 'answer',
    text: tr('Пресметај i, i2 и i3 и провери го првиот Кирхофов закон: i = i2 + i3.', 'Compute i, i2 and i3 and check Kirchhoff’s current law: i = i2 + i3.'),
    formula: 'divider',
    questions: ['q1-b-i', 'q1-b-i2', 'q1-b-i3'],
    check: all(answer('q1-b-i'), answer('q1-b-i2'), answer('q1-b-i3')),
  }),
];

export const e1lv1 = exercise({
  id: 'e1-lv1',
  subject: 'E1',
  number: 'ЛВ 1',
  title: tr('Лабораториска електронска инструментација', 'Laboratory electronic instrumentation'),
  summary: tr('Извор за напојување и DMM, функциски генератор и осцилоскоп (Vpp, периода, DC offset), отпорнички делители без и со паралелен товар.', 'Power supply and DMM, function generator and oscilloscope (Vpp, period, DC offset), resistor dividers with and without a parallel load.'),
  objectives: [tr('Мерење еднонасочен напон со DMM', 'Measuring DC voltage with a DMM'), tr('Отчитување Vpp и периода од осцилоскоп', 'Reading Vpp and period from a scope'), tr('Делител на напон, Кирхофови закони, отстапување', 'Voltage divider, Kirchhoff’s laws, deviation')],
  topics: ['e1.instruments', 'mep.dmm', 'mep.scope', 'oet.divider', 'oet.kcl', 'oet.kvl'],
  sources: [LV1],
  sourceBacked: true,
  workspace: 'bench',
  board: E1_BOARD,
  instruments: ['ps', 'fgen', 'scope', 'dmm'],
  inventory: [
    { type: 'resistor', params: { R: '1k' }, qty: 1 },
    { type: 'resistor', params: { R: '2.2k' }, qty: 1 },
    { type: 'resistor', params: { R: '3.3k' }, qty: 1 },
  ],
  roles: [
    { role: 'R1', type: 'resistor', params: kohm(1000), label: tr('R1 = 1 kΩ', 'R1 = 1 kΩ') },
    { role: 'R2', type: 'resistor', params: kohm(2200), label: tr('R2 = 2,2 kΩ', 'R2 = 2.2 kΩ') },
    { role: 'R3', type: 'resistor', params: kohm(3300), label: tr('R3 = 3,3 kΩ', 'R3 = 3.3 kΩ') },
  ],
  questions: [
    choiceQ('q1-sign', tr('Зошто DMM покажува негативен напон?', 'Why does the DMM show a negative voltage?'), [
      ['lower', tr('Водот V е на понизок потенцијал од COM', 'The V lead is at a lower potential than COM')],
      ['broken', tr('Мултиметарот е неисправен', 'The meter is faulty')],
      ['ac', tr('Тоа е наизменичен напон', 'It is an AC voltage')],
    ], ['lower']),
    numQ('q1-vpp', tr('Vpp на екранот', 'Vpp on the screen'), 'V', near(2, 0.03), '2'),
    numQ('q1-div', tr('При 0,5 V/поделок, колку поделоци (cm) зафаќа Vpp?', 'At 0.5 V/div, how many divisions (cm) does Vpp span?'), '', near(4, 0.03), '4'),
    numQ('q1-T', tr('Периода T', 'Period T'), 's', near(1e-3, 0.02), '1m'),
    numQ('q1-off', tr('Колкав DC offset постави?', 'Which DC offset did you set?'), 'V', near(2, 0.05), '2'),
    numQ('q1-c1', tr('R1 има прстени кафеава–црна–црвена–златна. R1 = ?', 'R1 has bands brown–black–red–gold. R1 = ?'), 'Ω', near(1000, 0.01), '1k', tr('(10·1 + 0)·10² = 1000 Ω, ±5 %.', '(10·1 + 0)·10² = 1000 Ω, ±5 %.')),
    numQ('q1-c2', tr('R2: црвена–црвена–црвена–златна. R2 = ?', 'R2: red–red–red–gold. R2 = ?'), 'Ω', near(2200, 0.01), '2.2k'),
    numQ('q1-a-i', tr('i = V2/R2', 'i = V2/R2'), 'A', near(5 / 3200, 0.02), '1.5625m'),
    numQ('q1-a-v1t', tr('V1′ = VA·R1/(R1+R2)', 'V1′ = VA·R1/(R1+R2)'), 'V', near(V1a, 0.01), '1.5625'),
    numQ('q1-a-v2t', tr('V2′ = VA·R2/(R1+R2)', 'V2′ = VA·R2/(R1+R2)'), 'V', near(V2a, 0.01), '3.4375'),
    numQ('q1-a-dev', tr('∆V1 во %', '∆V1 in %'), '%', { value: 0, tolAbs: 1 }, '0', tr('Виртуелните отпорници имаат точно номинални вредности, а DMM има 10 MΩ влезна отпорност, па отстапувањето е речиси 0 %. Со вистински отпорници (±5 %) отстапувањата се поголеми.', 'The virtual resistors are exactly nominal and the DMM has a 10 MΩ input, so the deviation is almost 0 %. Real resistors (±5 %) give larger deviations.')),
    numQ('q1-b-i', tr('i = V1/R1', 'i = V1/R1'), 'A', near(V1b / 1000, 0.02), (V1b).toFixed(4) + 'm'),
    numQ('q1-b-i2', tr('i2 = V2/R2', 'i2 = V2/R2'), 'A', near(V2b / 2200, 0.02), (V2b / 2.2).toFixed(4) + 'm'),
    numQ('q1-b-i3', tr('i3 = V2/R3', 'i3 = V2/R3'), 'A', near(V2b / 3300, 0.02), (V2b / 3.3).toFixed(4) + 'm'),
  ],
  steps: lv1Steps,
  expected: [
    tr(`а) V1 = ${V1a.toFixed(4)} V, V2 = ${V2a.toFixed(4)} V, i = 1,5625 mA.`, `a) V1 = ${V1a.toFixed(4)} V, V2 = ${V2a.toFixed(4)} V, i = 1.5625 mA.`),
    tr(`б) R2∥R3 = 1,32 kΩ; V1 = ${V1b.toFixed(3)} V, V2 = ${V2b.toFixed(3)} V; i = i2 + i3.`, `b) R2∥R3 = 1.32 kΩ; V1 = ${V1b.toFixed(3)} V, V2 = ${V2b.toFixed(3)} V; i = i2 + i3.`),
  ],
  notes: [
    tr('Листот остава вредностите на R1, R2, R3 да се изберат во лабораторија; лекцијата користи 1 kΩ, 2,2 kΩ и 3,3 kΩ за проверливи резултати.', 'The sheet lets the lab choose R1, R2, R3; the lesson uses 1 kΩ, 2.2 kΩ and 3.3 kΩ so the results can be checked.'),
    tr('Фиксниот излез од 5 V на вистинската маса не е моделиран; виртуелниот извор има двоен излез 0…±30 V.', 'The fixed 5 V output of the real bench is not modelled; the virtual supply has dual 0…±30 V outputs.'),
  ],
  minutes: 90,
});

// ═════════════ LV2 — op-amp applications ═════════════
const OA = (n: number) => pin('U1', String(n));

const lv2Steps: Step[] = [
  step({ id: 'lv2-intro', section: 'inv', kind: 'info', text: tr('Вежба 2: инвертирачки засилувач со Av ≈ −10 и инвертирачки суматор со операциски засилувач μA741 (±12 V).', 'Exercise 2: an inverting amplifier with Av ≈ −10 and an inverting summer with a μA741 op-amp (±12 V).'), explain: CLASSIC_NOTE, evidence: ['LV2'] }),
  step({
    id: 'lv2-opamp',
    section: 'inv',
    kind: 'place',
    text: tr('Постави го μA741 преку средниот канал. Пин 7 на +12 V, пин 4 на −12 V, неинвертирачкиот влез (пин 3) на маса. Изворот: +12 V / −12 V.', 'Place the μA741 across the centre channel. Pin 7 to +12 V, pin 4 to −12 V, the non-inverting input (pin 3) to ground. Supply: +12 V / −12 V.'),
    demo: [...RAIL, ...NEG_RAIL, { op: 'place', role: 'U1', type: 'opamp.741dip', dip: 'M:e20' }, w('M:a22', 'P1:0:22'), w('M:a23', 'P2:1:23'), w('M:j21', 'P1:1:21'), set('ps.vpos', 12), set('ps.vneg', -12)],
    check: all(conn(OA(7), PSP), conn(OA(4), PSN), conn(OA(3), GND), setting('ps.vpos', { min: 11.5, max: 12.5 }), setting('ps.vneg', { min: -12.5, max: -11.5 })),
    evidence: ['LV2', 'TI-UA741'],
  }),
  step({
    id: 'lv2-inv',
    section: 'inv',
    kind: 'connect',
    text: tr('Состави засилувач со Av ≈ −10: влезен отпорник R1 од генераторот до пин 2 и повратен отпорник RF од пин 2 до излезот (пин 6), со RF/R1 = 10. CH1 на влезот, CH2 на излезот.', 'Build an amplifier with Av ≈ −10: input resistor R1 from the generator to pin 2 and feedback resistor RF from pin 2 to the output (pin 6), with RF/R1 = 10. CH1 on the input, CH2 on the output.'),
    explain: tr('Инвертирачки засилувач: Av = −RF/R1 (виртуелна маса на пин 2).', 'Inverting amplifier: Av = −RF/R1 (virtual ground at pin 2).'),
    formula: 'opamp-inverting',
    demo: [w('T:FG+', 'M:a30'), w('T:CH1', 'M:b30'), put('R1', 'resistor', { '1': 'M:c30', '2': 'M:a21' }, { R: '1k' }), put('RF', 'resistor', { '1': 'M:b21', '2': 'M:j22' }, { R: '10k' }), w('T:CH2', 'M:i22')],
    check: all(between('R1', FG, OA(2)), between('RF', OA(2), OA(6)), conn(CH1, FG), conn(CH2, OA(6))),
  }),
  step({
    id: 'lv2-gain',
    section: 'inv',
    kind: 'observe',
    text: tr('Генератор: синус Vi = 100 mV (амплитуда, 200 mVpp), 1 kHz, DC offset исклучен. Вклучи го изворот. Измери Vo со осцилоскопот.', 'Generator: sine Vi = 100 mV (amplitude, 200 mVpp), 1 kHz, DC offset off. Switch the supply on. Measure Vo with the scope.'),
    demo: [...fgSet('sine', 0.2, 1000), set('ps.on', true), set('scope.v1', 0.05), set('scope.v2', 0.5), set('scope.tdiv', 0.2e-3)],
    questions: ['q2-vo', 'q2-av', 'q2-db'],
    check: all(fgIs('sine', [0.19, 0.21], [990, 1010]), setting('ps.on', { eq: true }), wave('gain', CH2, near(-10, 0.05), CH1), answer('q2-vo'), answer('q2-av'), answer('q2-db')),
  }),
  step({
    id: 'lv2-sum',
    section: 'sum',
    kind: 'connect',
    text: tr(
      'Инвертирачки суматор: повратниот отпорник замени го со R3 = 2,2 kΩ. Отпорникот од генераторот (R2 = 1 kΩ) останува. Потенциометарот R4 = 10 kΩ поврзи го меѓу +12 V и маса, а од лизгачот преку R1 = 1 kΩ до пин 2.',
      'Inverting summer: replace the feedback resistor with R3 = 2.2 kΩ. The generator resistor (R2 = 1 kΩ) stays. Connect the 10 kΩ potentiometer R4 between +12 V and ground, and from its wiper through R1 = 1 kΩ to pin 2.',
    ),
    explain: tr('Vo = −R3·(V1/R1 + V2/R2): еднонасочниот напон од лизгачот го поместува излезот, а синусот се засилува −2,2 пати.', 'Vo = −R3·(V1/R1 + V2/R2): the DC wiper voltage shifts the output and the sine is amplified −2.2 times.'),
    formula: 'opamp-summer',
    demo: [{ op: 'remove', role: 'RF' }, put('RS3', 'resistor', { '1': 'M:b21', '2': 'M:j22' }, { R: '2.2k' }), put('P', 'pot', { '1': 'M:a45', W: 'M:a46', '2': 'M:a47' }, { R: '10k' }), w('M:b45', 'P1:1:45'), w('M:b47', 'P1:0:47'), put('RS1', 'resistor', { '1': 'M:b46', '2': 'M:c21' }, { R: '1k' })],
    check: all(
      conn(OA(7), PSP),
      conn(OA(4), PSN),
      conn(OA(3), GND),
      between('RS2', FG, OA(2)),
      between('RS3', OA(2), OA(6)),
      between('RS1', pin('P', 'W'), OA(2)),
      any(all(conn(pin('P', '1'), PSP), conn(pin('P', '2'), GND)), all(conn(pin('P', '2'), PSP), conn(pin('P', '1'), GND))),
      conn(CH2, OA(6)),
    ),
    evidence: ['LV2'],
  }),
  step({
    id: 'lv2-wiper',
    section: 'sum',
    kind: 'measure',
    text: tr('Генератор: синус 100 mV (амплитуда), 10 kHz, без DC offset. Со DMM на лизгачот (COM на маса) подеси го потенциометарот на 1,0 V.', 'Generator: sine 100 mV (amplitude), 10 kHz, no DC offset. With the DMM on the wiper (COM to ground) set the potentiometer to 1.0 V.'),
    hints: [tr('Лизгачот е оптоварен со R1 = 1 kΩ кон виртуелната маса, па напонот не е само VCC·положба.', 'The wiper is loaded by R1 = 1 kΩ to the virtual ground, so its voltage is not just VCC × position.')],
    demo: [...fgSet('sine', 0.2, 10000), { op: 'param', role: 'P', key: 'pos', value: '76.83' }, set('dmm.mode', 'DCV'), w('T:DMM_V', 'M:c46'), w('T:DMM_COM', 'P1:0:50')],
    check: all(fgIs('sine', [0.19, 0.21], [9900, 10100]), conn(DV, pin('P', 'W')), conn(DCOM, GND), dcv, meter({ value: 1, tolAbs: 0.06 })),
  }),
  step({
    id: 'lv2-sum-out',
    section: 'sum',
    kind: 'observe',
    text: tr('Набљудувај го излезот на CH2 (DC спрега) и нацртај го во растерот.', 'Watch the output on CH2 (DC coupling) and sketch it on the grid.'),
    demo: [set('scope.v2', 1), set('scope.tdiv', 20e-6)],
    questions: ['q2-sdc', 'q2-spp', 'q2-sat'],
    check: all(wave('Vavg', CH2, { value: -2.2, tolAbs: 0.2 }), wave('Vpp', CH2, range(0.36, 0.46)), answer('q2-sdc'), answer('q2-spp'), answer('q2-sat')),
  }),
];

export const e1lv2 = exercise({
  id: 'e1-lv2',
  subject: 'E1',
  number: 'ЛВ 2',
  title: tr('Примена на операциски засилувач', 'Op-amp applications'),
  summary: tr('Инвертирачки засилувач со Av ≈ −10 и инвертирачки суматор (синус + еднонасочен напон од потенциометар) со μA741 на ±12 V.', 'An inverting amplifier with Av ≈ −10 and an inverting summer (sine + DC from a potentiometer) with a μA741 at ±12 V.'),
  objectives: [tr('Дизајн на засилување со два отпорника', 'Setting the gain with two resistors'), tr('Засилување во dB', 'Gain in dB'), tr('Сумирање на AC и DC сигнали', 'Summing AC and DC signals')],
  topics: ['e1.opamp', 'e1.opamp.inverting', 'e1.opamp.summer', 'e2.opamp'],
  prerequisites: ['e1-lv1'],
  sources: [LV2, { id: 'TI-UA741', kind: 'datasheet', doc: 'TI μA741 general-purpose op-amp (SLOS094)' }],
  sourceBacked: true,
  workspace: 'bench',
  board: E1_BOARD,
  instruments: ['ps', 'fgen', 'scope', 'dmm'],
  inventory: [
    { type: 'opamp.741dip', qty: 1 },
    { type: 'resistor', params: { R: '1k' }, qty: 2 },
    { type: 'resistor', params: { R: '10k' }, qty: 1 },
    { type: 'resistor', params: { R: '2.2k' }, qty: 1 },
    { type: 'pot', params: { R: '10k' }, qty: 1 },
  ],
  roles: [
    { role: 'U1', type: 'opamp.741dip', label: tr('μA741', 'μA741') },
    { role: 'R1', type: 'resistor', label: tr('R1 (влезен)', 'R1 (input)') },
    { role: 'RF', type: 'resistor', label: tr('RF (повратен)', 'RF (feedback)') },
    { role: 'RS1', type: 'resistor', params: kohm(1000), label: tr('R1 = 1 kΩ (од лизгачот)', 'R1 = 1 kΩ (from the wiper)') },
    { role: 'RS2', type: 'resistor', params: kohm(1000), label: tr('R2 = 1 kΩ (од генераторот)', 'R2 = 1 kΩ (from the generator)') },
    { role: 'RS3', type: 'resistor', params: kohm(2200), label: tr('R3 = 2,2 kΩ (повратен)', 'R3 = 2.2 kΩ (feedback)') },
    { role: 'P', type: 'pot', params: kohm(10000), label: tr('R4 = 10 kΩ потенциометар', 'R4 = 10 kΩ potentiometer') },
  ],
  questions: [
    numQ('q2-vo', tr('Vo (амплитуда)', 'Vo (amplitude)'), 'V', near(0.97, 0.06), '0.95', tr('CH1 покажува ≈ 95 mV наместо 100 mV: излезната отпорност од 50 Ω на генераторот и влезната отпорност R1 = 1 kΩ прават делител. Засилувањето Vo/Vi = −10 не зависи од тоа.', 'CH1 shows ≈ 95 mV instead of 100 mV: the generator’s 50 Ω output resistance and the input resistance R1 = 1 kΩ form a divider. The gain Vo/Vi = −10 does not depend on it.')),
    numQ('q2-av', tr('Av = −Vo/Vi', 'Av = −Vo/Vi'), '', near(-10, 0.06), '-10'),
    numQ('q2-db', tr('Av(dB) = 20·log10(Vo/Vi)', 'Av(dB) = 20·log10(Vo/Vi)'), 'dB', { value: 20, tolAbs: 0.6 }, '20'),
    numQ('q2-sdc', tr('Средна (DC) вредност на излезот', 'Mean (DC) value of the output'), 'V', { value: -2.2, tolAbs: 0.2 }, '-2.2', tr('−R3/R1 · 1 V = −2,2 V.', '−R3/R1 · 1 V = −2.2 V.')),
    numQ('q2-spp', tr('Vpp на излезот', 'Output Vpp'), 'V', range(0.36, 0.46), '0.42', tr('Идеално 2,2 · 0,2 V = 0,44 V. Генераторот има излезна отпорност 50 Ω, а R2 = 1 kΩ кон виртуелната маса го оптоварува, па на влезот има ≈ 0,19 Vpp и на излезот ≈ 0,42 Vpp.', 'Ideally 2.2 · 0.2 V = 0.44 V. The generator has a 50 Ω output resistance and R2 = 1 kΩ to the virtual ground loads it, so the input is ≈ 0.19 Vpp and the output ≈ 0.42 Vpp.')),
    choiceQ('q2-sat', tr('Што се случува ако лизгачот се помести кон +12 V?', 'What happens if the wiper moves towards +12 V?'), [
      ['sat', tr('Излезот оди понегативно и се ограничува (заситување) околу −10 V', 'The output goes more negative and clips (saturates) near −10 V')],
      ['pos', tr('Излезот оди позитивно', 'The output goes positive')],
      ['none', tr('Ништо не се менува', 'Nothing changes')],
    ], ['sat']),
  ],
  steps: lv2Steps,
  expected: [tr('Инвертирачки: Av ≈ −10 (20 dB), Vo ≈ 1 V амплитуда.', 'Inverting: Av ≈ −10 (20 dB), Vo ≈ 1 V amplitude.'), tr('Суматор: излезот е синус со Vpp ≈ 0,43 V околу −2,2 V (лизгач на 1 V).', 'Summer: the output is a sine of ≈ 0.43 Vpp around −2.2 V (wiper at 1 V).')],
  notes: [
    tr('„Vi = 100 mV“ се чита како амплитуда (врвна вредност), како во полето Amplitude на генераторот во Multisim.', '“Vi = 100 mV” is read as the amplitude (peak), as in the Multisim generator’s Amplitude field.'),
    tr('Дополнителните кола од прилогот (неинвертирачки засилувач, суматор со два AC сигнали) не се дел од лекцијата.', 'The extra circuits in the appendix (non-inverting amplifier, summer with two AC inputs) are not part of the lesson.'),
  ],
  minutes: 90,
});

// ═════════════ LV3 — diode I-V characteristics in X-Y mode ═════════════
function lv3Task(sec: string, role: string, mk: string, en: string, demo: Action[]): Step {
  return step({
    id: `lv3-${sec}`,
    section: sec,
    kind: 'connect',
    text: tr(mk, en),
    demo,
    check: all(between('R1', FG, pin(role, 'A')), between('R2', pin(role, 'K'), GND), conn(CH1, pin(role, 'A')), conn(CH2, pin(role, 'K'))),
    evidence: ['LV3'],
  });
}
const xy = setting('scope.mode', { eq: 'xy' });

const lv3Steps: Step[] = [
  step({ id: 'lv3-intro', section: 'd1', kind: 'info', text: tr('Вежба 3: струјно-напонски карактеристики на насочувачка диода, зенерова диода и LED, снимени со осцилоскоп во X-Y режим.', 'Exercise 3: current–voltage characteristics of a rectifier diode, a Zener diode and an LED, captured with a scope in X-Y mode.'), explain: tr('CH1 (X) го покажува напонот на диодата (плус малиот пад на R2), а CH2 (Y) падот на R2, пропорционален на струјата: i = VCH2 / R2.', 'CH1 (X) shows the diode voltage (plus the small drop on R2) and CH2 (Y) the drop on R2, proportional to the current: i = VCH2 / R2.'), evidence: ['LV3'] }),
  lv3Task('d1', 'D1', 'Состави го колото од сл. 1а: генератор → R1 = 1 kΩ → анода; катода → R2 (1–3,3 Ω) → маса. CH1 на анодата, CH2 на катодата.', 'Build the circuit of Fig. 1a: generator → R1 = 1 kΩ → anode; cathode → R2 (1–3.3 Ω) → ground. CH1 on the anode, CH2 on the cathode.', [
    ...GND_RAIL,
    w('T:FG+', 'M:a50'),
    put('R1', 'resistor', { '1': 'M:b50', '2': 'M:a52' }, { R: '1k' }),
    put('D1', 'diode', { A: 'M:b52', K: 'M:a54' }, { model: '1N4001' }),
    put('R2', 'resistor', { '1': 'M:b54', '2': 'M:a56' }, { R: '3.3' }),
    w('M:b56', 'P1:0:56'),
    w('T:CH1', 'M:c52'),
    w('T:CH2', 'M:c54'),
  ]),
  step({
    id: 'lv3-d1-xy',
    section: 'd1',
    kind: 'observe',
    text: tr('Генератор: триаголен напон со максимална амплитуда (20 Vpp), на пример 100 Hz. Осцилоскопот во X-Y режим. На екранот треба да се гледаат двете подрачја (on, off).', 'Generator: triangle wave at maximum amplitude (20 Vpp), e.g. 100 Hz. Scope in X-Y mode. Both regions (on, off) should be visible.'),
    demo: [...fgSet('triangle', 20, 100), set('scope.mode', 'xy'), set('scope.v1', 2), set('scope.v2', 0.01)],
    questions: ['q3-vf', 'q3-imax'],
    check: all(fgIs('triangle', [15, 20.5], [20, 2000], [-0.5, 0.5]), xy, wave('Vmax', CH1, range(0.6, 1.0)), wave('Vmin', CH1, { max: -9 }), wave('Vmax', CH2, range(0.008, 0.036)), answer('q3-vf'), answer('q3-imax')),
  }),
  lv3Task('dz', 'DZ', 'Насочувачката диода замени ја со зенерова диода (3,3 V), анодата кон R1.', 'Replace the rectifier diode with a Zener diode (3.3 V), anode towards R1.', [{ op: 'remove', role: 'D1' }, put('DZ', 'zener', { A: 'M:b52', K: 'M:a54' }, { model: 'ZENER_3V3' })]),
  step({
    id: 'lv3-dz-xy',
    section: 'dz',
    kind: 'observe',
    text: tr('Подеси така што се гледаат сите три подрачја: директно (on), запирно (off) и пробој (break).', 'Adjust so all three regions are visible: forward (on), reverse (off) and breakdown (break).'),
    questions: ['q3-vbr'],
    check: all(fgIs('triangle', [10, 20.5], [20, 2000], [-0.5, 0.5]), xy, wave('Vmax', CH1, range(0.6, 1.0)), wave('Vmin', CH1, range(-3.9, -3.0)), answer('q3-vbr')),
  }),
  lv3Task('led', 'DL', 'Зенеровата диода замени ја со LED (анодата кон R1).', 'Replace the Zener diode with an LED (anode towards R1).', [{ op: 'remove', role: 'DZ' }, put('DL', 'led', { A: 'M:b52', K: 'M:a54' }, { model: 'LED_RED' })]),
  step({
    id: 'lv3-led-xy',
    section: 'led',
    kind: 'observe',
    text: tr('LED поднесува само околу 5 V инверзно: намали ја амплитудата на генераторот (на пример 8 Vpp) за да се гледаат подрачјата on и off без пробој.', 'An LED tolerates only about 5 V reverse: reduce the generator amplitude (e.g. 8 Vpp) so the on and off regions show without breakdown.'),
    demo: [set('fgen.vpp', 8)],
    questions: ['q3-ledvf', 'q3-ledvr'],
    check: all(fgIs('triangle', [4, 9.5], [20, 2000], [-0.5, 0.5]), xy, wave('Vmax', CH1, range(1.5, 2.4)), wave('Vmin', CH1, range(-4.9, -1.5)), answer('q3-ledvf'), answer('q3-ledvr')),
    evidence: ['LV3'],
  }),
];

export const e1lv3 = exercise({
  id: 'e1-lv3',
  subject: 'E1',
  number: 'ЛВ 3',
  title: tr('Статички карактеристики на полупроводнички диоди', 'Static characteristics of semiconductor diodes'),
  summary: tr('Струјно-напонски карактеристики на насочувачка, зенерова и светлечка диода со осцилоскоп во X-Y режим.', 'Current–voltage characteristics of rectifier, Zener and light-emitting diodes with a scope in X-Y mode.'),
  objectives: [tr('X-Y приказ: напон и струја', 'X-Y display: voltage and current'), tr('Подрачја on, off, пробој', 'Regions on, off, breakdown'), tr('Граници на LED во инверзна поларизација', 'LED reverse-voltage limit')],
  topics: ['e1.diode', 'e1.zener', 'e1.led', 'mep.scope.xy'],
  prerequisites: ['e1-lv1'],
  sources: [LV3],
  sourceBacked: true,
  workspace: 'bench',
  board: E1_BOARD,
  instruments: ['fgen', 'scope'],
  inventory: [
    { type: 'resistor', params: { R: '1k' }, qty: 1 },
    { type: 'resistor', params: { R: '3.3' }, qty: 1 },
    { type: 'diode', params: { model: '1N4001' }, qty: 1 },
    { type: 'zener', params: { model: 'ZENER_3V3' }, qty: 1 },
    { type: 'led', params: { model: 'LED_RED' }, qty: 1 },
  ],
  roles: [
    { role: 'R1', type: 'resistor', params: kohm(1000), label: tr('R1 = 1 kΩ', 'R1 = 1 kΩ') },
    { role: 'R2', type: 'resistor', params: R(0.9, 3.6), label: tr('R2 = 1–3,3 Ω', 'R2 = 1–3.3 Ω') },
    { role: 'D1', type: 'diode', label: tr('насочувачка диода', 'rectifier diode') },
    { role: 'DZ', type: 'zener', params: { model: { eq: 'ZENER_3V3' } }, label: tr('зенерова диода 3,3 V', '3.3 V Zener diode') },
    { role: 'DL', type: 'led', label: tr('LED', 'LED') },
  ],
  questions: [
    numQ('q3-vf', tr('Напон на диодата при максимална директна струја (Vmax на CH1)', 'Diode voltage at the maximum forward current (Vmax on CH1)'), 'V', range(0.6, 1.0), '0.8'),
    numQ('q3-imax', tr('Максимална директна струја i = VCH2/R2', 'Maximum forward current i = VCH2/R2'), 'A', range(8.5e-3, 9.8e-3), '9.2m', tr('≈ (10 V − 0,8 V) / 1 kΩ.', '≈ (10 V − 0.8 V) / 1 kΩ.')),
    numQ('q3-vbr', tr('Пробивен напон на зенеровата диода VBR', 'Zener breakdown voltage VBR'), 'V', range(3.0, 3.9), '3.4'),
    numQ('q3-ledvf', tr('Директен напон на LED при максимална струја', 'LED forward voltage at the maximum current'), 'V', range(1.5, 2.4), '1.9'),
    choiceQ('q3-ledvr', tr('Зошто ја намаливме амплитудата за LED?', 'Why did we reduce the amplitude for the LED?'), [
      ['vr', tr('LED има мал дозволен инверзен напон (типично 5 V)', 'An LED has a low reverse-voltage rating (typically 5 V)')],
      ['bright', tr('За да не свети пресилно', 'So it does not shine too brightly')],
      ['scope', tr('Осцилоскопот не може да прикаже повеќе', 'The scope cannot show more')],
    ], ['vr']),
  ],
  steps: lv3Steps,
  expected: [tr('Насочувачка: колено ≈ 0,7–0,8 V, инверзно ≈ 0 A до −10 V. Зенер 3,3 V: пробој ≈ −3,3…−3,6 V. LED (црвена): ≈ 1,8–2 V.', 'Rectifier: knee ≈ 0.7–0.8 V, ≈ 0 A in reverse down to −10 V. 3.3 V Zener: breakdown ≈ −3.3…−3.6 V. Red LED: ≈ 1.8–2 V.')],
  notes: [tr('Листот не ја наведува зенеровата диода; лекцијата користи 3,3 V, како во вежба 4.', 'The sheet does not name the Zener diode; the lesson uses 3.3 V, as in exercise 4.')],
  minutes: 90,
});

// ═════════════ LV4 — limiters ═════════════
const drivenBy = (roles: string[], pins: string[][]): Check => any(...roles.flatMap((r, k) => pins[k].map((p) => conn(pin(r, p), FG))));
const scopeOk = all(conn(CH1, FG), notConn(CH2, FG), notConn(CH2, GND));

const lv4Steps: Step[] = [
  step({ id: 'lv4-intro', section: 'top', kind: 'info', text: tr('Вежба 4: кола за нелинеарно обликување — ограничувачи од горе, од доле и од двете страни; временски форми и преносна карактеристика (X-Y).', 'Exercise 4: non-linear wave-shaping — limiters from above, from below and on both sides; waveforms and the transfer characteristic (X-Y).'), evidence: ['LV4'] }),
  step({
    id: 'lv4-top',
    section: 'top',
    kind: 'connect',
    text: tr('Нацртај и состави коло за ограничување од горе со диода 1N4001 и отпорник 10 kΩ. CH1 на влезот (генераторот), CH2 на излезот.', 'Design and build a limiter from above with a 1N4001 diode and a 10 kΩ resistor. CH1 on the input (generator), CH2 on the output.'),
    hints: [tr('Отпорникот во серија, а диодата од излезот кон маса: кога излезот ќе надмине ≈ 0,6 V, диодата спроведува.', 'Resistor in series, diode from the output to ground: once the output exceeds ≈ 0.6 V the diode conducts.')],
    demo: [...GND_RAIL, w('T:FG+', 'M:a50'), w('T:CH1', 'M:b50'), put('R1', 'resistor', { '1': 'M:c50', '2': 'M:a52' }, { R: '10k' }), w('T:CH2', 'M:b52'), put('D1', 'diode', { A: 'M:c52', K: 'M:a54' }, { model: '1N4001' }), w('M:b54', 'P1:0:54')],
    check: all(part('R1'), part('D1'), drivenBy(['R1', 'D1'], [['1', '2'], ['A', 'K']]), scopeOk),
    evidence: ['LV4'],
  }),
  step({
    id: 'lv4-top-run',
    section: 'top',
    kind: 'observe',
    text: tr('Генератор: триаголен, максимална амплитуда. Нацртај ги влезот и излезот, потоа преносната карактеристика во X-Y режим.', 'Generator: triangle, maximum amplitude. Sketch the input and output, then the transfer characteristic in X-Y mode.'),
    demo: [...fgSet('triangle', 20, 100), set('scope.v1', 5), set('scope.v2', 5)],
    questions: ['q4-top'],
    check: all(fgIs('triangle', [15, 20.5], [20, 2000], [-0.5, 0.5]), wave('Vmax', CH2, { max: 1.0 }), wave('Vmin', CH2, { max: -8 }), answer('q4-top')),
  }),
  step({
    id: 'lv4-bottom',
    section: 'bottom',
    kind: 'connect',
    text: tr('Коло за ограничување од доле: истите елементи, диодата свртена обратно.', 'Limiter from below: the same parts, the diode reversed.'),
    demo: [{ op: 'remove', role: 'D1' }, put('D1', 'diode', { K: 'M:c52', A: 'M:a54' }, { model: '1N4001' })],
    check: all(part('R1'), part('D1'), drivenBy(['R1', 'D1'], [['1', '2'], ['A', 'K']]), scopeOk),
  }),
  step({
    id: 'lv4-bottom-run',
    section: 'bottom',
    kind: 'observe',
    text: tr('Нацртај ги временските форми и преносната карактеристика.', 'Sketch the waveforms and the transfer characteristic.'),
    questions: ['q4-bottom'],
    check: all(fgIs('triangle', [15, 20.5], [20, 2000], [-0.5, 0.5]), wave('Vmin', CH2, { min: -1.0 }), wave('Vmax', CH2, { min: 8 }), answer('q4-bottom')),
  }),
  step({
    id: 'lv4-both',
    section: 'both',
    kind: 'connect',
    text: tr('Ограничување од двете страни: две зенерови диоди од 3,3 V во спротивна серија (анода на анода или катода на катода) од излезот кон маса, и отпорник 10 kΩ.', 'Limiting on both sides: two 3.3 V Zener diodes in anti-series (anode to anode or cathode to cathode) from the output to ground, and a 10 kΩ resistor.'),
    explain: tr('Во секоја полупериода едната зенерова диода е во пробој (≈ 3,3 V), а другата директно поларизирана (≈ 0,7 V): излезот се ограничува на ≈ ±(VZ + VF).', 'In each half-cycle one Zener is in breakdown (≈ 3.3 V) and the other forward-biased (≈ 0.7 V): the output is limited to ≈ ±(VZ + VF).'),
    demo: [{ op: 'remove', role: 'D1' }, { op: 'unwire', a: 'M:b54' }, put('DZ1', 'zener', { K: 'M:c52', A: 'M:a54' }, { model: 'ZENER_3V3' }), put('DZ2', 'zener', { A: 'M:b54', K: 'M:a56' }, { model: 'ZENER_3V3' }), w('M:b56', 'P1:0:56')],
    check: all(part('R1'), part('DZ1'), part('DZ2'), any(conn(pin('DZ1', 'A'), pin('DZ2', 'A')), conn(pin('DZ1', 'K'), pin('DZ2', 'K'))), scopeOk),
    evidence: ['LV4'],
  }),
  step({
    id: 'lv4-both-run',
    section: 'both',
    kind: 'observe',
    text: tr('Нацртај ги временските форми и преносната карактеристика (X-Y).', 'Sketch the waveforms and the transfer characteristic (X-Y).'),
    demo: [set('scope.mode', 'xy')],
    questions: ['q4-both', 'q4-slope'],
    check: all(fgIs('triangle', [15, 20.5], [20, 2000], [-0.5, 0.5]), xy, wave('Vmax', CH2, range(3.4, 4.6)), wave('Vmin', CH2, range(-4.6, -3.4)), answer('q4-both'), answer('q4-slope')),
  }),
];

export const e1lv4 = exercise({
  id: 'e1-lv4',
  subject: 'E1',
  number: 'ЛВ 4',
  title: tr('Кола за нелинеарно обликување на сигнали', 'Non-linear wave-shaping circuits'),
  summary: tr('Ограничувачи од горе и од доле со диода и отпорник и ограничувач од двете страни со две зенерови диоди; временски форми и преносна карактеристика.', 'Limiters from above and below with a diode and a resistor, and a two-sided limiter with two Zener diodes; waveforms and transfer characteristics.'),
  objectives: [tr('Дизајн на ограничувач', 'Designing a limiter'), tr('Праг на ограничување', 'Limiting threshold'), tr('Преносна карактеристика во X-Y', 'Transfer characteristic in X-Y')],
  topics: ['e1.limiter', 'e1.diode', 'e1.zener', 'mep.scope.xy'],
  prerequisites: ['e1-lv3'],
  sources: [LV4],
  sourceBacked: true,
  workspace: 'bench',
  board: E1_BOARD,
  instruments: ['fgen', 'scope'],
  inventory: [
    { type: 'resistor', params: { R: '10k' }, qty: 1 },
    { type: 'diode', params: { model: '1N4001' }, qty: 1 },
    { type: 'zener', params: { model: 'ZENER_3V3' }, qty: 2 },
  ],
  roles: [
    { role: 'R1', type: 'resistor', params: kohm(10000), label: tr('R = 10 kΩ', 'R = 10 kΩ') },
    { role: 'D1', type: 'diode', params: { model: { eq: '1N4001' } }, label: tr('1N4001', '1N4001') },
    { role: 'DZ1', type: 'zener', params: { model: { eq: 'ZENER_3V3' } }, label: tr('зенер 3,3 V', 'Zener 3.3 V') },
    { role: 'DZ2', type: 'zener', params: { model: { eq: 'ZENER_3V3' } }, label: tr('зенер 3,3 V', 'Zener 3.3 V') },
  ],
  questions: [
    numQ('q4-top', tr('На кој напон излезот се ограничува од горе?', 'At what voltage is the output limited from above?'), 'V', range(-0.1, 1.0), '0.6', tr('Со диода кон маса: на директниот напон ≈ 0,6 V при 1 mA. Со диода во серија: на 0 V.', 'With a diode to ground: at its forward voltage ≈ 0.6 V at 1 mA. With a series diode: at 0 V.')),
    numQ('q4-bottom', tr('На кој напон излезот се ограничува од доле?', 'At what voltage is the output limited from below?'), 'V', range(-1.0, 0.1), '-0.6'),
    numQ('q4-both', tr('Позитивен праг на ограничување', 'Positive limiting threshold'), 'V', range(3.4, 4.6), '4'),
    numQ('q4-slope', tr('Наклон на преносната карактеристика меѓу праговите', 'Slope of the transfer characteristic between the thresholds'), '', near(1, 0.05), '1', tr('Пред праговите диодите не водат, па vo ≈ vi (нема товар).', 'Below the thresholds the diodes are off, so vo ≈ vi (no load).')),
  ],
  steps: lv4Steps,
  expected: [tr('Од горе: ≈ +0,6 V; од доле: ≈ −0,6 V; од двете страни: ≈ ±(3,3 + 0,7) V.', 'From above: ≈ +0.6 V; from below: ≈ −0.6 V; both sides: ≈ ±(3.3 + 0.7) V.')],
  notes: [tr('Листот бара самостојно да се нацрта шемата; проверката ја прифаќа и паралелната (диода кон маса) и сериската (диода во серија) варијанта според измерениот излез.', 'The sheet asks the student to draw the circuit; the check accepts both the shunt (diode to ground) and the series (series diode) variants from the measured output.')],
  minutes: 90,
});
