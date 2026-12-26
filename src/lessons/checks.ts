// Lesson check engine. Checks are typed predicates over the learner's attempt (connectivity, parts, settings,
// simulated measurements, recorded tables and answers). Roles are bound to the learner's parts by search, so
// any equivalent placement/designator passes: e.g. "any of the four NAND gates", "either resistor".
// Every outcome carries localized evidence (what was observed), the targets to highlight and a hint.
import type { Tr } from '../catalog/types';
import type { AnalysisSettings, CircuitDoc } from '../circuit/doc';
import { parseEng, formatEng } from '../core/units';
import { COMPONENT_BY_TYPE } from '../catalog/components';
import { CHIP_BY_ID, CD4511_FONT } from '../catalog/chips';
import type { AnalysisResult, OpRes, RunKind, TranRes } from '../sim/run';
import { compareCircuits, Side, sideFromDoc } from '../circuit/compare';
import { parse as parseBool, evaluate as evalBool, equivalent as boolEquivalent } from '../logic/boolexpr';
import { fundamental, periodic, riseTime, mean as meanOf, vmax, vmin, waveStats, window as winOf } from '../measure/waveform';
import { Attempt, attemptFrom2d, attemptFromBench, resolvePin, slotCount } from './attempt';
import type { Check, Control, Endpoint, Exercise, Expect, MeasureTable, ParamCond, Question, Read, RoleSpec, Target } from './schema';
import type { BenchDoc } from '../bench/benchdoc';
import { solverReason } from '../diag/diagnose';

const T = (mk: string, en: string): Tr => ({ mk, en });

/** a failed run told to the student: a diagnosed cause is explained under “Дијагноза”, a solver message in words */
function failedRun(err: string | undefined, none?: Tr): Tr {
  if (!err && none) return T(`Симулацијата не успеа: ${none.mk}`, `Simulation failed: ${none.en}`);
  if (err && /^[A-Z][A-Z0-9_]+$/.test(err)) return T('Симулацијата не успеа — причината е објаснета во „Дијагноза“.', 'The simulation failed — the cause is explained under “Diagnosis”.');
  const r = solverReason(err);
  return T(`Симулацијата не успеа. ${r.why.mk}`, `Simulation failed. ${r.why.en}`);
}

export type SimFn = (req: { doc: CircuitDoc; kind: RunKind; settings?: Partial<AnalysisSettings>; window?: number; settle?: number }) => AnalysisResult;

export interface TableRecord {
  /** row index → recorded outputs (numbers: volts; logic 0/1; led 0/1) */
  rows: Record<number, { values: Record<string, number>; inputs: Record<string, number>; at: string }>;
}

export interface CheckContext {
  ex: Exercise;
  attempt: Attempt;
  sim: SimFn;
  answers: Record<string, string>;
  tables: Record<string, TableRecord>;
  lastRun?: { kind: RunKind; docId: string; revision: number } | null;
  preferred?: Record<string, string>;
  cache?: Map<string, AnalysisResult>;
}

export interface Measurement {
  label: string;
  value: number;
  unit: string;
}

export interface CheckOutcome {
  ok: boolean;
  kind: Check['kind'];
  code: string;
  detail: Tr;
  hint?: Tr;
  measurements: Measurement[];
  targets: Target[];
  /** nets to highlight (attempt net names) */
  nets: string[];
  /** sampled lanes of a sequence check (`trace`): levels 0/1, null = undefined, `perPeriod` samples per clock period */
  trace?: { perPeriod: number; lanes: Array<{ name: string; v: Array<0 | 1 | null> }> };
}

export interface Evaluation {
  ok: boolean;
  outcomes: CheckOutcome[];
  binding: Record<string, string>;
}

type Binding = Map<string, string | number | null>;

// ───────────── helpers ─────────────

const roleSpec = (ex: Exercise, role: string): RoleSpec | undefined => ex.roles.find((r) => r.role === role);
const typesOf = (r: RoleSpec): string[] => (r.type === undefined ? [] : Array.isArray(r.type) ? r.type : [r.type]);

/** engineering-notation value (NaN when not a number) */
export function engValue(s: string, unit = ''): number {
  const r = parseEng(s, unit);
  return r.ok ? r.value : NaN;
}

function condOk(v: unknown, c: ParamCond): boolean {
  if (c.eq !== undefined) {
    if (typeof c.eq === 'number') {
      const x = typeof v === 'number' ? v : engValue(String(v ?? ''), c.unit ?? '');
      return Number.isFinite(x) && Math.abs(x - c.eq) <= 1e-9 * Math.max(1, Math.abs(c.eq));
    }
    return String(v) === String(c.eq);
  }
  const x = typeof v === 'number' ? v : engValue(String(v ?? ''), c.unit ?? '');
  if (!Number.isFinite(x)) return false;
  if (c.min !== undefined && x < c.min) return false;
  if (c.max !== undefined && x > c.max) return false;
  return true;
}

function paramsOk(params: Record<string, unknown>, conds?: Record<string, ParamCond>): boolean {
  if (!conds) return true;
  return Object.entries(conds).every(([k, c]) => condOk(params[k], c));
}

function typeTitle(type: string): string {
  return COMPONENT_BY_TYPE[type]?.title.mk ?? type;
}

function partOf(a: Attempt, id: string | null | undefined) {
  return id ? a.parts.find((p) => p.id === id) : undefined;
}

function pinLabel(type: string, pinId: string): string {
  if (type.startsWith('ic.')) {
    const cp = CHIP_BY_ID[type.slice(3)]?.pins.find((p) => String(p.num) === pinId);
    return cp ? `${pinId} (${cp.bar ? '~' : ''}${cp.name})` : pinId;
  }
  const pd = COMPONENT_BY_TYPE[type]?.pins({}).find((p) => p.id === pinId);
  return pd && pd.name !== pd.id ? `${pd.id} (${pd.name})` : pinId;
}

interface Resolved {
  net: string | null;
  label: Tr;
  target: Target;
  missing?: Tr;
}

function resolveEndpoint(e: Endpoint, b: Binding, ctx: CheckContext): Resolved {
  const a = ctx.attempt;
  if ('gnd' in e) return { net: '0', label: T('маса (GND)', 'ground (GND)'), target: { signal: 'GROUND' } };
  if ('signal' in e) {
    const n = a.netOfSignal(e.signal);
    return { net: n, label: T(e.signal, e.signal), target: { signal: e.signal }, missing: n ? undefined : T(`сигналот ${e.signal} не постои на оваа плоча/шема`, `signal ${e.signal} does not exist on this board/schematic`) };
  }
  if ('hole' in e) {
    const n = a.netOfHole(e.hole);
    return { net: n, label: T(`дупка ${e.hole}`, `hole ${e.hole}`), target: { hole: e.hole } };
  }
  const pid = b.get(e.role);
  const part = typeof pid === 'string' ? partOf(a, pid) : undefined;
  const spec = roleSpec(ctx.ex, e.role);
  if (!part) {
    const want = spec ? typesOf(spec).map(typeTitle).join(' / ') : e.role;
    return { net: null, label: T(`${e.role}.${e.pin}`, `${e.role}.${e.pin}`), target: { role: e.role, pin: e.pin }, missing: T(`недостасува дел ${e.role} (${want})`, `part ${e.role} (${want}) is missing`) };
  }
  let slot: number | undefined;
  if (e.slot) {
    const s = b.get(e.slot);
    if (typeof s !== 'number') return { net: null, label: T(`${part.ref}.${e.pin}`, `${part.ref}.${e.pin}`), target: { role: e.role, pin: e.pin }, missing: T('не е избрана порта', 'no gate selected') };
    slot = s;
  }
  const pinId = resolvePin(part.type, e.pin, slot);
  if (!pinId) return { net: null, label: T(`${part.ref}.${e.pin}`, `${part.ref}.${e.pin}`), target: { role: e.role, pin: e.pin }, missing: T(`пинот ${e.pin} не постои`, `pin ${e.pin} does not exist`) };
  const lbl = pinLabel(part.type, pinId);
  const label = T(`${part.ref} пин ${lbl}`, `${part.ref} pin ${lbl}`);
  const net = a.pinNet(part.id, pinId);
  return { net, label, target: { role: e.role, pin: pinId }, missing: net ? undefined : T(`${part.ref} пин ${lbl} не е вметнат/поврзан`, `${part.ref} pin ${lbl} is not inserted/connected`) };
}

function rolesOfEndpoint(e: Endpoint | undefined, out: Set<string>, ex: Exercise): void {
  if (!e || !('role' in e)) return;
  out.add(e.role);
  if (e.slot) {
    out.add(e.slot);
    const parent = roleSpec(ex, e.slot)?.slotOf;
    if (parent) out.add(parent);
  }
}

function rolesOfRead(r: Read | undefined, out: Set<string>, ex: Exercise): void {
  if (!r) return;
  if ('at' in r) rolesOfEndpoint(r.at, out, ex);
  else if ('led' in r) out.add(r.led);
  else if ('seg7' in r) out.add(r.seg7);
}

export function rolesOf(c: Check, ex: Exercise, out = new Set<string>()): Set<string> {
  switch (c.kind) {
    case 'part':
      out.add(c.role);
      break;
    case 'param':
      out.add(c.role);
      break;
    case 'connected':
    case 'not-connected':
    case 'series':
      rolesOfEndpoint(c.a, out, ex);
      rolesOfEndpoint(c.b, out, ex);
      break;
    case 'measure':
      rolesOfEndpoint(c.at, out, ex);
      rolesOfEndpoint(c.ref, out, ex);
      if (c.role) out.add(c.role);
      break;
    case 'logic-table':
      for (const i of c.inputs) {
        const ctl = i.control as any;
        for (const k of ['dip', 'logicIn', 'toggle', 'spdt']) if (ctl[k]) out.add(ctl[k]);
        rolesOfEndpoint((i as any).at, out, ex);
      }
      for (const o of c.outputs) rolesOfRead(o.read, out, ex);
      break;
    case 'sequence':
      for (const o of c.outputs) rolesOfRead(o.read, out, ex);
      break;
    case 'all':
    case 'any':
      for (const x of c.checks) rolesOf(x, ex, out);
      break;
    case 'not':
      rolesOf(c.check, ex, out);
      break;
  }
  return out;
}

const STRUCTURAL = new Set(['part', 'count', 'connected', 'not-connected', 'series', 'param', 'power', 'setting']);

/** the wiring part of a check (structural leaves only), or null when nothing structural is left */
export function structuralPart(c: Check): Check | null {
  if (c.kind === 'all') {
    const kept = c.checks.map(structuralPart).filter((x): x is Check => x !== null);
    return kept.length === 0 ? null : kept.length === 1 ? kept[0] : { kind: 'all', checks: kept };
  }
  return isStructural(c) ? c : null;
}

export function isStructural(c: Check): boolean {
  if (c.kind === 'all' || c.kind === 'any') return c.checks.every(isStructural);
  if (c.kind === 'not') return isStructural(c.check);
  return STRUCTURAL.has(c.kind);
}

function outcome(ok: boolean, kind: Check['kind'], code: string, detail: Tr, extra: Partial<CheckOutcome> = {}): CheckOutcome {
  return { ok, kind, code, detail, measurements: [], targets: [], nets: [], ...extra };
}

// ───────────── simulation access ─────────────

function simulate(ctx: CheckContext, kind: RunKind, window?: number, attempt = ctx.attempt, tag = 'base', settle?: number): AnalysisResult {
  const key = `${tag}|${attempt.doc.id}|${attempt.doc.revision}|${kind}|${window ?? ''}|${settle ?? ''}`;
  const cache = ctx.cache ?? (ctx.cache = new Map());
  const hit = tag === 'base' ? cache.get(key) : undefined;
  if (hit) return hit;
  const r = ctx.sim({ doc: attempt.doc, kind, window, settle });
  if (tag === 'base') cache.set(key, r);
  return r;
}

function defaultKind(a: Attempt, q: string): RunKind {
  const wave = ['Vpp', 'Vmax', 'Vmin', 'Vavg', 'Vrms', 'freq', 'rise', 'duty', 'gain', 'phase'].includes(q);
  if (a.kind === 'bench') return 'bench';
  return wave ? 'tran' : 'op';
}

function seriesOf(res: TranRes, net: string, ref: string | null): Float64Array | null {
  const a = net === '0' ? null : res.v[net];
  if (net !== '0' && !a) return null;
  const b = ref && ref !== '0' ? res.v[ref] : null;
  if (ref && ref !== '0' && !b) return null;
  const n = res.time.length;
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) out[k] = (a ? a[k] : 0) - (b ? b[k] : 0);
  return out;
}

function windowed(res: TranRes, y: Float64Array): { t: number[]; y: number[] } {
  const t0 = res.t0 ?? res.time[0];
  return winOf(res.time, y, t0, res.time[res.time.length - 1]);
}

function staticV(res: AnalysisResult, net: string, ref: string | null): number | null {
  if (res.kind === 'op') {
    const a = net === '0' ? 0 : res.v[net];
    const b = !ref || ref === '0' ? 0 : res.v[ref];
    return a === undefined || b === undefined ? null : a - b;
  }
  if (res.kind === 'tran') {
    const y = seriesOf(res, net, ref);
    if (!y) return null;
    const w = windowed(res, y);
    return meanOf(w.t, w.y);
  }
  return null;
}

function pinCurrent(res: AnalysisResult, pid: string, pin: string): number | null {
  if (res.kind === 'op') return res.i[pid]?.[pin] ?? null;
  if (res.kind === 'tran') {
    const y = res.i[pid]?.[pin];
    if (!y) return null;
    const w = windowed(res, y);
    return meanOf(w.t, w.y);
  }
  return null;
}

/** LED lit? current into the anode above 0.5 mA */
function ledOn(res: AnalysisResult, pid: string): number | null {
  const i = pinCurrent(res, pid, 'A');
  return i === null ? null : i > 0.5e-3 ? 1 : 0;
}

function logicOf(v: number | null, vil = 0.8, vih = 2.0): 0 | 1 | null {
  if (v === null || !Number.isFinite(v)) return null;
  if (v >= vih) return 1;
  if (v <= vil) return 0;
  return null;
}

const SEG_PINS: Record<string, string> = { a: '7', b: '6', c: '4', d: '2', e: '1', f: '9', g: '10' };

function seg7Digit(lit: string): number | null {
  // CD4511B font (tail-less 6 and 9) and the tailed variants are both accepted as the digit
  const tailed: Record<number, string> = { 6: 'acdefg', 9: 'abcdfg', 7: 'abcf' };
  for (const [d, segs] of Object.entries(CD4511_FONT)) if (sortSeg(segs) === lit) return Number(d);
  for (const [d, segs] of Object.entries(tailed)) if (sortSeg(segs) === lit) return Number(d);
  return lit === '' ? -1 : null;
}
const sortSeg = (s: string) => s.split('').sort().join('');

/** read an output from an OP result; returns 0/1 (or a digit for seg7), null when undefined */
function readOutput(r: Read, res: AnalysisResult, b: Binding, ctx: CheckContext, attempt = ctx.attempt): { v: number | null; label: string; volts?: number } {
  if ('at' in r) {
    const rr = resolveEndpoint(r.at, b, { ...ctx, attempt });
    if (!rr.net) return { v: null, label: rr.label.mk };
    const V = staticV(res, rr.net, null);
    return { v: logicOf(V, r.vil, r.vih), label: rr.label.mk, volts: V ?? undefined };
  }
  if ('boardLed' in r) return { v: ledOn(res, `__led${r.boardLed}`), label: `LED${r.boardLed}` };
  if ('led' in r) {
    const pid = b.get(r.led);
    return { v: typeof pid === 'string' ? ledOn(res, pid) : null, label: r.led };
  }
  if ('probe' in r) {
    if (res.kind === 'digital') {
      const p = res.probes.find((x) => x.name === r.probe);
      const v = p ? res.final[p.net] : undefined;
      return { v: v === 0 || v === 1 ? v : null, label: r.probe };
    }
    const part = attempt.doc.parts.find((p) => p.type === 'logic.probe' && (p.params.name === r.probe || p.ref === r.probe));
    const net = part ? attempt.pinNet(part.id, 'A') : null;
    return { v: net ? logicOf(staticV(res, net, null)) : null, label: r.probe };
  }
  const pid = b.get(r.seg7);
  if (typeof pid !== 'string') return { v: null, label: r.seg7 };
  let lit = '';
  for (const [s, pin] of Object.entries(SEG_PINS)) {
    const i = pinCurrent(res, pid, pin);
    if (i !== null && Math.abs(i) > 0.5e-3) lit += s;
  }
  return { v: seg7Digit(sortSeg(lit)), label: r.seg7 };
}

function expectOk(x: number, e: Expect): boolean {
  if (!Number.isFinite(x)) return false;
  if (e.value !== undefined) {
    const tol = Math.max(e.tolAbs ?? 0, (e.tolRel ?? 0) * Math.abs(e.value));
    if (Math.abs(x - e.value) > tol) return false;
  }
  if (e.min !== undefined && x < e.min) return false;
  if (e.max !== undefined && x > e.max) return false;
  return true;
}

function expectText(e: Expect, unit: string): string {
  const parts: string[] = [];
  if (e.value !== undefined) {
    const tol = Math.max(e.tolAbs ?? 0, (e.tolRel ?? 0) * Math.abs(e.value));
    parts.push(`${formatEng(e.value, unit, 4)} ± ${formatEng(tol, unit, 2)}`);
  }
  if (e.min !== undefined && e.max !== undefined) parts.push(`${formatEng(e.min, unit, 3)} … ${formatEng(e.max, unit, 3)}`);
  else if (e.min !== undefined) parts.push(`≥ ${formatEng(e.min, unit, 3)}`);
  else if (e.max !== undefined) parts.push(`≤ ${formatEng(e.max, unit, 3)}`);
  return parts.join(', ');
}

// ───────────── leaf checks ─────────────

function getPath(obj: unknown, path: string): unknown {
  let cur: any = obj;
  for (const k of path.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[k];
  }
  return cur;
}

function settingValue(a: Attempt, path: string): unknown {
  if (path.startsWith('analysis.')) return getPath(a.kind === 'bench' ? undefined : a.doc.analysis, path.slice(9));
  if (path.startsWith('doc.')) return getPath(a.doc.instruments, path.slice(4));
  if (path.startsWith('cable.')) return a.bench?.cables.find((c) => c.from === path.slice(6))?.to ?? null;
  return getPath(a.bench?.instruments, path);
}

function evalSeries(c: Extract<Check, { kind: 'series' }>, b: Binding, ctx: CheckContext): CheckOutcome {
  const A = resolveEndpoint(c.a, b, ctx);
  const B = resolveEndpoint(c.b, b, ctx);
  if (!A.net || !B.net) return outcome(false, 'series', 'ENDPOINT_MISSING', (A.missing ?? B.missing)!, { targets: [A.target, B.target] });
  const a = ctx.attempt;
  const chainText = c.chain.map((x) => (Array.isArray(x.type) ? x.type : [x.type]).map(typeTitle).join('/')).join(' + ');
  const used = new Set<string>();
  const isInstrument = (pid: string) => {
    const p = partOf(a, pid);
    return !p || !!COMPONENT_BY_TYPE[p.type]?.instrument || p.type === 'logic.probe';
  };
  const found: string[] = [];
  const dfs = (net: string, remaining: number[]): boolean => {
    if (remaining.length === 0) return net === B.net;
    for (const idx of remaining) {
      const spec = c.chain[idx];
      const types = Array.isArray(spec.type) ? spec.type : [spec.type];
      for (const { part, pin } of a.netPins.get(net) ?? []) {
        if (used.has(part)) continue;
        const p = partOf(a, part)!;
        if (!types.includes(p.type) || !paramsOk(p.params, spec.params)) continue;
        const pins = COMPONENT_BY_TYPE[p.type].pins(p.params).map((x) => x.id);
        if (pins.length !== 2) continue;
        if (spec.forward && pin !== 'A' && pin !== '+') continue;
        const other = pins.find((x) => x !== pin)!;
        const next = a.pinNet(part, other);
        if (!next || next === net) continue;
        // intermediate node must be private to the chain (instruments/probes may observe it)
        const rest = remaining.filter((x) => x !== idx);
        if (rest.length > 0) {
          const others = (a.netPins.get(next) ?? []).filter((q) => q.part !== part && !isInstrument(q.part));
          if (others.length !== 1) continue;
        }
        used.add(part);
        found.push(p.ref);
        if (dfs(next, rest)) return true;
        used.delete(part);
        found.pop();
      }
    }
    return false;
  };
  const ok = dfs(A.net, c.chain.map((_, k) => k));
  return ok
    ? outcome(true, 'series', 'SERIES_OK', T(`${A.label.mk} → ${found.join(' → ')} → ${B.label.mk}`, `${A.label.en} → ${found.join(' → ')} → ${B.label.en}`), { nets: [A.net, B.net] })
    : outcome(false, 'series', 'SERIES_MISSING', T(`Нема сериска врска ${chainText} од ${A.label.mk} до ${B.label.mk}.`, `No series path ${chainText} from ${A.label.en} to ${B.label.en}.`), {
        targets: [A.target, B.target],
        nets: [A.net, B.net],
        hint: c.chain.some((x) => x.forward)
          ? T('Проверете ја насоката на диодата/LED: анодата (подолгиот извод) кон повисокиот потенцијал.', 'Check the diode/LED direction: anode (longer lead) towards the higher potential.')
          : undefined,
      });
}

function evalAnswer(q: Question | undefined, given: string | undefined): CheckOutcome {
  if (!q) return outcome(false, 'answer', 'NO_QUESTION', T('Непознато прашање.', 'Unknown question.'));
  if (given === undefined || given.trim() === '') return outcome(false, 'answer', 'NOT_ANSWERED', T('Одговорот уште не е внесен.', 'Not answered yet.'));
  switch (q.type) {
    case 'number': {
      const x = engValue(given, q.unit ?? '');
      if (!Number.isFinite(x)) return outcome(false, 'answer', 'NOT_A_NUMBER', T(`„${given}“ не е број${q.unit ? ` (единица ${q.unit})` : ''}.`, `"${given}" is not a number${q.unit ? ` (unit ${q.unit})` : ''}.`));
      const ok = q.expect ? expectOk(x, q.expect) : true;
      return outcome(ok, 'answer', ok ? 'ANSWER_OK' : 'ANSWER_WRONG', ok ? T(`Точно: ${formatEng(x, q.unit ?? '', 4)}.`, `Correct: ${formatEng(x, q.unit ?? '', 4)}.`) : T(`${formatEng(x, q.unit ?? '', 4)} не одговара на очекуваното.`, `${formatEng(x, q.unit ?? '', 4)} does not match the expected value.`), {
        measurements: [{ label: 'answer', value: x, unit: q.unit ?? '' }],
      });
    }
    case 'choice': {
      const sel = given.split(',').map((s) => s.trim()).filter(Boolean).sort();
      const want = [...(q.correct ?? [])].sort();
      const ok = sel.length === want.length && sel.every((s, k) => s === want[k]);
      return outcome(ok, 'answer', ok ? 'ANSWER_OK' : 'ANSWER_WRONG', ok ? T('Точно.', 'Correct.') : T('Не е точно — обидете се повторно.', 'Not correct — try again.'));
    }
    case 'expr': {
      try {
        const e = parseBool(given);
        const r = boolEquivalent(parseBool(q.expr!.equals), e, q.expr!.dontCare ?? []);
        // the answer may only use the declared variables
        const extra = r.vars.filter((v) => !q.expr!.vars.includes(v));
        if (extra.length) return outcome(false, 'answer', 'ANSWER_VARS', T(`Непозната променлива: ${extra.join(', ')}.`, `Unknown variable: ${extra.join(', ')}.`));
        if (r.equal) return outcome(true, 'answer', 'ANSWER_OK', T('Изразот е еквивалентен на бараната функција.', 'The expression is equivalent to the required function.'));
        const row = r.counterexample!;
        const bits = r.vars.map((v, k) => `${v}=${(row >> (r.vars.length - 1 - k)) & 1}`).join(', ');
        return outcome(false, 'answer', 'ANSWER_WRONG', T(`Не е еквивалентно: различно за ${bits}.`, `Not equivalent: differs at ${bits}.`));
      } catch (err) {
        return outcome(false, 'answer', 'PARSE_ERROR', T(`Изразот не може да се прочита: ${(err as Error).message}`, `Cannot read the expression: ${(err as Error).message}`));
      }
    }
    default:
      return outcome(true, 'answer', 'ANSWER_RECORDED', T('Одговорот е запишан.', 'Answer recorded.'));
  }
}

function attemptWith(ctx: CheckContext, mutate: (bench: BenchDoc | undefined, doc: CircuitDoc) => void): Attempt {
  if (ctx.attempt.kind === 'bench') {
    const bench: BenchDoc = JSON.parse(JSON.stringify(ctx.attempt.bench));
    mutate(bench, ctx.attempt.doc);
    return attemptFromBench(bench);
  }
  const doc: CircuitDoc = JSON.parse(JSON.stringify(ctx.attempt.doc));
  mutate(undefined, doc);
  return attemptFrom2d(doc);
}

function applyControl(ctl: Control, v: 0 | 1, b: Binding, bench: BenchDoc | undefined, doc: CircuitDoc): boolean {
  if ('dio' in ctl) {
    if (!bench) return false;
    bench.instruments.dio.dir[ctl.dio] = 'out';
    bench.instruments.dio.out[ctl.dio] = v;
    bench.revision++;
    return true;
  }
  const role = (ctl as any).dip ?? (ctl as any).logicIn ?? (ctl as any).toggle ?? (ctl as any).spdt;
  const pid = b.get(role);
  if (typeof pid !== 'string') return false;
  const part = bench ? bench.parts.find((p) => p.id === pid) : doc.parts.find((p) => p.id === pid);
  if (!part) return false;
  if ('dip' in ctl) part.params[`s${ctl.sw}`] = v === 1;
  else if ('logicIn' in ctl) part.params.value = String(v);
  else if ('toggle' in ctl) part.params.closed = v === 1;
  else part.params.pos = v === 1 ? 'B' : 'A';
  if (bench) bench.revision++;
  else doc.revision++;
  return true;
}

function evalLogicTable(c: Extract<Check, { kind: 'logic-table' }>, b: Binding, ctx: CheckContext): CheckOutcome {
  const n = c.inputs.length;
  const rows = c.rows ?? Array.from({ length: Math.min(1 << n, 64) }, (_, k) => k);
  const exprs: Record<string, ReturnType<typeof parseBool>> = {};
  for (const [k, s] of Object.entries(c.expr)) exprs[k] = parseBool(s);
  const failures: string[] = [];
  const failuresEn: string[] = [];
  const measurements: Measurement[] = [];
  for (const row of rows) {
    const bits = c.inputs.map((_, k) => ((row >> (n - 1 - k)) & 1) as 0 | 1);
    let applied = true;
    const att = attemptWith(ctx, (bench, doc) => {
      c.inputs.forEach((inp, k) => {
        if (!applyControl(inp.control, bits[k], b, bench, doc)) applied = false;
      });
    });
    if (!applied) return outcome(false, 'logic-table', 'CONTROL_MISSING', T('Влезовите не можат да се постават (недостасува прекинувач/линија).', 'The inputs cannot be set (switch/line missing).'));
    const kind: RunKind = att.kind === 'bench' ? 'op' : att.doc.parts.every((p) => COMPONENT_BY_TYPE[p.type]?.digital || p.type === 'ground' || p.type === 'rail') ? 'digital' : 'op';
    const res = simulate(ctx, kind, undefined, att, `row${row}`);
    if (!res.ok) return outcome(false, 'logic-table', 'SIM_FAILED', failedRun(res.error));
    // the actual input levels (pull-up or pull-down wiring are both fine)
    const env: Record<string, 0 | 1> = {};
    c.inputs.forEach((inp, k) => {
      const at = (inp as any).at as Endpoint | undefined;
      if (at) {
        const r = readOutput({ at }, res, b, ctx, att);
        env[inp.name] = (r.v ?? bits[k]) as 0 | 1;
      } else env[inp.name] = bits[k];
    });
    const rowTxt = c.inputs.map((i) => `${i.name}=${env[i.name]}`).join(' ');
    for (const o of c.outputs) {
      const got = readOutput(o.read, res, b, ctx, att);
      const want = exprs[o.name] ? evalBool(exprs[o.name], env) : null;
      if (want === null) continue;
      if (got.v !== want) {
        const g = got.v === null ? 'X' : String(got.v);
        failures.push(`${rowTxt}: ${o.name}=${g} (очекувано ${want})`);
        failuresEn.push(`${rowTxt}: ${o.name}=${g} (expected ${want})`);
      }
      if (got.volts !== undefined && measurements.length < 32) measurements.push({ label: `${o.name} @ ${rowTxt}`, value: got.volts, unit: 'V' });
    }
    if (failures.length >= 4) break;
  }
  return failures.length
    ? outcome(false, 'logic-table', 'TRUTH_TABLE_MISMATCH', T(`Таблицата не се совпаѓа: ${failures.join('; ')}`, `Truth table mismatch: ${failuresEn.join('; ')}`), { measurements })
    : outcome(true, 'logic-table', 'TRUTH_TABLE_OK', T(`Сите ${rows.length} комбинации даваат точен излез.`, `All ${rows.length} combinations give the correct output.`), { measurements });
}

function evalSequence(c: Extract<Check, { kind: 'sequence' }>, b: Binding, ctx: CheckContext): CheckOutcome {
  const a = ctx.attempt;
  const f = a.kind === 'bench' ? Number(a.bench!.instruments.fgen.freq) : Number(a.doc.parts.find((p) => p.type === 'logic.clock')?.params.freq ?? 0);
  if (!(f > 0)) return outcome(false, 'sequence', 'NO_CLOCK', T('Нема такт-сигнал (вклучете го функцискиот генератор).', 'No clock signal (turn the function generator on).'));
  if (a.kind === 'bench' && !a.bench!.instruments.fgen.on) return outcome(false, 'sequence', 'FGEN_OFF', T('Функцискиот генератор е исклучен.', 'The function generator is off.'), { targets: [{ control: 'fgen.on' }] });
  // one extra period of slack: samples are aligned to the generator's own period grid (phase 0 at t = 0)
  const res = simulate(ctx, a.kind === 'bench' ? 'bench' : 'tran', (c.periods + 1) / f);
  if (!res.ok || res.kind !== 'tran') return outcome(false, 'sequence', 'SIM_FAILED', failedRun(res.ok ? undefined : res.error, T('нема временски резултат', 'no time-domain result')));
  const t0 = res.t0;
  const per = Math.max(1, Math.min(8, Math.round(c.perPeriod ?? 1)));
  // one sample: a quarter period after the clock edge; several: the middle of each slice of the period
  const phase = per === 1 ? 0.25 : 0.5;
  const samples: number[] = [];
  const lanes: Array<Array<0 | 1 | null>> = (c.trace ?? []).map(() => []);
  const lvl = (v: number | null): 0 | 1 | null => (v === 0 || v === 1 ? v : null);
  const k0 = Math.ceil(t0 * f - 1e-9);
  for (let k = 0; k < c.periods * per; k++) {
    const tq = (k0 + (k + phase) / per) / f;
    // nearest sample index
    let lo = 0;
    let hi = res.time.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (res.time[mid] <= tq) lo = mid;
      else hi = mid;
    }
    const snap: OpRes = { kind: 'op', v: {}, i: {}, power: {}, parts: {}, meters: {}, floating: [], reqId: 0, requested: 'op', docId: '', revision: 0, ok: true, issues: [], pinNet: {}, elapsedMs: 0 };
    for (const [net, arr] of Object.entries(res.v)) snap.v[net] = arr[lo];
    for (const [pid, pins] of Object.entries(res.i)) {
      snap.i[pid] = {};
      for (const [pin, arr] of Object.entries(pins)) snap.i[pid][pin] = arr[lo];
    }
    const vals = c.outputs.map((o) => readOutput(o.read, snap, b, ctx).v);
    if (c.trace) c.trace.forEach((o, j) => lanes[j].push(lvl(readOutput(o.read, snap, b, ctx).v)));
    if (vals.some((v) => v === null)) samples.push(NaN);
    else if (c.decode === 'seg7' || c.outputs.length === 1) samples.push(vals[0]!);
    else samples.push(vals.reduce((acc: number, v, k) => acc + (v as number) * (1 << k), 0));
  }
  const exp = c.expect;
  let obs = samples.slice(per); // the first period may still carry the start-up state
  if (c.collapse) obs = obs.filter((v, k) => k === 0 || !(v === obs[k - 1] || (Number.isNaN(v) && Number.isNaN(obs[k - 1]))));
  let match = false;
  for (let off = 0; off < exp.length && !match; off++) match = obs.every((v, k) => v === exp[(off + k) % exp.length]);
  const shown = obs.map((v) => (Number.isNaN(v) ? 'X' : v < 0 ? '–' : String(v))).join(' ');
  const o = match
    ? outcome(true, 'sequence', 'SEQUENCE_OK', T(`Набљудувана низа: ${shown}`, `Observed sequence: ${shown}`))
    : outcome(false, 'sequence', 'SEQUENCE_WRONG', T(`Набљудувана низа: ${shown}; очекувана (циклично): ${exp.join(' ')}`, `Observed sequence: ${shown}; expected (cyclic): ${exp.join(' ')}`));
  // the first period is skipped like in the comparison
  if (c.trace) o.trace = { perPeriod: per, lanes: c.trace.map((t, j) => ({ name: t.name, v: lanes[j].slice(per) })) };
  return o;
}

function evalMeasure(c: Extract<Check, { kind: 'measure' }>, b: Binding, ctx: CheckContext): CheckOutcome {
  const a = ctx.attempt;
  const kind = c.analysis ?? defaultKind(a, c.q);
  const A = c.at ? resolveEndpoint(c.at, b, ctx) : null;
  const R = c.ref ? resolveEndpoint(c.ref, b, ctx) : null;
  if (A && !A.net) return outcome(false, 'measure', 'ENDPOINT_MISSING', A.missing!, { targets: [A.target] });
  if (R && !R.net) return outcome(false, 'measure', 'ENDPOINT_MISSING', R.missing!, { targets: [R.target] });
  const res = simulate(ctx, kind, c.window, ctx.attempt, 'base', c.settle);
  if (!res.ok) return outcome(false, 'measure', 'SIM_FAILED', failedRun(res.error));
  let x: number | null = null;
  let unit = 'V';
  let label = A ? A.label : T(c.role ?? '?', c.role ?? '?');
  if (res.kind === 'phasor' && (c.q === 'gain' || c.q === 'phase')) {
    // steady-state sinusoidal gain/phase of `at` relative to `ref` from the phasor solution
    if (!A || !R) return outcome(false, 'measure', 'NO_REF', T('Недостасува референтен сигнал.', 'Reference signal missing.'));
    const ph = (n: string) => (n === '0' ? { re: 0, im: 0 } : res.v[n]);
    const vo = ph(A.net!);
    const vi = ph(R.net!);
    if (!vo || !vi || Math.hypot(vi.re, vi.im) < 1e-15) return outcome(false, 'measure', 'NO_VALUE', T('Нема фазор на влезот.', 'No input phasor.'));
    const den = vi.re * vi.re + vi.im * vi.im;
    const hr = (vo.re * vi.re + vo.im * vi.im) / den;
    const hi = (vo.im * vi.re - vo.re * vi.im) / den;
    const deg = (Math.atan2(hi, hr) * 180) / Math.PI;
    const mag = Math.hypot(hr, hi);
    const lbl = T(`${c.q === 'gain' ? 'засилување' : 'фаза'} ${A.label.mk}/${R.label.mk} @ ${formatEng(res.freq, 'Hz', 4)}`, `${c.q} ${A.label.en}/${R.label.en} @ ${formatEng(res.freq, 'Hz', 4)}`);
    const val = c.q === 'phase' ? deg : Math.abs(deg) > 90 ? -mag : mag;
    const ok = expectOk(val, c.expect);
    const u = c.q === 'phase' ? '°' : '';
    const txt = u ? `${val.toFixed(2)}°` : String(Math.round(val * 1000) / 1000);
    return outcome(ok, 'measure', ok ? 'MEASURE_OK' : 'MEASURE_OUT_OF_RANGE', ok ? T(`${lbl.mk} = ${txt}`, `${lbl.en} = ${txt}`) : T(`${lbl.mk} = ${txt}; очекувано ${expectText(c.expect, u)}`, `${lbl.en} = ${txt}; expected ${expectText(c.expect, u)}`), {
      measurements: [{ label: lbl.mk, value: val, unit: u }],
      targets: [A.target],
      nets: [A.net!],
    });
  }
  const wave = (): Float64Array | null => (res.kind === 'tran' && A ? seriesOf(res, A.net!, R?.net ?? null) : null);
  switch (c.q) {
    case 'V':
      x = A ? staticV(res, A.net!, R?.net ?? null) : null;
      break;
    case 'logic':
      x = A ? logicOf(staticV(res, A.net!, R?.net ?? null)) : null;
      unit = '';
      break;
    case 'I': {
      unit = 'A';
      const pid = c.role ? b.get(c.role) : null;
      const part = typeof pid === 'string' ? partOf(a, pid) : undefined;
      if (!part) return outcome(false, 'measure', 'PART_MISSING', T(`Недостасува ${c.role}.`, `${c.role} is missing.`));
      const pin = resolvePin(part.type, c.pin ?? '1') ?? '1';
      x = pinCurrent(res, part.id, pin);
      label = T(`струја во ${part.ref}.${pin}`, `current into ${part.ref}.${pin}`);
      break;
    }
    case 'P': {
      unit = 'W';
      const pid = c.role ? b.get(c.role) : null;
      x = res.kind === 'op' && typeof pid === 'string' ? (res.power[pid] ?? null) : null;
      label = T(`моќност на ${c.role}`, `power of ${c.role}`);
      break;
    }
    case 'led': {
      unit = '';
      const pid = c.role ? b.get(c.role) : null;
      x = typeof pid === 'string' ? ledOn(res, pid) : null;
      label = T(`LED ${c.role}`, `LED ${c.role}`);
      break;
    }
    case 'meter': {
      const pid = c.role ? b.get(c.role) : '__dmm';
      const m = typeof pid === 'string' ? (res as OpRes | TranRes).meters?.[pid] : undefined;
      if (!m) return outcome(false, 'measure', 'NO_METER', T('Инструментот не е поврзан/вклучен.', 'The instrument is not connected/on.'));
      if (m.status !== 'ok' || m.value === null) return outcome(false, 'measure', `METER_${m.status.toUpperCase()}`, T(`Инструментот покажува: ${m.status === 'OL' ? 'OL (надвор од опсег)' : m.status === 'open' ? 'отворени водови' : m.status === 'powered' ? 'колото е под напон (Ω не се мери)' : m.status}`, `The instrument shows: ${m.status}`));
      x = m.value;
      unit = m.unit;
      label = T(`отчитување ${m.mode}`, `reading ${m.mode}`);
      break;
    }
    case 'Vpp':
    case 'Vmax':
    case 'Vmin':
    case 'Vavg':
    case 'Vrms':
    case 'freq':
    case 'rise':
    case 'duty':
    case 'gain':
    case 'phase': {
      const y = wave();
      if (!y || res.kind !== 'tran') return outcome(false, 'measure', 'NEEDS_TRAN', T('Потребна е временска анализа (сигналите не се менуваат или нема резултат).', 'A time-domain run is needed (signals are static or missing).'));
      const w = windowed(res, y);
      if (c.q === 'Vpp') x = vmax(w.y) - vmin(w.y);
      else if (c.q === 'Vmax') x = vmax(w.y);
      else if (c.q === 'Vmin') x = vmin(w.y);
      else if (c.q === 'Vavg') x = waveStats(w.t, w.y).avg;
      else if (c.q === 'Vrms') x = waveStats(w.t, w.y).rms;
      else if (c.q === 'freq') {
        unit = 'Hz';
        x = periodic(w.t, w.y)?.freq ?? null;
      } else if (c.q === 'duty') {
        unit = '%';
        const pi = periodic(w.t, w.y);
        x = pi && Number.isFinite(pi.duty) ? pi.duty * 100 : null;
      } else if (c.q === 'rise') {
        unit = 's';
        x = riseTime(w.t, w.y, vmin(w.y), vmax(w.y), w.t[0]);
      } else {
        // gain / phase of `at` relative to `ref` (both measured to ground) at the fundamental of `ref`
        if (!R) return outcome(false, 'measure', 'NO_REF', T('Недостасува референтен сигнал.', 'Reference signal missing.'));
        const yin = seriesOf(res, R.net!, null)!;
        const yout = seriesOf(res, A!.net!, null)!;
        const wi = windowed(res, yin);
        const wo = windowed(res, yout);
        const per = periodic(wi.t, wi.y);
        if (!per) return outcome(false, 'measure', 'NOT_PERIODIC', T('Влезниот сигнал не е периодичен во прозорецот.', 'The input is not periodic in the window.'));
        const periods = Math.max(1, Math.floor((wi.t[wi.t.length - 1] - wi.t[0]) * per.freq));
        const fi = fundamental(res.time, yin, per.freq, periods);
        const fo = fundamental(res.time, yout, per.freq, periods);
        let dphi = fo.phaseDeg - fi.phaseDeg;
        while (dphi > 180) dphi -= 360;
        while (dphi <= -180) dphi += 360;
        if (c.q === 'phase') {
          unit = '°';
          x = dphi;
        } else {
          unit = '';
          x = (fo.amp / Math.max(fi.amp, 1e-15)) * (Math.abs(dphi) > 90 ? -1 : 1);
        }
        void wo;
      }
      break;
    }
  }
  if (['Vpp', 'Vmax', 'Vmin', 'Vavg', 'Vrms', 'freq', 'rise', 'duty'].includes(c.q)) label = T(`${c.q}(${label.mk})`, `${c.q}(${label.en})`);
  else if (c.q === 'gain' || c.q === 'phase') label = T(`${c.q === 'gain' ? 'засилување' : 'фаза'} ${label.mk}/${R?.label.mk ?? ''}`, `${c.q} ${label.en}/${R?.label.en ?? ''}`);
  if (x === null || !Number.isFinite(x)) return outcome(false, 'measure', 'NO_VALUE', T(`Не може да се измери ${label.mk} (недефинирано).`, `Cannot measure ${label.en} (undefined).`), { targets: A ? [A.target] : [] });
  const ok = expectOk(x, c.expect);
  const m = { label: label.mk, value: x, unit };
  const txt = unit ? formatEng(x, unit, 4) : String(Math.round(x * 1000) / 1000);
  return outcome(ok, 'measure', ok ? 'MEASURE_OK' : 'MEASURE_OUT_OF_RANGE', ok ? T(`${label.mk} = ${txt}`, `${label.en} = ${txt}`) : T(`${label.mk} = ${txt}; очекувано ${expectText(c.expect, unit)}`, `${label.en} = ${txt}; expected ${expectText(c.expect, unit)}`), {
    measurements: [m],
    targets: A ? [A.target] : [],
    nets: A?.net ? [A.net] : [],
  });
}

function evalRecord(t: MeasureTable | undefined, rec: TableRecord | undefined): CheckOutcome {
  if (!t) return outcome(false, 'record', 'NO_TABLE', T('Непозната табела.', 'Unknown table.'));
  const got = rec?.rows ?? {};
  const missing = t.rows.map((_, k) => k).filter((k) => !got[k]);
  if (missing.length) {
    const r = t.rows[missing[0]];
    const comb = Object.entries(r.in).map(([k, v]) => `${k}=${v}`).join(', ');
    return outcome(false, 'record', 'TABLE_INCOMPLETE', T(`Запишани ${t.rows.length - missing.length} од ${t.rows.length} редови. Следно: поставете ${comb} и запишете.`, `Recorded ${t.rows.length - missing.length} of ${t.rows.length} rows. Next: set ${comb} and record.`));
  }
  const bad: string[] = [];
  t.rows.forEach((r, k) => {
    if (!r.expect) return;
    for (const [name, want] of Object.entries(r.expect)) {
      const out = t.outputs.find((o) => o.name === name);
      const v = got[k].values[name];
      const lv = out?.q === 'V' ? logicOf(v) : v;
      if (lv !== want) bad.push(`${Object.entries(r.in).map(([a, b]) => `${a}=${b}`).join(',')} → ${name}`);
    }
  });
  return bad.length
    ? outcome(false, 'record', 'TABLE_WRONG', T(`Измерените вредности не ја следат очекуваната функција: ${bad.join('; ')}`, `Measured values do not follow the expected function: ${bad.join('; ')}`))
    : outcome(true, 'record', 'TABLE_OK', T('Табелата е пополнета и е конзистентна.', 'Table complete and consistent.'));
}

function benchSide(a: Attempt): Side {
  return { parts: a.parts.map((p) => ({ ...p })), pinNet: Object.fromEntries(a.parts.map((p) => [p.id, Object.fromEntries((COMPONENT_BY_TYPE[p.type]?.pins(p.params) ?? []).map((pd) => [pd.id, a.pinNet(p.id, pd.id) ?? `~${p.id}.${pd.id}`]))])) };
}

function evalEquivalent(c: Extract<Check, { kind: 'equivalent' }>, ctx: CheckContext): CheckOutcome {
  const ref = ctx.ex.reference;
  if (!ref) return outcome(false, 'equivalent', 'NO_REFERENCE', T('Вежбата нема референтна шема.', 'The exercise has no reference schematic.'));
  const ignore = new Set(c.ignoreTypes ?? []);
  const isIgnored = (t: string) => ignore.has(t) || !!COMPONENT_BY_TYPE[t]?.instrument || t === 'ground' || t === 'logic.probe';
  const target = sideFromDoc(ref);
  const attempt = ctx.attempt.kind === 'bench' ? benchSide(ctx.attempt) : sideFromDoc(ctx.attempt.doc);
  const alias: Record<string, string> = {};
  for (const [k, sig] of Object.entries(c.netAlias ?? {})) {
    const n = ctx.attempt.netOfSignal(sig);
    if (n) alias[k] = n;
  }
  const r = compareCircuits(target, attempt, { netAlias: alias, matchValues: c.matchValues ?? true, ignoreTypes: isIgnored });
  if (r.equivalent) return outcome(true, 'equivalent', 'EQUIVALENT', T('Вашето коло е електрично еквивалентно со референтната шема.', 'Your circuit is electrically equivalent to the reference schematic.'));
  const msgs: string[] = [];
  const msgsEn: string[] = [];
  if (r.missingParts.length) {
    msgs.push(`недостасуваат делови: ${r.missingParts.join(', ')}`);
    msgsEn.push(`missing parts: ${r.missingParts.join(', ')}`);
  }
  for (const m of r.missing.slice(0, 3)) {
    const g = m.groups.map((grp) => grp.map((p) => `${p.ref}.${p.pin}`).join('+')).join(' | ');
    msgs.push(`недостасува врска: ${g}`);
    msgsEn.push(`missing connection: ${g}`);
  }
  for (const m of r.merged.slice(0, 3)) {
    const g = m.pins.map((p) => `${p.ref}.${p.pin}`).join(', ');
    msgs.push(`непредвидена врска (${m.targetNets.join(' + ')}): ${g}`);
    msgsEn.push(`unexpected connection (${m.targetNets.join(' + ')}): ${g}`);
  }
  return outcome(false, 'equivalent', 'NOT_EQUIVALENT', T(msgs.join('; '), msgsEn.join('; ')));
}

/** evaluate one check under a binding; returns null if a role it needs is not decided yet */
export function evalCheck(c: Check, b: Binding, ctx: CheckContext): CheckOutcome | null {
  switch (c.kind) {
    case 'part': {
      if (!b.has(c.role)) return null;
      const pid = b.get(c.role);
      const spec = roleSpec(ctx.ex, c.role);
      const p = typeof pid === 'string' ? partOf(ctx.attempt, pid) : undefined;
      if (p) return outcome(true, 'part', 'PART_OK', T(`${c.role}: ${typeTitle(p.type)} (${p.ref})`, `${c.role}: ${COMPONENT_BY_TYPE[p.type]?.title.en ?? p.type} (${p.ref})`));
      const want = spec ? typesOf(spec).map(typeTitle).join(' / ') : c.role;
      return outcome(false, 'part', 'PART_MISSING', T(`Недостасува ${c.role}: ${want}${spec?.params ? ' со бараната вредност' : ''}.`, `Missing ${c.role}: ${want}${spec?.params ? ' with the required value' : ''}.`), {
        targets: [{ role: c.role }],
        hint: T('Повлечете го делот од библиотеката и поставете го на плочата.', 'Drag the part from the library onto the board.'),
      });
    }
    case 'count': {
      const types = Array.isArray(c.type) ? c.type : [c.type];
      const n = ctx.attempt.parts.filter((p) => types.includes(p.type) && paramsOk(p.params, c.params)).length;
      return outcome(n >= c.min, 'count', n >= c.min ? 'COUNT_OK' : 'COUNT_LOW', T(`${types.map(typeTitle).join('/')}: ${n} (потребни ${c.min})`, `${types.join('/')}: ${n} (need ${c.min})`));
    }
    case 'connected':
    case 'not-connected': {
      const need = rolesOf(c, ctx.ex);
      for (const r of need) if (!b.has(r)) return null;
      const A = resolveEndpoint(c.a, b, ctx);
      const B = resolveEndpoint(c.b, b, ctx);
      if (c.kind === 'connected') {
        if (!A.net || !B.net) return outcome(false, c.kind, 'ENDPOINT_MISSING', (A.missing ?? B.missing)!, { targets: [A.target, B.target] });
        if (A.net === B.net) return outcome(true, c.kind, 'CONNECTED', T(`${A.label.mk} ↔ ${B.label.mk}: поврзани`, `${A.label.en} ↔ ${B.label.en}: connected`), { nets: [A.net] });
        return outcome(false, c.kind, 'NOT_CONNECTED', T(`${A.label.mk} и ${B.label.mk} не се поврзани (различни јазли).`, `${A.label.en} and ${B.label.en} are not connected (different nodes).`), {
          targets: [A.target, B.target],
          nets: [A.net, B.net],
          hint: ctx.attempt.kind === 'bench' ? T('Дупките во ист ред од 5 (a–e или f–j) се поврзани; соседниот ред не е. Ставете жица од редот на едниот крај до редот на другиот.', 'Holes in one 5-hole row (a–e or f–j) are connected; the next row is not. Run a wire from one row to the other.') : T('Нацртајте жица меѓу двата пина (крајот мора да падне точно на пинот).', 'Draw a wire between the two pins (the end must land exactly on the pin).'),
        });
      }
      if (!A.net || !B.net || A.net !== B.net) return outcome(true, c.kind, 'NOT_CONNECTED_OK', T(`${A.label.mk} и ${B.label.mk} се одвоени.`, `${A.label.en} and ${B.label.en} are separate.`));
      return outcome(false, c.kind, 'SHORTED', T(`${A.label.mk} и ${B.label.mk} се кусо врзани (ист јазол)!`, `${A.label.en} and ${B.label.en} are shorted (same node)!`), { targets: [A.target, B.target], nets: [A.net] });
    }
    case 'series': {
      for (const r of rolesOf(c, ctx.ex)) if (!b.has(r)) return null;
      return evalSeries(c, b, ctx);
    }
    case 'power': {
      const p = ctx.attempt.bench?.power;
      if (!p) return outcome(false, 'power', 'NO_BENCH', T('Нема работна маса.', 'No bench.'));
      const okW = c.workstation === undefined || p.workstation === c.workstation;
      const okB = c.board === undefined || p.board === c.board;
      const want = (x: boolean | undefined, mk: string, en: string) => (x === undefined ? null : { mk: `${mk} ${x ? 'вклучено' : 'исклучено'}`, en: `${en} ${x ? 'on' : 'off'}` });
      const parts = [want(c.workstation, 'напојување на работната станица', 'workstation power'), want(c.board, 'напојување на плочата', 'prototyping board power')].filter(Boolean) as Tr[];
      return okW && okB
        ? outcome(true, 'power', 'POWER_OK', T(parts.map((x) => x.mk).join(', '), parts.map((x) => x.en).join(', ')))
        : outcome(false, 'power', 'POWER_WRONG', T(`Потребно: ${parts.map((x) => x.mk).join(', ')}.`, `Required: ${parts.map((x) => x.en).join(', ')}.`), { targets: [{ control: okW ? 'power.board' : 'power.workstation' }] });
    }
    case 'setting': {
      const v = settingValue(ctx.attempt, c.path);
      let ok: boolean;
      if (c.eq !== undefined) ok = typeof c.eq === 'number' ? Math.abs(Number(v) - c.eq) <= 1e-9 * Math.max(1, Math.abs(c.eq)) : String(v) === String(c.eq);
      else {
        const x = Number(v);
        ok = Number.isFinite(x) && (c.min === undefined || x >= c.min) && (c.max === undefined || x <= c.max);
      }
      const want = c.eq !== undefined ? String(c.eq) : `${c.min ?? '−∞'} … ${c.max ?? '∞'}`;
      return outcome(ok, 'setting', ok ? 'SETTING_OK' : 'SETTING_WRONG', T(`${c.path} = ${String(v)}${ok ? '' : ` (потребно ${want})`}`, `${c.path} = ${String(v)}${ok ? '' : ` (required ${want})`}`), { targets: ok ? [] : [{ control: c.path }] });
    }
    case 'param': {
      if (!b.has(c.role)) return null;
      const pid = b.get(c.role);
      const p = typeof pid === 'string' ? partOf(ctx.attempt, pid) : undefined;
      if (!p) return outcome(false, 'param', 'PART_MISSING', T(`Недостасува ${c.role}.`, `${c.role} is missing.`), { targets: [{ role: c.role }] });
      const ok = condOk(p.params[c.key], c.cond);
      const want = c.cond.eq !== undefined ? String(c.cond.eq) : `${c.cond.min ?? ''} … ${c.cond.max ?? ''} ${c.cond.unit ?? ''}`;
      return outcome(ok, 'param', ok ? 'PARAM_OK' : 'PARAM_WRONG', T(`${p.ref}.${c.key} = ${String(p.params[c.key])}${ok ? '' : ` (потребно ${want})`}`, `${p.ref}.${c.key} = ${String(p.params[c.key])}${ok ? '' : ` (required ${want})`}`), { targets: ok ? [] : [{ role: c.role }] });
    }
    case 'measure':
      for (const r of rolesOf(c, ctx.ex)) if (!b.has(r)) return null;
      return evalMeasure(c, b, ctx);
    case 'logic-table':
      for (const r of rolesOf(c, ctx.ex)) if (!b.has(r)) return null;
      return evalLogicTable(c, b, ctx);
    case 'sequence':
      for (const r of rolesOf(c, ctx.ex)) if (!b.has(r)) return null;
      return evalSequence(c, b, ctx);
    case 'record':
      return evalRecord(ctx.ex.tables?.find((t) => t.id === c.table), ctx.tables[c.table]);
    case 'answer':
      return evalAnswer(ctx.ex.questions?.find((q) => q.id === c.id), ctx.answers[c.id]);
    case 'equivalent':
      return evalEquivalent(c, ctx);
    case 'ran': {
      const lr = ctx.lastRun;
      const rev = ctx.attempt.kind === 'bench' ? ctx.attempt.bench!.revision : ctx.attempt.doc.revision;
      const ok = !!lr && lr.kind === c.analysis && lr.revision === rev;
      return outcome(ok, 'ran', ok ? 'RAN_OK' : 'NOT_RUN', ok ? T('Анализата е извршена на тековната верзија.', 'The analysis ran on the current revision.') : T(`Извршете ја анализата (${c.analysis}) на тековното коло.`, `Run the analysis (${c.analysis}) on the current circuit.`), { targets: ok ? [] : [{ control: `run.${c.analysis}` }] });
    }
    case 'all': {
      const outs: CheckOutcome[] = [];
      for (const x of c.checks) {
        const o = evalCheck(x, b, ctx);
        if (o === null) return null;
        outs.push(o);
      }
      const bad = outs.filter((o) => !o.ok);
      if (!bad.length) return outcome(true, 'all', 'ALL_OK', T(outs.map((o) => o.detail.mk).join('; '), outs.map((o) => o.detail.en).join('; ')), { measurements: outs.flatMap((o) => o.measurements), nets: outs.flatMap((o) => o.nets) });
      return { ...bad[0], measurements: outs.flatMap((o) => o.measurements) };
    }
    case 'any': {
      const outs: CheckOutcome[] = [];
      for (const x of c.checks) {
        const o = evalCheck(x, b, ctx);
        if (o === null) return null;
        if (o.ok) return o;
        outs.push(o);
      }
      return outs[0] ?? outcome(false, 'any', 'NONE', T('Ниеден услов не е исполнет.', 'No condition met.'));
    }
    case 'not': {
      const o = evalCheck(c.check, b, ctx);
      if (o === null) return null;
      return { ...o, ok: !o.ok, code: o.ok ? 'NOT_FAILED' : 'NOT_OK' };
    }
  }
}

// ───────────── role binding search ─────────────

function flatten(c: Check): Check[] {
  return c.kind === 'all' ? c.checks.flatMap(flatten) : [c];
}

/**
 * Evaluate a list of checks: bind every role they mention to a learner part (or a gate slot) so that as many
 * structural checks as possible hold, then evaluate behavioural checks (simulation) under that binding.
 */
export function evaluate(checks: Check[], ctx: CheckContext, budget = 60000): Evaluation {
  const leaves = checks.flatMap(flatten);
  const ex = ctx.ex;
  const roles = new Set<string>();
  for (const c of leaves) rolesOf(c, ex, roles);
  // parent roles of slots first
  const partRoles = [...roles].filter((r) => !roleSpec(ex, r)?.slotOf);
  const slotRoles = [...roles].filter((r) => !!roleSpec(ex, r)?.slotOf);
  const cands = new Map<string, string[]>();
  for (const r of partRoles) {
    const spec = roleSpec(ex, r);
    const types = spec ? typesOf(spec) : [];
    const list = ctx.attempt.parts.filter((p) => types.includes(p.type) && paramsOk(p.params, spec?.params)).map((p) => p.id);
    const pref = ctx.preferred?.[r];
    if (pref && list.includes(pref)) list.splice(list.indexOf(pref), 1), list.unshift(pref);
    cands.set(r, list);
  }
  partRoles.sort((a, b) => (cands.get(a)!.length - cands.get(b)!.length) || a.localeCompare(b));
  const order = [...partRoles, ...slotRoles];
  const structural = leaves.filter(isStructural);
  const roleSets = structural.map((c) => rolesOf(c, ex));
  const b: Binding = new Map();
  let best: { score: number; binding: Binding } = { score: -1, binding: new Map() };
  let nodes = 0;
  let done = false;
  const score = (): number => {
    let s = 0;
    structural.forEach((c, k) => {
      if ([...roleSets[k]].every((r) => b.has(r))) {
        const o = evalCheck(c, b, ctx);
        if (o?.ok) s++;
      }
    });
    return s;
  };
  const consistent = (newRole: string): boolean => {
    for (let k = 0; k < structural.length; k++) {
      const rs = roleSets[k];
      if (!rs.has(newRole)) continue;
      if (![...rs].every((r) => b.has(r))) continue;
      const o = evalCheck(structural[k], b, ctx);
      if (o && !o.ok) return false;
    }
    return true;
  };
  const dfs = (i: number): void => {
    if (done || ++nodes > budget) return;
    if (i === order.length) {
      const s = score();
      if (s > best.score) best = { score: s, binding: new Map(b) };
      if (s === structural.length) done = true;
      return;
    }
    const r = order[i];
    const spec = roleSpec(ex, r);
    let options: Array<string | number | null>;
    if (spec?.slotOf) {
      const parent = b.get(spec.slotOf);
      const pt = typeof parent === 'string' ? partOf(ctx.attempt, parent)?.type : undefined;
      const n = pt ? slotCount(pt) : 0;
      const usedSlots = new Set(order.slice(0, i).filter((x) => roleSpec(ex, x)?.slotOf === spec.slotOf).map((x) => b.get(x)));
      options = Array.from({ length: n }, (_, k) => k + 1).filter((k) => !usedSlots.has(k));
      const pref = ctx.preferred?.[r];
      if (pref && options.includes(Number(pref))) options = [Number(pref), ...options.filter((o) => o !== Number(pref))];
    } else {
      const used = new Set([...b.entries()].filter(([k]) => !roleSpec(ex, k)?.slotOf).map(([, v]) => v));
      options = cands.get(r)!.filter((id) => !used.has(id));
    }
    let any = false;
    for (const o of options) {
      b.set(r, o);
      if (consistent(r)) {
        any = true;
        dfs(i + 1);
      } else {
        // keep the best partial assignment for diagnosis
        const s = score();
        if (s > best.score) best = { score: s, binding: new Map(b) };
      }
      b.delete(r);
      if (done) return;
    }
    if (!any) {
      // leave the role unbound (part missing or no consistent choice) and continue
      b.set(r, options.length ? (options[0] as string | number) : null);
      if (!options.length) dfs(i + 1);
      else {
        const s = score();
        if (s > best.score) best = { score: s, binding: new Map(b) };
        // try the remaining roles with this (inconsistent) choice to report the most useful failure
        dfs(i + 1);
      }
      b.delete(r);
    }
  };
  dfs(0);
  const fb = best.binding;
  for (const r of order) if (!fb.has(r)) fb.set(r, null);
  const outcomes: CheckOutcome[] = [];
  let structuralOk = true;
  for (const c of leaves) {
    if (!isStructural(c)) continue;
    const o = evalCheck(c, fb, ctx);
    if (o) {
      outcomes.push(o);
      if (!o.ok) structuralOk = false;
    }
  }
  if (structuralOk) {
    for (const c of leaves) {
      if (isStructural(c)) continue;
      const o = evalCheck(c, fb, ctx);
      if (o) outcomes.push(o);
    }
  }
  const binding: Record<string, string> = {};
  for (const [k, v] of fb) if (v !== null) binding[k] = String(v);
  const ok = structuralOk && outcomes.every((o) => o.ok) && outcomes.length > 0;
  outcomes.sort((x, y) => Number(x.ok) - Number(y.ok));
  return { ok: ok || (leaves.length === 0), outcomes, binding };
}

export { readOutput, logicOf, resolveEndpoint, evalAnswer as checkAnswer };
