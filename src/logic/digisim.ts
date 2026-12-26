// Pure 4-state event-driven digital simulator for the Logic Design workbench.
//
// Policies (documented in docs/ARCHITECTURE.md §Digital engine):
// - Values: 0, 1, X (unknown), Z (high impedance). Drivers have strength strong (outputs, sources,
//   rails) or weak (resistor pull-up / pull-down to a constant rail).
// - Resolution: strong drivers that agree win; disagreeing strong drivers → X and a CONTENTION flag;
//   otherwise weak drivers likewise; no driver → Z.
// - Inputs reading Z: TTL (74LS) inputs read 1 (internal pull-up behaviour); CMOS and ideal gates read X
//   and the chip is flagged FLOATING_INPUT.
// - Time: integer picoseconds. All driver updates scheduled for the same time are applied together,
//   then every affected chip is evaluated once (in a fixed order) — a delta cycle. Zero-delay loops are
//   bounded (MAX_DELTA) and reported.
// - Delays: each chip output changes tpd after its input event (family/datasheet typical, or a unit
//   delay); pending changes that have not happened yet are cancelled by a newer evaluation (inertial).
// - Physical chips need their VCC pin on a HIGH net and GND on a LOW net, otherwise outputs are Z and
//   the chip is flagged NO_POWER. Abstract 2D gates have implicit power.
import { CircuitDoc } from '../circuit/doc';
import { buildNetlist, Netlist } from '../circuit/netlist';
import { CHIP_BY_ID, ChipDef, ChipIO } from '../catalog/chips';
import { FAMILIES, FamilyId, LogicFamily } from '../catalog/families';
import { L, LX, LZ, lchar } from './values';
import { parseEng } from '../core/units';

export const PS = 1e-12;
const MAX_DELTA = 1000;

type Strength = 2 | 1 | 0; // strong, weak, none

interface Driver {
  value: L;
  strength: Strength;
}

interface NetState {
  name: string;
  drivers: Driver[];
  value: L;
  contention: boolean;
  readers: number[]; // chip indices with an input on this net
}

interface SimChip {
  partId: string;
  ref: string;
  def: ChipDef;
  fam: LogicFamily;
  abstract: boolean;
  /** net index per def pin (−1 = unconnected) */
  pinNet: number[];
  inIdx: number[];
  outIdx: number[];
  vccIdx: number;
  gndIdx: number;
  /** driver slot per output pin */
  drv: Map<number, Driver>;
  inVal: L[];
  prevVal: L[];
  st: Record<string, any>;
  powered: boolean;
  /** pending (not yet applied) output target per output pin */
  pending: Map<number, { t: number; v: L; seq: number }>;
  current: L[];
  flags: Set<string>;
  tpdPs: number;
}

interface SourceDrv {
  partId: string;
  ref: string;
  kind: 'const' | 'clock';
  net: number;
  drv: Driver;
  value: L;
  periodPs?: number;
  highPs?: number;
  firstRisePs?: number;
  manual?: boolean;
}

interface QItem {
  t: number;
  seq: number;
  apply: () => number[]; // returns nets whose driver set changed
  /** free-running clock edge (ignored by runQuiescent) */
  clock?: string;
}

export interface DigiOptions {
  startup?: L; // 0 or X
  /** 'family' = datasheet typical delays, 'unit' = 1 ns per gate */
  delay?: 'family' | 'unit';
}

export interface DigiIssue {
  code: string;
  severity: 'error' | 'warning' | 'info';
  partId?: string;
  net?: string;
  detail?: string;
}

/** part types the pure digital engine understands */
const DIGITAL_OK = new Set(['logic.in', 'logic.clock', 'logic.probe', 'ground', 'rail', 'resistor', 'switch', 'pushbutton', 'switch.spdt', 'dipswitch8']);

export class DigitalSim {
  readonly netlist: Netlist;
  readonly nets: NetState[] = [];
  readonly netIndex = new Map<string, number>();
  readonly chips: SimChip[] = [];
  readonly sources: SourceDrv[] = [];
  readonly probes: Array<{ partId: string; name: string; net: number }> = [];
  readonly issues: DigiIssue[] = [];
  readonly trace = new Map<number, Array<[number, L]>>();
  t = 0;
  private q: QItem[] = [];
  private seq = 0;
  private startup: L;
  private delay: 'family' | 'unit';
  oscillating = false;

  constructor(
    public doc: CircuitDoc,
    o: DigiOptions = {},
  ) {
    this.startup = o.startup ?? 0;
    this.delay = o.delay ?? 'family';
    this.netlist = buildNetlist(doc);
    this.issues.push(...this.netlist.issues.filter((i) => i.severity !== 'info'));
    // switches: merge nets when closed (static during a run; live toggles rebuild the simulator)
    const parent = new Map<string, string>();
    const find = (a: string): string => {
      let x = a;
      while (parent.has(x) && parent.get(x) !== x) x = parent.get(x)!;
      return x;
    };
    const union = (a: string, b: string) => {
      const ra = find(a);
      const rb = find(b);
      if (ra === rb) return;
      // keep ground / named nets as representatives
      if (rb === '0' || (!rb.includes(':') && ra.includes(':'))) parent.set(ra, rb);
      else parent.set(rb, ra);
    };
    for (const p of doc.parts) {
      const pn = this.netlist.pinNet[p.id] ?? {};
      if (p.type === 'switch' || p.type === 'pushbutton') {
        if (p.params.closed === true && pn['1'] && pn['2']) union(pn['1'], pn['2']);
      } else if (p.type === 'switch.spdt') {
        const other = p.params.pos === 'B' ? pn.B : pn.A;
        if (pn.C && other) union(pn.C, other);
      } else if (p.type === 'dipswitch8') {
        for (let k = 1; k <= 8; k++) if (p.params[`s${k}`] === true && pn[String(k)] && pn[String(17 - k)]) union(pn[String(k)], pn[String(17 - k)]);
      }
    }
    const netId = (name: string | undefined): number => {
      if (name === undefined) return -1;
      const rep = find(name);
      let i = this.netIndex.get(rep);
      if (i === undefined) {
        i = this.nets.length;
        this.nets.push({ name: rep, drivers: [], value: LZ, contention: false, readers: [] });
        this.netIndex.set(rep, i);
      }
      this.netIndex.set(name, i);
      return i;
    };
    for (const n of this.netlist.nets) netId(n.name);

    // ground and rails
    const gnd = this.netIndex.get('0');
    if (gnd !== undefined) this.nets[gnd].drivers.push({ value: 0, strength: 2 });
    const constNets = new Map<number, L>();
    if (gnd !== undefined) constNets.set(gnd, 0);
    for (const p of doc.parts) {
      if (p.type !== 'rail') continue;
      const ni = netId(this.netlist.pinNet[p.id]?.V);
      const v = parseEng(String(p.params.V), 'V').value; // unreadable text: NaN → X
      const val: L = v >= 2 ? 1 : v <= 0.8 ? 0 : LX;
      if (ni >= 0) {
        this.nets[ni].drivers.push({ value: val, strength: 2 });
        constNets.set(ni, val);
      }
    }
    // parts
    for (const p of doc.parts) {
      const pn = this.netlist.pinNet[p.id] ?? {};
      if (p.type === 'logic.in') {
        const drv: Driver = { value: p.params.value === '1' ? 1 : 0, strength: 2 };
        const ni = netId(pn.Y);
        if (ni >= 0) this.nets[ni].drivers.push(drv);
        this.sources.push({ partId: p.id, ref: p.ref, kind: 'const', net: ni, drv, value: drv.value });
      } else if (p.type === 'logic.clock') {
        const pf = parseEng(String(p.params.freq), 'Hz');
        const fr = pf.ok && pf.value > 0 ? pf.value : 1000;
        const pd = parseEng(String(p.params.duty ?? 50), '%');
        const duty = Math.min(0.99, Math.max(0.01, (pd.ok ? pd.value : 50) / 100)); // the same bounds as the analog clock
        const periodPs = Math.max(2, Math.round(1 / fr / PS));
        const highPs = Math.max(1, Math.round(periodPs * duty));
        const drv: Driver = { value: 0, strength: 2 };
        const ni = netId(pn.Y);
        if (ni >= 0) this.nets[ni].drivers.push(drv);
        this.sources.push({ partId: p.id, ref: p.ref, kind: 'clock', net: ni, drv, value: 0, periodPs, highPs, firstRisePs: periodPs - highPs });
      } else if (p.type === 'logic.probe') {
        this.probes.push({ partId: p.id, name: String(p.params.name ?? p.ref), net: netId(pn.A) });
      } else if (p.type === 'resistor') {
        const a = netId(pn['1']);
        const b = netId(pn['2']);
        const ca = constNets.get(a);
        const cb = constNets.get(b);
        if (ca !== undefined && cb === undefined && b >= 0) this.nets[b].drivers.push({ value: ca, strength: 1 });
        else if (cb !== undefined && ca === undefined && a >= 0) this.nets[a].drivers.push({ value: cb, strength: 1 });
        else this.issues.push({ code: 'DIGI_RESISTOR_IGNORED', severity: 'info', partId: p.id });
      } else if (p.type.startsWith('ic.') || p.type.startsWith('gate.') || p.type.startsWith('ff.') || p.type.startsWith('latch.')) {
        const id = p.type.startsWith('ic.') ? p.type.slice(3) : p.type;
        const def = CHIP_BY_ID[id];
        if (!def) {
          this.issues.push({ code: 'UNKNOWN_TYPE', severity: 'error', partId: p.id, detail: p.type });
          continue;
        }
        const abstract = !!def.abstract;
        const famId = (abstract ? 'IDEAL' : String(p.params.family ?? def.family)) as FamilyId;
        const fam = FAMILIES[famId] ?? FAMILIES[def.family];
        const pinNet = def.pins.map((pd) => netId(abstract ? pn[pd.name] : pn[String(pd.num)]));
        const chip: SimChip = {
          partId: p.id,
          ref: p.ref,
          def,
          fam,
          abstract,
          pinNet,
          inIdx: [],
          outIdx: [],
          vccIdx: -1,
          gndIdx: -1,
          drv: new Map(),
          inVal: def.pins.map(() => LX),
          prevVal: def.pins.map(() => LX),
          st: {},
          powered: abstract,
          pending: new Map(),
          current: def.pins.map(() => LZ),
          flags: new Set(),
          tpdPs: Math.max(1, Math.round((this.delay === 'unit' ? 1e-9 : (def.tpd ?? fam.tpd)) / PS)),
        };
        def.pins.forEach((pd, k) => {
          if (pd.role === 'in') chip.inIdx.push(k);
          else if (pd.role === 'out' || pd.role === 'oc' || pd.role === 'tri') {
            chip.outIdx.push(k);
            const d: Driver = { value: LZ, strength: 0 };
            chip.drv.set(k, d);
            if (pinNet[k] >= 0) this.nets[pinNet[k]].drivers.push(d);
          } else if (pd.role === 'vcc') chip.vccIdx = k;
          else if (pd.role === 'gnd') chip.gndIdx = k;
        });
        const ci = this.chips.length;
        this.chips.push(chip);
        for (const k of chip.inIdx) if (pinNet[k] >= 0) this.nets[pinNet[k]].readers.push(ci);
        if (chip.vccIdx >= 0 && pinNet[chip.vccIdx] >= 0) this.nets[pinNet[chip.vccIdx]].readers.push(ci);
        if (chip.gndIdx >= 0 && pinNet[chip.gndIdx] >= 0) this.nets[pinNet[chip.gndIdx]].readers.push(ci);
      } else if (!DIGITAL_OK.has(p.type)) {
        this.issues.push({ code: 'DIGI_UNSUPPORTED_PART', severity: 'error', partId: p.id, detail: p.type });
      }
    }
    for (const n of this.nets) n.readers = [...new Set(n.readers)].sort((a, b) => a - b);
    this.reset();
  }

  /** restart from t = 0 (startup state, sources at their initial values) */
  reset(): void {
    this.t = 0;
    this.q = [];
    this.seq = 0;
    this.oscillating = false;
    this.trace.clear();
    for (const s of this.sources) {
      if (s.kind === 'clock') {
        s.drv.value = 0;
        s.value = 0;
        if (!s.manual) this.scheduleClock(s, s.firstRisePs!, 1);
      }
    }
    for (const c of this.chips) {
      c.st = {};
      c.pending.clear();
      c.inVal.fill(LX);
      c.prevVal.fill(LX);
      c.current.fill(LZ);
      c.powered = c.abstract;
      c.flags.clear();
      for (const d of c.drv.values()) {
        d.value = LZ;
        d.strength = 0;
      }
    }
    for (let i = 0; i < this.nets.length; i++) {
      this.resolve(i);
      this.trace.set(i, [[0, this.nets[i].value]]);
    }
    // power-up evaluation of every chip at t = 0 (no edges)
    for (let ci = 0; ci < this.chips.length; ci++) this.evaluate(ci, true);
    this.settle();
  }

  private push(t: number, apply: () => number[], clock?: string): void {
    this.q.push({ t, seq: this.seq++, apply, clock });
  }

  private scheduleClock(s: SourceDrv, t: number, v: L): void {
    this.push(
      t,
      () => {
        if (s.manual) return [];
        s.drv.value = v;
        s.value = v;
        const next = v === 1 ? t + s.highPs! : t + (s.periodPs! - s.highPs!);
        this.scheduleClock(s, next, v === 1 ? 0 : 1);
        return s.net >= 0 ? [s.net] : [];
      },
      s.partId,
    );
  }

  private resolve(ni: number): boolean {
    const n = this.nets[ni];
    let best: Strength = 0;
    for (const d of n.drivers) if (d.strength > best && d.value !== LZ) best = d.strength;
    let v: L = LZ;
    let contention = false;
    if (best > 0) {
      let first: L | null = null;
      for (const d of n.drivers) {
        if (d.strength !== best || d.value === LZ) continue;
        if (first === null) first = d.value;
        else if (d.value !== first) {
          contention = contention || (d.value !== LX && first !== LX);
          first = LX;
        }
      }
      v = first ?? LZ;
    }
    const changed = v !== n.value;
    n.value = v;
    n.contention = contention && best === 2;
    return changed;
  }

  private readIn(c: SimChip, k: number): L {
    const ni = c.pinNet[k];
    const v = ni >= 0 ? this.nets[ni].value : LZ;
    if (v === LZ) {
      if (c.fam.input === 'ttl') return 1;
      c.flags.add(`FLOATING_INPUT:${c.def.pins[k].num}`);
      return LX;
    }
    return v;
  }

  /** evaluate a chip after its input nets changed; powerUp = no edge detection */
  private evaluate(ci: number, powerUp = false): void {
    const c = this.chips[ci];
    for (const k of c.inIdx) c.flags.delete(`FLOATING_INPUT:${c.def.pins[k].num}`);
    if (!c.abstract) {
      const vcc = c.vccIdx >= 0 && c.pinNet[c.vccIdx] >= 0 ? this.nets[c.pinNet[c.vccIdx]].value : LZ;
      const gnd = c.gndIdx >= 0 && c.pinNet[c.gndIdx] >= 0 ? this.nets[c.pinNet[c.gndIdx]].value : LZ;
      const pw = vcc === 1 && gnd === 0;
      c.flags.delete('NO_POWER');
      if (!pw) {
        c.flags.add('NO_POWER');
        if (c.powered || powerUp) {
          c.powered = false;
          c.st = {};
          for (const k of c.outIdx) this.scheduleOut(ci, k, LZ, this.t);
        }
        return;
      }
      if (!c.powered) {
        c.powered = true;
        powerUp = true;
      }
    }
    const vals = c.inVal.slice();
    for (const k of c.inIdx) vals[k] = this.readIn(c, k);
    if (!powerUp) {
      let same = true;
      for (const k of c.inIdx) if (vals[k] !== c.inVal[k]) same = false;
      if (same) return;
    }
    c.prevVal = powerUp ? vals.slice() : c.inVal;
    c.inVal = vals;
    const outs = c.current.slice();
    const idx = (n: string) => {
      const k = c.def.pins.findIndex((p) => p.name === n);
      if (k < 0) throw new Error(`${c.def.id}: unknown pin ${n}`);
      return k;
    };
    const io: ChipIO = {
      i: (n) => c.inVal[idx(n)],
      p: (n) => c.prevVal[idx(n)],
      rise: (n) => c.prevVal[idx(n)] === 0 && c.inVal[idx(n)] === 1,
      fall: (n) => c.prevVal[idx(n)] === 1 && c.inVal[idx(n)] === 0,
      maybeRise: (n) => {
        const a = c.prevVal[idx(n)];
        const b = c.inVal[idx(n)];
        return (a === 0 && b === LX) || (a === LX && b === 1);
      },
      maybeFall: (n) => {
        const a = c.prevVal[idx(n)];
        const b = c.inVal[idx(n)];
        return (a === 1 && b === LX) || (a === LX && b === 0);
      },
      o: (n, v) => {
        outs[idx(n)] = v;
      },
      s: c.st,
      startup: this.startup,
    };
    c.def.behavior(io);
    c.prevVal = c.inVal.slice();
    for (const k of c.outIdx) this.scheduleOut(ci, k, outs[k], this.t + c.tpdPs);
  }

  private scheduleOut(ci: number, k: number, v: L, t: number): void {
    const c = this.chips[ci];
    // inertial delay: a newer evaluation replaces any change that has not been applied yet
    c.pending.delete(k);
    if (v === c.current[k]) return;
    const seq = this.seq;
    c.pending.set(k, { t, v, seq });
    this.push(t, () => {
      const p = c.pending.get(k);
      if (!p || p.seq !== seq) return []; // cancelled
      c.pending.delete(k);
      c.current[k] = v;
      const d = c.drv.get(k)!;
      const role = c.def.pins[k].role;
      if (v === LZ || (role === 'oc' && v === 1)) {
        d.value = LZ;
        d.strength = 0;
      } else {
        d.value = role === 'oc' && v === LX ? LX : v;
        d.strength = 2;
      }
      return c.pinNet[k] >= 0 ? [c.pinNet[k]] : [];
    });
  }

  /** process every event at the earliest pending time (one time step with its delta cycles) */
  private processTime(t: number): void {
    this.t = t;
    let delta = 0;
    for (;;) {
      const now = this.q.filter((e) => e.t === t).sort((a, b) => a.seq - b.seq);
      if (now.length === 0) break;
      this.q = this.q.filter((e) => e.t !== t);
      const touched = new Set<number>();
      for (const e of now) for (const ni of e.apply()) touched.add(ni);
      const changed: number[] = [];
      for (const ni of [...touched].sort((a, b) => a - b)) if (this.resolve(ni)) changed.push(ni);
      for (const ni of touched) {
        const n = this.nets[ni];
        const tr = this.trace.get(ni)!;
        if (tr[tr.length - 1][1] !== n.value) tr.push([t, n.value]);
      }
      const chips = new Set<number>();
      for (const ni of changed) for (const ci of this.nets[ni].readers) chips.add(ci);
      for (const ci of [...chips].sort((a, b) => a - b)) this.evaluate(ci);
      if (++delta > MAX_DELTA) {
        this.oscillating = true;
        this.issues.push({ code: 'ZERO_DELAY_LOOP', severity: 'error', detail: `t=${t}` });
        this.q = this.q.filter((e) => e.t !== t);
        break;
      }
    }
  }

  private nextTime(): number | null {
    let m: number | null = null;
    for (const e of this.q) if (m === null || e.t < m) m = e.t;
    return m;
  }

  /** settle the current time (zero-delay updates) */
  settle(): void {
    if (this.q.some((e) => e.t === this.t)) this.processTime(this.t);
  }

  /** run all events with time ≤ tEndPs */
  runUntil(tEndPs: number): void {
    for (;;) {
      const nt = this.nextTime();
      if (nt === null || nt > tEndPs) break;
      this.processTime(nt);
    }
    this.t = Math.max(this.t, tEndPs);
  }

  /** run until no events remain except free-running clocks, or until maxPs */
  runQuiescent(maxPs = 1e9): boolean {
    for (;;) {
      const pending = this.q.filter((e) => !this.isClockEvent(e));
      if (pending.length === 0) return true;
      const nt = Math.min(...pending.map((e) => e.t));
      if (nt > maxPs) return false;
      this.processTime(nt);
    }
  }

  private isClockEvent(e: QItem): boolean {
    return e.clock !== undefined;
  }

  /** change a constant source (logic switch) at the current time */
  setInput(partId: string, v: 0 | 1): void {
    const s = this.sources.find((x) => x.partId === partId && x.kind === 'const');
    if (!s) throw new Error(`no logic input ${partId}`);
    this.push(this.t, () => {
      s.drv.value = v;
      s.value = v;
      return s.net >= 0 ? [s.net] : [];
    });
    this.settle();
  }

  /** manual (stepped) clock: one full pulse — rising edge now, falling edge half a period later */
  stepClock(partId: string, highPs = 1000): void {
    const s = this.sources.find((x) => x.partId === partId && x.kind === 'clock');
    if (!s) throw new Error(`no clock ${partId}`);
    if (!s.manual) {
      s.manual = true;
      this.q = this.q.filter((e) => e.clock !== partId);
    }
    let t0 = this.t;
    if (s.value !== 0) {
      // bring the line low first so the step always contains a rising edge
      this.push(t0, () => {
        s.drv.value = 0;
        s.value = 0;
        return s.net >= 0 ? [s.net] : [];
      });
      this.processTime(t0);
      this.runUntil(t0 + highPs - 1);
      t0 += highPs;
    }
    this.push(t0, () => {
      s.drv.value = 1;
      s.value = 1;
      return s.net >= 0 ? [s.net] : [];
    });
    this.processTime(t0);
    this.runUntil(t0 + highPs - 1);
    this.push(t0 + highPs, () => {
      s.drv.value = 0;
      s.value = 0;
      return s.net >= 0 ? [s.net] : [];
    });
    this.runUntil(t0 + 2 * highPs);
  }

  value(net: string): L {
    const i = this.netIndex.get(net);
    return i === undefined ? LZ : this.nets[i].value;
  }
  valueChar(net: string): string {
    return lchar(this.value(net));
  }
  probe(name: string): L {
    const p = this.probes.find((x) => x.name === name);
    if (!p) throw new Error(`no probe ${name}`);
    return p.net >= 0 ? this.nets[p.net].value : LZ;
  }
  chipFlags(partId: string): string[] {
    const c = this.chips.find((x) => x.partId === partId);
    const out = c ? [...c.flags] : [];
    if (c) for (const k of c.outIdx) if (c.pinNet[k] >= 0 && this.nets[c.pinNet[k]].contention) out.push(`CONTENTION:${c.def.pins[k].num}`);
    return out;
  }
  contentionNets(): string[] {
    return this.nets.filter((n) => n.contention).map((n) => n.name);
  }
  chipState(partId: string): Record<string, unknown> | undefined {
    return this.chips.find((x) => x.partId === partId)?.st;
  }
}

export interface SchematicTruthTable {
  inputs: string[];
  outputs: string[];
  rows: Array<{ in: Array<0 | 1>; out: string[] }>;
  truncated: boolean;
}

/** truth table of a combinational schematic: all combinations of its logic inputs, read at its probes */
export function schematicTruthTable(doc: CircuitDoc, maxInputs = 10): SchematicTruthTable {
  const base = new DigitalSim(doc, { delay: 'unit' });
  const ins = doc.parts.filter((p) => p.type === 'logic.in').sort((a, b) => String(a.params.name ?? a.ref).localeCompare(String(b.params.name ?? b.ref), 'en', { numeric: true }));
  const names = ins.map((p) => String(p.params.name ?? p.ref));
  const outs = base.probes.map((p) => p.name).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const n = Math.min(ins.length, maxInputs);
  const rows: SchematicTruthTable['rows'] = [];
  for (let r = 0; r < 1 << n; r++) {
    const vals = ins.map((_, i) => (i < n ? (((r >> (n - 1 - i)) & 1) as 0 | 1) : 0));
    const d = new DigitalSim({ ...doc, parts: doc.parts.map((p) => (p.type === 'logic.in' ? { ...p, params: { ...p.params, value: String(vals[ins.indexOf(p)]) } } : p)) }, { delay: 'unit' });
    d.runQuiescent();
    rows.push({ in: vals, out: outs.map((o) => lchar(d.probe(o))) });
  }
  return { inputs: names, outputs: outs, rows, truncated: ins.length > maxInputs };
}
