// Electronics 1 laboratory exercises LV5–LV7 on the classic E1 bench (see e1.ts).
import type { Action, Check, InventoryItem, RoleSpec, Step } from '../schema';
import { all, answer, choiceQ, conn, exercise, GND, near, notConn, numQ, pin, setting, step, tr } from './kit';
import { between, CH1, CH2, dcv, DCOM, DV, E1_BOARD, E1SRC, FG, fgIs, fgSet, GND_RAIL, meter, PSP, psIs, put, RAIL, range, set, supplyOn, w, wave } from './e1';

const LV5 = { id: 'LV5', kind: 'lab-sheet' as const, doc: `${E1SRC}/LV5-E1-Nasocuvaci.pdf`, loc: 'p. 1–2' };
const LV6 = { id: 'LV6', kind: 'lab-sheet' as const, doc: `${E1SRC}/LV6-E1-Staticki k-ki na tranzistor.pdf`, loc: 'p. 1–2' };
const LV7 = { id: 'LV7', kind: 'lab-sheet' as const, doc: `${E1SRC}/LV7-E1-Zasiluvac so tranzistor.pdf`, loc: 'p. 1–2' };
const R = (lo: number, hi: number) => ({ R: { min: lo, max: hi, unit: 'Ω' } });
const nom = (v: number, tol = 0.05) => R(v * (1 - tol), v * (1 + tol));

// ═════════════ LV5 — rectifiers ═════════════
const D = (r: string, p: 'A' | 'K') => pin(r, p);
/** generator 20 Vpp sine, 50 Hz, no offset */
const fg50 = fgIs('sine', [15, 20.5], [49, 51], [-0.2, 0.2]);

const lv5Steps: Step[] = [
  step({ id: 'lv5-intro', section: 'half', kind: 'info', text: tr('Вежба 5: полубранов и целобранов (мостен) насочувач, без и со капацитивен филтер.', 'Exercise 5: half-wave and full-wave (bridge) rectifiers, without and with a capacitive filter.'), evidence: ['LV5'] }),
  step({
    id: 'lv5-half',
    section: 'half',
    kind: 'connect',
    text: tr('Полубранов насочувач: генератор → диода 1N4001 (анода) → излез (катода) → товар 10 kΩ → маса. CH1 на излезот.', 'Half-wave rectifier: generator → 1N4001 diode (anode) → output (cathode) → 10 kΩ load → ground. CH1 on the output.'),
    demo: [...GND_RAIL, w('T:FG+', 'M:a50'), put('D1', 'diode', { A: 'M:b50', K: 'M:a52' }, { model: '1N4001' }), put('RL', 'resistor', { '1': 'M:b52', '2': 'M:a56' }, { R: '10k' }), w('M:b56', 'P1:0:56'), w('T:CH1', 'M:c52')],
    check: all(conn(D('D1', 'A'), FG), between('RL', D('D1', 'K'), GND), conn(CH1, D('D1', 'K'))),
    evidence: ['LV5'],
  }),
  step({
    id: 'lv5-half-run',
    section: 'half',
    kind: 'observe',
    text: tr('Генератор: синус со максимална амплитуда (20 Vpp), без DC offset, f = 50 Hz. Нацртај го излезот без филтер.', 'Generator: sine at maximum amplitude (20 Vpp), no DC offset, f = 50 Hz. Sketch the output without the filter.'),
    demo: [...fgSet('sine', 20, 50), set('scope.v1', 2), set('scope.tdiv', 5e-3)],
    questions: ['q5-hmax', 'q5-havg'],
    check: all(fg50, wave('Vmax', CH1, range(8.8, 9.8)), wave('Vmin', CH1, range(-0.1, 0.1)), wave('Vavg', CH1, range(2.6, 3.2)), answer('q5-hmax'), answer('q5-havg')),
  }),
  step({
    id: 'lv5-half-c',
    section: 'half',
    kind: 'connect',
    text: tr('Додај го капацитивниот филтер: електролитски кондензатор 100 µF паралелно на товарот, „+“ кон катодата на диодата.', 'Add the capacitive filter: a 100 µF electrolytic capacitor across the load, “+” towards the diode cathode.'),
    hints: [tr('Електролитскиот кондензатор е поларизиран: „−“ оди на маса.', 'The electrolytic capacitor is polarised: “−” goes to ground.')],
    demo: [put('C1', 'capacitor.elec', { '+': 'M:d52', '-': 'M:c56' }, { C: '100u' })],
    check: all(conn(pin('C1', '+'), D('D1', 'K')), conn(pin('C1', '-'), GND)),
  }),
  step({
    id: 'lv5-half-c-run',
    section: 'half',
    kind: 'observe',
    text: tr('Нацртај го излезот со филтер. Измери ја брановитоста (Vpp на излезот, AC спрега на CH1).', 'Sketch the output with the filter. Measure the ripple (output Vpp, CH1 on AC coupling).'),
    demo: [set('scope.cpl1', 'AC'), set('scope.v1', 0.1)],
    questions: ['q5-hripple'],
    check: all(fg50, wave('Vavg', CH1, range(8.4, 9.6), undefined, 0.1, 0.6), wave('Vpp', CH1, range(0.1, 0.3), undefined, 0.1, 0.6), answer('q5-hripple')),
    formula: 'ripple',
  }),
  step({
    id: 'lv5-full',
    section: 'full',
    kind: 'connect',
    text: tr(
      'Целобранов насочувач со мост од четири диоди 1N4001. Генераторот на едниот AC приклучок, неговата маса на другиот. Товар 10 kΩ меѓу „+“ и „−“ на мостот. CH1 на „+“, CH2 на „−“; приказ CH1 − CH2.',
      'Full-wave rectifier with a bridge of four 1N4001 diodes. The generator on one AC terminal, its ground on the other. A 10 kΩ load between the bridge “+” and “−”. CH1 on “+”, CH2 on “−”; display CH1 − CH2.',
    ),
    explain: tr(
      'Масата на генераторот и масите на осцилоскопот се споени преку шасијата. Ако масата на сондата се стави на „−“ од мостот, таа се спојува со масата на генераторот и една диода се краткоспојува — колото станува полубраново. Затоа се мери диференцијално.',
      'The generator ground and the scope grounds are joined through the chassis. Clipping a probe ground to the bridge “−” ties it to the generator ground and shorts one diode — the circuit becomes half-wave. That is why the load is measured differentially.',
    ),
    hints: [tr('„−“ од мостот не смее да е на маса.', 'The bridge “−” must not be grounded.')],
    demo: [
      { op: 'clear', keep: ['T:PSCOM', 'P1'] },
      w('T:FG+', 'M:a40'),
      w('T:FGG', 'M:a46'),
      put('B1', 'diode', { A: 'M:b40', K: 'M:a42' }, { model: '1N4001' }),
      put('B2', 'diode', { A: 'M:a44', K: 'M:c40' }, { model: '1N4001' }),
      put('B3', 'diode', { A: 'M:b46', K: 'M:b42' }, { model: '1N4001' }),
      put('B4', 'diode', { A: 'M:b44', K: 'M:c46' }, { model: '1N4001' }),
      put('RL', 'resistor', { '1': 'M:c42', '2': 'M:c44' }, { R: '10k' }),
      w('T:CH1', 'M:d42'),
      w('T:CH2', 'M:d44'),
    ],
    check: all(
      conn(D('B1', 'A'), FG),
      conn(D('B2', 'K'), FG),
      conn(D('B3', 'A'), GND),
      conn(D('B4', 'K'), GND),
      conn(D('B1', 'K'), D('B3', 'K')),
      conn(D('B2', 'A'), D('B4', 'A')),
      between('RL', D('B1', 'K'), D('B2', 'A')),
      conn(CH1, D('B1', 'K')),
      conn(CH2, D('B2', 'A')),
      notConn(D('B2', 'A'), GND),
    ),
    evidence: ['LV5', 'LV1'],
  }),
  step({
    id: 'lv5-full-run',
    section: 'full',
    kind: 'observe',
    text: tr('Нацртај го напонот на товарот (CH1 − CH2) без филтер.', 'Sketch the load voltage (CH1 − CH2) without the filter.'),
    demo: [set('scope.cpl1', 'DC'), set('scope.v1', 2)],
    questions: ['q5-fmax', 'q5-favg', 'q5-gnd'],
    check: all(fg50, wave('Vmax', CH1, range(7.8, 9.2), CH2), wave('Vmin', CH1, range(-0.15, 0.15), CH2), wave('Vavg', CH1, range(5.0, 5.9), CH2), answer('q5-fmax'), answer('q5-favg'), answer('q5-gnd')),
  }),
  step({
    id: 'lv5-full-c',
    section: 'full',
    kind: 'connect',
    text: tr('Додај 100 µF паралелно на товарот („+“ кон „+“ на мостот).', 'Add 100 µF across the load (“+” to the bridge “+”).'),
    demo: [put('C2', 'capacitor.elec', { '+': 'M:e42', '-': 'M:e44' }, { C: '100u' })],
    check: all(conn(pin('C2', '+'), D('B1', 'K')), conn(pin('C2', '-'), D('B2', 'A'))),
  }),
  step({
    id: 'lv5-full-c-run',
    section: 'full',
    kind: 'observe',
    text: tr('Нацртај го напонот на товарот со филтер и спореди ја брановитоста со полубрановиот насочувач.', 'Sketch the load voltage with the filter and compare the ripple with the half-wave rectifier.'),
    questions: ['q5-fripple'],
    check: all(fg50, wave('Vavg', CH1, range(7.6, 9.0), CH2, 0.1, 0.6), wave('Vpp', CH1, range(0.03, 0.15), CH2, 0.1, 0.6), answer('q5-fripple')),
    formula: 'ripple',
  }),
];

export const e1lv5 = exercise({
  id: 'e1-lv5',
  subject: 'E1',
  number: 'ЛВ 5',
  title: tr('Насочувачи', 'Rectifiers'),
  summary: tr('Полубранов и мостен целобранов насочувач со товар 10 kΩ, без и со филтер 100 µF; брановитост и проблемот со заедничката маса на инструментите.', 'Half-wave and full-wave bridge rectifiers with a 10 kΩ load, without and with a 100 µF filter; ripple and the common instrument ground.'),
  objectives: [tr('Полубраново и целобраново насочување', 'Half- and full-wave rectification'), tr('Капацитивен филтер и брановитост', 'Capacitive filter and ripple'), tr('Диференцијално мерење при заземјени инструменти', 'Differential measurement with grounded instruments')],
  topics: ['e1.rectifier', 'e1.rectifier.half', 'e1.rectifier.bridge', 'e1.filter', 'mep.scope.ground'],
  prerequisites: ['e1-lv3'],
  sources: [LV5, { id: 'LV1', kind: 'lab-sheet', doc: `${E1SRC}/LV1-E1(+LKDA)-Lab instrumentacija.pdf`, loc: 'p. 2 (notes on instrument grounds)' }],
  sourceBacked: true,
  workspace: 'bench',
  board: E1_BOARD,
  instruments: ['fgen', 'scope'],
  inventory: [
    { type: 'diode', params: { model: '1N4001' }, qty: 4 },
    { type: 'resistor', params: { R: '10k' }, qty: 1 },
    { type: 'capacitor.elec', params: { C: '100u' }, qty: 1 },
  ],
  roles: [
    { role: 'D1', type: 'diode', label: tr('D1 (1N4001)', 'D1 (1N4001)') },
    { role: 'RL', type: 'resistor', params: nom(10000), label: tr('товар 10 kΩ', '10 kΩ load') },
    { role: 'C1', type: 'capacitor.elec', params: { C: { min: 90e-6, max: 110e-6, unit: 'F' } }, label: tr('C = 100 µF', 'C = 100 µF') },
    { role: 'C2', type: 'capacitor.elec', params: { C: { min: 90e-6, max: 110e-6, unit: 'F' } }, label: tr('C = 100 µF', 'C = 100 µF') },
    { role: 'B1', type: 'diode', label: tr('мост D1', 'bridge D1') },
    { role: 'B2', type: 'diode', label: tr('мост D2', 'bridge D2') },
    { role: 'B3', type: 'diode', label: tr('мост D3', 'bridge D3') },
    { role: 'B4', type: 'diode', label: tr('мост D4', 'bridge D4') },
  ],
  questions: [
    numQ('q5-hmax', tr('Врвен излезен напон (полубранов)', 'Peak output voltage (half-wave)'), 'V', range(8.8, 9.8), '9.3', tr('Vm = 10 V минус падот на диодата (≈ 0,6 V при ≈ 1 mA) и на 50 Ω од генераторот.', 'Vm = 10 V minus the diode drop (≈ 0.6 V at ≈ 1 mA) and the generator’s 50 Ω.')),
    numQ('q5-havg', tr('Средна вредност на излезот без филтер', 'Mean output without the filter'), 'V', range(2.6, 3.2), '2.95', tr('≈ Vm/π.', '≈ Vm/π.')),
    numQ('q5-hripple', tr('Брановитост (Vpp) со филтер', 'Ripple (Vpp) with the filter'), 'V', range(0.1, 0.4), '0.18', tr('ΔV ≈ Vm/(f·R·C) = 9,3 V / (50 Hz · 10 kΩ · 100 µF) ≈ 0,19 V.', 'ΔV ≈ Vm/(f·R·C) = 9.3 V / (50 Hz · 10 kΩ · 100 µF) ≈ 0.19 V.')),
    numQ('q5-fmax', tr('Врвен напон на товарот (мост)', 'Peak load voltage (bridge)'), 'V', range(7.8, 9.2), '8.7', tr('Во мостот спроведуваат по две диоди: Vm − 2·VF.', 'Two diodes conduct in a bridge: Vm − 2·VF.')),
    numQ('q5-favg', tr('Средна вредност без филтер (мост)', 'Mean value without the filter (bridge)'), 'V', range(5.0, 5.9), '5.5', tr('≈ 2·Vm/π.', '≈ 2·Vm/π.')),
    choiceQ('q5-gnd', tr('Што ќе се случи ако масата на CH2 се стави на „−“ од мостот?', 'What happens if the CH2 ground is clipped to the bridge “−”?'), [
      ['short', tr('Една диода се краткоспојува преку масата на шасијата; колото станува полубраново, а генераторот се оптоварува преку друга диода', 'One diode is shorted through the chassis ground; the circuit becomes half-wave and the generator is loaded through another diode')],
      ['same', tr('Ништо, масите се исти', 'Nothing, the grounds are the same')],
      ['double', tr('Излезот се удвојува', 'The output doubles')],
    ], ['short']),
    numQ('q5-fripple', tr('Брановитост со филтер (мост)', 'Ripple with the filter (bridge)'), 'V', range(0.03, 0.2), '0.09', tr('Полнењето е двапати почесто: ΔV ≈ Vm/(2·f·R·C) ≈ 0,09 V.', 'Charging happens twice as often: ΔV ≈ Vm/(2·f·R·C) ≈ 0.09 V.')),
  ],
  steps: lv5Steps,
  expected: [
    tr('Полубранов: Vm ≈ 9,3 V, средна ≈ 3 V; со 100 µF средна ≈ 9 V, брановитост ≈ 0,2 V.', 'Half-wave: Vm ≈ 9.3 V, mean ≈ 3 V; with 100 µF mean ≈ 9 V, ripple ≈ 0.2 V.'),
    tr('Мост: Vm ≈ 8,7 V, средна ≈ 5,5 V; со 100 µF брановитост ≈ 0,09 V.', 'Bridge: Vm ≈ 8.7 V, mean ≈ 5.5 V; with 100 µF ripple ≈ 0.09 V.'),
  ],
  notes: [
    tr('Листот бара насочувачки мост (компонента); лекцијата го составува од четири диоди 1N4001 — истата шема.', 'The sheet asks for a bridge rectifier package; the lesson builds it from four 1N4001 diodes — the same circuit.'),
    tr('Конфликт C-08: при заземјен генератор и заземјен осцилоскоп товарот се мери диференцијално (CH1 − CH2).', 'Conflict C-08: with a grounded generator and a grounded scope the load is measured differentially (CH1 − CH2).'),
  ],
  minutes: 90,
});

// ═════════════ LV6 / LV7 — BJT bias and common-emitter amplifier ═════════════
// operating point of the circuit with the BC109C model (β ≈ 500), from the simulator; the sheet's Multisim
// reference (VC 8.435 V, VB 1.029 V, VE 0.358 V) used a lower-β model — see question q6-ref
export const BJT = { VCC: 12, VB: 1.0688, VE: 0.3951, VC: 8.0561, IC: 3.944e-3 };
const biasChecks = (): Check =>
  all(between('R1', PSP, pin('Q1', 'B')), between('R2', pin('Q1', 'B'), GND), between('RC', PSP, pin('Q1', 'C')), between('RE', pin('Q1', 'E'), GND));
const BIAS_DEMO: Action[] = [
  ...RAIL,
  put('Q1', 'npn', { C: 'M:e30', B: 'M:e31', E: 'M:e32' }, { model: 'BC109C' }),
  put('R1', 'resistor', { '1': 'M:a25', '2': 'M:a31' }, { R: '33k' }),
  w('M:b25', 'P1:1:25'),
  put('R2', 'resistor', { '1': 'M:b31', '2': 'M:a35' }, { R: '3.3k' }),
  w('M:b35', 'P1:0:35'),
  put('RC', 'resistor', { '1': 'M:a27', '2': 'M:a30' }, { R: '1k' }),
  w('M:b27', 'P1:1:27'),
  put('RE', 'resistor', { '1': 'M:a32', '2': 'M:a37' }, { R: '100' }),
  w('M:b37', 'P1:0:37'),
];
const bjtRoles: RoleSpec[] = [
  { role: 'Q1', type: 'npn', params: { model: { eq: 'BC109C' } }, label: tr('T = BC109C', 'T = BC109C') },
  { role: 'R1', type: 'resistor', params: nom(33000), label: tr('R1 = 33 kΩ', 'R1 = 33 kΩ') },
  { role: 'R2', type: 'resistor', params: nom(3300), label: tr('R2 = 3,3 kΩ', 'R2 = 3.3 kΩ') },
  { role: 'RC', type: 'resistor', params: nom(1000), label: tr('RC = 1 kΩ', 'RC = 1 kΩ') },
  { role: 'RE', type: 'resistor', params: nom(100), label: tr('RE = 100 Ω', 'RE = 100 Ω') },
];
const bjtInventory: InventoryItem[] = [
  { type: 'npn', params: { model: 'BC109C' }, qty: 1 },
  { type: 'resistor', params: { R: '33k' }, qty: 1 },
  { type: 'resistor', params: { R: '3.3k' }, qty: 1 },
  { type: 'resistor', params: { R: '1k' }, qty: 1 },
  { type: 'resistor', params: { R: '100' }, qty: 1 },
];
const dmmNode = (id: string, sec: string, mk: string, en: string, hole: string, at: Parameters<typeof conn>[0], v: number, first = false): Step =>
  step({
    id,
    section: sec,
    kind: 'measure',
    text: tr(mk, en),
    demo: first ? [set('dmm.mode', 'DCV'), w('T:DMM_COM', 'P1:0:50'), w('T:DMM_V', hole)] : [{ op: 'unwire', a: 'T:DMM_V' }, w('T:DMM_V', hole)],
    check: all(conn(DV, at), conn(DCOM, GND), dcv, meter(near(v, 0.01, 0.002))),
  });
const IR1 = (BJT.VCC - BJT.VB) / 33000;
const IR2 = BJT.VB / 3300;
const IB = IR1 - IR2;
const IC = (BJT.VCC - BJT.VC) / 1000;

const lv6Steps: Step[] = [
  step({ id: 'lv6-intro', section: 'dc', kind: 'info', text: tr('Вежба 6: еднонасочна работна точка (ICQ, VCEQ) на npn транзистор BC109C со делител во базата и емитерски отпорник.', 'Exercise 6: the DC operating point (ICQ, VCEQ) of a BC109C npn transistor with a base divider and an emitter resistor.'), evidence: ['LV6'] }),
  step({
    id: 'lv6-build',
    section: 'dc',
    kind: 'connect',
    text: tr('Состави го колото од сл. 1: R1 = 33 kΩ од VCC до базата, R2 = 3,3 kΩ од базата до маса, RC = 1 kΩ од VCC до колекторот, RE = 100 Ω од емитерот до маса.', 'Build the circuit of Fig. 1: R1 = 33 kΩ from VCC to the base, R2 = 3.3 kΩ from the base to ground, RC = 1 kΩ from VCC to the collector, RE = 100 Ω from the emitter to ground.'),
    demo: BIAS_DEMO,
    check: biasChecks(),
    evidence: ['LV6'],
  }),
  step({ id: 'lv6-power', section: 'dc', kind: 'power', text: tr('VCC = 12 V: вклучи го изворот.', 'VCC = 12 V: switch the supply on.'), demo: supplyOn(12), check: psIs(12) }),
  dmmNode('lv6-vcc', 'dc', 'Со DMM (COM на маса) измери го VCC.', 'With the DMM (COM to ground) measure VCC.', 'P1:1:50', PSP, BJT.VCC, true),
  dmmNode('lv6-vc', 'dc', 'Измери го потенцијалот на колекторот VC.', 'Measure the collector potential VC.', 'M:b30', pin('Q1', 'C'), BJT.VC),
  dmmNode('lv6-ve', 'dc', 'Измери го потенцијалот на емитерот VE.', 'Measure the emitter potential VE.', 'M:b32', pin('Q1', 'E'), BJT.VE),
  dmmNode('lv6-vb', 'dc', 'Измери го потенцијалот на базата VB.', 'Measure the base potential VB.', 'M:c31', pin('Q1', 'B'), BJT.VB),
  step({
    id: 'lv6-calc',
    section: 'dc',
    kind: 'answer',
    text: tr('Пресметај ги напоните и струите, работната точка (ICQ, VCEQ) и β.', 'Compute the voltages and currents, the operating point (ICQ, VCEQ) and β.'),
    explain: tr('Внимание: во листот стои VBE = VC − VE; точно е VBE = VB − VE (конфликт C-04).', 'Note: the sheet prints VBE = VC − VE; the correct relation is VBE = VB − VE (conflict C-04).'),
    formula: 'bjt-bias',
    questions: ['q6-vce', 'q6-vbe', 'q6-ir1', 'q6-ir2', 'q6-ib', 'q6-ic', 'q6-beta', 'q6-ref'],
    check: all(answer('q6-vce'), answer('q6-vbe'), answer('q6-ir1'), answer('q6-ir2'), answer('q6-ib'), answer('q6-ic'), answer('q6-beta'), answer('q6-ref')),
  }),
];

const bjtQuestions = [
  numQ('q6-vce', tr('VCE = VC − VE', 'VCE = VC − VE'), 'V', near(BJT.VC - BJT.VE, 0.02), (BJT.VC - BJT.VE).toFixed(3)),
  numQ('q6-vbe', tr('VBE = VB − VE', 'VBE = VB − VE'), 'V', near(BJT.VB - BJT.VE, 0.03), (BJT.VB - BJT.VE).toFixed(3)),
  numQ('q6-ir1', tr('IR1 = (VCC − VB)/R1', 'IR1 = (VCC − VB)/R1'), 'A', near(IR1, 0.02), (IR1 * 1e3).toFixed(4) + 'm'),
  numQ('q6-ir2', tr('IR2 = VB/R2', 'IR2 = VB/R2'), 'A', near(IR2, 0.02), (IR2 * 1e3).toFixed(4) + 'm'),
  numQ('q6-ib', tr('IB = IR1 − IR2', 'IB = IR1 − IR2'), 'A', near(IB, 0.15), (IB * 1e6).toFixed(2) + 'u', tr('IB е мала разлика на две блиски струи, па е многу чувствителна на грешките во VB.', 'IB is a small difference of two close currents, so it is very sensitive to errors in VB.')),
  numQ('q6-ic', tr('IC = (VCC − VC)/RC', 'IC = (VCC − VC)/RC'), 'A', near(IC, 0.02), (IC * 1e3).toFixed(3) + 'm'),
  numQ('q6-beta', tr('β = IC/IB', 'β = IC/IB'), '', near(IC / IB, 0.2), (IC / IB).toFixed(0)),
  choiceQ('q6-ref', tr('Симулацијата во Multisim од листот дава VC = 8,435 V, VB = 1,029 V. Зошто овде VC е ≈ 8,0 V?', 'The Multisim run in the sheet gives VC = 8.435 V, VB = 1.029 V. Why is VC ≈ 8.0 V here?'), [
    ['beta', tr('Различен модел на транзисторот (β): со поголемо β базната струја е помала, VB е повисоко и IC е поголема', 'A different transistor model (β): with a larger β the base current is smaller, VB is higher and IC is larger')],
    ['meter', tr('DMM го оптоварува колото', 'The DMM loads the circuit')],
    ['supply', tr('Изворот не дава 12 V', 'The supply is not at 12 V')],
  ], ['beta'], tr('Делителот R1–R2 има Тевенинов отпор ≈ 3 kΩ, па падот IB·3 kΩ зависи од β. BC109C (група C) има hFE 420–800.', 'The R1–R2 divider has a Thévenin resistance of ≈ 3 kΩ, so the drop IB·3 kΩ depends on β. BC109C (group C) has hFE 420–800.')),
];

export const e1lv6 = exercise({
  id: 'e1-lv6',
  subject: 'E1',
  number: 'ЛВ 6',
  title: tr('Статички карактеристики на биполарен транзистор', 'Static characteristics of a bipolar transistor'),
  summary: tr('Мерење на потенцијалите VCC, VC, VE, VB со DMM и пресметка на работната точка, струите на делителот и β.', 'Measuring VCC, VC, VE, VB with the DMM and computing the operating point, the divider currents and β.'),
  objectives: [tr('Работна точка (ICQ, VCEQ)', 'Operating point (ICQ, VCEQ)'), tr('Делител во базата', 'Base divider bias'), tr('Модел и β', 'Model and β')],
  topics: ['e1.bjt', 'e1.bjt.bias', 'mep.dmm'],
  prerequisites: ['e1-lv1'],
  sources: [LV6],
  sourceBacked: true,
  workspace: 'bench',
  board: E1_BOARD,
  instruments: ['ps', 'dmm'],
  inventory: bjtInventory,
  roles: bjtRoles,
  questions: bjtQuestions,
  steps: lv6Steps,
  expected: [tr(`VC ≈ ${BJT.VC.toFixed(2)} V, VE ≈ ${BJT.VE.toFixed(3)} V, VB ≈ ${BJT.VB.toFixed(3)} V, ICQ ≈ ${(IC * 1e3).toFixed(2)} mA, VCEQ ≈ ${(BJT.VC - BJT.VE).toFixed(2)} V.`, `VC ≈ ${BJT.VC.toFixed(2)} V, VE ≈ ${BJT.VE.toFixed(3)} V, VB ≈ ${BJT.VB.toFixed(3)} V, ICQ ≈ ${(IC * 1e3).toFixed(2)} mA, VCEQ ≈ ${(BJT.VC - BJT.VE).toFixed(2)} V.`)],
  notes: [tr('Кондензаторите CS1 и CS2 од листата на елементи се користат во вежба 7.', 'The capacitors CS1 and CS2 in the parts list are used in exercise 7.')],
  minutes: 90,
});

const VT = 0.025852;
const HIE = VT / IB;

const lv7Steps: Step[] = [
  step({ id: 'lv7-intro', section: 'dc', kind: 'info', text: tr('Вежба 7: засилувач со заеднички емитер на средни фреквенции. Без кондензаторите колото е исто како во вежба 6.', 'Exercise 7: a common-emitter amplifier at mid frequencies. Without the capacitors the circuit is the same as in exercise 6.'), evidence: ['LV7'] }),
  step({
    id: 'lv7-build',
    section: 'dc',
    kind: 'connect',
    text: tr('Состави го засилувачот од сл. 1: колото од вежба 6, плус CS1 = 100 µF од влезот до базата и CS2 = 10 µF од колекторот до излезот („+“ кон транзисторот).', 'Build the amplifier of Fig. 1: the circuit of exercise 6 plus CS1 = 100 µF from the input to the base and CS2 = 10 µF from the collector to the output (“+” towards the transistor).'),
    explain: tr('RE не е премостен, па засилувањето е ≈ −RC/(re + RE) ≈ −9,3.', 'RE is not bypassed, so the gain is ≈ −RC/(re + RE) ≈ −9.3.'),
    demo: [...BIAS_DEMO, put('CS1', 'capacitor.elec', { '+': 'M:d31', '-': 'M:a40' }, { C: '100u' }), put('CS2', 'capacitor.elec', { '+': 'M:c30', '-': 'M:a42' }, { C: '10u' })],
    check: all(biasChecks(), conn(pin('CS1', '+'), pin('Q1', 'B')), conn(pin('CS2', '+'), pin('Q1', 'C')), notConn(pin('CS1', '-'), GND), notConn(pin('CS2', '-'), GND)),
    evidence: ['LV7'],
  }),
  step({
    id: 'lv7-dc',
    section: 'dc',
    kind: 'answer',
    text: tr('VCC = 12 V. Со DMM измери ги VC, VE и VB и пресметај IB, IC, hie = VT/IB и β.', 'VCC = 12 V. Measure VC, VE and VB with the DMM and compute IB, IC, hie = VT/IB and β.'),
    demo: supplyOn(12),
    formula: 'bjt-bias',
    questions: ['q7-vc', 'q7-ve', 'q7-vb', 'q7-ib', 'q7-ic', 'q7-hie', 'q7-beta'],
    check: all(psIs(12), answer('q7-vc'), answer('q7-ve'), answer('q7-vb'), answer('q7-ib'), answer('q7-ic'), answer('q7-hie'), answer('q7-beta')),
  }),
  step({
    id: 'lv7-ac',
    section: 'ac',
    kind: 'observe',
    text: tr('Генератор: синус Vi = 100 mV (амплитуда), 1 kHz, без DC offset, на влезот (CS1). CH1 на влезот, CH2 на излезот (по CS2). Измери Vo.', 'Generator: sine Vi = 100 mV (amplitude), 1 kHz, no DC offset, at the input (CS1). CH1 on the input, CH2 on the output (after CS2). Measure Vo.'),
    demo: [w('T:FG+', 'M:b40'), w('T:CH1', 'M:c40'), w('T:CH2', 'M:b42'), ...fgSet('sine', 0.2, 1000), set('scope.v1', 0.05), set('scope.v2', 0.5)],
    questions: ['q7-vo', 'q7-av', 'q7-db'],
    check: all(conn(pin('CS1', '-'), FG), conn(CH1, FG), conn(CH2, pin('CS2', '-')), fgIs('sine', [0.19, 0.21], [990, 1010]), setting('ps.on', { eq: true }), wave('gain', CH2, range(-10.2, -8.4), CH1), answer('q7-vo'), answer('q7-av'), answer('q7-db')),
    formula: 'ce-gain',
  }),
];

export const e1lv7 = exercise({
  id: 'e1-lv7',
  subject: 'E1',
  number: 'ЛВ 7',
  title: tr('Засилувач со биполарен транзистор (заеднички емитер)', 'Bipolar transistor amplifier (common emitter)'),
  summary: tr('Работна точка, hie и β на засилувач со заеднички емитер и мерење на засилувањето на 1 kHz со осцилоскоп.', 'Operating point, hie and β of a common-emitter amplifier and measuring its gain at 1 kHz with the scope.'),
  objectives: [tr('Работна точка и параметри за мал сигнал', 'Operating point and small-signal parameters'), tr('Засилување на средни фреквенции', 'Mid-band gain'), tr('Улога на спрежните кондензатори', 'Role of the coupling capacitors')],
  topics: ['e1.bjt', 'e1.bjt.ce', 'e2.amplifier'],
  prerequisites: ['e1-lv6'],
  sources: [LV7],
  sourceBacked: true,
  workspace: 'bench',
  board: E1_BOARD,
  instruments: ['ps', 'fgen', 'scope', 'dmm'],
  inventory: [...bjtInventory, { type: 'capacitor.elec', params: { C: '100u' }, qty: 1 }, { type: 'capacitor.elec', params: { C: '10u' }, qty: 1 }],
  roles: [
    ...bjtRoles,
    { role: 'CS1', type: 'capacitor.elec', params: { C: { min: 90e-6, max: 110e-6, unit: 'F' } }, label: tr('CS1 = 100 µF', 'CS1 = 100 µF') },
    { role: 'CS2', type: 'capacitor.elec', params: { C: { min: 9e-6, max: 11e-6, unit: 'F' } }, label: tr('CS2 = 10 µF', 'CS2 = 10 µF') },
  ],
  questions: [
    numQ('q7-vc', tr('VC', 'VC'), 'V', near(BJT.VC, 0.02), BJT.VC.toFixed(3)),
    numQ('q7-ve', tr('VE', 'VE'), 'V', near(BJT.VE, 0.03), BJT.VE.toFixed(3)),
    numQ('q7-vb', tr('VB', 'VB'), 'V', near(BJT.VB, 0.02), BJT.VB.toFixed(3)),
    numQ('q7-ib', tr('IB = IR1 − IR2', 'IB = IR1 − IR2'), 'A', near(IB, 0.15), (IB * 1e6).toFixed(2) + 'u'),
    numQ('q7-ic', tr('IC = (VCC − VC)/RC', 'IC = (VCC − VC)/RC'), 'A', near(IC, 0.02), (IC * 1e3).toFixed(3) + 'm'),
    numQ('q7-hie', tr('hie = VT/IB (VT ≈ 25,9 mV)', 'hie = VT/IB (VT ≈ 25.9 mV)'), 'Ω', near(HIE, 0.2), HIE.toFixed(0)),
    numQ('q7-beta', tr('β = IC/IB', 'β = IC/IB'), '', near(IC / IB, 0.2), (IC / IB).toFixed(0)),
    numQ('q7-vo', tr('Vo (амплитуда)', 'Vo (amplitude)'), 'V', range(0.8, 1.0), '0.92'),
    numQ('q7-av', tr('Av = −Vo/Vi', 'Av = −Vo/Vi'), '', range(-10.2, -8.4), '-9.3', tr('Av ≈ −RC/(re + RE), re = VT/IE ≈ 6,5 Ω.', 'Av ≈ −RC/(re + RE), re = VT/IE ≈ 6.5 Ω.')),
    numQ('q7-db', tr('Av(dB)', 'Av(dB)'), 'dB', range(18.5, 20.2), '19.4'),
  ],
  steps: lv7Steps,
  expected: [tr('Работна точка како во вежба 6; Av ≈ −9,3 (≈ 19,4 dB), излезот е во противфаза.', 'Operating point as in exercise 6; Av ≈ −9.3 (≈ 19.4 dB), the output is inverted.')],
  notes: [tr('„Vi = 100 mV“ се чита како амплитуда (врвна вредност).', '“Vi = 100 mV” is read as the amplitude (peak value).')],
  minutes: 90,
});
