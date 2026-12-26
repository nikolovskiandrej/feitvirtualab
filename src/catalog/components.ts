// Component catalog for the 2D editor and the simulation builder.
// Symbols are defined in grid units (1 unit = 10 px at 100 % zoom), pins on integer grid points.
import { parseEng } from '../core/units';
import { PartInst, ParamValue } from '../circuit/doc';
import {
  Resistor,
  Capacitor,
  Inductor,
  CoupledInductors,
  IdealTransformer,
  VoltageSource,
  CurrentSource,
  VCVS,
  VCCS,
  CurrentControlled,
  Ammeter,
  Switch,
} from '../sim/devices/basic';
import { Diode, BJT, MOSFET, PwlDiode } from '../sim/devices/semis';
import { OpAmp, OCComparator } from '../sim/devices/opamp';
import { LogicChip, Timer555, Regulator } from '../sim/devices/mixed';
import { Waveform } from '../sim/waveforms';
import { BJT_MODELS, DIODE_MODELS, MOS_MODELS, OPAMP_MODELS, findModel, Fidelity } from './models';
import { CHIPS, ChipDef } from './chips';
import { FAMILIES, FamilyId } from './families';
import { BuildCtx, ComponentDef, ParamDef, PinDef, SymbolGeom, Tr, ParamOption } from './types';

export class BuildError extends Error {
  constructor(
    public partId: string,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

type P = Record<string, ParamValue>;

export function num(part: PartInst | { id: string; params: P }, key: string, unit = '', def?: number): number {
  const raw = part.params[key];
  if (raw === undefined || raw === '') {
    if (def !== undefined) return def;
    throw new BuildError(part.id, 'PARAM_MISSING', `${key} is missing`);
  }
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'boolean') return raw ? 1 : 0;
  const r = parseEng(String(raw), unit);
  if (!r.ok) throw new BuildError(part.id, 'PARAM_INVALID', `${key} = "${raw}": ${r.error}`);
  return r.value;
}
const str = (p: P, k: string, d = ''): string => (p[k] === undefined ? d : String(p[k]));

/** the allowed range of a numeric parameter, language-neutral (“> 0 Ω”, “0 … 100 %”, “≥ 0 s”), or null if unbounded */
export function paramRange(def: Pick<ParamDef, 'min' | 'max' | 'gt' | 'unit'>): string | null {
  const u = def.unit ? ` ${def.unit}` : '';
  const lo = def.gt !== undefined ? `> ${def.gt}` : def.min !== undefined ? `≥ ${def.min}` : null;
  if (lo && def.max !== undefined) return def.gt !== undefined ? `${lo}${u}, ≤ ${def.max}${u}` : `${def.min} … ${def.max}${u}`;
  if (lo) return `${lo}${u}`;
  return def.max !== undefined ? `≤ ${def.max}${u}` : null;
}

/** is a parsed value inside a parameter's bounds? */
export function inParamRange(def: Pick<ParamDef, 'min' | 'max' | 'gt'>, v: number): boolean {
  if (!Number.isFinite(v)) return false;
  if (def.gt !== undefined && !(v > def.gt)) return false;
  if (def.min !== undefined && v < def.min) return false;
  if (def.max !== undefined && v > def.max) return false;
  return true;
}
const bool = (p: P, k: string): boolean => p[k] === true || p[k] === 'true' || p[k] === 1;

const T = (mk: string, en: string): Tr => ({ mk, en });
const numParam = (key: string, mk: string, en: string, unit: string, def: string, extra: Partial<ParamDef> = {}): ParamDef => ({
  key,
  label: T(mk, en),
  kind: 'number',
  unit,
  default: def,
  ...extra,
});
const modelOptions = (list: Array<{ id: string; title: Tr }>, filter?: (id: string) => boolean) => (): ParamOption[] =>
  list.filter((m) => !filter || filter(m.id)).map((m) => ({ value: m.id, label: m.title }));

// ───────────── symbol helpers ─────────────
const two = (body: string[], extra: Partial<SymbolGeom> = {}): SymbolGeom => ({
  bbox: [-3, -1.5, 3, 1.5],
  paths: ['M-3 0H-2', 'M2 0H3', ...body],
  ...extra,
});
const PINS2 = (a = '1', b = '2', na = '1', nb = '2'): PinDef[] => [
  { id: a, name: na, x: -3, y: 0 },
  { id: b, name: nb, x: 3, y: 0 },
];
const VPINS = (a = '+', b = '-'): PinDef[] => [
  { id: a, name: a, x: 0, y: -3 },
  { id: b, name: b, x: 0, y: 3 },
];
const circleSrc = (inner: string[], texts: SymbolGeom['texts'] = []): SymbolGeom => ({
  bbox: [-1.8, -3, 1.8, 3],
  paths: ['M0 -3V-1.5', 'M0 1.5V3', ...inner],
  circles: [[0, 0, 1.5]],
  texts,
});

/** waveform from source params; amp is peak */
export function waveFromParams(part: PartInst | { id: string; params: P }, unit: 'V' | 'A'): Waveform {
  const p = part.params;
  const shape = str(p, 'shape', 'dc') as Waveform['shape'];
  const w: Waveform = {
    shape,
    offset: shape === 'dc' ? num(part, 'dc', unit, 0) : num(part, 'offset', unit, 0),
    amp: num(part, 'amp', unit, 0),
    freq: num(part, 'freq', 'Hz', 1000),
    phase: num(part, 'phase', '°', 0),
    duty: num(part, 'duty', '%', 50) / 100,
    v1: num(part, 'v1', unit, 0),
    v2: num(part, 'v2', unit, 5),
    delay: num(part, 'delay', 's', 0),
    rise: num(part, 'rise', 's', 1e-9),
    fall: num(part, 'fall', 's', 1e-9),
    width: num(part, 'width', 's', 0.5e-3),
    period: num(part, 'period', 's', 1e-3),
    acMag: num(part, 'acmag', unit, shape === 'sine' ? 1 : 0),
    acPhase: num(part, 'acphase', '°', 0),
    enabled: p.enabled === undefined ? true : bool(p, 'enabled'),
  };
  if (shape === 'step') {
    w.v1 = num(part, 'v1', unit, 0);
    w.v2 = num(part, 'v2', unit, 5);
  }
  return w;
}

const SHAPES: ParamOption[] = [
  { value: 'dc', label: T('Еднонасочен (DC)', 'DC') },
  { value: 'sine', label: T('Синусен', 'Sine') },
  { value: 'square', label: T('Правоаголен', 'Square') },
  { value: 'triangle', label: T('Триаголен', 'Triangle') },
  { value: 'sawtooth', label: T('Пилест', 'Sawtooth') },
  { value: 'pulse', label: T('Импулсен', 'Pulse') },
  { value: 'step', label: T('Скок (step)', 'Step') },
];
const periodic = (p: P) => ['sine', 'square', 'triangle', 'sawtooth'].includes(String(p.shape));
const isShape = (...s: string[]) => (p: P) => s.includes(String(p.shape));
const waveParams = (u: string): ParamDef[] => [
  { key: 'shape', label: T('Бранова форма', 'Waveform'), kind: 'enum', default: 'dc', options: SHAPES },
  numParam('dc', 'Вредност', 'Value', u, '5', { showIf: isShape('dc') }),
  numParam('amp', 'Амплитуда (врв)', 'Amplitude (peak)', u, '1', { showIf: periodic }),
  numParam('offset', 'DC офсет', 'DC offset', u, '0', { showIf: periodic }),
  numParam('freq', 'Фреквенција', 'Frequency', 'Hz', '1k', { showIf: periodic, gt: 0 }),
  numParam('phase', 'Фаза', 'Phase', '°', '0', { showIf: periodic }),
  numParam('duty', 'Работен циклус', 'Duty cycle', '%', '50', { showIf: isShape('square'), min: 0, max: 100 }),
  numParam('v1', 'Почетно ниво', 'Initial level', u, '0', { showIf: isShape('pulse', 'step') }),
  numParam('v2', 'Импулсно ниво', 'Pulsed level', u, '5', { showIf: isShape('pulse', 'step') }),
  numParam('delay', 'Доцнење', 'Delay', 's', '0', { showIf: isShape('pulse', 'step'), min: 0 }),
  numParam('rise', 'Време на пораст', 'Rise time', 's', '1n', { showIf: isShape('pulse', 'step'), min: 0 }),
  numParam('fall', 'Време на опаѓање', 'Fall time', 's', '1n', { showIf: isShape('pulse'), min: 0 }),
  numParam('width', 'Ширина на импулс', 'Pulse width', 's', '0.5m', { showIf: isShape('pulse'), min: 0 }),
  numParam('period', 'Период', 'Period', 's', '1m', { showIf: isShape('pulse'), gt: 0 }),
  numParam('acmag', 'AC амплитуда (мал сигнал)', 'AC magnitude (small-signal)', u, '', {
    hint: T('За AC/Боде анализа. Празно: 1 за синусен извор, 0 за другите.', 'For AC/Bode analysis. Empty: 1 for sine, else 0.'),
  }),
];

function fmtVal(p: P, key: string, unit: string): string {
  const v = p[key];
  return v === undefined || v === '' ? '' : `${v}${/[a-zA-ZΩ°%µ]$/.test(String(v)) ? '' : unit}`;
}

export const COMPONENTS: ComponentDef[] = [];
const C = (d: ComponentDef) => {
  COMPONENTS.push(d);
  return d;
};
const fixed = (f: Fidelity) => () => f;

// ───────────── passive ─────────────
C({
  type: 'resistor',
  title: T('Отпорник', 'Resistor'),
  category: 'passive',
  aliases: ['R', 'otpornik', 'отпорник', 'resistor'],
  refPrefix: 'R',
  pins: () => PINS2(),
  params: [numParam('R', 'Отпорност', 'Resistance', 'Ω', '1k', { gt: 0 })],
  symbol: () => two(['M-2 -0.7H2V0.7H-2Z']),
  label: (p) => fmtVal(p, 'R', 'Ω'),
  build(ctx, part, n) {
    const R = num(part, 'R', 'Ω');
    if (!(R > 0)) throw new BuildError(part.id, 'PARAM_RANGE', 'R must be > 0');
    ctx.add(part.id, new Resistor(part.id, ctx.node(n['1']), ctx.node(n['2']), R));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'E1', 'MEP', 'LD', 'DIE', 'E2'],
  pkg: { kind: 'axial', body: 'resistor' },
});
C({
  type: 'pot',
  title: T('Потенциометар', 'Potentiometer'),
  category: 'passive',
  aliases: ['pot', 'потенциометар', 'trimmer'],
  refPrefix: 'RV',
  pins: () => [
    { id: '1', name: '1', x: -3, y: 0 },
    { id: 'W', name: 'W', x: 0, y: -3 },
    { id: '2', name: '2', x: 3, y: 0 },
  ],
  params: [
    numParam('R', 'Вкупна отпорност', 'Total resistance', 'Ω', '10k', { gt: 0 }),
    numParam('pos', 'Положба на лизгачот', 'Wiper position', '%', '50', { min: 0, max: 100, live: true }),
  ],
  symbol: () => two(['M-2 -0.7H2V0.7H-2Z', 'M0 -3V-1.2', 'M-0.5 -1.8L0 -1L0.5 -1.8']),
  label: (p) => `${fmtVal(p, 'R', 'Ω')} @${p.pos}%`,
  build(ctx, part, n) {
    const R = num(part, 'R', 'Ω');
    const pos = Math.min(1, Math.max(0, num(part, 'pos', '%', 50) / 100));
    const w = ctx.node(n['W']);
    ctx.add(part.id, new Resistor(`${part.id}.a`, ctx.node(n['1']), w, Math.max(R * pos, 1e-3)));
    ctx.add(part.id, new Resistor(`${part.id}.b`, w, ctx.node(n['2']), Math.max(R * (1 - pos), 1e-3)));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'E1', 'MEP'],
  pkg: { kind: 'pot' },
});
C({
  type: 'capacitor',
  title: T('Кондензатор', 'Capacitor'),
  category: 'passive',
  aliases: ['C', 'кондензатор', 'capacitor'],
  refPrefix: 'C',
  pins: () => PINS2(),
  params: [
    numParam('C', 'Капацитивност', 'Capacitance', 'F', '100n', { gt: 0 }),
    numParam('ic', 'Почетен напон (UIC)', 'Initial voltage (UIC)', 'V', ''),
  ],
  symbol: () => two(['M-2 0H-0.4', 'M0.4 0H2', 'M-0.4 -1.4V1.4', 'M0.4 -1.4V1.4']),
  label: (p) => fmtVal(p, 'C', 'F'),
  build(ctx, part, n) {
    const Cv = num(part, 'C', 'F');
    if (!(Cv > 0)) throw new BuildError(part.id, 'PARAM_RANGE', 'C must be > 0');
    const ic = part.params.ic === '' || part.params.ic === undefined ? undefined : num(part, 'ic', 'V');
    ctx.add(part.id, new Capacitor(part.id, ctx.node(n['1']), ctx.node(n['2']), Cv, ic));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'E1', 'DIE', 'E2'],
  pkg: { kind: 'radial', body: 'capacitor' },
});
C({
  type: 'capacitor.elec',
  title: T('Електролитски кондензатор', 'Electrolytic capacitor'),
  category: 'passive',
  aliases: ['elko', 'електролитски', 'polarized'],
  refPrefix: 'C',
  pins: () => PINS2('+', '-', '+', '−'),
  params: [
    numParam('C', 'Капацитивност', 'Capacitance', 'F', '100u', { gt: 0 }),
    numParam('vmax', 'Номинален напон', 'Rated voltage', 'V', '25', { gt: 0 }),
    numParam('ic', 'Почетен напон (UIC)', 'Initial voltage (UIC)', 'V', ''),
  ],
  symbol: () =>
    two(['M-2 0H-0.4', 'M0.7 0H2', 'M-0.4 -1.4V1.4', 'M0.9 -1.4Q0.3 0 0.9 1.4'], {
      texts: [{ x: -1.3, y: -1.1, t: '+', size: 1.2 }],
    }),
  label: (p) => fmtVal(p, 'C', 'F'),
  build(ctx, part, n) {
    const Cv = num(part, 'C', 'F');
    const ic = part.params.ic === '' || part.params.ic === undefined ? undefined : num(part, 'ic', 'V');
    ctx.add(part.id, new Capacitor(part.id, ctx.node(n['+']), ctx.node(n['-']), Cv, ic));
  },
  fidelity: fixed('textbook'),
  courses: ['E1', 'DIE', 'E2'],
  pkg: { kind: 'radial', body: 'electrolytic' },
});
C({
  type: 'inductor',
  title: T('Калем (индуктивност)', 'Inductor'),
  category: 'passive',
  aliases: ['L', 'калем', 'inductor', 'coil'],
  refPrefix: 'L',
  pins: () => PINS2(),
  params: [
    numParam('L', 'Индуктивност', 'Inductance', 'H', '10m', { gt: 0 }),
    numParam('Rser', 'Сериска отпорност', 'Series resistance', 'Ω', '0', { min: 0 }),
    numParam('ic', 'Почетна струја (UIC)', 'Initial current (UIC)', 'A', ''),
  ],
  symbol: () => two(['M-2 0A0.5 0.5 0 0 1 -1 0A0.5 0.5 0 0 1 0 0A0.5 0.5 0 0 1 1 0A0.5 0.5 0 0 1 2 0']),
  label: (p) => fmtVal(p, 'L', 'H'),
  build(ctx, part, n) {
    const Lv = num(part, 'L', 'H');
    if (!(Lv > 0)) throw new BuildError(part.id, 'PARAM_RANGE', 'L must be > 0');
    const ic = part.params.ic === '' || part.params.ic === undefined ? undefined : num(part, 'ic', 'A');
    ctx.add(part.id, new Inductor(part.id, ctx.node(n['1']), ctx.node(n['2']), Lv, ic, num(part, 'Rser', 'Ω', 0)));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'DIE', 'E2'],
  pkg: { kind: 'inductor' },
});
const coupledPins = (): PinDef[] => [
  { id: 'P1', name: '1•', x: -3, y: -2 },
  { id: 'P2', name: "1'", x: -3, y: 2 },
  { id: 'S1', name: '2•', x: 3, y: -2 },
  { id: 'S2', name: "2'", x: 3, y: 2 },
];
const coupledSym = (txt: string): SymbolGeom => ({
  bbox: [-3, -2.5, 3, 2.5],
  paths: [
    'M-3 -2H-1V-1.5A0.5 0.5 0 0 1 -1 -0.5A0.5 0.5 0 0 1 -1 0.5A0.5 0.5 0 0 1 -1 1.5V2H-3',
    'M3 -2H1V-1.5A0.5 0.5 0 0 0 1 -0.5A0.5 0.5 0 0 0 1 0.5A0.5 0.5 0 0 0 1 1.5V2H3',
    'M-0.2 -2V2',
    'M0.2 -2V2',
  ],
  circles: [
    [-1.7, -1.4, 0.2, true],
    [1.7, -1.4, 0.2, true],
  ],
  texts: [{ x: 0, y: 3.4, t: txt, size: 1, anchor: 'middle' }],
});
C({
  type: 'coupled',
  title: T('Спрегнати калеми / трансформатор', 'Coupled inductors / transformer'),
  category: 'passive',
  aliases: ['K', 'трансформатор', 'mutual', 'спрегнати'],
  refPrefix: 'TR',
  pins: coupledPins,
  params: [
    numParam('L1', 'L₁', 'L₁', 'H', '100m', { gt: 0 }),
    numParam('L2', 'L₂', 'L₂', 'H', '25m', { gt: 0 }),
    numParam('k', 'Коефициент на спрега k', 'Coupling factor k', '', '0.99', { min: 0, max: 1 }),
    numParam('R1', 'Отпорност на примар', 'Primary resistance', 'Ω', '0', { min: 0 }),
    numParam('R2', 'Отпорност на секундар', 'Secondary resistance', 'Ω', '0', { min: 0 }),
  ],
  symbol: (p) => coupledSym(`k=${p.k}`),
  build(ctx, part, n) {
    const k = num(part, 'k', '');
    if (k < 0 || k > 1) throw new BuildError(part.id, 'PARAM_RANGE', 'k must be within 0…1');
    ctx.add(
      part.id,
      new CoupledInductors(
        part.id,
        [ctx.node(n.P1), ctx.node(n.P2), ctx.node(n.S1), ctx.node(n.S2)],
        num(part, 'L1', 'H'),
        num(part, 'L2', 'H'),
        Math.min(k, 0.999999),
        num(part, 'R1', 'Ω', 0),
        num(part, 'R2', 'Ω', 0),
      ),
    );
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'E1', 'DIE'],
});
C({
  type: 'transformer',
  title: T('Идеален трансформатор', 'Ideal transformer'),
  category: 'passive',
  aliases: ['ideal transformer', 'идеален трансформатор', 'n:1'],
  refPrefix: 'TR',
  pins: coupledPins,
  params: [numParam('n', 'Однос N₁:N₂', 'Turns ratio N₁:N₂', '', '10', { gt: 0 })],
  symbol: (p) => coupledSym(`${p.n}:1`),
  build(ctx, part, n) {
    ctx.add(part.id, new IdealTransformer(part.id, [ctx.node(n.P1), ctx.node(n.P2), ctx.node(n.S1), ctx.node(n.S2)], num(part, 'n', '')));
  },
  fidelity: fixed('textbook'),
  courses: ['OEK', 'E1'],
  description: T('Идеален: пренесува и еднонасочен напон (за разлика од реален трансформатор).', 'Ideal: also passes DC (unlike a real transformer).'),
});

// ───────────── switches ─────────────
C({
  type: 'switch',
  title: T('Прекинувач (SPST)', 'Switch (SPST)'),
  category: 'switches',
  aliases: ['switch', 'прекинувач', 'SW'],
  refPrefix: 'S',
  pins: () => PINS2(),
  params: [
    { key: 'closed', label: T('Вклучен (затворен)', 'Closed'), kind: 'bool', default: false, live: true },
    numParam('ron', 'Отпорност вклучен', 'On resistance', 'Ω', '10m', { gt: 0 }),
  ],
  symbol: (p) =>
    two(bool(p, 'closed') ? ['M-2 0H2'] : ['M-2 0L1.8 -1.3'], {
      circles: [
        [-2, 0, 0.25],
        [2, 0, 0.25],
      ],
    }),
  label: (p) => (bool(p, 'closed') ? 'ON' : 'OFF'),
  build(ctx, part, n) {
    ctx.add(part.id, new Switch(part.id, ctx.node(n['1']), ctx.node(n['2']), bool(part.params, 'closed'), num(part, 'ron', 'Ω', 0.01)));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'LD'],
  pkg: { kind: 'switch' },
});
C({
  type: 'switch.timed',
  title: T('Временски прекинувач', 'Time-controlled switch'),
  category: 'switches',
  aliases: ['timed switch', 'временски прекинувач', 't=0'],
  refPrefix: 'S',
  pins: () => PINS2(),
  params: [
    { key: 'closed', label: T('Почетно затворен', 'Initially closed'), kind: 'bool', default: false },
    numParam('t', 'Момент на префрлање', 'Switching instant', 's', '0', { min: 0 }),
    numParam('ron', 'Отпорност вклучен', 'On resistance', 'Ω', '10m', { gt: 0 }),
  ],
  symbol: (p) =>
    two(['M-2 0L1.8 -1.3', 'M-0.5 -2.2A1.6 1.6 0 0 1 1 -0.7', 'M0.6 -0.9L1 -0.7L1.1 -1.2'], {
      circles: [
        [-2, 0, 0.25],
        [2, 0, 0.25],
      ],
      texts: [{ x: 0, y: -2.4, t: `t=${p.t}`, size: 1, anchor: 'middle' }],
    }),
  build(ctx, part, n) {
    const t = num(part, 't', 's', 0);
    ctx.add(part.id, new Switch(part.id, ctx.node(n['1']), ctx.node(n['2']), bool(part.params, 'closed'), num(part, 'ron', 'Ω', 0.01), 1e9, [t]));
  },
  fidelity: fixed('textbook'),
  courses: ['OEK'],
});
C({
  type: 'switch.spdt',
  title: T('Преклопник (SPDT)', 'Changeover switch (SPDT)'),
  category: 'switches',
  aliases: ['spdt', 'преклопник'],
  refPrefix: 'S',
  pins: () => [
    { id: 'C', name: 'C', x: -3, y: 0 },
    { id: 'A', name: 'A', x: 3, y: -1 },
    { id: 'B', name: 'B', x: 3, y: 1 },
  ],
  params: [{ key: 'pos', label: T('Положба (A/B)', 'Position (A/B)'), kind: 'enum', default: 'A', options: [{ value: 'A', label: T('A', 'A') }, { value: 'B', label: T('B', 'B') }], live: true }],
  symbol: (p) => ({
    bbox: [-3, -1.5, 3, 1.5],
    paths: ['M-3 0H-1.5', 'M2 -1H3', 'M2 1H3', p.pos === 'B' ? 'M-1.5 0L2 1' : 'M-1.5 0L2 -1'],
    circles: [
      [-1.5, 0, 0.25],
      [2, -1, 0.25],
      [2, 1, 0.25],
    ],
  }),
  build(ctx, part, n) {
    const a = part.params.pos !== 'B';
    ctx.add(part.id, new Switch(`${part.id}.a`, ctx.node(n.C), ctx.node(n.A), a));
    ctx.add(part.id, new Switch(`${part.id}.b`, ctx.node(n.C), ctx.node(n.B), !a));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'LD'],
});
C({
  type: 'pushbutton',
  title: T('Тастер (нормално отворен)', 'Push button (normally open)'),
  category: 'switches',
  aliases: ['button', 'тастер', 'push'],
  refPrefix: 'S',
  pins: () => PINS2(),
  params: [{ key: 'closed', label: T('Притиснат', 'Pressed'), kind: 'bool', default: false, live: true }],
  symbol: (p) =>
    two([bool(p, 'closed') ? 'M-2 -0.3H2' : 'M-2 -1H2', 'M0 -1V-2', 'M-0.6 -2H0.6'], {
      circles: [
        [-2, 0, 0.25],
        [2, 0, 0.25],
      ],
    }),
  build(ctx, part, n) {
    ctx.add(part.id, new Switch(part.id, ctx.node(n['1']), ctx.node(n['2']), bool(part.params, 'closed')));
  },
  fidelity: fixed('textbook'),
  courses: ['LD', 'DIE'],
  pkg: { kind: 'switch' },
});
C({
  type: 'dipswitch8',
  title: T('DIP прекинувач 8× (SPST)', 'DIP switch 8× (SPST)'),
  category: 'switches',
  aliases: ['dip', 'DIP switch', 'дип прекинувач'],
  refPrefix: 'SW',
  pins: () => {
    const pins: PinDef[] = [];
    for (let k = 1; k <= 8; k++) pins.push({ id: String(k), name: String(k), num: k, x: -5, y: -8 + (k - 1) * 2 });
    for (let k = 9; k <= 16; k++) pins.push({ id: String(k), name: String(k), num: k, x: 5, y: 6 - (k - 9) * 2 });
    return pins;
  },
  params: Array.from({ length: 8 }, (_, i) => ({
    key: `s${i + 1}`,
    label: T(`Прекинувач ${i + 1} (ON)`, `Switch ${i + 1} (ON)`),
    kind: 'bool' as const,
    default: false,
    live: true,
  })),
  symbol: (p) => {
    const paths = ['M-3 -9H3V7H-3Z'];
    const circles: Array<[number, number, number, boolean?]> = [];
    for (let k = 0; k < 8; k++) {
      const y = -8 + k * 2;
      paths.push(`M-5 ${y}H-2`, `M2 ${y}H5`);
      paths.push(bool(p, `s${k + 1}`) ? `M-1.6 ${y}H1.6` : `M-1.6 ${y}L1.4 ${y - 0.9}`);
      circles.push([-1.6, y, 0.2], [1.6, y, 0.2]);
    }
    return { bbox: [-5, -9, 5, 7], paths, circles, texts: [{ x: 0, y: -9.6, t: 'ON →', size: 0.9, anchor: 'middle' }] };
  },
  build(ctx, part, n) {
    for (let k = 1; k <= 8; k++)
      ctx.add(part.id, new Switch(`${part.id}.${k}`, ctx.node(n[String(k)]), ctx.node(n[String(17 - k)]), bool(part.params, `s${k}`)));
  },
  fidelity: fixed('textbook'),
  courses: ['LD'],
  pkg: { kind: 'dip', pins: 16, label: 'DIP SW' },
  description: T('Прекинувач k ги поврзува пиновите k и 17−k.', 'Switch k connects pins k and 17−k.'),
});

// ───────────── sources ─────────────
C({
  type: 'vdc',
  title: T('Еднонасочен напонски извор', 'DC voltage source'),
  category: 'sources',
  aliases: ['V', 'battery', 'батерија', 'DC', 'напонски извор'],
  refPrefix: 'V',
  pins: () => VPINS(),
  params: [numParam('V', 'Напон', 'Voltage', 'V', '5')],
  symbol: () => circleSrc(['M-0.5 -0.7H0.5', 'M0 -1.2V-0.2', 'M-0.5 0.7H0.5']),
  label: (p) => fmtVal(p, 'V', 'V'),
  build(ctx, part, n) {
    ctx.add(part.id, new VoltageSource(part.id, ctx.node(n['+']), ctx.node(n['-']), { shape: 'dc', offset: num(part, 'V', 'V'), amp: 0, freq: 0, phase: 0, duty: 0.5 }));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'E1', 'MEP', 'LD', 'DIE', 'E2'],
});
C({
  type: 'vsrc',
  title: T('Напонски извор (бранова форма)', 'Voltage source (waveform)'),
  category: 'sources',
  aliases: ['sine', 'AC', 'синусен', 'pulse', 'generator', 'извор'],
  refPrefix: 'V',
  pins: () => VPINS(),
  params: waveParams('V'),
  symbol: (p) =>
    circleSrc(
      p.shape === 'sine'
        ? ['M-1 0C-0.6 -1.2 -0.2 -1.2 0 0C0.2 1.2 0.6 1.2 1 0']
        : p.shape === 'square' || p.shape === 'pulse'
          ? ['M-1 0.6H-0.5V-0.6H0.5V0.6H1']
          : p.shape === 'triangle'
            ? ['M-1 0.5L-0.5 -0.6L0.5 0.6L1 -0.5']
            : ['M-0.5 -0.7H0.5', 'M0 -1.2V-0.2', 'M-0.5 0.7H0.5'],
      [],
    ),
  label: (p) => (p.shape === 'dc' ? fmtVal(p, 'dc', 'V') : `${p.amp}Vp ${p.freq}Hz`),
  build(ctx, part, n) {
    ctx.add(part.id, new VoltageSource(part.id, ctx.node(n['+']), ctx.node(n['-']), waveFromParams(part, 'V')));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'E1', 'MEP', 'DIE', 'E2'],
});
C({
  type: 'idc',
  title: T('Еднонасочен струен извор', 'DC current source'),
  category: 'sources',
  aliases: ['I', 'current source', 'струен извор'],
  refPrefix: 'I',
  pins: () => [
    { id: 'to', name: '→', x: 0, y: -3 },
    { id: 'from', name: '', x: 0, y: 3 },
  ],
  params: [numParam('I', 'Струја', 'Current', 'A', '1m')],
  symbol: () => circleSrc(['M0 1V-1', 'M-0.5 -0.4L0 -1L0.5 -0.4']),
  label: (p) => fmtVal(p, 'I', 'A'),
  build(ctx, part, n) {
    ctx.add(part.id, new CurrentSource(part.id, ctx.node(n.from), ctx.node(n.to), { shape: 'dc', offset: num(part, 'I', 'A'), amp: 0, freq: 0, phase: 0, duty: 0.5 }));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK'],
  description: T('Стрелката ја покажува насоката на струјата низ изворот.', 'The arrow shows the current direction through the source.'),
});
C({
  type: 'isrc',
  title: T('Струен извор (бранова форма)', 'Current source (waveform)'),
  category: 'sources',
  aliases: ['AC current', 'струен извор синусен'],
  refPrefix: 'I',
  pins: () => [
    { id: 'to', name: '→', x: 0, y: -3 },
    { id: 'from', name: '', x: 0, y: 3 },
  ],
  params: waveParams('A').map((d) => (d.key === 'dc' ? { ...d, default: '1m' } : d.key === 'amp' ? { ...d, default: '1m' } : d)),
  symbol: () => circleSrc(['M0 1V-1', 'M-0.5 -0.4L0 -1L0.5 -0.4', 'M0.6 0.9C0.8 0.6 1 0.6 1.2 0.9']),
  build(ctx, part, n) {
    ctx.add(part.id, new CurrentSource(part.id, ctx.node(n.from), ctx.node(n.to), waveFromParams(part, 'A')));
  },
  fidelity: fixed('textbook'),
  courses: ['OEK'],
});
C({
  type: 'ground',
  title: T('Маса (референтен јазол)', 'Ground (reference node)'),
  category: 'sources',
  aliases: ['GND', 'маса', 'ground', '0'],
  refPrefix: 'GND',
  pins: () => [{ id: 'G', name: '', x: 0, y: 0 }],
  params: [
    {
      key: 'domain',
      label: T('Домен', 'Domain'),
      kind: 'text',
      default: '',
      hint: T('Празно = главна маса (0 V). Друго име = изолиран домен без заедничка референца.', 'Empty = main ground (0 V). Another name = isolated domain without common reference.'),
    },
  ],
  symbol: () => ({ bbox: [-1.3, 0, 1.3, 2.2], paths: ['M0 0V1', 'M-1.2 1H1.2', 'M-0.8 1.5H0.8', 'M-0.4 2H0.4'] }),
  build() {},
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'E1', 'MEP', 'LD', 'DIE', 'E2'],
});
C({
  type: 'rail',
  title: T('Шина за напојување (+V во однос на маса)', 'Supply rail (+V w.r.t. ground)'),
  category: 'sources',
  aliases: ['VCC', 'VDD', '+5V', 'rail', 'напојување'],
  refPrefix: 'V',
  pins: () => [{ id: 'V', name: '', x: 0, y: 0 }],
  params: [
    numParam('V', 'Напон', 'Voltage', 'V', '5'),
    { key: 'name', label: T('Име на мрежата', 'Net name'), kind: 'text', default: 'VCC' },
  ],
  symbol: (p) => ({
    bbox: [-1.5, -2.6, 1.5, 0],
    paths: ['M0 0V-1.2', 'M-1.2 -1.2H1.2'],
    texts: [{ x: 0, y: -1.6, t: `${p.name} ${p.V}V`, size: 1, anchor: 'middle' }],
  }),
  build(ctx, part, n) {
    ctx.add(part.id, new VoltageSource(part.id, ctx.node(n.V), -1, { shape: 'dc', offset: num(part, 'V', 'V'), amp: 0, freq: 0, phase: 0, duty: 0.5 }));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'E1', 'LD', 'DIE', 'E2'],
  description: T('Експлицитен напонски извор меѓу оваа мрежа и масата.', 'An explicit voltage source between this net and ground.'),
});
const depSym = (inner: string[], txt: string): SymbolGeom => ({
  bbox: [-4, -3, 1.8, 3],
  paths: ['M0 -3V-1.5', 'M0 1.5V3', 'M0 -1.5L1.5 0L0 1.5L-1.5 0Z', 'M-4 -1H-2.6', 'M-4 1H-2.6', ...inner],
  texts: [{ x: 1.8, y: -1.6, t: txt, size: 0.9 }],
});
C({
  type: 'vcvs',
  title: T('Напонски контролиран напонски извор (E)', 'Voltage-controlled voltage source (E)'),
  category: 'sources',
  aliases: ['E', 'VCVS', 'зависен извор'],
  refPrefix: 'E',
  pins: () => [
    { id: '+', name: '+', x: 0, y: -3 },
    { id: '-', name: '−', x: 0, y: 3 },
    { id: 'c+', name: 'u+', x: -4, y: -1 },
    { id: 'c-', name: 'u−', x: -4, y: 1 },
  ],
  params: [numParam('gain', 'Засилување μ', 'Gain μ', 'V/V', '10')],
  symbol: (p) => depSym(['M-0.4 -0.6H0.4', 'M0 -1V-0.2', 'M-0.4 0.7H0.4'], `${p.gain}·u`),
  build(ctx, part, n) {
    ctx.add(part.id, new VCVS(part.id, [ctx.node(n['+']), ctx.node(n['-']), ctx.node(n['c+']), ctx.node(n['c-'])], num(part, 'gain', '')));
  },
  fidelity: fixed('textbook'),
  courses: ['OEK', 'E1'],
});
C({
  type: 'vccs',
  title: T('Напонски контролиран струен извор (G)', 'Voltage-controlled current source (G)'),
  category: 'sources',
  aliases: ['G', 'VCCS', 'gm'],
  refPrefix: 'G',
  pins: () => [
    { id: 'to', name: '→', x: 0, y: -3 },
    { id: 'from', name: '', x: 0, y: 3 },
    { id: 'c+', name: 'u+', x: -4, y: -1 },
    { id: 'c-', name: 'u−', x: -4, y: 1 },
  ],
  params: [numParam('gm', 'Преносна спроводност g', 'Transconductance g', 'S', '1m')],
  symbol: (p) => depSym(['M0 0.9V-0.9', 'M-0.4 -0.4L0 -0.9L0.4 -0.4'], `${p.gm}·u`),
  build(ctx, part, n) {
    ctx.add(part.id, new VCCS(part.id, [ctx.node(n.from), ctx.node(n.to), ctx.node(n['c+']), ctx.node(n['c-'])], num(part, 'gm', 'S')));
  },
  fidelity: fixed('textbook'),
  courses: ['OEK', 'E1'],
});
C({
  type: 'cccs',
  title: T('Струјно контролиран струен извор (F)', 'Current-controlled current source (F)'),
  category: 'sources',
  aliases: ['F', 'CCCS', 'beta'],
  refPrefix: 'F',
  pins: () => [
    { id: 'to', name: '→', x: 0, y: -3 },
    { id: 'from', name: '', x: 0, y: 3 },
    { id: 's+', name: 'i→', x: -4, y: -1 },
    { id: 's-', name: '', x: -4, y: 1 },
  ],
  params: [numParam('beta', 'Засилување β', 'Gain β', 'A/A', '100')],
  symbol: (p) => depSym(['M0 0.9V-0.9', 'M-0.4 -0.4L0 -0.9L0.4 -0.4', 'M-2.6 -1V1'], `${p.beta}·i`),
  build(ctx, part, n) {
    ctx.add(part.id, new CurrentControlled(part.id, [ctx.node(n.from), ctx.node(n.to), ctx.node(n['s+']), ctx.node(n['s-'])], 'F', num(part, 'beta', '')));
  },
  fidelity: fixed('textbook'),
  courses: ['OEK', 'E1'],
  description: T('Струјата i тече од влезот „i→“ кон другиот приклучок на контролната гранка.', 'Control current i flows into the “i→” terminal of the sense branch.'),
});
C({
  type: 'ccvs',
  title: T('Струјно контролиран напонски извор (H)', 'Current-controlled voltage source (H)'),
  category: 'sources',
  aliases: ['H', 'CCVS', 'transresistance'],
  refPrefix: 'H',
  pins: () => [
    { id: '+', name: '+', x: 0, y: -3 },
    { id: '-', name: '−', x: 0, y: 3 },
    { id: 's+', name: 'i→', x: -4, y: -1 },
    { id: 's-', name: '', x: -4, y: 1 },
  ],
  params: [numParam('r', 'Преносна отпорност r', 'Transresistance r', 'Ω', '1k')],
  symbol: (p) => depSym(['M-0.4 -0.6H0.4', 'M0 -1V-0.2', 'M-0.4 0.7H0.4', 'M-2.6 -1V1'], `${p.r}·i`),
  build(ctx, part, n) {
    ctx.add(part.id, new CurrentControlled(part.id, [ctx.node(n['+']), ctx.node(n['-']), ctx.node(n['s+']), ctx.node(n['s-'])], 'H', num(part, 'r', 'Ω')));
  },
  fidelity: fixed('textbook'),
  courses: ['OEK'],
});

// ───────────── semiconductors ─────────────
const diodeBody = ['M-2 0H-1', 'M1 0H2', 'M-1 -1L1 0L-1 1Z', 'M1 -1V1'];
function buildDiode(ctx: BuildCtx, part: PartInst, a: number, k: number, modelId: string): void {
  const m = findModel(DIODE_MODELS, modelId);
  if (m.params.kind === 'pwl') ctx.add(part.id, new PwlDiode(part.id, a, k, m.params.m));
  else ctx.add(part.id, new Diode(part.id, a, k, m.params.m, m.params.m.ledInom ? 'LED' : 'D'));
}
C({
  type: 'diode',
  title: T('Диода', 'Diode'),
  category: 'semiconductors',
  aliases: ['D', 'диода', '1N4001', '1N4148', 'diode'],
  refPrefix: 'D',
  pins: () => PINS2('A', 'K', 'A', 'K'),
  params: [
    {
      key: 'model',
      label: T('Модел', 'Model'),
      kind: 'enum',
      default: '1N4001',
      options: modelOptions(DIODE_MODELS, (id) => !id.startsWith('LED') && !id.startsWith('ZENER')),
    },
  ],
  symbol: () => ({ bbox: [-3, -1.2, 3, 1.2], paths: ['M-3 0H-2', 'M2 0H3', ...diodeBody], filled: ['M-1 -1L1 0L-1 1Z'] }),
  label: (p) => String(p.model),
  build(ctx, part, n) {
    buildDiode(ctx, part, ctx.node(n.A), ctx.node(n.K), str(part.params, 'model', '1N4001'));
  },
  fidelity: (p) => findModel(DIODE_MODELS, String(p.model)).fidelity,
  courses: ['E1', 'DIE', 'E2'],
  pkg: { kind: 'axial', body: 'diode' },
});
C({
  type: 'zener',
  title: T('Зенер диода', 'Zener diode'),
  category: 'semiconductors',
  aliases: ['Z', 'зенер', 'zener', 'DZ'],
  refPrefix: 'DZ',
  pins: () => PINS2('A', 'K', 'A', 'K'),
  params: [
    {
      key: 'model',
      label: T('Модел', 'Model'),
      kind: 'enum',
      default: 'ZENER_3V3',
      options: modelOptions(DIODE_MODELS, (id) => id.startsWith('ZENER')),
    },
  ],
  symbol: () => ({
    bbox: [-3, -1.2, 3, 1.2],
    paths: ['M-3 0H-2', 'M2 0H3', 'M-2 0H-1', 'M1 0H2', 'M-1 -1L1 0L-1 1Z', 'M0.6 -1.2L1 -1V1L1.4 1.2'],
    filled: ['M-1 -1L1 0L-1 1Z'],
  }),
  label: (p) => String(p.model).replace('ZENER_', '').replace('IDEAL_', 'ideal '),
  build(ctx, part, n) {
    buildDiode(ctx, part, ctx.node(n.A), ctx.node(n.K), str(part.params, 'model', 'ZENER_3V3'));
  },
  fidelity: (p) => findModel(DIODE_MODELS, String(p.model)).fidelity,
  courses: ['E1', 'DIE', 'E2'],
  pkg: { kind: 'axial', body: 'zener' },
});
C({
  type: 'led',
  title: T('LED (светлечка диода)', 'LED'),
  category: 'semiconductors',
  aliases: ['LED', 'светлечка', 'диода'],
  refPrefix: 'LED',
  pins: () => PINS2('A', 'K', 'A', 'K'),
  params: [
    {
      key: 'model',
      label: T('Боја / модел', 'Colour / model'),
      kind: 'enum',
      default: 'LED_RED',
      options: modelOptions(DIODE_MODELS, (id) => id.startsWith('LED')),
    },
  ],
  symbol: () => ({
    bbox: [-3, -2.6, 3, 1.2],
    paths: ['M-3 0H-2', 'M2 0H3', ...diodeBody, 'M0 -1.3L0.9 -2.2', 'M0.5 -2.2H0.9V-1.8', 'M0.9 -1.1L1.8 -2', 'M1.4 -2H1.8V-1.6'],
    filled: ['M-1 -1L1 0L-1 1Z'],
  }),
  build(ctx, part, n) {
    buildDiode(ctx, part, ctx.node(n.A), ctx.node(n.K), str(part.params, 'model', 'LED_RED'));
  },
  fidelity: (p) => findModel(DIODE_MODELS, String(p.model)).fidelity,
  courses: ['E1', 'LD', 'DIE'],
  pkg: { kind: 'led', color: 'red' },
});
const bjtSym = (pnp: boolean): SymbolGeom => ({
  bbox: [-3, -3, 1.6, 3],
  paths: [
    'M-3 0H-1',
    'M-1 -1.3V1.3',
    'M-1 -0.6L1 -2V-3',
    'M-1 0.6L1 2V3',
    pnp ? 'M-0.2 0.4L-0.95 0.6L-0.55 1.2' : 'M0.2 1.1L1 2L-0.1 1.75',
  ],
  circles: [[0, 0, 2.1]],
});
const bjtPins = (): PinDef[] => [
  { id: 'C', name: 'C', x: 1, y: -3 },
  { id: 'B', name: 'B', x: -3, y: 0 },
  { id: 'E', name: 'E', x: 1, y: 3 },
];
for (const pnp of [false, true]) {
  C({
    type: pnp ? 'pnp' : 'npn',
    title: pnp ? T('PNP биполарен транзистор', 'PNP bipolar transistor') : T('NPN биполарен транзистор', 'NPN bipolar transistor'),
    category: 'semiconductors',
    aliases: pnp ? ['PNP', 'BJT', '2N3906', 'транзистор'] : ['NPN', 'BJT', 'BC109', '2N3904', 'транзистор', 'BC547'],
    refPrefix: 'Q',
    pins: bjtPins,
    params: [
      {
        key: 'model',
        label: T('Модел', 'Model'),
        kind: 'enum',
        default: pnp ? '2N3906' : 'BC109C',
        options: modelOptions(BJT_MODELS, (id) => findModel(BJT_MODELS, id).params.type === (pnp ? 'pnp' : 'npn')),
      },
    ],
    symbol: () => bjtSym(pnp),
    label: (p) => String(p.model),
    build(ctx, part, n) {
      const m = findModel(BJT_MODELS, str(part.params, 'model'));
      ctx.add(part.id, new BJT(part.id, [ctx.node(n.C), ctx.node(n.B), ctx.node(n.E)], m.params));
    },
    fidelity: (p) => findModel(BJT_MODELS, String(p.model)).fidelity,
    courses: ['E1', 'DIE', 'E2'],
    pkg: { kind: 'to92', label: pnp ? 'PNP' : 'NPN' },
  });
}
for (const pm of [false, true]) {
  C({
    type: pm ? 'pmos' : 'nmos',
    title: pm ? T('P-канален MOSFET', 'P-channel MOSFET') : T('N-канален MOSFET', 'N-channel MOSFET'),
    category: 'semiconductors',
    aliases: pm ? ['PMOS', 'MOSFET'] : ['NMOS', 'MOSFET', '2N7000', 'IRF540'],
    refPrefix: 'M',
    pins: () => [
      { id: 'D', name: 'D', x: 1, y: -3 },
      { id: 'G', name: 'G', x: -3, y: 0 },
      { id: 'S', name: 'S', x: 1, y: 3 },
    ],
    params: [
      {
        key: 'model',
        label: T('Модел', 'Model'),
        kind: 'enum',
        default: pm ? 'PMOS_EDU' : '2N7000',
        options: modelOptions(MOS_MODELS, (id) => findModel(MOS_MODELS, id).params.type === (pm ? 'pmos' : 'nmos')),
      },
    ],
    symbol: () => ({
      bbox: [-3, -3, 1.6, 3],
      paths: [
        'M-3 0H-1.2V-1.4',
        'M-0.6 -1.6V-0.8',
        'M-0.6 -0.4V0.4',
        'M-0.6 0.8V1.6',
        'M-0.6 -1.2H1V-3',
        'M-0.6 1.2H1V3',
        'M-0.6 0H1V1.2',
        pm ? 'M0.4 -0.4L1 0L0.4 0.4' : 'M0 -0.4L-0.6 0L0 0.4',
      ],
    }),
    label: (p) => String(p.model),
    build(ctx, part, n) {
      const m = findModel(MOS_MODELS, str(part.params, 'model'));
      ctx.add(part.id, new MOSFET(part.id, [ctx.node(n.D), ctx.node(n.G), ctx.node(n.S)], m.params));
    },
    fidelity: (p) => findModel(MOS_MODELS, String(p.model)).fidelity,
    courses: ['E1', 'DIE', 'E2'],
    pkg: { kind: 'to92', label: pm ? 'PMOS' : 'NMOS' },
  });
}

// ───────────── analog ICs ─────────────
const opampTri = ['M-2 -2.6L2.6 0L-2 2.6Z', 'M-3 -1H-2', 'M-3 1H-2', 'M2.6 0H3'];
C({
  type: 'opamp.ideal',
  title: T('Идеален операциски засилувач', 'Ideal operational amplifier'),
  category: 'analog-ic',
  aliases: ['op-amp', 'OZ', 'ОЗ', 'операциски', 'ideal'],
  refPrefix: 'U',
  pins: () => [
    { id: '-', name: '−', x: -3, y: -1 },
    { id: '+', name: '+', x: -3, y: 1 },
    { id: 'out', name: 'out', x: 3, y: 0 },
  ],
  params: [numParam('A', 'Засилување со отворена јамка', 'Open-loop gain', 'V/V', '1e6', { gt: 0 })],
  symbol: () => ({ bbox: [-3, -2.6, 3, 2.6], paths: opampTri, texts: [{ x: -1.6, y: -0.6, t: '−', size: 1.2 }, { x: -1.6, y: 1.4, t: '+', size: 1.2 }] }),
  build(ctx, part, n) {
    ctx.add(part.id, new VCVS(part.id, [ctx.node(n.out), -1, ctx.node(n['+']), ctx.node(n['-'])], num(part, 'A', '')));
  },
  fidelity: fixed('textbook'),
  courses: ['E1', 'OEK', 'E2'],
  description: T('Без ограничување на излезот: виртуелниот краток спој важи само со негативна повратна врска.', 'No output limits: the virtual short holds only with negative feedback.'),
});
const opamp5 = (type: string, title: Tr, defModel: string, filter: (id: string) => boolean, courses: ComponentDef['courses']) =>
  C({
    type,
    title,
    category: 'analog-ic',
    aliases: ['op-amp', '741', 'LM358', 'TL081', 'ОЗ', 'comparator', 'компаратор'],
    refPrefix: 'U',
    pins: () => [
      { id: '-', name: '−', x: -3, y: -1 },
      { id: '+', name: '+', x: -3, y: 1 },
      { id: 'out', name: 'out', x: 3, y: 0 },
      { id: 'V+', name: 'V+', x: 0, y: -3 },
      { id: 'V-', name: 'V−', x: 0, y: 3 },
    ],
    params: [{ key: 'model', label: T('Модел', 'Model'), kind: 'enum', default: defModel, options: modelOptions(OPAMP_MODELS, filter) }],
    symbol: () => ({
      bbox: [-3, -3, 3, 3],
      paths: [...opampTri, 'M0 -3V-1.45', 'M0 3V1.45'],
      texts: [{ x: -1.6, y: -0.6, t: '−', size: 1.2 }, { x: -1.6, y: 1.4, t: '+', size: 1.2 }],
    }),
    label: (p) => String(p.model),
    build(ctx, part, n) {
      const m = findModel(OPAMP_MODELS, str(part.params, 'model', defModel));
      ctx.add(part.id, new OpAmp(part.id, [ctx.node(n['+']), ctx.node(n['-']), ctx.node(n.out), ctx.node(n['V+']), ctx.node(n['V-'])], m.params));
    },
    fidelity: (p) => findModel(OPAMP_MODELS, String(p.model)).fidelity,
    courses,
  });
opamp5('opamp', T('Операциски засилувач (со напојување)', 'Op-amp (with supply pins)'), 'uA741', (id) => id !== 'COMP_PP', ['E1', 'DIE', 'E2']);
opamp5('comparator', T('Компаратор (push-pull)', 'Comparator (push-pull)'), 'COMP_PP', (id) => id === 'COMP_PP', ['DIE', 'E2']);
C({
  type: 'comparator.oc',
  title: T('Компаратор со отворен колектор (LM393 тип)', 'Open-collector comparator (LM393 type)'),
  category: 'analog-ic',
  aliases: ['LM393', 'LM311', 'компаратор', 'open collector'],
  refPrefix: 'U',
  pins: () => [
    { id: '-', name: '−', x: -3, y: -1 },
    { id: '+', name: '+', x: -3, y: 1 },
    { id: 'out', name: 'out', x: 3, y: 0 },
    { id: 'V+', name: 'V+', x: 0, y: -3 },
    { id: 'GND', name: 'GND', x: 0, y: 3 },
  ],
  params: [],
  symbol: () => ({
    bbox: [-3, -3, 3, 3],
    paths: [...opampTri, 'M0 -3V-1.45', 'M0 3V1.45', 'M0.6 -0.5V0.5H1.2'],
    texts: [{ x: -1.6, y: -0.6, t: '−', size: 1.2 }, { x: -1.6, y: 1.4, t: '+', size: 1.2 }],
  }),
  build(ctx, part, n) {
    ctx.add(part.id, new OCComparator(part.id, [ctx.node(n['+']), ctx.node(n['-']), ctx.node(n.out), ctx.node(n['V+']), ctx.node(n.GND)]));
  },
  fidelity: fixed('approximation'),
  courses: ['DIE', 'E2'],
});
C({
  type: 'reg78xx',
  title: T('Линеарен регулатор 78xx', 'Linear regulator 78xx'),
  category: 'analog-ic',
  aliases: ['7805', '78xx', 'регулатор', 'regulator'],
  refPrefix: 'U',
  pins: () => [
    { id: 'IN', name: 'IN', x: -4, y: 0, num: 1 },
    { id: 'GND', name: 'GND', x: 0, y: 3, num: 2 },
    { id: 'OUT', name: 'OUT', x: 4, y: 0, num: 3 },
  ],
  params: [numParam('V', 'Излезен напон', 'Output voltage', 'V', '5'), numParam('drop', 'Минимален пад', 'Dropout', 'V', '2', { min: 0 })],
  symbol: (p) => ({
    bbox: [-4, -1.8, 4, 3],
    paths: ['M-2.5 -1.6H2.5V1.6H-2.5Z', 'M-4 0H-2.5', 'M2.5 0H4', 'M0 1.6V3'],
    texts: [{ x: 0, y: 0.4, t: `78${String(p.V).padStart(2, '0')}`, size: 1, anchor: 'middle' }],
  }),
  build(ctx, part, n) {
    ctx.add(part.id, new Regulator(part.id, [ctx.node(n.IN), ctx.node(n.GND), ctx.node(n.OUT)], num(part, 'V', 'V'), num(part, 'drop', 'V', 2)));
  },
  fidelity: fixed('approximation'),
  courses: ['E2', 'DIE'],
});

// DIP symbol generator (package top view order)
export function dipPins(names: Array<Pick<PinDef, 'name' | 'bar' | 'role' | 'optional'> & { num: number }>): PinDef[] {
  const N = names.length;
  const half = N / 2;
  return names.map((p) => {
    const left = p.num <= half;
    const idx = left ? p.num - 1 : N - p.num;
    return { id: String(p.num), name: p.name, num: p.num, bar: p.bar, role: p.role, optional: p.optional, x: left ? -6 : 6, y: (idx - (half - 1) / 2) * 2 };
  });
}
export function dipSymbol(pins: PinDef[], title: string): SymbolGeom {
  const N = pins.length;
  const half = N / 2;
  const top = -((half - 1) / 2) * 2 - 1.5;
  const bot = -top;
  const paths = [`M-4 ${top}H4V${bot}H-4Z`, `M-1 ${top}A1 1 0 0 0 1 ${top}`];
  const texts: SymbolGeom['texts'] = [{ x: 0, y: top - 0.6, t: title, size: 1.1, anchor: 'middle' }];
  for (const p of pins) {
    const left = p.x < 0;
    paths.push(left ? `M-6 ${p.y}H-4` : `M4 ${p.y}H6`);
    texts.push({ x: left ? -3.7 : 3.7, y: p.y + 0.35, t: p.name, size: 0.85, anchor: left ? 'start' : 'end', bar: p.bar });
    texts.push({ x: left ? -5 : 5, y: p.y - 0.25, t: String(p.num), size: 0.7, anchor: 'middle' });
  }
  return { bbox: [-6, top - 1.6, 6, bot], paths, texts };
}
C({
  type: 'timer555',
  title: T('Тајмер NE555', 'NE555 timer'),
  category: 'analog-ic',
  aliases: ['555', 'NE555', 'тајмер', 'timer', 'astable', 'monostable'],
  refPrefix: 'U',
  pins: () =>
    dipPins([
      { name: 'GND', num: 1, role: 'ground' },
      { name: 'TRIG', num: 2, bar: true },
      { name: 'OUT', num: 3 },
      { name: 'RESET', num: 4, bar: true },
      { name: 'CTRL', num: 5, optional: true },
      { name: 'THRES', num: 6 },
      { name: 'DISCH', num: 7, optional: true },
      { name: 'VCC', num: 8, role: 'power' },
    ]),
  params: [],
  symbol() {
    return dipSymbol(this.pins({}), 'NE555');
  },
  build(ctx, part, n) {
    ctx.add(part.id, new Timer555(part.id, [1, 2, 3, 4, 5, 6, 7, 8].map((k) => ctx.node(n[String(k)]))));
  },
  fidelity: fixed('approximation'),
  courses: ['DIE', 'E2'],
  pkg: { kind: 'dip', pins: 8, label: 'NE555' },
});
C({
  type: 'opamp.741dip',
  title: T('μA741 во DIP-8 кукиште', 'μA741 in DIP-8 package'),
  category: 'analog-ic',
  aliases: ['741', 'uA741', 'DIP-8 op-amp'],
  refPrefix: 'U',
  pins: () =>
    dipPins([
      { name: 'OFS1', num: 1, optional: true },
      { name: 'IN−', num: 2 },
      { name: 'IN+', num: 3 },
      { name: 'V−', num: 4, role: 'power' },
      { name: 'OFS2', num: 5, optional: true },
      { name: 'OUT', num: 6 },
      { name: 'V+', num: 7, role: 'power' },
      { name: 'NC', num: 8, optional: true },
    ]),
  params: [],
  symbol() {
    return dipSymbol(this.pins({}), 'μA741');
  },
  build(ctx, part, n) {
    const m = findModel(OPAMP_MODELS, 'uA741');
    ctx.add(part.id, new OpAmp(part.id, [ctx.node(n['3']), ctx.node(n['2']), ctx.node(n['6']), ctx.node(n['7']), ctx.node(n['4'])], m.params));
  },
  fidelity: fixed('approximation'),
  courses: ['E1'],
  pkg: { kind: 'dip', pins: 8, label: 'μA741' },
  description: T('Пинови според упатството ЛВ2: 2 (−), 3 (+), 4 (V−), 6 (излез), 7 (V+); 1 и 5 за поништување офсет (не се моделирани).', 'Pins per lab sheet LV2: 2 (−), 3 (+), 4 (V−), 6 (out), 7 (V+); 1/5 offset null (not modelled).'),
});
C({
  type: 'opto.4n25',
  title: T('Оптокаплер 4N25 (LED + фототранзистор)', 'Optocoupler 4N25 (LED + phototransistor)'),
  category: 'analog-ic',
  aliases: ['4N25', 'optocoupler', 'оптокаплер'],
  refPrefix: 'U',
  pins: () =>
    dipPins([
      { name: 'A', num: 1 },
      { name: 'K', num: 2 },
      { name: 'NC', num: 3 },
      { name: 'E', num: 4 },
      { name: 'C', num: 5 },
      { name: 'B', num: 6 },
    ]),
  params: [numParam('ctr', 'Однос на пренос на струја (CTR)', 'Current transfer ratio (CTR)', '%', '50', { min: 0 })],
  symbol() {
    return dipSymbol(this.pins({}), '4N25');
  },
  build(ctx, part, n) {
    const mid = ctx.internal(part.id, 'k');
    ctx.add(part.id, new Diode(`${part.id}.led`, ctx.node(n['1']), mid, { IS: 2.2e-12, N: 2, RS: 1, BV: 6, IBV: 10e-6 }, 'LED'));
    const beta = 200;
    const k = num(part, 'ctr', '%', 50) / 100 / beta;
    // sense branch in series with the LED cathode; photocurrent injected collector→base
    ctx.add(part.id, new CurrentControlled(`${part.id}.ph`, [ctx.node(n['5']), ctx.node(n['6']), mid, ctx.node(n['2'])], 'F', k));
    ctx.add(
      part.id,
      new BJT(`${part.id}.q`, [ctx.node(n['5']), ctx.node(n['6']), ctx.node(n['4'])], { ...findModel(BJT_MODELS, '2N3904').params, BF: beta }),
    );
  },
  fidelity: fixed('approximation'),
  courses: ['DIE'],
  pkg: { kind: 'dip', pins: 6, label: '4N25' },
});

// ───────────── logic sources/indicators ─────────────
C({
  type: 'logic.in',
  title: T('Логички влез (0/1)', 'Logic input (0/1)'),
  category: 'logic',
  aliases: ['input', 'влез', 'toggle', 'logic switch'],
  refPrefix: 'IN',
  pins: () => [{ id: 'Y', name: 'Y', x: 3, y: 0 }],
  params: [
    { key: 'value', label: T('Вредност', 'Value'), kind: 'enum', default: '0', options: [{ value: '0', label: T('0', '0') }, { value: '1', label: T('1', '1') }], live: true },
    { key: 'name', label: T('Име', 'Name'), kind: 'text', default: 'A' },
  ],
  symbol: (p) => ({
    bbox: [-2, -1.2, 3, 1.2],
    paths: ['M-2 -1.1H1.2L2 0L1.2 1.1H-2Z', 'M2 0H3'],
    texts: [{ x: -0.4, y: 0.45, t: `${p.name}=${p.value}`, size: 1, anchor: 'middle' }],
  }),
  build(ctx, part, n) {
    ctx.add(part.id, new VoltageSource(part.id, ctx.node(n.Y), -1, { shape: 'dc', offset: part.params.value === '1' ? 5 : 0, amp: 0, freq: 0, phase: 0, duty: 0.5 }, 10));
  },
  fidelity: fixed('textbook'),
  courses: ['LD'],
  digital: true,
  description: T('Идеален логички извор: 0 V или 5 V преку 10 Ω.', 'Ideal logic source: 0 V or 5 V through 10 Ω.'),
});
C({
  type: 'logic.clock',
  title: T('Такт (правоаголни импулси 0/5 V)', 'Clock (0/5 V square)'),
  category: 'logic',
  aliases: ['clock', 'такт', 'CLK'],
  refPrefix: 'CLK',
  pins: () => [{ id: 'Y', name: 'Y', x: 3, y: 0 }],
  params: [numParam('freq', 'Фреквенција', 'Frequency', 'Hz', '1k', { gt: 0 }), numParam('duty', 'Работен циклус', 'Duty cycle', '%', '50', { min: 0, max: 100 })],
  symbol: (p) => ({
    bbox: [-2, -1.2, 3, 1.2],
    paths: ['M-2 -1.1H2V1.1H-2Z', 'M-1.5 0.6H-0.8V-0.6H0V0.6H0.8V-0.6H1.5', 'M2 0H3'],
    texts: [{ x: 0, y: 2.2, t: `${p.freq}Hz`, size: 0.9, anchor: 'middle' }],
  }),
  build(ctx, part, n) {
    const f = num(part, 'freq', 'Hz');
    if (!(f > 0)) throw new BuildError(part.id, 'PARAM_RANGE', 'freq must be > 0');
    const T = 1 / f;
    const duty = Math.min(0.99, Math.max(0.01, num(part, 'duty', '%', 50) / 100));
    const e = Math.min(T * 1e-4, 1e-7);
    // starts LOW; first rising edge at T·(1−duty), high phase ends at T (then repeats)
    ctx.add(
      part.id,
      new VoltageSource(
        part.id,
        ctx.node(n.Y),
        -1,
        { shape: 'pulse', offset: 0, amp: 0, freq: f, phase: 0, duty, v1: 0, v2: 5, delay: T * (1 - duty), rise: e, fall: e, width: T * duty - e, period: T },
        10,
      ),
    );
  },
  fidelity: fixed('textbook'),
  courses: ['LD'],
  digital: true,
  description: T('Почнува од 0; првиот позитивен раб е во t = T·(1−d).', 'Starts at 0; the first rising edge is at t = T·(1−d).'),
});
C({
  type: 'logic.probe',
  title: T('Логичка сонда / индикатор', 'Logic probe / indicator'),
  category: 'logic',
  aliases: ['probe', 'индикатор', 'LED indicator', 'output'],
  refPrefix: 'OUT',
  pins: () => [{ id: 'A', name: 'A', x: -3, y: 0 }],
  params: [{ key: 'name', label: T('Име', 'Name'), kind: 'text', default: 'Y' }],
  symbol: (p) => ({
    bbox: [-3, -1.3, 1.4, 1.3],
    paths: ['M-3 0H-1.2'],
    circles: [[0, 0, 1.2]],
    texts: [{ x: 0, y: 2.6, t: String(p.name), size: 0.9, anchor: 'middle' }],
  }),
  build() {},
  fidelity: fixed('textbook'),
  courses: ['LD'],
  digital: true,
  description: T('Не оптоварува: го чита логичкото ниво (праг 2,5 V); лебдечка мрежа се прикажува како X.', 'No load: reads the logic level (2.5 V threshold); a floating net shows X.'),
});
C({
  type: 'display.7seg',
  title: T('7-сегментен дисплеј SC56-11EWA (заедничка катода)', '7-segment display SC56-11EWA (common cathode)'),
  category: 'display',
  aliases: ['7seg', 'seven segment', 'SC56-11', 'дисплеј'],
  refPrefix: 'DS',
  pins: () =>
    dipPins([
      { name: 'e', num: 1 },
      { name: 'd', num: 2 },
      { name: 'COM', num: 3 },
      { name: 'c', num: 4 },
      { name: 'dp', num: 5, optional: true },
      { name: 'b', num: 6 },
      { name: 'a', num: 7 },
      { name: 'COM', num: 8 },
      { name: 'f', num: 9 },
      { name: 'g', num: 10 },
    ]),
  params: [{ key: 'common', label: T('Заеднички приклучок', 'Common terminal'), kind: 'enum', default: 'cathode', options: [{ value: 'cathode', label: T('Катода (SC56-11EWA)', 'Cathode (SC56-11EWA)') }, { value: 'anode', label: T('Анода (SA56-11EWA)', 'Anode (SA56-11EWA)') }] }],
  symbol() {
    return dipSymbol(this.pins({}), '7-SEG');
  },
  build(ctx, part, n) {
    const m = findModel(DIODE_MODELS, 'LED_RED').params;
    if (m.kind !== 'shockley') return;
    const seg: Record<string, string> = { a: '7', b: '6', c: '4', d: '2', e: '1', f: '9', g: '10', dp: '5' };
    const com = ctx.node(n['3']);
    ctx.add(part.id, new Resistor(`${part.id}.com`, com, ctx.node(n['8']), 1e-3));
    const ca = part.params.common === 'anode';
    for (const [s, pin] of Object.entries(seg)) {
      const sp = ctx.node(n[pin]);
      ctx.add(part.id, new Diode(`${part.id}.${s}`, ca ? com : sp, ca ? sp : com, m.m, 'LED'));
    }
  },
  fidelity: fixed('approximation'),
  courses: ['LD', 'DIE'],
  pkg: { kind: 'sevenseg', common: 'cathode' },
  description: T('Пинови (податочен лист Kingbright): a7 b6 c4 d2 e1 f9 g10 dp5, заеднички 3 и 8.', 'Pins (Kingbright data sheet): a7 b6 c4 d2 e1 f9 g10 dp5, common 3 and 8.'),
});

// ───────────── digital chips (from the chip catalog) ─────────────
function gateSymbol(def: ChipDef): SymbolGeom {
  const id = def.id;
  const ins = def.pins.filter((p) => p.role === 'in');
  const n = ins.length;
  const half = Math.max(2, n);
  const inv = /nand|nor|xnor|not|ocnot/.test(id);
  const paths: string[] = [];
  const circles: Array<[number, number, number, boolean?]> = [];
  const ys = ins.map((_, k) => (n === 1 ? 0 : -(n - 1) + 2 * k));
  if (/gate\.(and|nand)/.test(id)) paths.push(`M-2 ${-half}H0A${half} ${half} 0 0 1 0 ${half}H-2Z`);
  else if (/gate\.(or|nor|xor|xnor)/.test(id)) {
    paths.push(`M-2.3 ${-half}Q-1 0 -2.3 ${half}Q0.6 ${half} 2 0Q0.6 ${-half} -2.3 ${-half}Z`);
    if (/xor|xnor/.test(id)) paths.push(`M-2.9 ${-half}Q-1.6 0 -2.9 ${half}`);
  } else if (/gate\.(not|buf|ocnot|tribuf)/.test(id)) paths.push('M-2 -1.6L1.6 0L-2 1.6Z');
  const outX = /gate\.(and|nand)/.test(id) ? half : /gate\.(not|buf|ocnot|tribuf)/.test(id) ? 1.6 : 2;
  if (inv) circles.push([outX + 0.4, 0, 0.4]);
  paths.push(`M${inv ? outX + 0.8 : outX} 0H3`);
  ys.forEach((y) => paths.push(`M-3 ${y}H${/or|xor/.test(id) ? -2.1 : -2}`));
  if (id === 'gate.tribuf') paths.push('M0 3V0.8');
  if (id === 'gate.ocnot') paths.push('M-0.9 -0.5V0.5H-0.3');
  return { bbox: [-3, -half, 3, half], paths, circles };
}
function gatePins(def: ChipDef): PinDef[] {
  const ins = def.pins.filter((p) => p.role === 'in' && p.name !== 'EN');
  const n = ins.length;
  const out: PinDef[] = ins.map((p, k) => ({ id: p.name, name: p.name, x: -3, y: n === 1 ? 0 : -(n - 1) + 2 * k }));
  if (def.id === 'gate.tribuf') out.push({ id: 'EN', name: 'EN', x: 0, y: 3 });
  out.push({ id: 'Y', name: 'Y', x: 3, y: 0 });
  return out;
}
function blockPins(def: ChipDef): PinDef[] {
  const ins = def.pins.filter((p) => p.role === 'in');
  const outs = def.pins.filter((p) => p.role !== 'in');
  const res: PinDef[] = [];
  ins.forEach((p, k) => res.push({ id: p.name, name: p.name, bar: p.bar, x: -5, y: -(ins.length - 1) + 2 * k }));
  outs.forEach((p, k) => res.push({ id: p.name, name: p.name, bar: p.bar, x: 5, y: -(outs.length - 1) + 2 * k }));
  return res;
}
function blockSymbol(def: ChipDef, pins: PinDef[]): SymbolGeom {
  const ymax = Math.max(...pins.map((p) => Math.abs(p.y))) + 1.5;
  const paths = [`M-3 ${-ymax}H3V${ymax}H-3Z`];
  const circles: Array<[number, number, number, boolean?]> = [];
  const texts: SymbolGeom['texts'] = [];
  for (const p of pins) {
    const left = p.x < 0;
    if (p.bar) {
      circles.push([left ? -3.4 : 3.4, p.y, 0.4]);
      paths.push(left ? `M-5 ${p.y}H-3.8` : `M3.8 ${p.y}H5`);
    } else paths.push(left ? `M-5 ${p.y}H-3` : `M3 ${p.y}H5`);
    if (/CLK|CK/.test(p.name)) paths.push(`M-3 ${p.y - 0.6}L-2.2 ${p.y}L-3 ${p.y + 0.6}`);
    texts.push({ x: left ? -2.1 : 2.1, y: p.y + 0.35, t: p.name.replace(/^QB$/, 'Q'), size: 0.9, anchor: left ? 'start' : 'end', bar: p.bar || p.name === 'QB' });
  }
  texts.push({ x: 0, y: -ymax - 0.5, t: def.id.split('.').pop()!.toUpperCase(), size: 0.9, anchor: 'middle' });
  return { bbox: [-5, -ymax, 5, ymax], paths, circles, texts };
}

export function chipComponentType(id: string): string {
  return id.startsWith('gate.') || id.startsWith('ff.') || id.startsWith('latch.') ? id : `ic.${id}`;
}

for (const def of CHIPS) {
  const abstract = !!def.abstract;
  const isGate = def.id.startsWith('gate.');
  const variants = def.variants ?? [def.family];
  const pinsFn = (): PinDef[] =>
    abstract
      ? isGate
        ? gatePins(def)
        : blockPins(def)
      : dipPins(def.pins.map((p) => ({ name: p.name, num: p.num, bar: p.bar, role: p.role === 'vcc' ? 'power' : p.role === 'gnd' ? 'ground' : undefined })));
  const famPrefix: Record<string, string> = { LS: '74LS', HC: '74HC', HCT: '74HCT' };
  C({
    type: chipComponentType(def.id),
    title: def.title,
    category: abstract ? 'logic' : 'chips',
    aliases: [def.id, def.kind, ...(abstract ? [] : [def.id.replace(/^74(LS|HCT|HC)/, '74'), def.id.replace(/^74(LS|HCT|HC)/, '')])],
    refPrefix: abstract ? 'G' : 'U',
    pins: pinsFn,
    params: abstract
      ? []
      : [
          {
            key: 'family',
            label: T('Логичка фамилија', 'Logic family'),
            kind: 'enum',
            default: def.family,
            options: variants.map((v) => ({ value: v, label: T(FAMILIES[v].title, FAMILIES[v].title) })),
          },
        ],
    symbol: (p) => {
      if (abstract) return isGate ? gateSymbol(def) : blockSymbol(def, pinsFn());
      const fam = String(p.family ?? def.family);
      const shown = famPrefix[fam] && /^74(LS|HCT|HC)/.test(def.id) ? def.id.replace(/^74(LS|HCT|HC)/, famPrefix[fam]) : def.id;
      return dipSymbol(pinsFn(), shown);
    },
    build(ctx, part, n) {
      const famId = (abstract ? 'IDEAL' : String(part.params.family ?? def.family)) as FamilyId;
      const fam = FAMILIES[famId] ?? FAMILIES[def.family];
      const pinNets = abstract
        ? def.pins.map((p) => ctx.node(n[p.name]))
        : def.pins.map((p) => ctx.node(n[String(p.num)]));
      ctx.add(part.id, new LogicChip(part.id, pinNets, { def, fam, startup: ctx.opts.startup, strict: ctx.opts.strict, circuit: ctx.circuit }));
    },
    fidelity: () => (abstract ? 'textbook' : 'approximation'),
    courses: def.kind === 'gate' || abstract ? ['LD'] : ['LD', 'DIE'],
    pkg: abstract ? undefined : { kind: 'dip', pins: def.pins.length, label: def.id },
    digital: true,
    description: def.notes,
  });
}

// ───────────── instruments (2D) ─────────────
C({
  type: 'meter.v',
  title: T('Волтметар', 'Voltmeter'),
  category: 'instruments',
  aliases: ['voltmeter', 'волтметар', 'V meter'],
  refPrefix: 'VM',
  pins: () => PINS2('+', '-', '+', '−'),
  params: [
    { key: 'mode', label: T('Режим', 'Mode'), kind: 'enum', default: 'DC', options: [{ value: 'DC', label: T('DC (средна вредност)', 'DC (mean)') }, { value: 'AC', label: T('AC (ефективна вредност)', 'AC (RMS)') }] },
    numParam('rin', 'Влезна отпорност (празно = идеален)', 'Input resistance (empty = ideal)', 'Ω', '', { gt: 0 }),
  ],
  symbol: () => ({ bbox: [-3, -1.6, 3, 1.6], paths: ['M-3 0H-1.5', 'M1.5 0H3'], circles: [[0, 0, 1.5]], texts: [{ x: 0, y: 0.5, t: 'V', size: 1.4, anchor: 'middle' }, { x: -2.3, y: -0.6, t: '+', size: 1 }] }),
  build(ctx, part, n) {
    if (part.params.rin !== '' && part.params.rin !== undefined) ctx.add(part.id, new Resistor(part.id, ctx.node(n['+']), ctx.node(n['-']), num(part, 'rin', 'Ω')));
  },
  fidelity: (p) => (p.rin ? 'approximation' : 'textbook'),
  courses: ['OET', 'MEP', 'E1'],
  instrument: true,
});
C({
  type: 'meter.a',
  title: T('Амперметар', 'Ammeter'),
  category: 'instruments',
  aliases: ['ammeter', 'амперметар', 'A meter', 'current'],
  refPrefix: 'AM',
  pins: () => PINS2('+', '-', '+', '−'),
  params: [
    { key: 'mode', label: T('Режим', 'Mode'), kind: 'enum', default: 'DC', options: [{ value: 'DC', label: T('DC', 'DC') }, { value: 'AC', label: T('AC (RMS)', 'AC (RMS)') }] },
    numParam('rsh', 'Внатрешна отпорност (0 = идеален)', 'Internal resistance (0 = ideal)', 'Ω', '0', { min: 0 }),
  ],
  symbol: () => ({ bbox: [-3, -1.6, 3, 1.6], paths: ['M-3 0H-1.5', 'M1.5 0H3'], circles: [[0, 0, 1.5]], texts: [{ x: 0, y: 0.5, t: 'A', size: 1.4, anchor: 'middle' }, { x: -2.3, y: -0.6, t: '+', size: 1 }] }),
  build(ctx, part, n) {
    ctx.add(part.id, new Ammeter(part.id, ctx.node(n['+']), ctx.node(n['-']), num(part, 'rsh', 'Ω', 0)));
  },
  fidelity: (p) => (Number(p.rsh) > 0 ? 'approximation' : 'textbook'),
  courses: ['OET', 'MEP'],
  instrument: true,
  description: T('Позитивна струја влегува во приклучокот „+“.', 'Positive current enters the “+” terminal.'),
});
C({
  type: 'meter.w',
  title: T('Ватметар', 'Wattmeter'),
  category: 'instruments',
  aliases: ['wattmeter', 'ватметар', 'power'],
  refPrefix: 'WM',
  pins: () => [
    { id: 'I+', name: 'I*', x: -3, y: 0 },
    { id: 'I-', name: 'I', x: 3, y: 0 },
    { id: 'V+', name: 'U*', x: -1, y: 3 },
    { id: 'V-', name: 'U', x: 1, y: 3 },
  ],
  params: [],
  symbol: () => ({
    bbox: [-3, -1.6, 3, 3],
    paths: ['M-3 0H-1.5', 'M1.5 0H3', 'M-1 3V1.1', 'M1 3V1.1'],
    circles: [[0, 0, 1.5]],
    texts: [{ x: 0, y: 0.5, t: 'W', size: 1.3, anchor: 'middle' }],
  }),
  build(ctx, part, n) {
    ctx.add(part.id, new Ammeter(part.id, ctx.node(n['I+']), ctx.node(n['I-'])));
  },
  fidelity: fixed('textbook'),
  courses: ['MEP', 'OEK'],
  instrument: true,
  description: T('Ја мери активната моќност P = (1/T)∫u·i dt; струјната намотка оди во серија, напонската паралелно.', 'Measures active power P = (1/T)∫u·i dt; current coil in series, voltage coil in parallel.'),
});
C({
  type: 'scope.probe',
  title: T('Сонда на осцилоскоп (канал)', 'Oscilloscope probe (channel)'),
  category: 'instruments',
  aliases: ['scope', 'осцилоскоп', 'probe', 'CH1', 'AI0'],
  refPrefix: 'CH',
  pins: () => [
    { id: 'S', name: '', x: 0, y: 0 },
    { id: 'R', name: '⏚', x: 2, y: 2 },
  ],
  params: [
    { key: 'channel', label: T('Канал', 'Channel'), kind: 'enum', default: 'CH0', options: ['CH0', 'CH1', 'CH2', 'CH3'].map((c) => ({ value: c, label: T(c, c) })) },
    { key: 'load', label: T('Оптоварување 1 MΩ', '1 MΩ loading'), kind: 'bool', default: false },
  ],
  symbol: (p) => ({
    bbox: [-0.5, -3, 3.6, 2.2],
    paths: ['M0 0L0.8 -1.6H3.4V-3H0.8V-1.6', 'M2 2V0.8'],
    texts: [{ x: 2.1, y: -1.95, t: String(p.channel), size: 0.9, anchor: 'middle' }],
  }),
  build(ctx, part, n) {
    if (part.params.load === true) ctx.add(part.id, new Resistor(part.id, ctx.node(n.S), ctx.node(n.R), 1e6));
  },
  fidelity: fixed('textbook'),
  courses: ['OET', 'OEK', 'E1', 'MEP', 'LD', 'DIE', 'E2'],
  instrument: true,
  description: T('Ја мери разликата меѓу врвот на сондата и референтниот приклучок (⏚). Неповрзан ⏚ значи маса.', 'Measures tip minus reference (⏚). An unconnected ⏚ means ground.'),
});
C({
  type: 'fgen',
  title: T('Генератор на функции (FGEN)', 'Function generator (FGEN)'),
  category: 'instruments',
  aliases: ['FGEN', 'function generator', 'генератор', 'функциски генератор', 'signal generator'],
  refPrefix: 'FG',
  pins: () => [
    { id: '+', name: 'FGEN', x: 0, y: -3 },
    { id: '-', name: 'GND', x: 0, y: 3 },
  ],
  params: [
    { key: 'shape', label: T('Бранова форма', 'Waveform'), kind: 'enum', default: 'sine', options: SHAPES.filter((s) => ['sine', 'square', 'triangle'].includes(s.value)) },
    numParam('freq', 'Фреквенција', 'Frequency', 'Hz', '1k', { gt: 0 }),
    numParam('vpp', 'Амплитуда (Vpp, од врв до врв)', 'Amplitude (Vpp, peak-to-peak)', 'V', '1', { min: 0 }),
    numParam('offset', 'DC офсет', 'DC offset', 'V', '0'),
    numParam('duty', 'Работен циклус', 'Duty cycle', '%', '50', { showIf: (p) => p.shape === 'square', min: 0, max: 100 }),
    { key: 'enabled', label: T('Излез вклучен', 'Output on'), kind: 'bool', default: true, live: true },
    numParam('zout', 'Излезна импеданса', 'Output impedance', 'Ω', '50', { min: 0 }),
  ],
  symbol: (p) =>
    circleSrc(['M-1 0C-0.6 -1.2 -0.2 -1.2 0 0C0.2 1.2 0.6 1.2 1 0'], [{ x: 1.9, y: -1.4, t: bool(p, 'enabled') ? 'FGEN' : 'FGEN (off)', size: 0.9 }]),
  label: (p) => `${p.vpp}Vpp ${p.freq}Hz`,
  build(ctx, part, n) {
    const vpp = num(part, 'vpp', 'V');
    const shape = str(part.params, 'shape', 'sine') as Waveform['shape'];
    const w: Waveform = {
      shape,
      amp: vpp / 2,
      offset: num(part, 'offset', 'V', 0),
      freq: num(part, 'freq', 'Hz'),
      phase: 0,
      duty: num(part, 'duty', '%', 50) / 100,
      acMag: 1,
      acPhase: 0,
      enabled: part.params.enabled === undefined ? true : bool(part.params, 'enabled'),
    };
    ctx.add(part.id, new VoltageSource(part.id, ctx.node(n['+']), ctx.node(n['-']), w, num(part, 'zout', 'Ω', 50)));
  },
  fidelity: fixed('approximation'),
  courses: ['E1', 'MEP', 'LD', 'DIE', 'E2', 'OEK'],
  instrument: true,
  description: T(
    'Модел: идеален извор со 50 Ω излезна импеданса; поставката е амплитуда во празен од (open-circuit), од врв до врв.',
    'Model: ideal source with 50 Ω output impedance; the setting is open-circuit peak-to-peak amplitude.',
  ),
});
C({
  type: 'vps',
  title: T('Променливо напојување (VPS ±12 V)', 'Variable power supply (VPS ±12 V)'),
  category: 'instruments',
  aliases: ['VPS', 'SUPPLY+', 'SUPPLY-', 'напојување', 'power supply'],
  refPrefix: 'VPS',
  pins: () => [
    { id: '+', name: 'SUPPLY+', x: 4, y: -2 },
    { id: 'G', name: 'GROUND', x: 4, y: 0 },
    { id: '-', name: 'SUPPLY−', x: 4, y: 2 },
  ],
  params: [
    numParam('vpos', 'SUPPLY+ (0…+12 V)', 'SUPPLY+ (0…+12 V)', 'V', '5', { min: 0, max: 12 }),
    numParam('vneg', 'SUPPLY− (−12…0 V)', 'SUPPLY− (−12…0 V)', 'V', '-5', { min: -12, max: 0 }),
    { key: 'enabled', label: T('Вклучено', 'On'), kind: 'bool', default: true, live: true },
  ],
  symbol: (p) => ({
    bbox: [-3, -3, 4, 3],
    paths: ['M-3 -3H2V3H-3Z', 'M2 -2H4', 'M2 0H4', 'M2 2H4'],
    texts: [
      { x: -0.5, y: -0.6, t: 'VPS', size: 1, anchor: 'middle' },
      { x: -0.5, y: 0.8, t: `${p.vpos}/${p.vneg}`, size: 0.8, anchor: 'middle' },
    ],
  }),
  build(ctx, part, n) {
    const on = part.params.enabled === undefined ? true : bool(part.params, 'enabled');
    const vp = Math.min(12, Math.max(0, num(part, 'vpos', 'V')));
    const vn = Math.max(-12, Math.min(0, num(part, 'vneg', 'V')));
    const g = ctx.node(n.G);
    ctx.add(part.id, new VoltageSource(`${part.id}.p`, ctx.node(n['+']), g, { shape: 'dc', offset: on ? vp : 0, amp: 0, freq: 0, phase: 0, duty: 0.5 }, 0.05));
    ctx.add(part.id, new VoltageSource(`${part.id}.n`, ctx.node(n['-']), g, { shape: 'dc', offset: on ? vn : 0, amp: 0, freq: 0, phase: 0, duty: 0.5 }, 0.05));
  },
  fidelity: fixed('approximation'),
  courses: ['E1', 'LD', 'DIE', 'E2', 'MEP'],
  instrument: true,
});
C({
  type: 'dmm',
  title: T('Дигитален мултиметар (DMM)', 'Digital multimeter (DMM)'),
  category: 'instruments',
  aliases: ['DMM', 'multimeter', 'мултиметар', 'ohmmeter', 'омметар'],
  refPrefix: 'DMM',
  pins: () => [
    { id: 'V', name: 'VΩ', x: -2, y: 3 },
    { id: 'COM', name: 'COM', x: 0, y: 3 },
    { id: 'A', name: 'A', x: 2, y: 3 },
  ],
  params: [
    {
      key: 'mode',
      label: T('Функција', 'Function'),
      kind: 'enum',
      default: 'DCV',
      options: [
        { value: 'DCV', label: T('V⎓ (DC напон)', 'V⎓ (DC voltage)') },
        { value: 'ACV', label: T('V~ (AC напон, RMS)', 'V~ (AC voltage, RMS)') },
        { value: 'DCA', label: T('A⎓ (DC струја)', 'A⎓ (DC current)') },
        { value: 'ACA', label: T('A~ (AC струја, RMS)', 'A~ (AC current, RMS)') },
        { value: 'OHM', label: T('Ω (отпорност)', 'Ω (resistance)') },
        { value: 'DIODE', label: T('Тест на диода', 'Diode test') },
      ],
      live: true,
    },
    { key: 'loading', label: T('Влезна отпорност 10 MΩ', 'Input resistance 10 MΩ'), kind: 'bool', default: true },
  ],
  symbol: (p) => ({
    bbox: [-3, -3, 3, 3],
    paths: ['M-3 -3H3V2H-3Z', 'M-2 2V3', 'M0 2V3', 'M2 2V3', 'M-2.2 -2.3H2.2V-0.6H-2.2Z'],
    texts: [{ x: 0, y: -1.1, t: String(p.mode), size: 0.9, anchor: 'middle' }],
  }),
  build(ctx, part, n) {
    const mode = str(part.params, 'mode', 'DCV');
    if (mode === 'DCA' || mode === 'ACA') ctx.add(part.id, new Ammeter(part.id, ctx.node(n.A), ctx.node(n.COM), 0.1));
    else if ((mode === 'DCV' || mode === 'ACV') && part.params.loading !== false)
      ctx.add(part.id, new Resistor(part.id, ctx.node(n.V), ctx.node(n.COM), 10e6));
  },
  fidelity: fixed('approximation'),
  courses: ['OET', 'MEP', 'E1'],
  instrument: true,
  description: T(
    'V/Ω мерење: VΩ и COM. Струја: A и COM (во серија, шант 0,1 Ω). Ω и тест на диода се пресметуваат со посебна анализа на ненапојувано коло.',
    'V/Ω: VΩ and COM. Current: A and COM (in series, 0.1 Ω shunt). Ω and diode test use a separate analysis of the unpowered circuit.',
  ),
});

/** no prototype: a type read from a file (`toString`, `constructor`) is found only when it is a component */
export const COMPONENT_BY_TYPE: Record<string, ComponentDef> = Object.assign(Object.create(null), Object.fromEntries(COMPONENTS.map((c) => [c.type, c])));

export function getComponent(type: string): ComponentDef {
  const c = COMPONENT_BY_TYPE[type];
  if (!c) throw new Error(`Unknown component type ${type}`);
  return c;
}

export function defaultParams(def: ComponentDef): Record<string, ParamValue> {
  const p: Record<string, ParamValue> = {};
  for (const d of def.params) p[d.key] = d.default;
  return p;
}
