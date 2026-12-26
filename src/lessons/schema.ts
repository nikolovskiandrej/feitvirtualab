// Versioned exercise format ("feit-vlab.exercise" v1) and its validator.
// An exercise is data only: texts are plain text, checks and demo actions are typed operations from closed
// lists below. Nothing in an exercise file is evaluated as code. Built-in labs and imported/authored labs use
// the same format and the same engine.
import type { SubjectId, Tr } from '../catalog/types';
import type { AnalysisKind, CircuitDoc, ParamValue, Rot } from '../circuit/doc';
import type { BenchDoc, GpioState } from '../bench/benchdoc';
import type { BoardId, ModuleId } from '../bench/boards';
import type { RunKind } from '../sim/run';
import { COMPONENT_BY_TYPE } from '../catalog/components';
import { BOARDS } from '../bench/boards';
import { completeBench, completeDoc, validateBench, validateCircuitDoc } from '../storage/project';

export const EXERCISE_FORMAT = 'feit-vlab.exercise' as const;
export const EXERCISE_VERSION = 1;

export type EvidenceKind = 'lab-sheet' | 'datasheet' | 'manual' | 'syllabus' | 'textbook' | 'original';

export interface SourceRef {
  id: string;
  kind: EvidenceKind;
  /** local path relative to the materials folder, a document id, or a URL */
  doc: string;
  /** page / figure / table / section */
  loc?: string;
  note?: Tr;
  /** the source travels with the exercise as this attachment (file name), e.g. an imported handout PDF */
  attachment?: string;
}

/** a place in a source document: page (1-based) and an optional highlight (fractions of the page, top-left) */
export interface PageRef {
  /** SourceRef id */
  src: string;
  page: number;
  rect?: [number, number, number, number];
  /** the text at that place, as printed */
  quote?: string;
}

/** how an exercise was made when it was not written by hand */
export interface Origin {
  kind: 'pdf-import';
  /** handout file name */
  file: string;
  template: string;
  at: string;
  /** fields the student confirmed or changed in the review (key → value) */
  reviewed?: Record<string, string | number | boolean | null>;
}

/** condition on a part parameter (numbers accept engineering notation in the part) */
export interface ParamCond {
  eq?: string | number | boolean;
  min?: number;
  max?: number;
  unit?: string;
}

/**
 * A role names a part the exercise talks about ("U1", "R1"). The checker binds each role to one learner part of
 * an accepted type; any placement or reference designator is accepted. A slot role names one gate of a gate
 * package bound to another role ("any of the four NAND gates of U1").
 */
export interface RoleSpec {
  role: string;
  type?: string | string[];
  params?: Record<string, ParamCond>;
  slotOf?: string;
  label?: Tr;
}

export interface InventoryItem {
  type: string;
  params?: Record<string, ParamValue>;
  qty: number;
  note?: Tr;
}

export type Endpoint =
  /** a pin of a bound part: pin id, package pin number or chip pin name; with `slot`, a gate pin name (A, B, Y) */
  | { role: string; pin: string; slot?: string }
  /** a board signal row (NI: "+5V", "SUPPLY+", "LED0", "DIO3", "FGEN"…), a classic-bench terminal role or a 2D net label */
  | { signal: string }
  /** an exact board hole (only where the exercise requires physical fidelity) */
  | { hole: string }
  | { gnd: true };

/** a learner-operable input used by functional checks */
export type Control = { dip: string; sw: number } | { dio: number } | { logicIn: string } | { toggle: string } | { spdt: string };

/** how an output is observed */
export type Read =
  | { at: Endpoint; vil?: number; vih?: number }
  | { led: string }
  | { boardLed: number }
  | { probe: string }
  | { seg7: string };

export interface Expect {
  value?: number;
  tolAbs?: number;
  tolRel?: number;
  min?: number;
  max?: number;
}

export type Quantity = 'V' | 'I' | 'Vpp' | 'Vmax' | 'Vmin' | 'Vavg' | 'Vrms' | 'freq' | 'rise' | 'duty' | 'gain' | 'phase' | 'logic' | 'led' | 'meter' | 'P';

export type Check =
  | { kind: 'part'; role: string }
  | { kind: 'count'; type: string | string[]; min: number; params?: Record<string, ParamCond> }
  | { kind: 'connected'; a: Endpoint; b: Endpoint }
  | { kind: 'not-connected'; a: Endpoint; b: Endpoint }
  /** a series chain of parts from a to b, in any order; `forward` diodes/LEDs conduct from a towards b */
  | { kind: 'series'; a: Endpoint; b: Endpoint; chain: Array<{ type: string | string[]; params?: Record<string, ParamCond>; forward?: boolean }> }
  | { kind: 'power'; workstation?: boolean; board?: boolean }
  /** an instrument/analysis setting: bench "fgen.freq", "vps.vpos", "fgen.on", "dio.out.3"; 2D "analysis.kind" */
  | { kind: 'setting'; path: string; eq?: string | number | boolean; min?: number; max?: number }
  | { kind: 'param'; role: string; key: string; cond: ParamCond }
  | {
      kind: 'measure';
      q: Quantity;
      at?: Endpoint;
      ref?: Endpoint;
      role?: string;
      pin?: string;
      expect: Expect;
      analysis?: RunKind;
      /** bench/transient observation window (s) */
      window?: number;
      /** bench: settling time before the window (s), for long time constants */
      settle?: number;
    }
  /** functional truth table: the checker drives the controls on a copy of the attempt and reads the outputs */
  | { kind: 'logic-table'; inputs: Array<{ name: string; control: Control; at?: Endpoint }>; outputs: Array<{ name: string; read: Read }>; expr: Record<string, string>; rows?: number[] }
  /** clocked sequence observed on outputs over FGEN periods (bench) or clock periods (2D) */
  /** clocked sequence: outputs sampled `perPeriod` times per FGEN/clock period (mid-phase), the first period skipped;
   *  `collapse` merges repeated samples so states lasting half a period (asynchronous load/clear) still show */
  | {
      kind: 'sequence';
      outputs: Array<{ name: string; read: Read }>;
      expect: number[];
      periods: number;
      decode?: 'binary' | 'seg7';
      perPeriod?: number;
      collapse?: boolean;
      /** extra signals sampled at the same instants and returned with the outcome (drawn as the observed timing
       *  diagram of the step); they do not take part in the comparison */
      trace?: Array<{ name: string; read: Read }>;
    }
  | { kind: 'record'; table: string }
  | { kind: 'answer'; id: string }
  | { kind: 'equivalent'; ignoreTypes?: string[]; netAlias?: Record<string, string>; matchValues?: boolean }
  | { kind: 'ran'; analysis: RunKind }
  | { kind: 'all'; checks: Check[] }
  | { kind: 'any'; checks: Check[] }
  | { kind: 'not'; check: Check };

/** schematic point: a pin of a role, or a grid point */
export type P2 = { role: string; pin: string } | { x: number; y: number };

export type Action =
  // physical bench
  | { op: 'place'; role: string; type: string; params?: Record<string, ParamValue>; pins?: Record<string, string>; dip?: string; ref?: string }
  | { op: 'remove'; role: string }
  | { op: 'move'; role: string; pins?: Record<string, string>; dip?: string }
  | { op: 'wire'; a: string; b: string; color?: string }
  | { op: 'unwire'; a: string; b?: string }
  | { op: 'power'; workstation?: boolean; board?: boolean }
  | { op: 'set'; path: string; value: ParamValue }
  | { op: 'param'; role: string; key: string; value: ParamValue }
  | { op: 'cable'; from: 'SCOPE_CH0' | 'SCOPE_CH1' | 'FGEN_BNC'; to: 'BNC1' | 'BNC2' | null }
  | { op: 'module'; module: ModuleId; id: string; at?: string }
  | { op: 'gpio'; module: string; pin: string; state: GpioState }
  /** clear the board for the next task: remove every learner part and every wire except wires whose both ends
   *  start with one of the `keep` prefixes (e.g. the supply rails) */
  | { op: 'clear'; keep?: string[] }
  // 2D schematic
  | { op: 'place2d'; role: string; type: string; params?: Record<string, ParamValue>; x: number; y: number; rot?: Rot; flip?: boolean; ref?: string }
  | { op: 'wire2d'; a: P2; b: P2; route?: 'hv' | 'vh' }
  | { op: 'label2d'; at: P2; name: string }
  | { op: 'probe2d'; name: string; at: P2; ref?: P2; color?: string }
  | { op: 'junction2d'; at: P2 }
  | { op: 'analysis'; kind: AnalysisKind; settings?: Record<string, ParamValue> }
  // lesson records
  | { op: 'record'; table: string }
  | { op: 'answer'; id: string; value: string };

export interface Question {
  id: string;
  prompt: Tr;
  type: 'number' | 'choice' | 'expr' | 'text';
  unit?: string;
  expect?: Expect;
  choices?: Array<{ id: string; text: Tr }>;
  correct?: string[];
  /** Boolean-expression answer: checked for equivalence on all rows (except don't-cares) */
  expr?: { vars: string[]; equals: string; dontCare?: number[] };
  /** shown after a correct answer */
  explain?: Tr;
  /** demo answer (used by “Покажи ми”) */
  demo?: string;
}

export interface MeasureTable {
  id: string;
  title: Tr;
  /** inputs are read from the circuit: the learner sets them physically, the row is recognised */
  inputs: Array<{ name: string; at: Endpoint }>;
  outputs: Array<{ name: string; q: 'V' | 'logic' | 'led'; at?: Endpoint; read?: Read }>;
  /** input levels (0/1) per row; expected outputs: 0/1 for logic and LEDs, a digit (−1 = blank) for 7-segment reads */
  rows: Array<{ in: Record<string, number>; expect?: Record<string, number> }>;
  analysis?: RunKind;
}

/**
 * A timing diagram drawn with a step: each lane's expected level per sample (the list repeats), `perPeriod` samples
 * per clock period. When the step's check is a `sequence` check with a `trace`, the lanes of the same name are drawn
 * as the simulator observed them, aligned with the expected ones.
 */
export interface TimingSpec {
  title?: Tr;
  perPeriod: number;
  /** clock periods drawn */
  periods: number;
  lanes: Array<{ name: string; expect: number[]; note?: Tr }>;
}

export type Target = { role: string; pin?: string; slot?: string } | { hole: string } | { signal: string } | { control: string };

export type StepKind = 'info' | 'place' | 'connect' | 'set' | 'power' | 'measure' | 'answer' | 'compare' | 'observe' | 'run';

export interface Step {
  id: string;
  /** steps of one section share wiring; earlier wiring checks of the same section must keep holding */
  section?: string;
  kind: StepKind;
  text: Tr;
  explain?: Tr;
  hints?: Tr[];
  targets?: Target[];
  /** applied by “Покажи ми” (visible, undoable) */
  demo?: Action[];
  check?: Check;
  /** re-checked while later steps of the same section run (default: true for wiring/place/power) */
  persist?: boolean;
  questions?: string[];
  table?: string;
  evidence?: string[];
  /** formula card id (src/learn/formulas.ts) */
  formula?: string;
  /** where the step comes from in the source document (shown as “стр. N”) */
  refs?: PageRef[];
  /** expected (and, after a check, observed) timing diagram */
  timing?: TimingSpec;
}

export interface SetupSpec {
  /** starting schematic (2D lessons) */
  doc?: CircuitDoc;
  /** starting bench (physical lessons) */
  bench?: BenchDoc;
}

export interface Exercise {
  format: typeof EXERCISE_FORMAT;
  version: number;
  id: string;
  lang: 'mk' | 'en';
  subject: SubjectId;
  /** lab number or topic label shown in the course browser */
  number?: string;
  title: Tr;
  summary: Tr;
  objectives: Tr[];
  prerequisites: string[];
  topics: string[];
  sources: SourceRef[];
  /** true when the procedure comes from a supplied FEIT lab sheet */
  sourceBacked: boolean;
  workspace: '2d' | 'bench';
  board?: BoardId;
  instruments: string[];
  inventory: InventoryItem[];
  roles: RoleSpec[];
  setup: SetupSpec;
  /** reference (target) schematic shown next to the learner's attempt */
  reference?: CircuitDoc;
  tables?: MeasureTable[];
  questions?: Question[];
  steps: Step[];
  expected?: Tr[];
  notes?: Tr[];
  fidelity?: Tr;
  /** estimated minutes */
  minutes?: number;
  origin?: Origin;
}

// ───────────── validation ─────────────

function isPageRef(r: unknown): boolean {
  if (typeof r !== 'object' || r === null) return false;
  const x = r as Record<string, unknown>;
  if (typeof x.src !== 'string' || x.src.length > 60) return false;
  if (typeof x.page !== 'number' || !Number.isInteger(x.page) || x.page < 1 || x.page > 2000) return false;
  if (x.rect !== undefined && !(Array.isArray(x.rect) && x.rect.length === 4 && x.rect.every((v) => typeof v === 'number' && v >= 0 && v <= 1))) return false;
  if (x.quote !== undefined && !(typeof x.quote === 'string' && x.quote.length <= 400)) return false;
  return true;
}

const LIM = { id: 80, text: 4000, steps: 300, roles: 200, checks: 2000, actions: 600, depth: 8, questions: 200, tables: 40, rows: 256 };
const SUBJECTS = new Set(['OET', 'OEK', 'E1', 'MEP', 'LD', 'DIE', 'E2']);
const CHECK_KINDS = new Set(['part', 'count', 'connected', 'not-connected', 'series', 'power', 'setting', 'param', 'measure', 'logic-table', 'sequence', 'record', 'answer', 'equivalent', 'ran', 'all', 'any', 'not']);
const ACTION_OPS = new Set(['clear', 'place', 'remove', 'move', 'wire', 'unwire', 'power', 'set', 'param', 'cable', 'module', 'gpio', 'place2d', 'wire2d', 'label2d', 'probe2d', 'junction2d', 'analysis', 'record', 'answer']);
const STEP_KINDS = new Set(['info', 'place', 'connect', 'set', 'power', 'measure', 'answer', 'compare', 'observe', 'run']);
const QUANTITIES = new Set(['V', 'I', 'Vpp', 'Vmax', 'Vmin', 'Vavg', 'Vrms', 'freq', 'rise', 'duty', 'gain', 'phase', 'logic', 'led', 'meter', 'P']);
const RUN_KINDS = new Set(['op', 'dcsweep', 'tran', 'ac', 'phasor', 'digital', 'bench']);

const isObj = (x: unknown): x is Record<string, any> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown, max = LIM.id): x is string => typeof x === 'string' && x.length <= max;
const isTr = (x: unknown): boolean => isObj(x) && isStr(x.mk, LIM.text) && isStr(x.en, LIM.text);
const finite = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x);
const prim = (x: unknown): boolean => isStr(x, 400) || finite(x) || typeof x === 'boolean';

function checkEndpoint(e: unknown, where: string, roles: Set<string>, err: string[]): void {
  if (!isObj(e)) return void err.push(`${where}: endpoint must be an object`);
  if ('role' in e) {
    if (!roles.has(e.role)) err.push(`${where}: unknown role "${String(e.role).slice(0, 40)}"`);
    if (!isStr(e.pin, 20)) err.push(`${where}: pin`);
    if (e.slot !== undefined && !roles.has(e.slot)) err.push(`${where}: unknown slot role`);
  } else if ('signal' in e) {
    if (!isStr(e.signal, 40)) err.push(`${where}: signal`);
  } else if ('hole' in e) {
    if (!isStr(e.hole, 80)) err.push(`${where}: hole`);
  } else if (!('gnd' in e)) err.push(`${where}: endpoint kind`);
}

function checkRead(r: unknown, where: string, roles: Set<string>, err: string[]): void {
  if (!isObj(r)) return void err.push(`${where}: read`);
  if ('at' in r) checkEndpoint(r.at, where, roles, err);
  else if ('led' in r || 'seg7' in r) {
    const role = r.led ?? r.seg7;
    if (!roles.has(role)) err.push(`${where}: unknown role`);
  } else if ('boardLed' in r) {
    if (!(finite(r.boardLed) && r.boardLed >= 0 && r.boardLed < 8)) err.push(`${where}: boardLed`);
  } else if (!('probe' in r && isStr(r.probe, 40))) err.push(`${where}: read kind`);
}

function checkControl(c: unknown, where: string, roles: Set<string>, err: string[]): void {
  if (!isObj(c)) return void err.push(`${where}: control`);
  if ('dip' in c) {
    if (!roles.has(c.dip) || !(finite(c.sw) && c.sw >= 1 && c.sw <= 8)) err.push(`${where}: dip control`);
  } else if ('dio' in c) {
    if (!(finite(c.dio) && c.dio >= 0 && c.dio < 24)) err.push(`${where}: dio line`);
  } else {
    const role = c.logicIn ?? c.toggle ?? c.spdt;
    if (!roles.has(role)) err.push(`${where}: control role`);
  }
}

function checkCheck(c: unknown, where: string, ctx: { roles: Set<string>; questions: Set<string>; tables: Set<string>; count: number }, err: string[], depth = 0): void {
  if (++ctx.count > LIM.checks) return void (ctx.count === LIM.checks + 1 && err.push('too many checks'));
  if (depth > LIM.depth) return void err.push(`${where}: checks nested too deeply`);
  if (!isObj(c) || !CHECK_KINDS.has(c.kind)) return void err.push(`${where}: unknown check kind "${isObj(c) ? String(c.kind).slice(0, 30) : '?'}"`);
  const roles = ctx.roles;
  switch (c.kind) {
    case 'part':
      if (!roles.has(c.role)) err.push(`${where}: unknown role`);
      break;
    case 'count':
      if (!finite(c.min)) err.push(`${where}: min`);
      break;
    case 'connected':
    case 'not-connected':
      checkEndpoint(c.a, `${where}.a`, roles, err);
      checkEndpoint(c.b, `${where}.b`, roles, err);
      break;
    case 'series':
      checkEndpoint(c.a, `${where}.a`, roles, err);
      checkEndpoint(c.b, `${where}.b`, roles, err);
      if (!Array.isArray(c.chain) || c.chain.length < 1 || c.chain.length > 4) err.push(`${where}: chain of 1–4 parts`);
      break;
    case 'setting':
      if (!isStr(c.path, 60) || !/^[a-zA-Z0-9_.]+$/.test(c.path)) err.push(`${where}: path`);
      break;
    case 'param':
      if (!roles.has(c.role) || !isStr(c.key, 40)) err.push(`${where}: role/key`);
      break;
    case 'measure':
      if (!QUANTITIES.has(c.q)) err.push(`${where}: quantity`);
      if (c.at) checkEndpoint(c.at, `${where}.at`, roles, err);
      if (c.ref) checkEndpoint(c.ref, `${where}.ref`, roles, err);
      if (c.role !== undefined && !roles.has(c.role)) err.push(`${where}: role`);
      if (c.analysis !== undefined && !RUN_KINDS.has(c.analysis)) err.push(`${where}: analysis`);
      if (!isObj(c.expect)) err.push(`${where}: expect`);
      if (c.window !== undefined && !(typeof c.window === 'number' && c.window > 0 && c.window <= 10)) err.push(`${where}: window 0…10 s`);
      if (c.settle !== undefined && !(typeof c.settle === 'number' && c.settle >= 0 && c.settle <= 10)) err.push(`${where}: settle 0…10 s`);
      break;
    case 'logic-table':
      if (!Array.isArray(c.inputs) || c.inputs.length < 1 || c.inputs.length > 10) err.push(`${where}: 1–10 inputs`);
      else
        c.inputs.forEach((i: any, k: number) => {
          checkControl(i?.control, `${where}.inputs[${k}]`, roles, err);
          if (i?.at !== undefined) checkEndpoint(i.at, `${where}.inputs[${k}].at`, roles, err);
        });
      if (!Array.isArray(c.outputs) || c.outputs.length < 1 || c.outputs.length > 16) err.push(`${where}: 1–16 outputs`);
      else c.outputs.forEach((o: any, k: number) => checkRead(o?.read, `${where}.outputs[${k}]`, roles, err));
      if (!isObj(c.expr)) err.push(`${where}: expr`);
      break;
    case 'sequence':
      if (!Array.isArray(c.outputs) || c.outputs.length < 1 || c.outputs.length > 16) err.push(`${where}: outputs`);
      else c.outputs.forEach((o: any, k: number) => checkRead(o?.read, `${where}.outputs[${k}]`, roles, err));
      if (c.trace !== undefined) {
        if (!Array.isArray(c.trace) || c.trace.length > 16) err.push(`${where}: trace`);
        else c.trace.forEach((o: any, k: number) => (isStr(o?.name, 40) ? checkRead(o?.read, `${where}.trace[${k}]`, roles, err) : err.push(`${where}.trace[${k}]: name`)));
      }
      if (!Array.isArray(c.expect) || c.expect.length > 64) err.push(`${where}: expect`);
      if (!finite(c.periods) || c.periods < 1 || c.periods > 64) err.push(`${where}: periods`);
      break;
    case 'record':
      if (!ctx.tables.has(c.table)) err.push(`${where}: unknown table`);
      break;
    case 'answer':
      if (!ctx.questions.has(c.id)) err.push(`${where}: unknown question`);
      break;
    case 'ran':
      if (!RUN_KINDS.has(c.analysis)) err.push(`${where}: analysis`);
      break;
    case 'all':
    case 'any':
      if (!Array.isArray(c.checks) || c.checks.length > 64) err.push(`${where}: checks`);
      else c.checks.forEach((x: unknown, k: number) => checkCheck(x, `${where}[${k}]`, ctx, err, depth + 1));
      break;
    case 'not':
      checkCheck(c.check, `${where}.not`, ctx, err, depth + 1);
      break;
  }
}

function checkAction(a: unknown, where: string, roles: Set<string>, err: string[]): void {
  if (!isObj(a) || !ACTION_OPS.has(a.op)) return void err.push(`${where}: unknown action`);
  if ((a.op === 'place' || a.op === 'place2d') && !COMPONENT_BY_TYPE[a.type]) err.push(`${where}: unknown component type "${String(a.type).slice(0, 40)}"`);
  if (['place', 'remove', 'move', 'param', 'place2d'].includes(a.op) && !roles.has(a.role)) err.push(`${where}: unknown role "${String(a.role).slice(0, 40)}"`);
  if (a.params !== undefined) {
    if (!isObj(a.params) || Object.keys(a.params).length > 64 || !Object.values(a.params).every(prim)) err.push(`${where}: params must be text, numbers or true/false`);
  }
  if (a.op === 'param' || a.op === 'set') if (!prim(a.value)) err.push(`${where}: value`);
  if (a.op === 'place2d' && !(finite(a.x) && finite(a.y))) err.push(`${where}: x/y`);
  if (a.op === 'clear' && a.keep !== undefined && !(Array.isArray(a.keep) && a.keep.length <= 32 && a.keep.every((k: unknown) => isStr(k, 40)))) err.push(`${where}: keep`);
}

export interface ExerciseValidation {
  ok: boolean;
  errors: string[];
  exercise?: Exercise;
}

/** structural validation of an exercise; never executes anything from the input */
export function validateExercise(raw: unknown): ExerciseValidation {
  const err: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ['not an exercise object'] };
  if (raw.format !== EXERCISE_FORMAT) return { ok: false, errors: [`not a FEIT Virtual Lab exercise (format "${String(raw.format).slice(0, 40)}")`] };
  if (!finite(raw.version)) return { ok: false, errors: ['missing version'] };
  if (raw.version > EXERCISE_VERSION) return { ok: false, errors: [`exercise version ${raw.version} is newer than this app (${EXERCISE_VERSION})`] };
  if (!isStr(raw.id) || !/^[a-z0-9][a-z0-9._-]*$/.test(raw.id)) err.push('id: lowercase letters, digits, . _ -');
  if (!SUBJECTS.has(raw.subject)) err.push('subject');
  if (raw.lang !== 'mk' && raw.lang !== 'en') err.push('lang');
  if (!isTr(raw.title) || !isTr(raw.summary)) err.push('title/summary');
  if (raw.workspace !== '2d' && raw.workspace !== 'bench') err.push('workspace');
  if (raw.workspace === 'bench' && !(isStr(raw.board) && raw.board in BOARDS)) err.push('board');
  for (const k of ['objectives', 'prerequisites', 'topics', 'sources', 'instruments', 'inventory', 'roles', 'steps']) if (!Array.isArray(raw[k])) err.push(`${k} must be a list`);
  if (err.length) return { ok: false, errors: err };
  if (raw.steps.length < 1 || raw.steps.length > LIM.steps) err.push(`steps: 1–${LIM.steps}`);
  if (raw.roles.length > LIM.roles) err.push('too many roles');
  const roles = new Set<string>();
  raw.roles.forEach((r: any, k: number) => {
    if (!isObj(r) || !isStr(r.role, 40)) return void err.push(`roles[${k}]: role`);
    if (roles.has(r.role)) err.push(`roles[${k}]: duplicate role ${r.role}`);
    roles.add(r.role);
    const types = r.type === undefined ? [] : Array.isArray(r.type) ? r.type : [r.type];
    for (const t of types) if (!COMPONENT_BY_TYPE[t]) err.push(`roles[${k}]: unknown component type "${String(t).slice(0, 40)}"`);
    if (!types.length && !r.slotOf) err.push(`roles[${k}]: needs type or slotOf`);
  });
  raw.roles.forEach((r: any, k: number) => {
    if (isObj(r) && r.slotOf !== undefined && !roles.has(r.slotOf)) err.push(`roles[${k}]: slotOf unknown role`);
  });
  raw.inventory.forEach((i: any, k: number) => {
    if (!isObj(i) || !COMPONENT_BY_TYPE[i.type] || !finite(i.qty)) err.push(`inventory[${k}]`);
  });
  raw.sources.forEach((s: any, k: number) => {
    if (!isObj(s) || !isStr(s.id, 60) || !isStr(s.doc, 400)) err.push(`sources[${k}]`);
  });
  const questions = new Set<string>();
  if (raw.questions !== undefined) {
    if (!Array.isArray(raw.questions) || raw.questions.length > LIM.questions) err.push('questions');
    else
      raw.questions.forEach((q: any, k: number) => {
        if (!isObj(q) || !isStr(q.id, 60) || !isTr(q.prompt) || !['number', 'choice', 'expr', 'text'].includes(q.type)) return void err.push(`questions[${k}]`);
        if (questions.has(q.id)) err.push(`questions[${k}]: duplicate id`);
        questions.add(q.id);
        if (q.type === 'expr' && !(isObj(q.expr) && Array.isArray(q.expr.vars) && q.expr.vars.length <= 10 && isStr(q.expr.equals, 400))) err.push(`questions[${k}]: expr`);
        if (q.type === 'choice' && !(Array.isArray(q.choices) && Array.isArray(q.correct))) err.push(`questions[${k}]: choices`);
      });
  }
  const tables = new Set<string>();
  if (raw.tables !== undefined) {
    if (!Array.isArray(raw.tables) || raw.tables.length > LIM.tables) err.push('tables');
    else
      raw.tables.forEach((t: any, k: number) => {
        if (!isObj(t) || !isStr(t.id, 60) || !Array.isArray(t.inputs) || !Array.isArray(t.outputs) || !Array.isArray(t.rows) || t.rows.length > LIM.rows) return void err.push(`tables[${k}]`);
        tables.add(t.id);
        t.inputs.forEach((i: any, j: number) => checkEndpoint(i?.at, `tables[${k}].inputs[${j}]`, roles, err));
        t.outputs.forEach((o: any, j: number) => {
          if (o?.at) checkEndpoint(o.at, `tables[${k}].outputs[${j}]`, roles, err);
          else if (o?.read) checkRead(o.read, `tables[${k}].outputs[${j}]`, roles, err);
          else err.push(`tables[${k}].outputs[${j}]: at or read`);
        });
        t.rows.forEach((r: any, j: number) => {
          const okIn = isObj(r) && isObj(r.in) && Object.values(r.in).every((v) => v === 0 || v === 1);
          const okEx = isObj(r) && (r.expect === undefined || (isObj(r.expect) && Object.values(r.expect).every((v) => finite(v) && Math.abs(v as number) < 1e6)));
          if (!okIn || !okEx) err.push(`tables[${k}].rows[${j}]: inputs must be 0/1, expectations numbers`);
        });
      });
  }
  const ctx = { roles, questions, tables, count: 0 };
  const stepIds = new Set<string>();
  let actions = 0;
  raw.steps.forEach((s: any, k: number) => {
    const w = `steps[${k}]`;
    if (!isObj(s) || !isStr(s.id, 60) || !STEP_KINDS.has(s.kind) || !isTr(s.text)) return void err.push(`${w}: id/kind/text`);
    if (stepIds.has(s.id)) err.push(`${w}: duplicate id ${s.id}`);
    stepIds.add(s.id);
    if (s.explain !== undefined && !isTr(s.explain)) err.push(`${w}: explain`);
    if (s.hints !== undefined && !(Array.isArray(s.hints) && s.hints.length <= 10 && s.hints.every(isTr))) err.push(`${w}: hints`);
    if (s.check !== undefined) checkCheck(s.check, `${w}.check`, ctx, err);
    if (s.demo !== undefined) {
      if (!Array.isArray(s.demo)) err.push(`${w}: demo`);
      else
        s.demo.forEach((a: unknown, j: number) => {
          if (++actions <= LIM.actions) checkAction(a, `${w}.demo[${j}]`, roles, err);
        });
    }
    if (s.questions !== undefined && !(Array.isArray(s.questions) && s.questions.every((q: unknown) => questions.has(q as string)))) err.push(`${w}: questions`);
    if (s.table !== undefined && !tables.has(s.table)) err.push(`${w}: table`);
    if (s.refs !== undefined && !(Array.isArray(s.refs) && s.refs.length <= 12 && s.refs.every(isPageRef))) err.push(`${w}: refs`);
    if (s.timing !== undefined) {
      const t = s.timing;
      const okT =
        isObj(t) &&
        finite(t.perPeriod) && t.perPeriod >= 1 && t.perPeriod <= 8 &&
        finite(t.periods) && t.periods >= 1 && t.periods <= 64 &&
        (t.title === undefined || isTr(t.title)) &&
        Array.isArray(t.lanes) && t.lanes.length >= 1 && t.lanes.length <= 16 &&
        t.lanes.every((l: any) => isObj(l) && isStr(l.name, 40) && Array.isArray(l.expect) && l.expect.length >= 1 && l.expect.length <= 256 && l.expect.every((v: unknown) => v === 0 || v === 1) && (l.note === undefined || isTr(l.note)));
      if (!okT) err.push(`${w}: timing`);
    }
  });
  raw.sources.forEach((s: any, k: number) => {
    if (isObj(s) && s.attachment !== undefined && !isStr(s.attachment, 200)) err.push(`sources[${k}]: attachment`);
  });
  if (raw.origin !== undefined && !(isObj(raw.origin) && raw.origin.kind === 'pdf-import' && isStr(raw.origin.file, 300) && isStr(raw.origin.template, 40) && isStr(raw.origin.at, 40))) err.push('origin');
  if (actions > LIM.actions) err.push('too many demo actions');
  if (raw.setup !== undefined) {
    if (!isObj(raw.setup)) err.push('setup');
    else {
      if (raw.setup.doc !== undefined) {
        completeDoc(raw.setup.doc);
        validateCircuitDoc(raw.setup.doc, err);
      }
      if (raw.setup.bench !== undefined) {
        completeBench(raw.setup.bench);
        validateBench(raw.setup.bench, err);
      }
    }
  }
  if (raw.reference !== undefined) {
    completeDoc(raw.reference);
    validateCircuitDoc(raw.reference, err);
  }
  if (err.length) return { ok: false, errors: err.slice(0, 30) };
  return { ok: true, errors: [], exercise: raw as unknown as Exercise };
}
