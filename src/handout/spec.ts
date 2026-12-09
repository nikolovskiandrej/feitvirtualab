// The editable middle layer between a handout and an exercise: a flat list of typed fields, each with its
// value, where it came from in the PDF and whether it still needs the student's attention. A template proposes
// the fields from the analysis; the review edits them; the builder turns them into exercise JSON.
import type { Tr } from '../catalog/types';
import { CHIPS } from '../catalog/chips';
import { LESSON_BY_ID } from '../lessons/library';
import type { Exercise } from '../lessons/schema';
import { BJT_MODELS as CAT_BJT } from '../catalog/models';
import type { Analysis, EnvId, Found } from './analyze';
import { chipFn, chipType } from './analyze';
import type { SourceSpot } from './types';

export type TemplateId = 'ld-logic' | 'ld-guided' | 'e1-bjt' | 'notes';
export type FieldStatus = 'ok' | 'review' | 'missing' | 'confirmed' | 'edited';
export type FieldValue = string | number | boolean | null;

export interface Field {
  key: string;
  group: 'meta' | 'env' | 'parts' | 'tasks' | 'settings' | 'expected';
  label: Tr;
  type: 'text' | 'number' | 'choice' | 'bool' | 'expr';
  value: FieldValue;
  unit?: string;
  options?: Array<{ value: string; label: Tr }>;
  required?: boolean;
  status: FieldStatus;
  why?: Tr;
  src: SourceSpot[];
  /** task the field belongs to (fields of excluded tasks are not required) */
  task?: string;
  min?: number;
  max?: number;
  hint?: Tr;
}

export interface TaskPlan {
  id: string;
  kind: 'gate-table' | 'function' | 'waveform' | 'bjt-bias' | 'bjt-amp' | 'info';
  title: Tr;
  text: string;
  src: SourceSpot[];
  /** home preparation (simulation) */
  prep: boolean;
}

export interface DraftSpec {
  template: TemplateId;
  fields: Field[];
  tasks: TaskPlan[];
}

const T = (mk: string, en: string): Tr => ({ mk, en });

const status = <T>(f: Found<T> | undefined, required = false): FieldStatus => {
  if (!f || f.value === null || f.value === undefined || f.value === '') return required ? 'missing' : 'ok';
  return f.flag || f.confidence === 'low' ? 'review' : 'ok';
};

export function field(spec: DraftSpec, key: string): Field | undefined {
  return spec.fields.find((f) => f.key === key);
}
export function val<T extends FieldValue>(spec: DraftSpec, key: string, dflt: T): T {
  const f = field(spec, key);
  return f && f.value !== null && f.value !== '' ? (f.value as T) : dflt;
}
/** a yes/no field */
export const flag = (spec: DraftSpec, key: string, dflt: boolean): boolean => val<FieldValue>(spec, key, dflt) === true;
/** a task is built unless its include switch is off */
export const included = (spec: DraftSpec, task: string): boolean => val<FieldValue>(spec, `task.${task}.include`, true) !== false;

/** set a field from the review; the field is marked as edited (or confirmed when the value is unchanged) */
export function setField(spec: DraftSpec, key: string, value: FieldValue): DraftSpec {
  return {
    ...spec,
    fields: spec.fields.map((f) => (f.key === key ? { ...f, value, status: value === null || value === '' ? (f.required ? 'missing' : 'edited') : value === f.value ? 'confirmed' : 'edited' } : f)),
  };
}
export function confirmField(spec: DraftSpec, key: string): DraftSpec {
  return { ...spec, fields: spec.fields.map((f) => (f.key === key && f.value !== null && f.value !== '' ? { ...f, status: 'confirmed' } : f)) };
}

export const ENV_OPTIONS: Array<{ value: EnvId; label: Tr }> = [
  { value: 'ni-elvis-2plus', label: T('NI ELVIS II+ (плоча за прототипови со VPS, DIO, LED, AI)', 'NI ELVIS II+ (prototyping board with VPS, DIO, LEDs, AI)') },
  { value: 'breadboard-830', label: T('Протоборд 830 со лабораториски инструменти', 'Breadboard 830 with bench instruments') },
  { value: '2d', label: T('2D шема (симулација)', '2D schematic (simulation)') },
  { value: 'arduino', label: T('Arduino Uno', 'Arduino Uno') },
  { value: 'pico', label: T('Raspberry Pi Pico', 'Raspberry Pi Pico') },
];

const GATE_CHIPS = CHIPS.filter((c) => c.kind === 'gates' && !c.abstract).map((c) => ({ value: `ic.${c.id}`, label: T(`${c.id} — ${c.title.mk}`, `${c.id} — ${c.title.en}`) }));
/** the NPN models the simulator has; a handout transistor outside the list maps to the closest one, flagged */
const BJT_OPTIONS = CAT_BJT.filter((m) => m.params.type === 'npn').map((m) => ({ value: m.id, label: m.title }));
export function bjtModel(name: string | null | undefined): { id: string | null; note?: Tr } {
  if (!name) return { id: null };
  const n = name.toUpperCase().replace(/\s+/g, '');
  if (BJT_OPTIONS.some((o) => o.value === n)) return { id: n };
  // BC107/108/109/547/548/549: hFE group letter B or C; 2N2222/2N3904 small-signal NPN
  const grp = /^BC(10[789]|54[789])([ABC])?/.exec(n);
  const id = grp ? (grp[2] === 'B' || grp[2] === 'A' ? 'BC109B' : 'BC109C') : /^2N(2222|3904)/.test(n) ? '2N3904' : null;
  if (!id) return { id: null, note: T(`Транзисторот „${name}“ го нема во симулаторот: изберете модел.`, `Transistor “${name}” is not in the simulator: choose a model.`) };
  return { id, note: T(`Во симулацијата „${name}“ се заменува со ${id} (иста намена, слично β). Потврдете.`, `In the simulation “${name}” is replaced by ${id} (same purpose, similar β). Confirm.`) };
}

const meta = (a: Analysis, subject: string): Field[] => [
  { key: 'meta.title', group: 'meta', label: T('Наслов', 'Title'), type: 'text', value: a.title.value, required: true, status: status(a.title, true), why: a.title.flag, src: a.title.src },
  { key: 'meta.number', group: 'meta', label: T('Број на вежба', 'Exercise number'), type: 'text', value: a.labNo.value ? `ЛВ ${a.labNo.value}` : null, status: status(a.labNo), why: a.labNo.flag, src: a.labNo.src },
  {
    key: 'meta.subject',
    group: 'meta',
    label: T('Предмет', 'Course'),
    type: 'choice',
    value: subject,
    options: ['LD', 'E1', 'OET', 'OEK', 'MEP', 'DIE', 'E2'].map((s) => ({ value: s, label: T(s, s) })),
    required: true,
    status: status(a.course, true),
    why: a.course.flag,
    src: a.course.src,
  },
  {
    key: 'env.board',
    group: 'env',
    label: T('Работна околина', 'Environment'),
    type: 'choice',
    value: a.env.value,
    options: ENV_OPTIONS,
    required: true,
    status: status(a.env, true),
    why: a.env.flag ?? (a.env.reasons.length ? T(`Докази: ${[...new Set(a.env.reasons.map((r) => r.text))].slice(0, 6).join(', ')}`, `Evidence: ${[...new Set(a.env.reasons.map((r) => r.text))].slice(0, 6).join(', ')}`) : undefined),
    src: a.env.src,
  },
];

const include = (id: string, label: Tr, src: SourceSpot[], on = true): Field => ({ key: `task.${id}.include`, group: 'tasks', label, type: 'bool', value: on, status: 'ok', src, task: id });

// ───────────── Logic design (NI ELVIS) ─────────────

function proposeLd(a: Analysis): DraftSpec {
  const fields: Field[] = meta(a, a.course.value ?? 'LD');
  const tasks: TaskPlan[] = [];
  // chips: one field per listed chip (the type is a choice; conflicts are flagged)
  a.chips.forEach((c, k) => {
    fields.push({
      key: `chip.${k}`,
      group: 'parts',
      label: T(`Интегрирано коло ${c.value.text}${c.value.described ? ` (${c.value.described})` : ''}`, `IC ${c.value.text}${c.value.described ? ` (${c.value.described})` : ''}`),
      type: 'choice',
      value: c.value.type,
      options: c.value.type && !GATE_CHIPS.some((o) => o.value === c.value.type) ? [{ value: c.value.type, label: T(c.value.type.slice(3), c.value.type.slice(3)) }, ...GATE_CHIPS] : GATE_CHIPS,
      required: true,
      status: status(c, true),
      why: c.flag,
      src: c.src,
    });
  });
  const chipOf = (text: string): number => a.chips.findIndex((c) => c.value.text === text || c.value.type === chipType(text));
  const gateChipIn = (t: string): number => {
    const named = a.chips.findIndex((c) => c.value.fn && t.includes(c.value.text));
    return named >= 0 ? named : a.chips.findIndex((c) => c.value.fn);
  };
  const R = a.looseR[0];
  for (const tk of a.tasks) {
    const t = tk.value;
    if (t.prep) {
      tasks.push({ id: t.id, kind: 'info', title: T(`Подготовка ${t.id}`, `Preparation ${t.id}`), text: t.text, src: tk.src, prep: true });
      continue;
    }
    const exprs = a.exprs.filter((e) => e.value.task === t.id);
    const table = a.tables.find((x) => x.value.task === t.id);
    const fgs = a.fg.filter((f) => f.value.task.split('#')[0] === t.id);
    if (exprs.length) {
      exprs.forEach((e, k) => {
        const id = k ? `${t.id}#${k}` : t.id;
        const load = /отпорник\S*\s+и\s+диод|диода(та)?\s+како/i.test(t.text);
        tasks.push({ id, kind: 'function', title: T(`Задача ${t.id}: функција ${e.value.out} = ${e.value.text}`, `Task ${t.id}: function ${e.value.out} = ${e.value.text}`), text: t.text, src: e.src, prep: false });
        fields.push(include(id, T(`Задача ${t.id}: реализација на ${e.value.out} = ${e.value.text}`, `Task ${t.id}: realise ${e.value.out} = ${e.value.text}`), e.src));
        fields.push({ key: `task.${id}.expr`, group: 'tasks', label: T('Логичка функција', 'Logic function'), type: 'expr', value: e.value.text, required: true, status: status(e, true), why: e.flag, src: e.src, task: id });
        const allowed = e.value.chips.length ? e.value.chips : a.chips.filter((c) => c.value.fn).map((c) => c.value.text);
        fields.push({
          key: `task.${id}.chips`,
          group: 'tasks',
          label: T('Дозволени интегрирани кола', 'Allowed ICs'),
          type: 'text',
          value: allowed.join(', '),
          required: true,
          status: e.value.chips.length ? 'ok' : 'review',
          why: e.value.chips.length ? undefined : T('Изворот не ги наведува колата за оваа задача; предлог: сите од листата компоненти.', 'The handout does not name the ICs for this task; suggested: all listed components.'),
          src: e.src,
          task: id,
        });
        fields.push({ key: `task.${id}.load`, group: 'tasks', label: T('Излез на отпорник + LED (како Слика 1б)', 'Output to resistor + LED (as Fig. 1b)'), type: 'bool', value: load, status: 'ok', src: e.src, task: id, hint: T('Инаку излезот се води на LED0 од плочата.', 'Otherwise the output goes to the board LED0.') });
        fields.push({
          key: `task.${id}.table`,
          group: 'tasks',
          label: T('Пополнување табела со мерења', 'Fill in a table by measurement'),
          type: 'bool',
          value: !!table || /таблица\S*\s+на\s+вистинитост/i.test(t.text),
          status: 'ok',
          src: table?.src ?? e.src,
          task: id,
        });
      });
      continue;
    }
    if (table) {
      const ci = gateChipIn(t.text);
      tasks.push({ id: t.id, kind: 'gate-table', title: T(`Задача ${t.id}: таблица на вистинитост на порта`, `Task ${t.id}: gate truth table`), text: t.text, src: tk.src, prep: false });
      fields.push(include(t.id, T(`Задача ${t.id}: ${table.value.caption}`, `Task ${t.id}: ${table.value.caption}`), table.src));
      fields.push({ key: `task.${t.id}.chip`, group: 'tasks', label: T('Коло за задачата', 'IC for the task'), type: 'choice', value: ci >= 0 ? `chip.${ci}` : null, options: a.chips.map((c, k) => ({ value: `chip.${k}`, label: T(c.value.text, c.value.text) })), required: true, status: ci >= 0 ? 'ok' : 'missing', src: tk.src, task: t.id });
      const rows = table.value.rows.filter((r) => r.length >= 2).map((r) => r.slice(0, 2).map((v) => (v >= 2.5 ? 5 : 0)).join(' '));
      fields.push({ key: `task.${t.id}.rows`, group: 'tasks', label: T('Влезни комбинации (VA VB во V)', 'Input combinations (VA VB in V)'), type: 'text', value: rows.join('; '), required: true, status: rows.length ? 'ok' : 'missing', src: table.src, task: t.id });
      const load = /оптоварен|отпорник\S*\s+и\s+диод/i.test(t.text);
      fields.push({ key: `task.${t.id}.load`, group: 'tasks', label: T('Второ мерење со товар (отпорник + LED)', 'Second measurement with a load (resistor + LED)'), type: 'bool', value: load, status: 'ok', src: tk.src, task: t.id });
      fields.push({ key: `task.${t.id}.R`, group: 'parts', label: T('Отпорник во серија со LED', 'Resistor in series with the LED'), type: 'number', unit: 'Ω', value: R?.value ?? 220, min: 100, max: 2000, status: R ? status(R) : 'review', why: R?.flag ?? T('Вредноста не е во текстот; предлог 220 Ω.', 'The value is not in the text; suggested 220 Ω.'), src: R?.src ?? [], task: t.id });
      continue;
    }
    if (fgs.length) {
      fgs.forEach((f, k) => {
        const id = k ? `${t.id}#${k}` : t.id;
        const fv = f.value;
        tasks.push({ id, kind: 'waveform', title: T(`Задача ${t.id}${k ? ` (${'бвг'[k - 1]})` : ''}: временски дијаграми`, `Task ${t.id}${k ? ` (${'bcd'[k - 1]})` : ''}: waveforms`), text: t.text, src: f.src, prep: false });
        fields.push(include(id, T(`Задача ${t.id}${k ? ` (${'бвг'[k - 1]})` : ''}: функциски генератор и осцилоскоп`, `Task ${t.id}${k ? ` (${'bcd'[k - 1]})` : ''}: generator and scope`), f.src));
        const shapeOpts = [
          { value: 'square', label: T('правоаголен', 'square') },
          { value: 'triangle', label: T('триаголен', 'triangle') },
          { value: 'sine', label: T('синусен', 'sine') },
        ];
        fields.push({ key: `task.${id}.shape`, group: 'settings', label: T('Облик на сигналот', 'Waveform'), type: 'choice', value: fv.shape ?? null, options: shapeOpts, required: true, status: fv.shape ? status(f) : 'missing', why: f.flag, src: f.src, task: id });
        fields.push({ key: `task.${id}.freq`, group: 'settings', label: T('Фреквенција', 'Frequency'), type: 'number', unit: 'Hz', value: fv.freq ?? null, min: 0.1, max: 1e6, required: true, status: fv.freq !== undefined ? 'ok' : 'missing', src: f.src, task: id });
        fields.push({ key: `task.${id}.vpp`, group: 'settings', label: T('Амплитуда врв-до-врв', 'Peak-to-peak amplitude'), type: 'number', unit: 'V', value: fv.vpp ?? null, min: 0.01, max: 20, required: true, status: fv.vpp !== undefined ? 'ok' : 'missing', src: f.src, task: id });
        fields.push({ key: `task.${id}.offset`, group: 'settings', label: T('DC offset', 'DC offset'), type: 'number', unit: 'V', value: fv.offset ?? 0, min: -5, max: 5, status: fv.offset !== undefined ? 'ok' : 'review', why: fv.offset !== undefined ? undefined : T('Офсетот не е наведен; предлог 0 V.', 'The offset is not given; suggested 0 V.'), src: f.src, task: id });
        if (k === 0) {
          const ci = gateChipIn(t.text);
          fields.push({ key: `task.${id}.chip`, group: 'tasks', label: T('Порта меѓу генераторот и осцилоскопот', 'Gate between the generator and the scope'), type: 'choice', value: ci >= 0 ? `chip.${ci}` : null, options: a.chips.map((c, j) => ({ value: `chip.${j}`, label: T(c.value.text, c.value.text) })), required: true, status: ci >= 0 ? 'review' : 'missing', why: T(`Поврзувањето е само на слика${t.figures.length ? ` (Слика ${t.figures.join(', ')})` : ''}: предлог — генераторот на едниот влез на портата, другиот влез на 5 V (порта како инвертор), AI0 на влезот и AI1 на излезот. Проверете ја сликата.`, `The wiring is only in a figure${t.figures.length ? ` (Figure ${t.figures.join(', ')})` : ''}: suggested — the generator on one gate input, the other input at 5 V (gate as an inverter), AI0 on the input and AI1 on the output. Check the figure.`), src: tk.src, task: id });
        }
      });
      continue;
    }
    tasks.push({ id: t.id, kind: 'info', title: T(`Задача ${t.id}`, `Task ${t.id}`), text: t.text, src: tk.src, prep: false });
    fields.push(include(t.id, T(`Задача ${t.id}: само текст (без автоматска проверка)`, `Task ${t.id}: text only (no automatic check)`), tk.src, true));
  }
  return { template: 'ld-logic', fields, tasks };
}

// ───────────── Electronics 1: BJT bias / common-emitter amplifier ─────────────

function proposeBjt(a: Analysis): DraftSpec {
  const fields: Field[] = meta(a, a.course.value ?? 'E1');
  const tasks: TaskPlan[] = [];
  const v = (name: string) => a.values.find((x) => x.value.name === name);
  const num = (name: string, label: Tr, unit: string, required: boolean, min: number, max: number) => {
    const f = v(name);
    fields.push({ key: `part.${name}`, group: 'parts', label, type: 'number', unit, value: typeof f?.value.value === 'number' ? f.value.value : null, required, min, max, status: status(f, required), why: f?.flag ?? (f ? undefined : T(`${name} не е најден во текстот — внесете ја вредноста од шемата.`, `${name} was not found in the text — enter the value from the schematic.`)), src: f?.src ?? [] });
  };
  num('R1', T('R1 (од VCC до базата)', 'R1 (VCC to base)'), 'Ω', true, 100, 1e7);
  num('R2', T('R2 (од базата до маса)', 'R2 (base to ground)'), 'Ω', true, 100, 1e7);
  num('RC', T('RC (колекторски)', 'RC (collector)'), 'Ω', true, 10, 1e6);
  num('RE', T('RE (емитерски)', 'RE (emitter)'), 'Ω', true, 1, 1e5);
  num('VCC', T('Напон на напојување VCC', 'Supply voltage VCC'), 'V', true, 1, 30);
  const tq = a.values.find((x) => x.value.kind === 'Q');
  const bm = bjtModel(typeof tq?.value.value === 'string' ? tq.value.value : null);
  fields.push({ key: 'part.T', group: 'parts', label: T('Транзистор', 'Transistor'), type: 'choice', value: bm.id, options: BJT_OPTIONS, required: true, status: !bm.id ? 'missing' : bm.note ? 'review' : status(tq, true), why: bm.note ?? tq?.flag, src: tq?.src ?? [] });
  const amp = a.tasks.find((t) => !t.value.prep && /засилување/i.test(t.value.text) && a.fg.some((f) => f.value.task.split('#')[0] === t.value.id));
  num('CS1', T('CS1 (влезен спрежен кондензатор)', 'CS1 (input coupling capacitor)'), 'F', !!amp, 1e-9, 1e-2);
  num('CS2', T('CS2 (излезен спрежен кондензатор)', 'CS2 (output coupling capacitor)'), 'F', !!amp, 1e-9, 1e-2);
  for (const tk of a.tasks) {
    const t = tk.value;
    if (t.prep) {
      tasks.push({ id: t.id, kind: 'info', title: T(`Подготовка ${t.id}`, `Preparation ${t.id}`), text: t.text, src: tk.src, prep: true });
      continue;
    }
    if (amp && t.id === amp.value.id) {
      const f = a.fg.find((x) => x.value.task.split('#')[0] === t.id)!;
      tasks.push({ id: t.id, kind: 'bjt-amp', title: T(`Задача ${t.id}: засилување на средни фреквенции`, `Task ${t.id}: mid-band gain`), text: t.text, src: tk.src, prep: false });
      fields.push(include(t.id, T(`Задача ${t.id}: засилување (генератор + осцилоскоп)`, `Task ${t.id}: gain (generator + scope)`), f.src));
      fields.push({ key: `task.${t.id}.amp`, group: 'settings', label: T('Влезен напон Vi', 'Input voltage Vi'), type: 'number', unit: 'V', value: f.value.amp ?? (f.value.vpp !== undefined ? f.value.vpp / 2 : null), min: 0.001, max: 5, required: true, status: status(f, true), why: f.flag, src: f.src, task: t.id });
      fields.push({
        key: `task.${t.id}.ampKind`,
        group: 'settings',
        label: T('Vi е', 'Vi is'),
        type: 'choice',
        value: 'peak',
        options: [
          { value: 'peak', label: T('амплитуда (врвна вредност)', 'amplitude (peak)') },
          { value: 'pp', label: T('врв-до-врв', 'peak-to-peak') },
          { value: 'rms', label: T('ефективна вредност', 'RMS') },
        ],
        status: 'review',
        why: T('Изворот не кажува каква вредност е Vi; предлог: амплитуда.', 'The handout does not say what kind of value Vi is; suggested: amplitude.'),
        src: f.src,
        task: t.id,
      });
      fields.push({ key: `task.${t.id}.freq`, group: 'settings', label: T('Фреквенција', 'Frequency'), type: 'number', unit: 'Hz', value: f.value.freq ?? null, min: 1, max: 1e6, required: true, status: f.value.freq !== undefined ? 'ok' : 'missing', src: f.src, task: t.id });
      continue;
    }
    const q = a.quantities.filter((x) => x.src.some((s) => s.page >= t.page));
    if (q.length || /работна\s+точка|еднонасочн/i.test(t.text)) {
      tasks.push({ id: t.id, kind: 'bjt-bias', title: T(`Задача ${t.id}: еднонасочна работна точка`, `Task ${t.id}: DC operating point`), text: t.text, src: tk.src, prep: false });
      fields.push(include(t.id, T(`Задача ${t.id}: мерење на потенцијалите со DMM и пресметки`, `Task ${t.id}: DMM potentials and calculations`), tk.src));
      continue;
    }
    tasks.push({ id: t.id, kind: 'info', title: T(`Задача ${t.id}`, `Task ${t.id}`), text: t.text, src: tk.src, prep: false });
    fields.push(include(t.id, T(`Задача ${t.id}: само текст (без автоматска проверка)`, `Task ${t.id}: text only (no automatic check)`), tk.src));
  }
  // quantities: measured ones become DMM steps, computed ones numeric questions (formula editable)
  for (const q of a.quantities) {
    const k = `q.${q.value.name}`;
    if (q.value.how === 'measure')
      fields.push({ key: `${k}.measure`, group: 'expected', label: T(`Се мери: ${q.value.name}${q.value.unit ? ` [${q.value.unit}]` : ''}`, `Measured: ${q.value.name}${q.value.unit ? ` [${q.value.unit}]` : ''}`), type: 'bool', value: true, status: status(q), why: q.flag, src: q.src });
    else
      fields.push({ key: `${k}.formula`, group: 'expected', label: T(`Се пресметува: ${q.value.name}${q.value.unit ? ` [${q.value.unit}]` : ''}`, `Computed: ${q.value.name}${q.value.unit ? ` [${q.value.unit}]` : ''}`), type: 'text', value: q.flag ? suggestFormula(q.value.name) ?? q.value.formula ?? '' : (q.value.formula ?? suggestFormula(q.value.name) ?? ''), status: q.flag ? 'review' : q.value.formula ? 'ok' : 'review', why: q.flag ?? (q.value.formula ? undefined : T('Формулата не е напишана во изворот; предлог од стандардната дефиниција.', 'The formula is not written in the handout; suggested from the standard definition.')), src: q.src, hint: q.flag && q.value.formula ? T(`Во изворот: ${q.value.formula}`, `In the handout: ${q.value.formula}`) : undefined });
  }
  return { template: 'e1-bjt', fields, tasks };
}

/** standard definitions for quantities a handout lists without a formula */
export function suggestFormula(name: string): string | null {
  const m: Record<string, string> = {
    VCE: 'VC - VE',
    VBE: 'VB - VE',
    VCB: 'VC - VB',
    IR1: '(VCC - VB) / R1',
    IR2: 'VB / R2',
    IB: '(VCC - VB) / R1 - VB / R2',
    IC: '(VCC - VC) / RC',
    IE: 'VE / RE',
    'β': 'IC / IB',
    hie: 'VT / IB',
    Vo: 'Vo',
    Av: 'Vo / Vi',
    'Av(dB)': '20 * log10(abs(Vo / Vi))',
  };
  return m[name] ?? null;
}

// ───────────── Logic design: a lab the built-in library already guides ─────────────

/** value of the guided-lab field that keeps only the handout text */
export const GUIDED_NOTES = 'notes';

export interface GuidedMatch {
  lesson: Exercise;
  /** ICs of the handout that the guided lab does not use, and ICs of the guided lab the handout does not name */
  extra: string[];
  missing: string[];
}

/** the built-in guided lab for this handout: same course and lab number and at least one shared IC. Handouts made
 *  only of gates stay with the gate builder, which builds the lab from the handout's own values. */
export function guidedLesson(a: Analysis): GuidedMatch | null {
  if (a.course.value !== 'LD' || !a.labNo.value) return null;
  const lesson = LESSON_BY_ID[`ld-${Number(a.labNo.value)}`];
  if (!lesson?.inventory?.length) return null;
  // ICs only: resistors, switches and displays are not named the same way in every handout
  const types = new Set(lesson.inventory.map((i) => i.type).filter((t) => t.startsWith('ic.')));
  const chips = [...new Set(a.chips.map((c) => c.value.type).filter((t): t is string => !!t))];
  if (!chips.some((t) => types.has(t)) || chips.every((t) => chipFn(t))) return null;
  return { lesson, extra: chips.filter((t) => !types.has(t)), missing: [...types].filter((t) => !chips.includes(t)) };
}

const chipNames = (types: string[]): string => types.map((t) => t.replace(/^ic\./, '')).join(', ');

function proposeGuided(a: Analysis, m: GuidedMatch): DraftSpec {
  const fields = meta(a, 'LD');
  const L = m.lesson;
  const board = L.board ?? 'ni-elvis-2plus';
  const env = fields.find((f) => f.key === 'env.board')!;
  if (env.value !== board) Object.assign(env, { value: board, status: 'review', why: T('Водената вежба се изведува на NI ELVIS II+ (VPS, DIO, LED, FGEN, AI).', 'The guided lab runs on the NI ELVIS II+ (VPS, DIO, LEDs, FGEN, AI).') });
  const n = L.steps.length;
  const ics = (L.inventory ?? []).map((i) => i.type).filter((t) => t.startsWith('ic.'));
  const same = !m.extra.length && !m.missing.length;
  const diff = [m.extra.length ? T(`Во упатството, а не во водената вежба: ${chipNames(m.extra)}.`, `In the handout but not in the guided lab: ${chipNames(m.extra)}.`) : null, m.missing.length ? T(`Во водената вежба, а не именувани во упатството: ${chipNames(m.missing)}.`, `In the guided lab but not named in the handout: ${chipNames(m.missing)}.`) : null].filter((x): x is Tr => !!x);
  fields.push({
    key: 'guided.lesson',
    group: 'env',
    label: T('Водена вежба (чекори, „Покажи ми“, проверки)', 'Guided lab (steps, “Show me”, checks)'),
    type: 'choice',
    value: L.id,
    options: [
      { value: L.id, label: T(`${L.number ?? L.id} — ${L.title.mk} (${n} чекори)`, `${L.number ?? L.id} — ${L.title.en} (${n} steps)`) },
      { value: GUIDED_NOTES, label: T('Само текстот на упатството (без проверки)', 'Only the handout text (no checks)') },
    ],
    required: true,
    status: same ? 'ok' : 'review',
    why: T(
      `Препознаена е вежбата ${L.number ?? L.id} (${chipNames(ics)}). Платформата ја води чекор по чекор: ${n} чекори со „Покажи ми“, автоматски проверки од симулаторот и врски „стр. N“ кон вашиот PDF.${diff.length ? ` ${diff.map((d) => d.mk).join(' ')} Споредете со упатството.` : ''}`,
      `Recognised as lab ${L.number ?? L.id} (${chipNames(ics)}). The platform guides it step by step: ${n} steps with “Show me”, automatic checks from the simulator and “p. N” links into your PDF.${diff.length ? ` ${diff.map((d) => d.en).join(' ')} Compare with the handout.` : ''}`,
    ),
    src: a.chips.flatMap((c) => c.src).slice(0, 3),
  });
  // the handout's tasks, for the review (the guided lab brings its own steps)
  const textOf = (id: string) => a.tasks.find((t) => t.value.id === id || t.value.id.split('.').pop() === id);
  const tasks: TaskPlan[] = a.heads.length
    ? a.heads.map((h) => {
        const t = textOf(h.value);
        return { id: h.value, kind: 'info' as const, title: T(`Задача ${h.value}`, `Task ${h.value}`), text: t?.value.text ?? h.src[0]?.text ?? '', src: h.src, prep: false };
      })
    : dedupe(a.tasks).map((tk) => ({ id: tk.value.id, kind: 'info' as const, title: T(`Задача ${tk.value.id}`, `Task ${tk.value.id}`), text: tk.value.text, src: tk.src, prep: tk.value.prep }));
  return { template: 'ld-guided', fields, tasks };
}

// ───────────── fallback ─────────────

/** a handout may number its home and lab tasks from 1 each: later repeats get “(2)”, “(3)” so every id is unique */
function dedupe(ts: Analysis['tasks']): Analysis['tasks'] {
  const seen = new Map<string, number>();
  return ts.map((t) => {
    const k = (seen.get(t.value.id) ?? 0) + 1;
    seen.set(t.value.id, k);
    return k === 1 ? t : { ...t, value: { ...t.value, id: `${t.value.id} (${k})` } };
  });
}

function proposeNotes(a: Analysis): DraftSpec {
  const fields = meta(a, a.course.value ?? 'OET');
  const tasks: TaskPlan[] = dedupe(a.tasks).map((tk) => ({ id: tk.value.id, kind: 'info' as const, title: T(`Задача ${tk.value.id}`, `Task ${tk.value.id}`), text: tk.value.text, src: tk.src, prep: tk.value.prep }));
  for (const t of tasks) fields.push(include(t.id, T(`Задача ${t.id}: само текст (без автоматска проверка)`, `Task ${t.id}: text only (no automatic check)`), t.src, !t.prep));
  return { template: 'notes', fields, tasks };
}

/** choose the template the handout fits and propose its fields */
export function proposeSpec(a: Analysis): DraftSpec {
  const guided = guidedLesson(a);
  if (guided) return proposeGuided(a, guided);
  const gateChips = a.chips.filter((c) => chipFn(c.value.type));
  if ((a.course.value === 'LD' || gateChips.length) && (a.exprs.length || a.tables.length || gateChips.length) && gateChips.length) return proposeLd(a);
  const hasBjt = a.values.some((v) => v.value.kind === 'Q' && /^(BC|2N|BD)/.test(String(v.value.value))) && a.values.some((v) => v.value.name === 'RC');
  if (hasBjt) return proposeBjt(a);
  return proposeNotes(a);
}

export const TEMPLATE_TITLES: Record<TemplateId, Tr> = {
  'ld-logic': T('Логички порти на NI ELVIS II+ (табели на вистинитост, функции, генератор/осцилоскоп)', 'Logic gates on the NI ELVIS II+ (truth tables, functions, generator/scope)'),
  'ld-guided': T('Водена вежба по логички дизајн на NI ELVIS II+ (чекори, „Покажи ми“ и проверки)', 'Guided logic-design lab on the NI ELVIS II+ (steps, “Show me” and checks)'),
  'e1-bjt': T('Биполарен транзистор на протоборд (работна точка со DMM, засилување со осцилоскоп)', 'Bipolar transistor on a breadboard (operating point with the DMM, gain with the scope)'),
  notes: T('Само текстуални чекори (колото не е препознаено)', 'Text-only steps (the circuit was not recognised)'),
};
