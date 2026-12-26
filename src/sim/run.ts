// Typed analysis requests and structured-cloneable results, shared by the web worker, the UI and the tests.
// Every result carries the document id and revision it was computed from, so stale results are detectable.
import { AnalysisSettings, CircuitDoc, defaultAnalysis } from '../circuit/doc';
import { buildCircuit, Built, BuildIssue, mapInitialGuess } from './build';
import { runOp, runTran, runAc, freqList, DeviceInfo, OpResult, TranResult, Circuit } from './engine';
import { runPhasor } from './phasor';
import { Cx } from '../core/complex';
import { DigitalSim, PS } from '../logic/digisim';
import { L } from '../logic/values';
import { Capacitor, CurrentSource, Inductor, VoltageSource } from './devices/basic';
import { Timer555 } from './devices/mixed';
import { parseEng } from '../core/units';
import { meterReadings, MeterReading } from '../instruments/readings';

export type RunKind = 'op' | 'dcsweep' | 'tran' | 'ac' | 'phasor' | 'digital' | 'bench';

export interface AnalysisRequest {
  reqId: number;
  kind: RunKind;
  doc: CircuitDoc;
  /** overrides of doc.analysis */
  settings?: Partial<AnalysisSettings>;
  /** bench (live instrument) runs: observation window in seconds, e.g. scope timebase × 10 */
  window?: number;
  /** bench runs: settling time simulated before the window (default 3 periods of the slowest source, ≤ 1 s);
   *  longer for circuits with long time constants, e.g. a rectifier's filter capacitor */
  settle?: number;
  /** live bench view: the window holds at most this many periods of the fastest source (but at least two of the slowest).
   *  A scope time base far too slow for the signal would otherwise ask for hundreds of thousands of points. */
  maxPeriods?: number;
}

export interface PartDeviceInfo extends DeviceInfo {
  device: string;
  kind: string;
}

interface ResultBase {
  reqId: number;
  requested: RunKind;
  docId: string;
  revision: number;
  ok: boolean;
  error?: string;
  issues: BuildIssue[];
  /** part id → pin id → net name (connectivity actually simulated) */
  pinNet: Record<string, Record<string, string>>;
  elapsedMs: number;
}

export interface OpRes extends ResultBase {
  kind: 'op';
  v: Record<string, number>;
  /** current INTO each part pin (A) */
  i: Record<string, Record<string, number>>;
  /** absorbed power per part, passive sign convention (W); negative = delivering */
  power: Record<string, number>;
  parts: Record<string, PartDeviceInfo[]>;
  meters: Record<string, MeterReading>;
  /** nodes kept solvable only by the regularising shunt (no DC path to a reference) */
  floating: string[];
}

export interface TranRes extends ResultBase {
  kind: 'tran';
  time: Float64Array;
  v: Record<string, Float64Array>;
  i: Record<string, Record<string, Float64Array>>;
  /** part id → state label per sample (first device of the part with a state) */
  states: Record<string, string[]>;
  /** device state at the end of the run (supply and input flags for the diagnosis) */
  parts?: Record<string, PartDeviceInfo[]>;
  truncated: boolean;
  steps: { accepted: number; rejected: number; newtonFailures: number };
  /** start of the observation window (bench runs discard the settling pre-roll from measurements) */
  t0: number;
  meters: Record<string, MeterReading>;
}

export interface SweepRes extends ResultBase {
  kind: 'dcsweep';
  param: { part: string; key: string; unit: string };
  x: Float64Array;
  v: Record<string, Float64Array>;
  i: Record<string, Record<string, Float64Array>>;
  states: Record<string, string[]>;
  failedAt?: number;
}

export interface AcRes extends ResultBase {
  kind: 'ac';
  freq: Float64Array;
  re: Record<string, Float64Array>;
  im: Record<string, Float64Array>;
}

export interface PhasorRes extends ResultBase {
  kind: 'phasor';
  freq: number;
  v: Record<string, Cx>;
  i: Record<string, Record<string, Cx>>;
  warnings: Array<{ code: string; detail?: string }>;
  meters: Record<string, MeterReading>;
}

export interface DigitalRes extends ResultBase {
  kind: 'digital';
  /** time unit: picoseconds */
  tEnd: number;
  traces: Record<string, Array<[number, L]>>;
  probes: Array<{ part: string; name: string; net: string }>;
  final: Record<string, L>;
  chipFlags: Record<string, string[]>;
  contention: string[];
  oscillating: boolean;
}

export type AnalysisResult = OpRes | TranRes | SweepRes | AcRes | PhasorRes | DigitalRes;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function base(req: AnalysisRequest, b: Built | null, t0: number): ResultBase {
  return {
    reqId: req.reqId,
    requested: req.kind,
    docId: req.doc.id,
    revision: req.doc.revision,
    ok: true,
    issues: b ? b.issues : [],
    pinNet: b ? b.netlist.pinNet : {},
    elapsedMs: now() - t0,
  };
}

/** per part / pin series of a per-device quantity */
function partPinSeries<T>(b: Built, perDevice: Record<string, T[]>, zero: () => T, add: (a: T, x: T) => T): Record<string, Record<string, T>> {
  const out: Record<string, Record<string, T>> = {};
  for (const part of b.doc.parts) {
    const devs = b.devicesByPart[part.id];
    const pn = b.netlist.pinNet[part.id];
    if (!devs || !pn) continue;
    const res: Record<string, T> = {};
    const seen = new Set<string>();
    for (const [pin, net] of Object.entries(pn)) {
      if (seen.has(net)) continue; // two pins on one net: split undefined → omitted
      seen.add(net);
      const node = b.nodeOf[net];
      let s = zero();
      for (const d of devs) {
        const cur = perDevice[d.id];
        if (!cur) continue;
        d.pins.forEach((p, k) => {
          if (p === node && cur[k] !== undefined) s = add(s, cur[k]);
        });
      }
      res[pin] = s;
    }
    out[part.id] = res;
  }
  return out;
}

function partsInfo(b: Built, info: Record<string, DeviceInfo>): Record<string, PartDeviceInfo[]> {
  const out: Record<string, PartDeviceInfo[]> = {};
  for (const [pid, devs] of Object.entries(b.devicesByPart)) out[pid] = devs.map((d) => ({ device: d.id, kind: d.kind, ...(info[d.id] ?? {}) }));
  return out;
}

function opFrom(req: AnalysisRequest, b: Built, r: OpResult, t0: number): OpRes {
  const i = partPinSeries(b, r.pinCurrents, () => 0, (a, x) => a + x);
  const power: Record<string, number> = {};
  for (const [pid, pins] of Object.entries(i)) {
    let p = 0;
    for (const [pin, cur] of Object.entries(pins)) p += (r.nodeVoltages[b.netlist.pinNet[pid][pin]] ?? 0) * cur;
    power[pid] = p;
  }
  b.circuit.computeAnchors(null);
  const floating = b.circuit.nodeNames.filter((_, k) => !b.circuit.isReferenced(k) && !b.circuit.nodeNames[k].includes('#'));
  const res: OpRes = {
    ...base(req, b, t0),
    kind: 'op',
    ok: r.ok,
    error: r.error,
    v: r.nodeVoltages,
    i,
    power,
    parts: partsInfo(b, r.info),
    meters: {},
    floating,
  };
  res.meters = meterReadings(req.doc, b, res, () => ohmProbe(req.doc));
  return res;
}

function tranFrom(req: AnalysisRequest, b: Built, r: TranResult, t0: number, tObs: number): TranRes {
  const i = partPinSeries<Float64Array>(
    b,
    r.pinCurrents,
    () => new Float64Array(r.time.length),
    (a, x) => {
      for (let k = 0; k < a.length; k++) a[k] += x[k];
      return a;
    },
  );
  const states: Record<string, string[]> = {};
  for (const [pid, devs] of Object.entries(b.devicesByPart)) {
    const d = devs.find((x) => r.states[x.id]);
    if (d) states[pid] = r.states[d.id];
  }
  const res: TranRes = {
    ...base(req, b, t0),
    kind: 'tran',
    ok: r.ok,
    error: r.error,
    time: r.time,
    v: r.nodeVoltages,
    i,
    states,
    parts: r.info ? partsInfo(b, r.info) : undefined,
    truncated: r.truncated,
    steps: r.steps,
    t0: tObs,
    meters: {},
  };
  const { fmin } = timeScale(b.circuit);
  res.meters = meterReadings(req.doc, b, res, () => ohmProbe(req.doc), Number.isFinite(fmin) && fmin > 0 ? 1 / fmin : undefined);
  return res;
}

function errorResult(req: AnalysisRequest, b: Built | null, t0: number, error: string): OpRes {
  return {
    ...base(req, b, t0),
    kind: 'op',
    ok: false,
    error,
    v: {},
    i: {},
    power: {},
    parts: {},
    meters: {},
    floating: [],
  };
}

/** Time-varying behaviour present? Returns the slowest source frequency (Hz), Infinity if none, NaN if unknown (oscillators). */
export function timeScale(c: Circuit): { varying: boolean; fmin: number; fmax: number } {
  let varying = false;
  let fmin = Infinity;
  let fmax = 0;
  for (const d of c.devices) {
    if (d instanceof VoltageSource || d instanceof CurrentSource) {
      const w = d.wave;
      if (w.enabled === false || w.shape === 'dc') continue;
      varying = true;
      const f = w.shape === 'pulse' ? (w.period ? 1 / w.period : 0) : w.shape === 'step' ? 0 : w.freq;
      if (f > 0) {
        fmin = Math.min(fmin, f);
        fmax = Math.max(fmax, f);
      }
    } else if (d instanceof Timer555) varying = true;
    else if (d.kind === 'SW' && d.breakpoints(0, 1e9).length > 0) varying = true;
  }
  return { varying, fmin, fmax };
}

/** DMM ohm / diode-test analysis on the de-energised circuit with an injected test current */
export function ohmProbe(doc: CircuitDoc) {
  return (dmmId: string, testCurrent: number): { v: number; ok: boolean } => {
    const b = buildCircuit(doc, { meterLoading: false });
    if (!b.ok) return { v: NaN, ok: false };
    const pn = b.netlist.pinNet[dmmId];
    if (!pn?.V || !pn?.COM) return { v: NaN, ok: false };
    for (const d of b.circuit.devices) {
      if (d instanceof VoltageSource || d instanceof CurrentSource) d.wave = { shape: 'dc', offset: 0, amp: 0, freq: 0, phase: 0, duty: 0.5 };
    }
    const vn = b.nodeOf[pn.V];
    const cn = b.nodeOf[pn.COM];
    // current leaves the source at "to" = the VΩ jack, returns into COM
    b.circuit.add(new CurrentSource('__ohm', cn, vn, { shape: 'dc', offset: testCurrent, amp: 0, freq: 0, phase: 0, duty: 0.5 }));
    const r = runOp(b.circuit);
    if (!r.ok) return { v: NaN, ok: false };
    return { v: (r.nodeVoltages[pn.V] ?? 0) - (r.nodeVoltages[pn.COM] ?? 0), ok: true };
  };
}

function settingsOf(req: AnalysisRequest): AnalysisSettings {
  const d = defaultAnalysis();
  const a = { ...d, ...req.doc.analysis, ...(req.settings ?? {}) };
  return a;
}

export function runAnalysis(req: AnalysisRequest): AnalysisResult {
  const t0 = now();
  const s = settingsOf(req);
  if (req.kind === 'digital') return runDigital(req, t0);
  let b: Built;
  try {
    b = buildCircuit(req.doc, { startup: s.startupLogic, strict: s.strictLogic });
  } catch (e) {
    return errorResult(req, null, t0, e instanceof Error ? e.message : String(e));
  }
  if (!b.ok) {
    const first = b.issues.find((x) => x.severity === 'error');
    return errorResult(req, b, t0, first ? first.code : 'BUILD_ERROR');
  }
  switch (req.kind) {
    case 'op':
      return opFrom(req, b, runOp(b.circuit), t0);
    case 'bench': {
      const ts = timeScale(b.circuit);
      if (!ts.varying) return opFrom(req, b, runOp(b.circuit), t0);
      const per = Number.isFinite(ts.fmin) && ts.fmin > 0 ? 1 / ts.fmin : NaN;
      let win = req.window && req.window > 0 ? req.window : Number.isFinite(per) ? 5 * per : 10e-3;
      if (req.maxPeriods && ts.fmax > 0) win = Math.min(win, Math.max(req.maxPeriods / ts.fmax, Number.isFinite(per) ? 2 * per : 0));
      const pre = req.settle !== undefined && Number.isFinite(req.settle) && req.settle >= 0 ? Math.min(req.settle, 10) : Number.isFinite(per) ? Math.min(3 * per, 1) : 0;
      const stop = pre + win;
      const stepCap = Number.isFinite(ts.fmax) && ts.fmax > 0 ? 1 / ts.fmax / 100 : win / 400;
      const r = runTran(b.circuit, { tstop: stop, tstep: Math.min(win / 1000, stepCap), maxStep: Math.min(win / 200, stepCap * 2) });
      return tranFrom(req, b, r, t0, pre);
    }
    case 'tran': {
      // an initial voltage or current entered on a part is used without any further setting
      const uic = s.tran.uic || b.circuit.devices.some((d) => (d instanceof Capacitor || d instanceof Inductor) && d.ic !== undefined);
      const r = runTran(b.circuit, { tstop: s.tran.tstop, tstep: s.tran.tstep, maxStep: s.tran.maxStep, uic });
      // measurements start after `settle` (e.g. skip the power-up transient), never past 90 % of the run
      const from = req.settle !== undefined && Number.isFinite(req.settle) && req.settle > 0 ? Math.min(req.settle, 0.9 * s.tran.tstop) : 0;
      return tranFrom(req, b, r, t0, from);
    }
    case 'ac': {
      const freqs = freqList(s.ac.fstart, s.ac.fstop, Math.min(MAX_SWEEP_POINTS, Math.max(2, s.ac.points)), s.ac.scale);
      const r = runAc(b.circuit, freqs);
      return { ...base(req, b, t0), kind: 'ac', ok: r.ok, error: r.error, freq: r.freq, re: r.re, im: r.im };
    }
    case 'phasor': {
      const r = runPhasor(b.circuit, s.phasor.freq);
      const i = partPinSeries<Cx>(b, r.i, () => ({ re: 0, im: 0 }), (a, x) => ({ re: a.re + x.re, im: a.im + x.im }));
      const res: PhasorRes = { ...base(req, b, t0), kind: 'phasor', ok: r.ok, error: r.error, freq: r.freq, v: r.v, i, warnings: r.warnings, meters: {} };
      res.meters = meterReadings(req.doc, b, res, () => ohmProbe(req.doc));
      return res;
    }
    case 'dcsweep':
      return runSweep(req, s, t0, b);
  }
}

/** the most points a DC or AC sweep computes; the same limit bounds the fields for them (Inspector.tsx) */
export const MAX_SWEEP_POINTS = 2001;

export function sweepValues(start: number, stop: number, points: number): number[] {
  const n = Math.min(MAX_SWEEP_POINTS, Math.max(2, Math.round(points)));
  return Array.from({ length: n }, (_, k) => start + ((stop - start) * k) / (n - 1));
}

const PARAM_UNIT: Record<string, string> = { V: 'V', dc: 'V', I: 'A', R: 'Ω', C: 'F', L: 'H', vpos: 'V', vneg: 'V', offset: 'V' };

function runSweep(req: AnalysisRequest, s: AnalysisSettings, t0: number, b0: Built): SweepRes {
  const part = req.doc.parts.find((p) => p.id === s.dc.source || p.ref === s.dc.source);
  const values = sweepValues(s.dc.start, s.dc.stop, s.dc.points);
  const res: SweepRes = {
    ...base(req, b0, t0),
    kind: 'dcsweep',
    param: { part: part?.id ?? s.dc.source, key: s.dc.param, unit: PARAM_UNIT[s.dc.param] ?? '' },
    x: new Float64Array(0),
    v: {},
    i: {},
    states: {},
  };
  if (!part || !(s.dc.param in part.params)) {
    res.ok = false;
    res.error = 'SWEEP_TARGET_INVALID';
    return res;
  }
  const xs: number[] = [];
  const vs: Record<string, number[]> = {};
  const is: Record<string, Record<string, number[]>> = {};
  const st: Record<string, string[]> = {};
  let prev: { circuit: Circuit; x: Float64Array } | null = null;
  for (const val of values) {
    const doc: CircuitDoc = { ...req.doc, parts: req.doc.parts.map((p) => (p.id === part.id ? { ...p, params: { ...p.params, [s.dc.param]: String(val) } } : p)) };
    const b = buildCircuit(doc, { startup: s.startupLogic, strict: s.strictLogic });
    if (!b.ok) {
      res.ok = false;
      res.failedAt = val;
      res.error = b.issues.find((x) => x.severity === 'error')?.code ?? 'BUILD_ERROR';
      break;
    }
    const r = runOp(b.circuit, mapInitialGuess(prev, b.circuit));
    if (!r.ok) {
      res.ok = false;
      res.failedAt = val;
      res.error = r.error;
      break;
    }
    prev = { circuit: b.circuit, x: r.x };
    xs.push(val);
    for (const [nm, v] of Object.entries(r.nodeVoltages)) (vs[nm] ??= []).push(v);
    const pc = partPinSeries(b, r.pinCurrents, () => 0, (a, x) => a + x);
    for (const [pid, pins] of Object.entries(pc)) for (const [pin, c] of Object.entries(pins)) ((is[pid] ??= {})[pin] ??= []).push(c);
    for (const [pid, devs] of Object.entries(b.devicesByPart)) {
      const d = devs.find((x) => r.info[x.id]?.state);
      if (d) (st[pid] ??= []).push(r.info[d.id].state!);
    }
  }
  res.x = Float64Array.from(xs);
  for (const [k, a] of Object.entries(vs)) res.v[k] = Float64Array.from(a);
  for (const [pid, pins] of Object.entries(is)) {
    res.i[pid] = {};
    for (const [pin, a] of Object.entries(pins)) res.i[pid][pin] = Float64Array.from(a);
  }
  res.states = st;
  res.elapsedMs = now() - t0;
  return res;
}

function runDigital(req: AnalysisRequest, t0: number): DigitalRes {
  const s = settingsOf(req);
  const sim = new DigitalSim(req.doc, { startup: s.startupLogic === 'X' ? 2 : 0, delay: 'family' });
  // default run length: 16 periods of the slowest clock, else 2 µs
  let periodPs = 0;
  for (const src of sim.sources) if (src.kind === 'clock') periodPs = Math.max(periodPs, src.periodPs ?? 0);
  const tEnd = s.tran.tstop > 0 && req.settings?.tran ? s.tran.tstop / PS : periodPs > 0 ? 16 * periodPs : 2e-6 / PS;
  sim.runUntil(Math.min(tEnd, 1e13));
  const traces: Record<string, Array<[number, L]>> = {};
  const final: Record<string, L> = {};
  sim.nets.forEach((n, k) => {
    traces[n.name] = sim.trace.get(k) ?? [];
    final[n.name] = n.value;
  });
  const chipFlags: Record<string, string[]> = {};
  for (const c of sim.chips) chipFlags[c.partId] = sim.chipFlags(c.partId);
  const fatal = sim.issues.find((i) => i.severity === 'error');
  return {
    reqId: req.reqId,
    requested: 'digital',
    docId: req.doc.id,
    revision: req.doc.revision,
    ok: !fatal,
    error: fatal?.code,
    issues: sim.issues.map((i) => ({ code: i.code, severity: i.severity, partId: i.partId, detail: i.detail })) as BuildIssue[],
    pinNet: sim.netlist.pinNet,
    elapsedMs: now() - t0,
    kind: 'digital',
    tEnd,
    traces,
    probes: sim.probes.map((p) => ({ part: p.partId, name: p.name, net: p.net >= 0 ? sim.nets[p.net].name : '' })),
    final,
    chipFlags,
    contention: sim.contentionNets(),
    oscillating: sim.oscillating,
  };
}

/** Which engine suits a document: the pure digital engine needs only digital-capable parts. */
export function suggestKind(doc: CircuitDoc): RunKind {
  const digitalOnly = doc.parts.length > 0 && doc.parts.every((p) => /^(logic\.|gate\.|ff\.|latch\.)/.test(p.type) || p.type === 'ground' || p.type === 'rail');
  return digitalOnly ? 'digital' : 'bench';
}

export function parseOr(s: string, unit: string, d: number): number {
  const r = parseEng(s, unit);
  return r.ok ? r.value : d;
}
