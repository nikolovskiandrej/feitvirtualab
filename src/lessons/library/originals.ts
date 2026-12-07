// Original 2D lessons (not taken from the supplied lab sheets; labelled `sourceBacked: false`). Each one fills a
// curriculum item of §3.3 that no supplied sheet covers, and every expected value is derived from the circuit
// and the selected model and verified against the simulator by the lesson tests.
import type { Action, Check, Endpoint, Exercise, P2, Step } from '../schema';
import { all, answer, choiceQ, conn, exercise, GND, near, numQ, part, pin, setting, sig, step, tr } from './kit';

// ───────────── 2D helpers ─────────────
const P = (role: string, p: string): P2 => ({ role, pin: p });
const at = (x: number, y: number): P2 => ({ x, y });
const place = (role: string, type: string, x: number, y: number, params?: Record<string, string | boolean>, rot: 0 | 1 | 2 | 3 = 0): Action => ({ op: 'place2d', role, type, x, y, params, rot });
const wire = (a: P2, b: P2, route?: 'hv' | 'vh'): Action => ({ op: 'wire2d', a, b, route });
const label = (a: P2, name: string): Action => ({ op: 'label2d', at: a, name });
const tran = (tstop: number, tstep: number): Action => ({ op: 'analysis', kind: 'tran', settings: { 'tran.tstop': tstop, 'tran.tstep': tstep } });
const phasorAt = (f: number): Action => ({ op: 'analysis', kind: 'phasor', settings: { 'phasor.freq': f } });
const between = (role: string, a: Endpoint, b: Endpoint, p1 = '1', p2 = '2'): Check =>
  ({ kind: 'any', checks: [all(conn(pin(role, p1), a), conn(pin(role, p2), b)), all(conn(pin(role, p1), b), conn(pin(role, p2), a))] });
const meas = (q: 'V' | 'Vmax' | 'Vmin' | 'Vpp' | 'freq' | 'duty' | 'rise' | 'gain' | 'phase' | 'meter', a: Endpoint | undefined, expect: { value?: number; tolRel?: number; tolAbs?: number; min?: number; max?: number }, extra: { ref?: Endpoint; role?: string; analysis?: 'op' | 'tran' | 'phasor'; settle?: number } = {}): Check => ({
  kind: 'measure',
  q,
  at: a,
  expect,
  ...extra,
});
const range = (min: number, max: number) => ({ min, max });
const R = (v: number, tol = 0.05) => ({ R: { min: v * (1 - tol), max: v * (1 + tol), unit: 'Ω' } });
const ORIGINAL = { id: 'ORIG', kind: 'original' as const, doc: 'FEIT Virtual Lab — original lesson', note: tr('Оригинална лекција: не е од доставените лабораториски листови.', 'Original lesson: not from the supplied lab sheets.') };
const MASTER = { id: 'MP-3.3', kind: 'syllabus' as const, doc: 'FEIT_Virtual_Lab_Master_Prompt.md §3.3' };
const ORIG_NOTE = tr('Оригинална лекција — не е изведена од доставените материјали.', 'Original lesson — not derived from the supplied materials.');

// ═════════════ E1 — limiter with a generator, a Zener, an ordinary diode and three resistors ═════════════
// R1 = 1 kΩ series, D1 + DZ (3.3 V) from X to ground, R2 = R3 = 4.7 kΩ divider from X; OUT at R2–R3.
const KX = 9.4 / 10.4; // X/vin below the threshold
const limiterSteps: Step[] = [
  step({
    id: 'ez-intro',
    section: 'lim',
    kind: 'info',
    text: tr(
      'Ограничувач со генератор, зенерова диода, обична диода и три отпорници. Прагот се изведува за конкретната топологија и за избраниот модел на диодите.',
      'A limiter with a generator, a Zener diode, an ordinary diode and three resistors. The threshold is derived for the actual topology and the selected diode models.',
    ),
    explain: ORIG_NOTE,
    evidence: ['ORIG', 'MP-3.3'],
  }),
  step({
    id: 'ez-build',
    section: 'lim',
    kind: 'connect',
    text: tr(
      'Нацртај: генератор V1 (триаголен, ±10 V, 100 Hz) → R1 = 1 kΩ → јазол X. Од X: диода D1 (анода кон X), нејзината катода на катодата на зенеровата диода DZ (3,3 V), анодата на DZ на маса. Од X делител R2 = R3 = 4,7 kΩ кон маса; средината е OUT. Означи ги мрежите IN, X и OUT.',
      'Draw: generator V1 (triangle, ±10 V, 100 Hz) → R1 = 1 kΩ → node X. From X: diode D1 (anode at X), its cathode to the cathode of the Zener DZ (3.3 V), the DZ anode to ground. From X a divider R2 = R3 = 4.7 kΩ to ground; its middle is OUT. Label the nets IN, X and OUT.',
    ),
    demo: [
      place('V1', 'vsrc', 0, 10, { shape: 'triangle', amp: '10', freq: '100', offset: '0' }),
      place('G1', 'ground', 0, 16),
      wire(P('V1', '-'), at(0, 16)),
      place('R1', 'resistor', 5, 4, { R: '1k' }),
      wire(P('V1', '+'), P('R1', '1'), 'vh'),
      place('D1', 'diode', 14, 4, { model: '1N4001' }),
      wire(P('R1', '2'), P('D1', 'A')),
      place('DZ', 'zener', 17, 10, { model: 'ZENER_3V3' }, 3),
      wire(P('D1', 'K'), P('DZ', 'K')),
      place('G2', 'ground', 17, 16),
      wire(P('DZ', 'A'), at(17, 16)),
      place('R2', 'resistor', 8, 10, { R: '4.7k' }, 1),
      wire(P('R1', '2'), P('R2', '1')),
      place('R3', 'resistor', 8, 19, { R: '4.7k' }, 1),
      wire(P('R2', '2'), P('R3', '1')),
      place('G3', 'ground', 8, 25),
      wire(P('R3', '2'), at(8, 25)),
      label(P('V1', '+'), 'IN'),
      label(P('R1', '2'), 'X'),
      label(P('R2', '2'), 'OUT'),
    ],
    check: all(
      conn(pin('V1', '-'), GND),
      between('R1', sig('IN'), sig('X')),
      conn(pin('D1', 'A'), sig('X')),
      conn(pin('D1', 'K'), pin('DZ', 'K')),
      conn(pin('DZ', 'A'), GND),
      between('R2', sig('X'), sig('OUT')),
      between('R3', sig('OUT'), GND),
    ),
  }),
  step({
    id: 'ez-derive',
    section: 'lim',
    kind: 'answer',
    text: tr('Пред симулацијата изведи ги праговите. Под прагот D1 и DZ не водат: X е делител R1 – (R2 + R3).', 'Before simulating, derive the thresholds. Below the threshold D1 and DZ are off: X is the divider R1 – (R2 + R3).'),
    formula: 'limiter',
    questions: ['ez-k', 'ez-vth', 'ez-neg'],
    check: all(answer('ez-k'), answer('ez-vth'), answer('ez-neg')),
  }),
  step({
    id: 'ez-run',
    section: 'lim',
    kind: 'observe',
    text: tr('Изврши временска анализа (30 ms) и спореди ги IN, X и OUT. Преносната карактеристика е X-Y приказ: IN на X-оската, X или OUT на Y-оската.', 'Run a transient analysis (30 ms) and compare IN, X and OUT. The transfer characteristic is an X-Y plot: IN on the x axis, X or OUT on the y axis.'),
    demo: [tran(30e-3, 10e-6)],
    questions: ['ez-xmax', 'ez-outmin'],
    check: all(
      meas('Vmax', sig('X'), range(3.85, 4.3)),
      meas('Vmin', sig('X'), near(-10 * KX, 0.01)),
      meas('Vmax', sig('OUT'), range(1.9, 2.15)),
      meas('Vmin', sig('OUT'), near((-10 * KX) / 2, 0.015)),
      answer('ez-xmax'),
      answer('ez-outmin'),
    ),
  }),
  step({
    id: 'ez-model',
    section: 'lim',
    kind: 'observe',
    text: tr('Модел: на D1 избери „константен пад 0,7 V“, а на DZ „идеална 3,3 V“. Повтори ја анализата и спореди го прагот.', 'Model: choose “constant 0.7 V drop” for D1 and “ideal 3.3 V” for DZ. Run again and compare the threshold.'),
    explain: tr('Со идеализирани модели X се ограничува точно на 0,7 + 3,3 = 4,0 V; со реалните модели прагот зависи од струјата (≈ 4,1 V при ≈ 5,5 mA).', 'With idealised models X is limited at exactly 0.7 + 3.3 = 4.0 V; with the realistic models the threshold depends on the current (≈ 4.1 V at ≈ 5.5 mA).'),
    demo: [
      { op: 'param', role: 'D1', key: 'model', value: 'CONST_07' },
      { op: 'param', role: 'DZ', key: 'model', value: 'ZENER_IDEAL_3V3' },
    ],
    questions: ['ez-vin-ideal'],
    check: all({ kind: 'param', role: 'D1', key: 'model', cond: { eq: 'CONST_07' } }, { kind: 'param', role: 'DZ', key: 'model', cond: { eq: 'ZENER_IDEAL_3V3' } }, meas('Vmax', sig('X'), near(4.0, 0.012)), answer('ez-vin-ideal')),
  }),
];

export const e1Limiter = exercise({
  id: 'e1-limiter-zd3r',
  subject: 'E1',
  number: 'E1-O1',
  title: tr('Ограничувач: генератор, зенерова диода, обична диода, три отпорници', 'Limiter: generator, Zener diode, ordinary diode, three resistors'),
  summary: tr('Изведување и проверка на праг на ограничување за конкретна топологија и избран модел на диодите; преносна карактеристика.', 'Deriving and checking the limiting threshold for a specific topology and the selected diode models; transfer characteristic.'),
  objectives: [tr('Праг за вистинската топологија', 'Threshold for the actual topology'), tr('Влијание на моделот на диодата', 'Effect of the diode model'), tr('Преносна карактеристика', 'Transfer characteristic')],
  topics: ['e1.limiter', 'e1.zener', 'e1.diode.models'],
  prerequisites: ['e1-lv4'],
  sources: [ORIGINAL, MASTER],
  sourceBacked: false,
  workspace: '2d',
  instruments: ['scope'],
  inventory: [],
  roles: [
    { role: 'V1', type: 'vsrc', label: tr('генератор', 'generator') },
    { role: 'R1', type: 'resistor', params: R(1000), label: tr('R1 = 1 kΩ', 'R1 = 1 kΩ') },
    { role: 'R2', type: 'resistor', params: R(4700), label: tr('R2 = 4,7 kΩ', 'R2 = 4.7 kΩ') },
    { role: 'R3', type: 'resistor', params: R(4700), label: tr('R3 = 4,7 kΩ', 'R3 = 4.7 kΩ') },
    { role: 'D1', type: 'diode', label: tr('обична диода', 'ordinary diode') },
    { role: 'DZ', type: 'zener', label: tr('зенерова диода 3,3 V', '3.3 V Zener diode') },
  ],
  questions: [
    numQ('ez-k', tr('Наклон X/IN под прагот', 'Slope X/IN below the threshold'), '', near(KX, 0.02), KX.toFixed(4), tr('(R2 + R3)/(R1 + R2 + R3) = 9,4/10,4.', '(R2 + R3)/(R1 + R2 + R3) = 9.4/10.4.')),
    numQ('ez-vth', tr('Влезен напон при кој почнува ограничувањето (VF ≈ 0,7 V, VZ = 3,3 V)', 'Input voltage at which limiting starts (VF ≈ 0.7 V, VZ = 3.3 V)'), 'V', range(4.2, 4.75), '4.43', tr('X = VF + VZ ≈ 4,0 V ⇒ IN = 4,0 · 10,4/9,4 ≈ 4,43 V.', 'X = VF + VZ ≈ 4.0 V ⇒ IN = 4.0 · 10.4/9.4 ≈ 4.43 V.')),
    choiceQ('ez-neg', tr('Зошто нема ограничување во негативната полупериода?', 'Why is there no limiting in the negative half-cycle?'), [
      ['block', tr('D1 е инверзно поларизирана и ја блокира гранката; DZ би водела директно, но D1 не дозволува', 'D1 is reverse-biased and blocks the branch; DZ would conduct forward, but D1 prevents it')],
      ['zener', tr('Зенеровата диода е во пробој', 'The Zener is in breakdown')],
      ['divider', tr('Делителот R2–R3 го ограничува', 'The R2–R3 divider limits it')],
    ], ['block']),
    numQ('ez-xmax', tr('Измерен максимум на X', 'Measured maximum of X'), 'V', range(3.85, 4.3), '4.08'),
    numQ('ez-outmin', tr('Минимум на OUT', 'Minimum of OUT'), 'V', near((-10 * KX) / 2, 0.02), ((-10 * KX) / 2).toFixed(2)),
    numQ('ez-vin-ideal', tr('Праг на влезот со идеализираните модели', 'Input threshold with the idealised models'), 'V', near((4.0 * 10.4) / 9.4, 0.015), ((4.0 * 10.4) / 9.4).toFixed(3)),
  ],
  steps: limiterSteps,
  expected: [tr(`X: од ${(-10 * KX).toFixed(2)} V до ≈ 4,1 V (идеално 4,0 V); OUT = X/2. Праг на влезот ≈ 4,43 V.`, `X: from ${(-10 * KX).toFixed(2)} V to ≈ 4.1 V (ideal 4.0 V); OUT = X/2. Input threshold ≈ 4.43 V.`)],
  notes: [tr('Конфликт C-09: колото е спомнато во белешките на основачот, но не е во доставените материјали.', 'Conflict C-09: the circuit is mentioned in the founder’s notes but not in the supplied materials.')],
  minutes: 45,
});

// ═════════════ OET — divider without and with a load; reference node, KCL/KVL, Thévenin ═════════════
const oetSteps: Step[] = [
  step({ id: 'oet-intro', section: 'div', kind: 'info', text: tr('Напонот секогаш е разлика на потенцијали меѓу две точки; масата (GND) е избраната референтна точка со потенцијал 0 V.', 'A voltage is always a potential difference between two points; ground (GND) is the chosen reference point at 0 V.'), explain: ORIG_NOTE, evidence: ['ORIG'] }),
  step({
    id: 'oet-build',
    section: 'div',
    kind: 'connect',
    text: tr('Нацртај извор 12 V и делител R1 = R2 = 10 kΩ. Средината означи ја со A. Додај волтметар меѓу A (+) и маса (−).', 'Draw a 12 V source and a divider R1 = R2 = 10 kΩ. Label the middle node A. Add a voltmeter between A (+) and ground (−).'),
    demo: [
      place('V1', 'vdc', 0, 10, { V: '12' }),
      place('G1', 'ground', 0, 16),
      wire(P('V1', '-'), at(0, 16)),
      place('R1', 'resistor', 5, 4, { R: '10k' }),
      wire(P('V1', '+'), P('R1', '1'), 'vh'),
      place('R2', 'resistor', 8, 10, { R: '10k' }, 1),
      wire(P('R1', '2'), P('R2', '1')),
      place('G2', 'ground', 8, 16),
      wire(P('R2', '2'), at(8, 16)),
      place('VM', 'meter.v', 13, 10, {}, 1),
      wire(P('R1', '2'), P('VM', '+'), 'hv'),
      wire(P('R2', '2'), P('VM', '-')),
      label(P('R1', '2'), 'A'),
      { op: 'analysis', kind: 'op' },
    ],
    check: all({ kind: 'series', a: pin('V1', '+'), b: GND, chain: [{ type: 'resistor', params: R(10000) }, { type: 'resistor', params: R(10000) }] }, conn(pin('V1', '-'), GND), conn(pin('VM', '+'), sig('A')), conn(pin('VM', '-'), GND)),
  }),
  step({
    id: 'oet-unloaded',
    section: 'div',
    kind: 'measure',
    text: tr('Изврши работна точка (DC). Отчитај го волтметарот и пресметај ја струјата и моќноста на R2.', 'Run the operating point (DC). Read the voltmeter and compute the current and the power in R2.'),
    formula: 'divider',
    questions: ['oet-i', 'oet-p2'],
    check: all(meas('meter', undefined, near(6, 0.002), { role: 'VM', analysis: 'op' }), answer('oet-i'), answer('oet-p2')),
  }),
  step({
    id: 'oet-load',
    section: 'load',
    kind: 'connect',
    text: tr('Оптовари го делителот: од A кон маса амперметар во серија со RL = 10 kΩ.', 'Load the divider: from A to ground an ammeter in series with RL = 10 kΩ.'),
    explain: tr('Амперметарот се врзува во серија (во гранката), волтметарот паралелно (меѓу две точки).', 'An ammeter goes in series (in the branch), a voltmeter in parallel (between two points).'),
    demo: [place('AM', 'meter.a', 16, 7), place('RL', 'resistor', 19, 10, { R: '10k' }, 1), wire(P('RL', '2'), P('VM', '-'))],
    check: all({ kind: 'series', a: sig('A'), b: GND, chain: [{ type: 'meter.a' }, { type: 'resistor', params: R(10000) }] }, conn(pin('VM', '+'), sig('A'))),
  }),
  step({
    id: 'oet-loaded',
    section: 'load',
    kind: 'measure',
    text: tr('Повтори ја работната точка. Колку се VA и струјата низ товарот?', 'Run the operating point again. What are VA and the load current?'),
    questions: ['oet-i1', 'oet-kcl', 'oet-vth', 'oet-rth', 'oet-pmax'],
    check: all(meas('meter', undefined, near(4, 0.002), { role: 'VM', analysis: 'op' }), meas('meter', undefined, near(0.4e-3, 0.002), { role: 'AM', analysis: 'op' }), answer('oet-i1'), answer('oet-kcl'), answer('oet-vth'), answer('oet-rth'), answer('oet-pmax')),
    formula: 'thevenin',
  }),
];

export const oetDivider = exercise({
  id: 'oet-divider',
  subject: 'OET',
  number: 'OET-O1',
  title: tr('Делител на напон без и со товар', 'Voltage divider without and with a load'),
  summary: tr('Референтен јазол, волтметар и амперметар, Омов закон, KCL/KVL, Тевенинов еквивалент и максимална моќност.', 'Reference node, voltmeter and ammeter, Ohm’s law, KCL/KVL, Thévenin equivalent and maximum power.'),
  objectives: [tr('Напон во однос на референтна точка', 'Voltage with respect to a reference'), tr('Неоптоварен и оптоварен делител', 'Unloaded and loaded divider'), tr('Тевенин и пренос на моќност', 'Thévenin and power transfer')],
  topics: ['oet.reference', 'oet.ohm', 'oet.kcl', 'oet.kvl', 'oet.divider', 'oet.divider.loaded', 'oet.thevenin', 'oet.power', 'mep.voltmeter', 'mep.ammeter'],
  sources: [ORIGINAL, MASTER],
  sourceBacked: false,
  workspace: '2d',
  roles: [
    { role: 'V1', type: 'vdc', label: tr('извор 12 V', '12 V source') },
    { role: 'R1', type: 'resistor', params: R(10000), label: tr('R1 = 10 kΩ', 'R1 = 10 kΩ') },
    { role: 'R2', type: 'resistor', params: R(10000), label: tr('R2 = 10 kΩ', 'R2 = 10 kΩ') },
    { role: 'RL', type: 'resistor', params: R(10000), label: tr('RL = 10 kΩ', 'RL = 10 kΩ') },
    { role: 'VM', type: 'meter.v', label: tr('волтметар', 'voltmeter') },
    { role: 'AM', type: 'meter.a', label: tr('амперметар', 'ammeter') },
  ],
  questions: [
    numQ('oet-i', tr('Струја низ делителот I = V/(R1 + R2)', 'Divider current I = V/(R1 + R2)'), 'A', near(0.6e-3, 0.01), '0.6m'),
    numQ('oet-p2', tr('Моќност на R2', 'Power in R2'), 'W', near(3.6e-3, 0.01), '3.6m'),
    numQ('oet-i1', tr('Струја низ R1 со товар', 'Current in R1 with the load'), 'A', near(0.8e-3, 0.01), '0.8m', tr('(12 V − 4 V)/10 kΩ.', '(12 V − 4 V)/10 kΩ.')),
    numQ('oet-kcl', tr('Струја низ R2 (KCL: I1 = I2 + IL)', 'Current in R2 (KCL: I1 = I2 + IL)'), 'A', near(0.4e-3, 0.01), '0.4m'),
    numQ('oet-vth', tr('Тевенинов напон гледано од A', 'Thévenin voltage seen from A'), 'V', near(6, 0.01), '6'),
    numQ('oet-rth', tr('Тевенинова отпорност гледано од A', 'Thévenin resistance seen from A'), 'Ω', near(5000, 0.01), '5k', tr('R1 ∥ R2 = 5 kΩ; VA = 6 V · 10k/(5k + 10k) = 4 V.', 'R1 ∥ R2 = 5 kΩ; VA = 6 V · 10k/(5k + 10k) = 4 V.')),
    numQ('oet-pmax', tr('Максимална моќност на товарот (RL = Rth)', 'Maximum load power (RL = Rth)'), 'W', near(1.8e-3, 0.01), '1.8m', tr('Vth²/(4·Rth) = 36/20000 W.', 'Vth²/(4·Rth) = 36/20000 W.')),
  ],
  steps: oetSteps,
  expected: [tr('Без товар VA = 6 V; со 10 kΩ товар VA = 4 V, IL = 0,4 mA; Vth = 6 V, Rth = 5 kΩ, Pmax = 1,8 mW.', 'Unloaded VA = 6 V; with a 10 kΩ load VA = 4 V, IL = 0.4 mA; Vth = 6 V, Rth = 5 kΩ, Pmax = 1.8 mW.')],
  minutes: 45,
});

// ═════════════ OEK — RC transient and phasor ═════════════
const TAU = 10e3 * 100e-9;
const FC = 1 / (2 * Math.PI * TAU);
const oekSteps: Step[] = [
  step({ id: 'oek-intro', section: 'rc', kind: 'info', text: tr('RC коло од прв ред: временска константа τ = RC, полнење и празнење, синусен режим и гранична фреквенција.', 'A first-order RC circuit: time constant τ = RC, charging and discharging, sinusoidal steady state and the corner frequency.'), explain: ORIG_NOTE, evidence: ['ORIG'] }),
  step({
    id: 'oek-build',
    section: 'rc',
    kind: 'connect',
    text: tr('Нацртај: импулсен извор 0 → 5 V (периода 10 ms, ширина 5 ms) → R = 10 kΩ → јазол VC → C = 100 nF → маса. Означи го влезот со IN.', 'Draw: a pulse source 0 → 5 V (period 10 ms, width 5 ms) → R = 10 kΩ → node VC → C = 100 nF → ground. Label the input IN.'),
    demo: [
      place('V1', 'vsrc', 0, 10, { shape: 'pulse', v1: '0', v2: '5', delay: '0', rise: '1u', fall: '1u', width: '5m', period: '10m' }),
      place('G1', 'ground', 0, 16),
      wire(P('V1', '-'), at(0, 16)),
      place('R1', 'resistor', 5, 4, { R: '10k' }),
      wire(P('V1', '+'), P('R1', '1'), 'vh'),
      place('C1', 'capacitor', 8, 10, { C: '100n' }, 1),
      wire(P('R1', '2'), P('C1', '1')),
      place('G2', 'ground', 8, 16),
      wire(P('C1', '2'), at(8, 16)),
      label(P('V1', '+'), 'IN'),
      label(P('R1', '2'), 'VC'),
    ],
    check: all(conn(pin('V1', '-'), GND), between('R1', sig('IN'), sig('VC')), between('C1', sig('VC'), GND)),
  }),
  step({
    id: 'oek-tran',
    section: 'rc',
    kind: 'observe',
    text: tr('Временска анализа 20 ms. Измери го времето на пораст 10–90 % на VC.', 'Transient analysis 20 ms. Measure the 10–90 % rise time of VC.'),
    demo: [tran(20e-3, 5e-6)],
    questions: ['oek-tau', 'oek-v63', 'oek-rise'],
    check: all(meas('rise', sig('VC'), near(Math.log(9) * TAU, 0.04)), meas('Vmax', sig('VC'), range(4.95, 5.01)), answer('oek-tau'), answer('oek-v63'), answer('oek-rise')),
    formula: 'rc-step',
  }),
  step({
    id: 'oek-phasor',
    section: 'rc',
    kind: 'observe',
    text: tr('Синусен режим: извор синус 1 V на фреквенцијата fc = 1/(2πRC). Изврши фазорска анализа на fc и измери ги односот и фазата VC/IN.', 'Sinusoidal steady state: a 1 V sine source at fc = 1/(2πRC). Run a phasor analysis at fc and measure the ratio and phase VC/IN.'),
    demo: [
      { op: 'param', role: 'V1', key: 'shape', value: 'sine' },
      { op: 'param', role: 'V1', key: 'amp', value: '1' },
      { op: 'param', role: 'V1', key: 'offset', value: '0' },
      { op: 'param', role: 'V1', key: 'freq', value: FC.toFixed(2) },
      phasorAt(Number(FC.toFixed(2))),
    ],
    questions: ['oek-fc', 'oek-zc', 'oek-lag'],
    check: all(meas('gain', sig('VC'), near(Math.SQRT1_2, 0.01), { ref: sig('IN'), analysis: 'phasor' }), meas('phase', sig('VC'), { value: -45, tolAbs: 1 }, { ref: sig('IN'), analysis: 'phasor' }), answer('oek-fc'), answer('oek-zc'), answer('oek-lag')),
    formula: 'rc-phasor',
  }),
];

export const oekRc = exercise({
  id: 'oek-rc',
  subject: 'OEK',
  number: 'OEK-O1',
  title: tr('RC коло: преоден процес и фазори', 'RC circuit: transient and phasors'),
  summary: tr('Полнење на кондензатор (τ, време на пораст), синусен режим, импеданса на кондензатор и гранична фреквенција.', 'Capacitor charging (τ, rise time), sinusoidal steady state, capacitor impedance and the corner frequency.'),
  objectives: [tr('Временска константа', 'Time constant'), tr('Фазор и задоцнување', 'Phasor and lag'), tr('Гранична фреквенција', 'Corner frequency')],
  topics: ['oek.rc', 'oek.transient', 'oek.phasor', 'oek.impedance', 'oek.filter'],
  sources: [ORIGINAL, MASTER],
  sourceBacked: false,
  workspace: '2d',
  roles: [
    { role: 'V1', type: 'vsrc', label: tr('извор', 'source') },
    { role: 'R1', type: 'resistor', params: R(10000), label: tr('R = 10 kΩ', 'R = 10 kΩ') },
    { role: 'C1', type: 'capacitor', params: { C: { min: 95e-9, max: 105e-9, unit: 'F' } }, label: tr('C = 100 nF', 'C = 100 nF') },
  ],
  questions: [
    numQ('oek-tau', tr('τ = RC', 'τ = RC'), 's', near(TAU, 0.01), '1m'),
    numQ('oek-v63', tr('VC во t = τ (полнење од 0 до 5 V)', 'VC at t = τ (charging from 0 to 5 V)'), 'V', near(5 * (1 - Math.exp(-1)), 0.01), '3.16'),
    numQ('oek-rise', tr('Време на пораст 10–90 % (≈ 2,2 τ)', 'Rise time 10–90 % (≈ 2.2 τ)'), 's', near(Math.log(9) * TAU, 0.04), '2.2m'),
    numQ('oek-fc', tr('fc = 1/(2πRC)', 'fc = 1/(2πRC)'), 'Hz', near(FC, 0.01), FC.toFixed(1)),
    numQ('oek-zc', tr('|ZC| на fc', '|ZC| at fc'), 'Ω', near(10000, 0.01), '10k', tr('На fc |ZC| = 1/(ωC) = R.', 'At fc |ZC| = 1/(ωC) = R.')),
    choiceQ('oek-lag', tr('VC во однос на IN на fc:', 'VC relative to IN at fc:'), [
      ['lag', tr('доцни 45°, амплитуда 1/√2', 'lags by 45°, amplitude 1/√2')],
      ['lead', tr('предничи 45°', 'leads by 45°')],
      ['same', tr('во фаза, иста амплитуда', 'in phase, same amplitude')],
    ], ['lag']),
  ],
  steps: oekSteps,
  expected: [tr(`τ = 1 ms, пораст ≈ 2,2 ms; fc ≈ ${FC.toFixed(0)} Hz, VC/IN = 0,707 ∠ −45°.`, `τ = 1 ms, rise ≈ 2.2 ms; fc ≈ ${FC.toFixed(0)} Hz, VC/IN = 0.707 ∠ −45°.`)],
  minutes: 45,
});

// ═════════════ MEP — voltmeter loading, accuracy and uncertainty ═════════════
const VLOAD = (10 * (1e6 * 10e6) / 11e6) / (1e6 + (1e6 * 10e6) / 11e6);
const READS = [4.761, 4.763, 4.76, 4.764, 4.762];
const mean5 = READS.reduce((a, b) => a + b, 0) / READS.length;
const s5 = Math.sqrt(READS.reduce((a, b) => a + (b - mean5) ** 2, 0) / (READS.length - 1));
const UB = (0.005 * 4.76 + 2 * 0.01) / Math.sqrt(3);
const mepSteps: Step[] = [
  step({ id: 'mep-intro', section: 'm', kind: 'info', text: tr('Волтметарот има конечна влезна отпорност (DMM: 10 MΩ). Кога ја мери точката со голема отпорност, тој го менува колото — систематска грешка (bias), различна од расипувањето (scatter) на повторените мерења.', 'A voltmeter has a finite input resistance (DMM: 10 MΩ). Measuring a high-resistance node changes the circuit — a systematic error (bias), distinct from the scatter of repeated readings.'), explain: ORIG_NOTE, evidence: ['ORIG', 'A-10'] }),
  step({
    id: 'mep-build',
    section: 'm',
    kind: 'connect',
    text: tr('Делител 10 V, R1 = R2 = 1 MΩ, средина A. DMM: V на A, COM на маса, режим DCV.', 'Divider 10 V, R1 = R2 = 1 MΩ, middle node A. DMM: V on A, COM to ground, DCV mode.'),
    demo: [
      place('V1', 'vdc', 0, 10, { V: '10' }),
      place('G1', 'ground', 0, 16),
      wire(P('V1', '-'), at(0, 16)),
      place('R1', 'resistor', 5, 4, { R: '1Meg' }),
      wire(P('V1', '+'), P('R1', '1'), 'vh'),
      place('R2', 'resistor', 8, 10, { R: '1Meg' }, 1),
      wire(P('R1', '2'), P('R2', '1')),
      place('G2', 'ground', 8, 16),
      wire(P('R2', '2'), at(8, 16)),
      label(P('R1', '2'), 'A'),
      place('DMM', 'dmm', 16, 4, { mode: 'DCV', loading: true }),
      label(P('DMM', 'V'), 'A'),
      place('G3', 'ground', 16, 10),
      wire(P('DMM', 'COM'), at(16, 10)),
      { op: 'analysis', kind: 'op' },
    ],
    check: all({ kind: 'series', a: pin('V1', '+'), b: GND, chain: [{ type: 'resistor', params: R(1e6) }, { type: 'resistor', params: R(1e6) }] }, conn(pin('DMM', 'V'), sig('A')), conn(pin('DMM', 'COM'), GND), { kind: 'param', role: 'DMM', key: 'mode', cond: { eq: 'DCV' } }),
  }),
  step({
    id: 'mep-read',
    section: 'm',
    kind: 'measure',
    text: tr('Изврши работна точка и отчитај го DMM. Која е теоретската вредност без мултиметар?', 'Run the operating point and read the DMM. What is the theoretical value without the meter?'),
    questions: ['mep-err', 'mep-req'],
    check: all(meas('meter', undefined, near(VLOAD, 0.002), { role: 'DMM', analysis: 'op' }), answer('mep-err'), answer('mep-req')),
  }),
  step({
    id: 'mep-ideal',
    section: 'm',
    kind: 'measure',
    text: tr('Исклучи го оптоварувањето на DMM (идеален инструмент) и повтори го мерењето.', 'Switch the DMM loading off (ideal instrument) and repeat the measurement.'),
    explain: tr('Идеалниот инструмент е модел за учење; вистинскиот DMM секогаш има конечна влезна отпорност.', 'The ideal instrument is a teaching model; a real DMM always has a finite input resistance.'),
    demo: [{ op: 'param', role: 'DMM', key: 'loading', value: false }],
    check: all({ kind: 'param', role: 'DMM', key: 'loading', cond: { eq: false } }, meas('meter', undefined, near(5, 0.002), { role: 'DMM', analysis: 'op' })),
  }),
  step({
    id: 'mep-unc',
    section: 'm',
    kind: 'answer',
    text: tr(
      `Мерна несигурност. Повторени отчитувања (6½ цифри): ${READS.join('; ')} V. Спецификација на 3½-цифрен DMM на опсег 20 V: ±(0,5 % од отчитувањето + 2 цифри), резолуција 0,01 V.`,
      `Measurement uncertainty. Repeated readings (6½ digits): ${READS.join('; ')} V. A 3½-digit DMM on the 20 V range: ±(0.5 % of reading + 2 digits), resolution 0.01 V.`,
    ),
    formula: 'uncertainty',
    questions: ['mep-mean', 'mep-ua', 'mep-ub', 'mep-acc'],
    check: all(answer('mep-mean'), answer('mep-ua'), answer('mep-ub'), answer('mep-acc')),
  }),
];

export const mepLoading = exercise({
  id: 'mep-loading',
  subject: 'MEP',
  number: 'MEP-O1',
  title: tr('Оптоварување од волтметар и мерна несигурност', 'Voltmeter loading and measurement uncertainty'),
  summary: tr('Влезна отпорност на DMM, систематска грешка, тип A и тип B несигурност, точност и прецизност.', 'DMM input resistance, systematic error, type A and type B uncertainty, accuracy and precision.'),
  objectives: [tr('Влијание на инструментот врз колото', 'The instrument’s effect on the circuit'), tr('Несигурност тип A и тип B', 'Type A and type B uncertainty'), tr('Точност наспроти прецизност', 'Accuracy versus precision')],
  topics: ['mep.dmm', 'mep.loading', 'mep.uncertainty.a', 'mep.uncertainty.b', 'mep.accuracy'],
  sources: [ORIGINAL, MASTER, { id: 'A-10', kind: 'manual', doc: 'NI 374629C p. 2-2, 2-13 (DMM input, isolation)' }],
  sourceBacked: false,
  workspace: '2d',
  roles: [
    { role: 'V1', type: 'vdc', label: tr('извор 10 V', '10 V source') },
    { role: 'R1', type: 'resistor', params: R(1e6), label: tr('R1 = 1 MΩ', 'R1 = 1 MΩ') },
    { role: 'R2', type: 'resistor', params: R(1e6), label: tr('R2 = 1 MΩ', 'R2 = 1 MΩ') },
    { role: 'DMM', type: 'dmm', label: tr('дигитален мултиметар', 'digital multimeter') },
  ],
  questions: [
    numQ('mep-err', tr('Релативна грешка од оптоварувањето (отчитано − 5 V)/5 V', 'Relative loading error (reading − 5 V)/5 V'), '%', { value: ((VLOAD - 5) / 5) * 100, tolAbs: 0.15 }, (((VLOAD - 5) / 5) * 100).toFixed(2)),
    numQ('mep-req', tr('Еквивалентна отпорност R2 ∥ Rin', 'Equivalent resistance R2 ∥ Rin'), 'Ω', near(1e6 * 10e6 / 11e6, 0.01), '909.1k'),
    numQ('mep-mean', tr('Средна вредност', 'Mean value'), 'V', { value: mean5, tolAbs: 0.0005 }, mean5.toFixed(4)),
    numQ('mep-ua', tr('uA = s/√n', 'uA = s/√n'), 'V', near(s5 / Math.sqrt(READS.length), 0.05), (s5 / Math.sqrt(READS.length)).toExponential(2)),
    numQ('mep-ub', tr('uB од спецификацијата (правоаголна распределба, a/√3)', 'uB from the specification (rectangular distribution, a/√3)'), 'V', near(UB, 0.05), UB.toFixed(4)),
    choiceQ('mep-acc', tr('Оптоварувањето (≈ −4,8 %) е пример за:', 'The loading effect (≈ −4.8 %) is an example of:'), [
      ['bias', tr('систематска грешка — не се намалува со повторување', 'a systematic error — repeating does not reduce it')],
      ['scatter', tr('случајно расипување', 'random scatter')],
      ['resolution', tr('ограничена резолуција', 'limited resolution')],
    ], ['bias']),
  ],
  steps: mepSteps,
  expected: [tr(`Со 10 MΩ DMM: ${VLOAD.toFixed(3)} V (−4,76 %); идеален: 5,000 V. uA ≈ ${(s5 / Math.sqrt(5) * 1e3).toFixed(2)} mV, uB ≈ ${(UB * 1e3).toFixed(1)} mV.`, `With a 10 MΩ DMM: ${VLOAD.toFixed(3)} V (−4.76 %); ideal: 5.000 V. uA ≈ ${(s5 / Math.sqrt(5) * 1e3).toFixed(2)} mV, uB ≈ ${(UB * 1e3).toFixed(1)} mV.`)],
  minutes: 45,
});

// ═════════════ DIE — 555 astable ═════════════
const RA = 1e3;
const RB = 10e3;
const CT = 100e-9;
const F555 = 1 / (Math.LN2 * (RA + 2 * RB) * CT);
const D555 = ((RA + RB) / (RA + 2 * RB)) * 100;
const dieSteps: Step[] = [
  step({ id: 'die-intro', section: '555', kind: 'info', text: tr('Тајмерот 555 во астабилен режим: кондензаторот се полни преку RA + RB до 2/3 VCC и се празни преку RB до 1/3 VCC.', 'The 555 timer in astable mode: the capacitor charges through RA + RB to 2/3 VCC and discharges through RB to 1/3 VCC.'), explain: ORIG_NOTE, evidence: ['ORIG', 'TI-NE555'] }),
  step({
    id: 'die-build',
    section: '555',
    kind: 'connect',
    text: tr('Нацртај астабилен 555 на 5 V: RA = 1 kΩ од VCC до DISCH (7), RB = 10 kΩ од DISCH до THRES (6) = TRIG (2), C = 100 nF од THRES кон маса, 10 nF на CTRL (5), RESET (4) на VCC. Излезот (3) означи го OUT.', 'Draw an astable 555 at 5 V: RA = 1 kΩ from VCC to DISCH (7), RB = 10 kΩ from DISCH to THRES (6) = TRIG (2), C = 100 nF from THRES to ground, 10 nF on CTRL (5), RESET (4) to VCC. Label the output (3) OUT.'),
    demo: [
      place('V1', 'vdc', -20, 0, { V: '5' }),
      place('G0', 'ground', -20, 6),
      wire(P('V1', '-'), at(-20, 6)),
      label(P('V1', '+'), 'VCC'),
      place('U1', 'timer555', 0, 0),
      label(P('U1', '8'), 'VCC'),
      label(P('U1', '4'), 'VCC'),
      wire(P('U1', '1'), at(-9, -3)),
      place('G1', 'ground', -9, -3),
      place('RA', 'resistor', 10, -6, { R: '1k' }, 1),
      label(P('RA', '1'), 'VCC'),
      wire(P('RA', '2'), P('U1', '7'), 'vh'),
      place('RB', 'resistor', 10, 2, { R: '10k' }, 1),
      label(P('RB', '2'), 'TH'),
      label(P('U1', '6'), 'TH'),
      label(P('U1', '2'), 'TH'),
      place('C1', 'capacitor', 14, 8, { C: '100n' }, 1),
      wire(P('RB', '2'), P('C1', '1')),
      place('G2', 'ground', 14, 14),
      wire(P('C1', '2'), at(14, 14)),
      place('C2', 'capacitor', 6, 6, { C: '10n' }, 1),
      place('G3', 'ground', 6, 12),
      wire(P('C2', '2'), at(6, 12)),
      label(P('U1', '3'), 'OUT'),
    ],
    check: all(
      conn(pin('U1', '8'), sig('VCC')),
      conn(pin('U1', '4'), sig('VCC')),
      conn(pin('U1', '1'), GND),
      between('RA', sig('VCC'), pin('U1', '7')),
      between('RB', pin('U1', '7'), pin('U1', '6')),
      conn(pin('U1', '6'), pin('U1', '2')),
      between('C1', pin('U1', '6'), GND),
      conn(pin('U1', '3'), sig('OUT')),
    ),
    evidence: ['TI-NE555'],
  }),
  step({
    id: 'die-run',
    section: '555',
    kind: 'observe',
    text: tr('Временска анализа 20 ms. Измери ги фреквенцијата и работниот циклус на OUT и набљудувај го напонот на кондензаторот меѓу 1/3 и 2/3 VCC.', 'Transient analysis 20 ms. Measure the frequency and duty cycle of OUT and watch the capacitor voltage between 1/3 and 2/3 VCC.'),
    demo: [tran(20e-3, 2e-6)],
    questions: ['die-f', 'die-d', 'die-th'],
    check: all(meas('freq', sig('OUT'), near(F555, 0.06), { settle: 5e-3 }), meas('duty', sig('OUT'), { value: D555, tolAbs: 3 }, { settle: 5e-3 }), meas('Vmax', sig('TH'), range(3.2, 3.5), { settle: 5e-3 }), meas('Vmin', sig('TH'), range(1.5, 1.8), { settle: 5e-3 }), answer('die-f'), answer('die-d'), answer('die-th')),
    formula: '555-astable',
  }),
];

export const die555 = exercise({
  id: 'die-555',
  subject: 'DIE',
  number: 'DIE-O1',
  title: tr('Тајмер 555 — астабилен мултивибратор', '555 timer — astable multivibrator'),
  summary: tr('Праговите 1/3 и 2/3 VCC, полнење и празнење на кондензаторот, фреквенција и работен циклус.', 'The 1/3 and 2/3 VCC thresholds, charging and discharging of the capacitor, frequency and duty cycle.'),
  objectives: [tr('Астабилен режим', 'Astable mode'), tr('f = 1/(ln2·(RA + 2RB)·C)', 'f = 1/(ln2·(RA + 2RB)·C)'), tr('Работен циклус', 'Duty cycle')],
  topics: ['die.555', 'die.astable', 'e2.multivibrator'],
  sources: [ORIGINAL, MASTER, { id: 'TI-NE555', kind: 'datasheet', doc: 'TI NE555 precision timer (SLFS022)' }],
  sourceBacked: false,
  workspace: '2d',
  roles: [
    { role: 'U1', type: 'timer555', label: tr('NE555', 'NE555') },
    { role: 'RA', type: 'resistor', params: R(RA), label: tr('RA = 1 kΩ', 'RA = 1 kΩ') },
    { role: 'RB', type: 'resistor', params: R(RB), label: tr('RB = 10 kΩ', 'RB = 10 kΩ') },
    { role: 'C1', type: 'capacitor', params: { C: { min: 95e-9, max: 105e-9, unit: 'F' } }, label: tr('C = 100 nF', 'C = 100 nF') },
  ],
  questions: [
    numQ('die-f', tr('f = 1/(ln2·(RA + 2RB)·C)', 'f = 1/(ln2·(RA + 2RB)·C)'), 'Hz', near(F555, 0.03), F555.toFixed(0)),
    numQ('die-d', tr('Работен циклус (RA + RB)/(RA + 2RB)', 'Duty cycle (RA + RB)/(RA + 2RB)'), '%', { value: D555, tolAbs: 1 }, D555.toFixed(1)),
    numQ('die-th', tr('Горен праг на кондензаторот (VCC = 5 V)', 'Upper capacitor threshold (VCC = 5 V)'), 'V', near(10 / 3, 0.02), '3.33'),
  ],
  steps: dieSteps,
  expected: [tr(`f ≈ ${F555.toFixed(0)} Hz, D ≈ ${D555.toFixed(1)} %; VC меѓу 1,67 V и 3,33 V.`, `f ≈ ${F555.toFixed(0)} Hz, D ≈ ${D555.toFixed(1)} %; VC between 1.67 V and 3.33 V.`)],
  minutes: 45,
});

// ═════════════ E2 — op-amp frequency response (gain–bandwidth) ═════════════
const GBW = 1e6;
const ACL = 11;
const F3 = GBW / ACL;
const e2Steps: Step[] = [
  step({ id: 'e2-intro', section: 'bw', kind: 'info', text: tr('Неинвертирачки засилувач со μA741: затворената јамка има засилување 1 + RF/R1 сè до фреквенцијата каде отворената јамка (GBW/f) се изедначува со него.', 'A non-inverting μA741 amplifier: the closed loop keeps the gain 1 + RF/R1 up to the frequency where the open-loop gain (GBW/f) meets it.'), explain: ORIG_NOTE, evidence: ['ORIG', 'TI-UA741'] }),
  step({
    id: 'e2-build',
    section: 'bw',
    kind: 'connect',
    text: tr('Нацртај неинвертирачки засилувач: синусен извор на + влезот (мрежа IN), R1 = 1 kΩ од − влезот кон маса, RF = 10 kΩ од излезот (OUT) до − влезот, напојување ±12 V (мрежи VCC, VEE).', 'Draw a non-inverting amplifier: a sine source on the + input (net IN), R1 = 1 kΩ from the − input to ground, RF = 10 kΩ from the output (OUT) to the − input, ±12 V supply (nets VCC, VEE).'),
    demo: [
      place('U1', 'opamp', 10, 0, { model: 'uA741' }),
      place('VP', 'rail', 10, -3, { V: '12', name: 'VCC' }),
      place('VN', 'rail', 10, 3, { V: '-12', name: 'VEE' }),
      place('V1', 'vsrc', 0, 12, { shape: 'sine', amp: '10m', freq: '1k', offset: '0' }),
      place('G1', 'ground', 0, 18),
      wire(P('V1', '-'), at(0, 18)),
      wire(P('V1', '+'), P('U1', '+'), 'hv'),
      place('R1', 'resistor', 4, 2, { R: '1k' }, 1),
      wire(P('R1', '1'), P('U1', '-')),
      place('G2', 'ground', 4, 6),
      wire(P('R1', '2'), at(4, 6)),
      place('RF', 'resistor', 10, -5, { R: '10k' }),
      wire(P('RF', '1'), P('U1', '-')),
      wire(P('RF', '2'), P('U1', 'out')),
      label(P('V1', '+'), 'IN'),
      label(P('U1', 'out'), 'OUT'),
    ],
    check: all(conn(pin('U1', '+'), sig('IN')), conn(pin('V1', '-'), GND), between('R1', pin('U1', '-'), GND), between('RF', pin('U1', '-'), sig('OUT')), conn(pin('U1', 'out'), sig('OUT')), conn(pin('U1', 'V+'), sig('VCC')), conn(pin('U1', 'V-'), sig('VEE'))),
  }),
  step({
    id: 'e2-mid',
    section: 'bw',
    kind: 'observe',
    text: tr('Фазорска анализа на 1 kHz: засилување OUT/IN.', 'Phasor analysis at 1 kHz: gain OUT/IN.'),
    demo: [phasorAt(1000)],
    questions: ['e2-acl', 'e2-db'],
    check: all(meas('gain', sig('OUT'), near(ACL, 0.01), { ref: sig('IN'), analysis: 'phasor' }), answer('e2-acl'), answer('e2-db')),
    formula: 'opamp-noninverting',
  }),
  step({
    id: 'e2-f3',
    section: 'bw',
    kind: 'observe',
    text: tr('Пресметај ја граничната фреквенција f3dB = GBW/(1 + RF/R1) и провери ја со фазорска анализа на таа фреквенција.', 'Compute the corner frequency f3dB = GBW/(1 + RF/R1) and check it with a phasor analysis at that frequency.'),
    demo: [{ op: 'param', role: 'V1', key: 'freq', value: String(Math.round(F3)) }, phasorAt(Math.round(F3))],
    questions: ['e2-f3', 'e2-slope', 'e2-tradeoff'],
    check: all(meas('gain', sig('OUT'), near(ACL / Math.SQRT2, 0.05), { ref: sig('IN'), analysis: 'phasor' }), meas('phase', sig('OUT'), { value: -45, tolAbs: 5 }, { ref: sig('IN'), analysis: 'phasor' }), answer('e2-f3'), answer('e2-slope'), answer('e2-tradeoff')),
    formula: 'gbw',
  }),
];

export const e2Bandwidth = exercise({
  id: 'e2-opamp-bw',
  subject: 'E2',
  number: 'E2-O1',
  title: tr('Фреквенциски одзив на засилувач со операциски засилувач', 'Frequency response of an op-amp amplifier'),
  summary: tr('Засилување на средни фреквенции, производ засилување–опсег (GBW), гранична фреквенција и фаза.', 'Mid-band gain, gain–bandwidth product (GBW), corner frequency and phase.'),
  objectives: [tr('Засилување 1 + RF/R1', 'Gain 1 + RF/R1'), tr('GBW и f3dB', 'GBW and f3dB'), tr('Размена засилување–опсег', 'Gain–bandwidth trade-off')],
  topics: ['e2.frequency-response', 'e2.feedback', 'e2.opamp', 'e1.opamp.noninverting'],
  prerequisites: ['e1-lv2'],
  sources: [ORIGINAL, MASTER, { id: 'TI-UA741', kind: 'datasheet', doc: 'TI μA741 (SLOS094): unity-gain bandwidth ≈ 1 MHz' }],
  sourceBacked: false,
  workspace: '2d',
  roles: [
    { role: 'U1', type: 'opamp', label: tr('μA741', 'μA741') },
    { role: 'V1', type: 'vsrc', label: tr('синусен извор', 'sine source') },
    { role: 'R1', type: 'resistor', params: R(1000), label: tr('R1 = 1 kΩ', 'R1 = 1 kΩ') },
    { role: 'RF', type: 'resistor', params: R(10000), label: tr('RF = 10 kΩ', 'RF = 10 kΩ') },
  ],
  questions: [
    numQ('e2-acl', tr('Засилување на 1 kHz', 'Gain at 1 kHz'), '', near(ACL, 0.01), '11'),
    numQ('e2-db', tr('Засилување во dB', 'Gain in dB'), 'dB', { value: 20 * Math.log10(ACL), tolAbs: 0.2 }, (20 * Math.log10(ACL)).toFixed(2)),
    numQ('e2-f3', tr('f3dB = GBW/Acl', 'f3dB = GBW/Acl'), 'Hz', near(F3, 0.05), String(Math.round(F3))),
    numQ('e2-slope', tr('Наклон над f3dB (dB/декада)', 'Slope above f3dB (dB/decade)'), 'dB', { value: -20, tolAbs: 1 }, '-20'),
    choiceQ('e2-tradeoff', tr('Ако RF се зголеми на 100 kΩ (Acl = 101), f3dB:', 'If RF is raised to 100 kΩ (Acl = 101), f3dB:'), [
      ['down', tr('паѓа ≈ 10 пати (≈ 9,9 kHz)', 'drops ≈ 10 times (≈ 9.9 kHz)')],
      ['same', tr('останува иста', 'stays the same')],
      ['up', tr('расте', 'rises')],
    ], ['down']),
  ],
  steps: e2Steps,
  expected: [tr(`Acl = 11 (20,8 dB) до ≈ ${(F3 / 1e3).toFixed(1)} kHz; таму 7,8 ∠ −45°.`, `Acl = 11 (20.8 dB) up to ≈ ${(F3 / 1e3).toFixed(1)} kHz; there 7.8 ∠ −45°.`)],
  notes: [tr('Пакетот Електроника 2 е дополнителен (конфликт C-15): нема доставени листови за E2; лекцијата е оригинална.', 'The Electronics 2 package is an add-on (conflict C-15): no E2 sheets were supplied; the lesson is original.')],
  minutes: 45,
});

export const ORIGINAL_LESSONS: Exercise[] = [e1Limiter, oetDivider, oekRc, mepLoading, die555, e2Bandwidth];
void part;
void setting;
