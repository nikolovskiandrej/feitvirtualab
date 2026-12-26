// Modified Nodal Analysis engine: DC operating point, DC sweep, transient, small-signal AC and phasor.
// Deterministic, dependency-free, runs in a Web Worker or in Node (tests).
//
// Conventions
// - Unknown vector x = [node voltages (nodes 1..N mapped to 0..N-1), branch currents, internal nodes...].
// - Ground (net "0") has index -1 and is never an unknown.
// - Branch current of a voltage-defining element is the current flowing INTO its first (+) terminal
//   from the external circuit, through the element, out of the second (−) terminal (SPICE convention).
// - Device pin currents reported by `pinCurrents` are currents flowing INTO the device at that pin.

import { luFactor, luSolve, complexSolve, SingularMatrixError } from '../core/linalg';

export const VT_27C = 0.025865; // thermal voltage kT/q at 300.15 K

export interface SimOptions {
  reltol: number;
  /**
   * Relative voltage tolerance of the Newton iteration. Junction currents change by e per 26 mV, so the 0.1 % that is
   * enough for the step control (5 mV on a 5 V node) would leave currents wrong by over 1 %.
   */
  nrReltol: number;
  vntol: number;
  abstol: number;
  gmin: number;
  /** conductance added from every node to ground so floating nodes stay solvable (reported separately) */
  gshunt: number;
  maxIterDC: number;
  maxIterTran: number;
  trtol: number;
  /** absolute LTE voltage tolerance */
  lteAbs: number;
  maxPoints: number;
  /** wall-clock budget in ms for a single analysis (bounded execution) */
  timeBudgetMs: number;
}

export const defaultOptions: SimOptions = {
  reltol: 1e-3,
  nrReltol: 1e-6,
  vntol: 1e-6,
  abstol: 1e-12,
  gmin: 1e-12,
  gshunt: 1e-12,
  maxIterDC: 150,
  maxIterTran: 60,
  trtol: 7,
  lteAbs: 2e-6,
  maxPoints: 400000,
  timeBudgetMs: 20000,
};

export class Ctx {
  A: Float64Array;
  b: Float64Array;
  x: Float64Array;
  mode: 'dc' | 'tran' = 'dc';
  t = 0;
  h = 0;
  method: 'be' | 'trap' = 'be';
  srcScale = 1;
  gmin = 1e-12;
  noncon = false;
  vt = VT_27C;
  uic = false;
  /** quiescent (bias) point: periodic sources stand at their DC offset, whatever their phase */
  bias = false;
  /** set during the first NR iteration of an analysis point */
  firstIter = true;
  constructor(public n: number) {
    this.A = new Float64Array(n * n);
    this.b = new Float64Array(n);
    this.x = new Float64Array(n);
  }
  clear(): void {
    this.A.fill(0);
    this.b.fill(0);
  }
  v(i: number): number {
    return i < 0 ? 0 : this.x[i];
  }
  /** conductance g between unknowns i and j (−1 = ground) */
  g(i: number, j: number, g: number): void {
    const n = this.n;
    const A = this.A;
    if (i >= 0) A[i * n + i] += g;
    if (j >= 0) A[j * n + j] += g;
    if (i >= 0 && j >= 0) {
      A[i * n + j] -= g;
      A[j * n + i] -= g;
    }
  }
  /** independent current I flowing from node i to node j THROUGH the device (leaves i, enters j) */
  cur(i: number, j: number, I: number): void {
    if (i >= 0) this.b[i] -= I;
    if (j >= 0) this.b[j] += I;
  }
  /** current gm·(v[cp]−v[cn]) flowing from op to on through the device */
  vccs(op: number, on: number, cp: number, cn: number, gm: number): void {
    const n = this.n;
    const A = this.A;
    if (op >= 0) {
      if (cp >= 0) A[op * n + cp] += gm;
      if (cn >= 0) A[op * n + cn] -= gm;
    }
    if (on >= 0) {
      if (cp >= 0) A[on * n + cp] -= gm;
      if (cn >= 0) A[on * n + cn] += gm;
    }
  }
  a(r: number, c: number, v: number): void {
    if (r >= 0 && c >= 0) this.A[r * this.n + c] += v;
  }
  rhs(r: number, v: number): void {
    if (r >= 0) this.b[r] += v;
  }
  /** ideal voltage source V(p) − V(m) = V with branch unknown br */
  vsrc(p: number, m: number, br: number, V: number): void {
    this.a(p, br, 1);
    this.a(m, br, -1);
    this.a(br, p, 1);
    this.a(br, m, -1);
    this.rhs(br, V);
  }
}

export class ACCtx {
  Ar: Float64Array;
  Ai: Float64Array;
  br: Float64Array;
  bi: Float64Array;
  omega = 0;
  constructor(public n: number, public x0: Float64Array) {
    this.Ar = new Float64Array(n * n);
    this.Ai = new Float64Array(n * n);
    this.br = new Float64Array(n);
    this.bi = new Float64Array(n);
  }
  clear(): void {
    this.Ar.fill(0);
    this.Ai.fill(0);
    this.br.fill(0);
    this.bi.fill(0);
  }
  v0(i: number): number {
    return i < 0 ? 0 : this.x0[i];
  }
  /** admittance (gr + j·gi) between i and j */
  y(i: number, j: number, gr: number, gi: number): void {
    const n = this.n;
    if (i >= 0) {
      this.Ar[i * n + i] += gr;
      this.Ai[i * n + i] += gi;
    }
    if (j >= 0) {
      this.Ar[j * n + j] += gr;
      this.Ai[j * n + j] += gi;
    }
    if (i >= 0 && j >= 0) {
      this.Ar[i * n + j] -= gr;
      this.Ai[i * n + j] -= gi;
      this.Ar[j * n + i] -= gr;
      this.Ai[j * n + i] -= gi;
    }
  }
  vccs(op: number, on: number, cp: number, cn: number, gm: number, gmi = 0): void {
    const n = this.n;
    const add = (r: number, c: number, s: number) => {
      if (r >= 0 && c >= 0) {
        this.Ar[r * n + c] += s * gm;
        this.Ai[r * n + c] += s * gmi;
      }
    };
    add(op, cp, 1);
    add(op, cn, -1);
    add(on, cp, -1);
    add(on, cn, 1);
  }
  a(r: number, c: number, re: number, im = 0): void {
    if (r >= 0 && c >= 0) {
      this.Ar[r * this.n + c] += re;
      this.Ai[r * this.n + c] += im;
    }
  }
  rhs(r: number, re: number, im = 0): void {
    if (r >= 0) {
      this.br[r] += re;
      this.bi[r] += im;
    }
  }
  cur(i: number, j: number, re: number, im = 0): void {
    if (i >= 0) {
      this.br[i] -= re;
      this.bi[i] -= im;
    }
    if (j >= 0) {
      this.br[j] += re;
      this.bi[j] += im;
    }
  }
  vsrc(p: number, m: number, b: number, re: number, im = 0): void {
    this.a(p, b, 1);
    this.a(m, b, -1);
    this.a(b, p, 1);
    this.a(b, m, -1);
    this.rhs(b, re, im);
  }
}

export interface DeviceInfo {
  /** operating region / state, e.g. 'forward', 'breakdown', 'saturation', 'HIGH' */
  state?: string;
  /** named quantities with SI values, e.g. { vd: 0.65, id: 1e-3 } */
  values?: Record<string, number>;
  /** diagnostics raised by the device itself */
  flags?: string[];
  /** structured, device-specific detail (e.g. per-pin logic states of an IC) */
  detail?: unknown;
}

export abstract class Device {
  nBranch = 0;
  br = -1;
  nInternal = 0;
  internal = -1;
  nonlinear = false;
  /** devices with discrete state (digital ICs, timers, comparators with latches, switches with schedules) */
  hasEvents = false;
  constructor(
    public id: string,
    public kind: string,
    public pins: number[],
  ) {}
  abstract stamp(c: Ctx): void;
  stampAC(_c: ACCtx): void {}
  /** initialise integration history from the converged OP in c.x */
  initTran(_c: Ctx): void {}
  /** commit the accepted time point in c.x */
  accept(_c: Ctx): void {}
  breakpoints(_t0: number, _t1: number): number[] {
    return [];
  }
  maxStep(): number {
    return Infinity;
  }
  /** current INTO the device at each pin, for the solution in c.x (after accept) */
  pinCurrents(_c: Ctx): number[] {
    return this.pins.map(() => 0);
  }
  /**
   * For event devices: given previous accepted solution and the candidate solution in c.x,
   * return the fraction (0..1] of the step where the first threshold crossing happens, or null.
   */
  crossing(_c: Ctx, _xPrev: Float64Array, _tPrev: number): number | null {
    return null;
  }
  /**
   * Discrete-state update. In DC mode (c.mode==='dc') apply new states immediately; in transient mode
   * (called after an accepted point) schedule transitions (with propagation delays) and return true if
   * new breakpoints were scheduled or a state changed.
   */
  settle(_c: Ctx): boolean {
    return false;
  }
  info(_c: Ctx): DeviceInfo {
    return {};
  }
  /** Saved discrete state (for carrying digital states across rebuilds). */
  saveState(): unknown {
    return undefined;
  }
  loadState(_s: unknown): void {}
  /** Pin pairs with a DC conduction path (used for floating / reference analysis). */
  dcEdges(): Array<[number, number]> {
    return [];
  }
  /**
   * As `dcEdges`, for any state the device can take. Before the circuit is solved every junction and output is still
   * off, so the check of the drawn circuit asks what can conduct, not what does.
   */
  possibleDcEdges(): Array<[number, number]> {
    return this.dcEdges();
  }
  /** As `anchors`, for any state the device can take */
  possibleAnchors(): number[] {
    return this.anchors(null);
  }
  /**
   * Pins whose voltage to ground this device defines (driven outputs). A source is not one: it only ties its two
   * terminals together (`dcEdges`), so a floating source leaves its part of the circuit without a reference.
   */
  anchors(_c: Ctx | null): number[] {
    return [];
  }
  /** Pin pairs joined by an ideal (zero-impedance) voltage-defining branch: used to detect source loops. */
  idealVoltageEdges(): Array<[number, number]> {
    return [];
  }
}

export interface Unknown {
  name: string;
  kind: 'node' | 'branch' | 'internal';
}

export class ConvergenceError extends Error {
  constructor(
    message: string,
    public readonly detail: string,
  ) {
    super(message);
  }
}

export class Circuit {
  /** net names for node unknowns, index = unknown index */
  nodeNames: string[] = [];
  nodeIndex = new Map<string, number>();
  devices: Device[] = [];
  unknowns: Unknown[] = [];
  n = 0;
  opts: SimOptions;

  constructor(opts: Partial<SimOptions> = {}) {
    this.opts = { ...defaultOptions, ...opts };
  }

  node(name: string): number {
    if (name === '0') return -1;
    let i = this.nodeIndex.get(name);
    if (i === undefined) {
      i = this.nodeNames.length;
      this.nodeNames.push(name);
      this.nodeIndex.set(name, i);
    }
    return i;
  }

  add(d: Device): Device {
    this.devices.push(d);
    return d;
  }

  /** Assign unknown indices for branches and internal nodes. Call once after all devices were added. */
  finalize(): void {
    let k = this.nodeNames.length;
    this.unknowns = this.nodeNames.map((name) => ({ name, kind: 'node' as const }));
    for (const d of this.devices) {
      if (d.nBranch > 0) {
        d.br = k;
        for (let i = 0; i < d.nBranch; i++) this.unknowns.push({ name: `${d.id}#i${i}`, kind: 'branch' });
        k += d.nBranch;
      }
      if (d.nInternal > 0) {
        d.internal = k;
        for (let i = 0; i < d.nInternal; i++) this.unknowns.push({ name: `${d.id}#n${i}`, kind: 'internal' });
        k += d.nInternal;
      }
    }
    this.n = k;
  }

  get numNodes(): number {
    return this.nodeNames.length;
  }

  /** 1 if the node has a DC path to a voltage-defining anchor (ground, driven output). */
  anchored: Uint8Array = new Uint8Array(0);
  /** reference nodes of isolated ground domains: 0 V of a part of the circuit without a path to the main ground */
  domainRefs = new Set<number>();
  /** 1 if the node has a DC path to an anchor or to the reference of an isolated domain */
  private referenced: Uint8Array = new Uint8Array(0);

  /** Recompute `anchored` from device DC edges and anchors at the solution in c.x. */
  computeAnchors(c: Ctx | null): void {
    const { anchored, referenced } = this.reach((d) => d.dcEdges(), (d) => d.anchors(c));
    this.anchored = anchored;
    this.referenced = referenced;
  }

  /** 1 if the node can have a DC path to a reference in some state of the devices (changes nothing in the circuit) */
  canBeReferenced(): Uint8Array {
    return this.reach((d) => d.possibleDcEdges(), (d) => d.possibleAnchors()).referenced;
  }

  private reach(edges: (d: Device) => Array<[number, number]>, anchors: (d: Device) => number[]): { anchored: Uint8Array; referenced: Uint8Array } {
    const N = this.nodeNames.length;
    const G = N; // ground id in the union-find
    const parent = new Int32Array(N + 1);
    for (let i = 0; i <= N; i++) parent[i] = i;
    const find = (a: number): number => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]];
        a = parent[a];
      }
      return a;
    };
    const id = (u: number) => (u < 0 || u >= N ? (u < 0 ? G : -1) : u);
    const anchorIds: number[] = [G];
    for (const d of this.devices) {
      for (const [i, j] of edges(d)) {
        const a = id(d.pins[i]);
        const b = id(d.pins[j]);
        if (a < 0 || b < 0) continue;
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[ra] = rb;
      }
      for (const k of anchors(d)) {
        const a = id(d.pins[k]);
        if (a >= 0) anchorIds.push(a);
      }
    }
    const rootAnch = new Uint8Array(N + 1);
    for (const a of anchorIds) rootAnch[find(a)] = 1;
    const out = new Uint8Array(N);
    for (let i = 0; i < N; i++) out[i] = rootAnch[find(i)];
    const rootRef = rootAnch.slice();
    for (const r of this.domainRefs) rootRef[find(r)] = 1;
    const referenced = new Uint8Array(N);
    for (let i = 0; i < N; i++) referenced[i] = rootRef[find(i)];
    return { anchored: out, referenced };
  }

  isAnchored(node: number): boolean {
    if (node < 0) return true;
    if (node >= this.anchored.length) return true;
    return this.anchored[node] === 1;
  }

  /** as `isAnchored`, or connected to the ground symbol of an isolated domain */
  isReferenced(node: number): boolean {
    return node < 0 || node >= this.referenced.length || this.referenced[node] === 1;
  }
}

export interface NRStats {
  iterations: number;
  strategy: 'direct' | 'gmin-stepping' | 'source-stepping';
}

/** Newton–Raphson solver bound to a circuit. */
export class Solver {
  c: Ctx;
  private lu: Float64Array;
  private perm: Int32Array;
  private xNew: Float64Array;
  private gshuntExtra = 0;
  readonly nNodes: number;
  readonly isVoltage: Uint8Array;
  /**
   * Per-unknown shunt conductance to ground. Only nodes WITHOUT a DC path to a reference get
   * opts.gshunt (keeps the matrix regular for floating nodes, e.g. series capacitors or open CMOS
   * inputs); well-posed nodes get none, so linear results are exact. Internal device nodes keep it.
   * In an isolated ground domain only the domain's ground node gets a shunt, so it stands at 0 V.
   */
  readonly shunt: Float64Array;

  constructor(public circuit: Circuit) {
    const n = circuit.n;
    this.c = new Ctx(n);
    this.c.gmin = circuit.opts.gmin;
    this.lu = new Float64Array(n * n);
    this.perm = new Int32Array(n);
    this.xNew = new Float64Array(n);
    this.nNodes = circuit.numNodes;
    this.isVoltage = new Uint8Array(n);
    circuit.unknowns.forEach((u, i) => (this.isVoltage[i] = u.kind === 'branch' ? 0 : 1));
    this.shunt = new Float64Array(n);
    for (let i = 0; i < n; i++) if (this.isVoltage[i]) this.shunt[i] = circuit.opts.gshunt;
  }

  /** recompute which nodes need the regularising shunt (after state changes) */
  updateShunt(): void {
    const circ = this.circuit;
    circ.computeAnchors(this.c);
    const gs = circ.opts.gshunt;
    for (let i = 0; i < this.nNodes; i++) this.shunt[i] = circ.isAnchored(i) || (circ.isReferenced(i) && !circ.domainRefs.has(i)) ? 0 : gs;
  }

  private assemble(): void {
    const c = this.c;
    c.clear();
    c.noncon = false;
    for (const d of this.circuit.devices) d.stamp(c);
    const n = c.n;
    const gx = this.gshuntExtra;
    const sh = this.shunt;
    for (let i = 0; i < n; i++) if (this.isVoltage[i]) c.A[i * n + i] += sh[i] + gx;
  }

  /** One Newton solve from the current c.x. Returns iterations used or −1 on failure. */
  newton(maxIter: number): number {
    const c = this.c;
    const n = c.n;
    const o = this.circuit.opts;
    if (n === 0) return 0;
    for (let it = 0; it < maxIter; it++) {
      c.firstIter = it === 0;
      this.assemble();
      this.lu.set(c.A);
      try {
        luFactor(this.lu, n, this.perm);
      } catch (e) {
        if (e instanceof SingularMatrixError) return -1;
        throw e;
      }
      luSolve(this.lu, n, this.perm, c.b, this.xNew);
      let converged = !c.noncon;
      let maxDv = 0;
      // a solution that keeps moving within the old, looser tolerance is still accepted after half of the iterations
      const vtol = it < maxIter / 2 ? o.nrReltol : o.reltol;
      for (let i = 0; i < n; i++) {
        const xn = this.xNew[i];
        if (!Number.isFinite(xn)) return -1;
        const d = Math.abs(xn - c.x[i]);
        if (this.isVoltage[i]) {
          if (d > maxDv) maxDv = d;
          if (d > vtol * Math.max(Math.abs(xn), Math.abs(c.x[i])) + o.vntol) converged = false;
        } else if (d > o.reltol * Math.max(Math.abs(xn), Math.abs(c.x[i])) + o.abstol) converged = false;
      }
      // damping for large voltage jumps in nonlinear circuits (keeps exponentials sane)
      if (maxDv > 10 && it > 2) {
        const k = 10 / maxDv;
        for (let i = 0; i < n; i++) c.x[i] += k * (this.xNew[i] - c.x[i]);
        continue;
      }
      c.x.set(this.xNew);
      if (converged && it > 0) return it + 1;
      if (converged && it === 0 && !this.circuit.devices.some((d) => d.nonlinear)) return 1;
    }
    return -1;
  }

  /** DC operating point with gmin and source stepping fallbacks. */
  op(initial?: Float64Array): NRStats {
    const c = this.c;
    const o = this.circuit.opts;
    c.mode = 'dc';
    c.srcScale = 1;
    if (initial) c.x.set(initial);
    else c.x.fill(0);
    this.updateShunt();
    let it = this.newton(o.maxIterDC);
    if (it >= 0) return { iterations: it, strategy: 'direct' };
    // gmin stepping
    const save = new Float64Array(c.x);
    c.x.fill(0);
    let ok = true;
    let total = 0;
    for (let g = 1e-2; g >= 1e-13; g /= 10) {
      this.gshuntExtra = g > 1e-12 ? g : 0;
      it = this.newton(o.maxIterDC);
      if (it < 0) {
        ok = false;
        break;
      }
      total += it;
    }
    this.gshuntExtra = 0;
    if (ok) {
      it = this.newton(o.maxIterDC);
      if (it >= 0) return { iterations: total + it, strategy: 'gmin-stepping' };
    }
    // source stepping
    c.x.fill(0);
    let s = 0;
    let ds = 0.1;
    total = 0;
    let lastGood = new Float64Array(c.x);
    while (s < 1) {
      const next = Math.min(1, s + ds);
      c.srcScale = next;
      it = this.newton(o.maxIterDC);
      if (it >= 0) {
        s = next;
        lastGood = new Float64Array(c.x);
        total += it;
        ds = Math.min(ds * 2, 0.25);
      } else {
        c.x.set(lastGood);
        ds /= 4;
        if (ds < 1e-4) break;
      }
    }
    c.srcScale = 1;
    if (s >= 1) return { iterations: total, strategy: 'source-stepping' };
    c.x.set(save);
    throw new ConvergenceError(
      'DC operating point did not converge',
      'Newton–Raphson failed directly, with gmin stepping and with source stepping.',
    );
  }

  /** OP including discrete-state settling of event devices (digital ICs, latches). */
  opSettled(initial?: Float64Array): NRStats & { settleRounds: number; oscillating: boolean } {
    let stats = this.op(initial);
    let rounds = 0;
    let oscillating = false;
    const prevMode = this.c.mode;
    this.c.mode = 'dc';
    const hasEv = this.circuit.devices.some((d) => d.hasEvents);
    for (; rounds < 60 && hasEv; rounds++) {
      this.circuit.computeAnchors(this.c);
      let changed = false;
      for (const d of this.circuit.devices) if (d.hasEvents && d.settle(this.c)) changed = true;
      if (!changed) break;
      stats = this.op(this.c.x);
    }
    this.c.mode = prevMode;
    if (rounds >= 60) oscillating = true;
    return { ...stats, settleRounds: rounds, oscillating };
  }

  /** Solve the small-signal AC system at angular frequency w around operating point x0. */
  acSolve(x0: Float64Array, omega: number, excite: (ac: ACCtx) => void): { re: Float64Array; im: Float64Array } {
    const n = this.circuit.n;
    const ac = new ACCtx(n, x0);
    ac.omega = omega;
    for (const d of this.circuit.devices) d.stampAC(ac);
    excite(ac);
    for (let i = 0; i < n; i++) if (this.isVoltage[i]) ac.Ar[i * n + i] += this.shunt[i];
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    complexSolve(ac.Ar, ac.Ai, n, ac.br, ac.bi, re, im);
    return { re, im };
  }
}

// ───────────────────────────── analysis drivers ─────────────────────────────

export interface OpResult {
  kind: 'op';
  ok: boolean;
  x: Float64Array;
  nodeVoltages: Record<string, number>;
  /** current into each device pin: deviceId → per-pin currents */
  pinCurrents: Record<string, number[]>;
  info: Record<string, DeviceInfo>;
  stats?: NRStats & { settleRounds: number; oscillating: boolean };
  error?: string;
}

export function runOp(circuit: Circuit, initial?: Float64Array): OpResult {
  const s = new Solver(circuit);
  s.c.bias = true;
  try {
    const stats = s.opSettled(initial);
    return collectOp(circuit, s, stats);
  } catch (e) {
    return {
      kind: 'op',
      ok: false,
      x: new Float64Array(circuit.n),
      nodeVoltages: {},
      pinCurrents: {},
      info: {},
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function collectOp(circuit: Circuit, s: Solver, stats?: OpResult['stats']): OpResult {
  const c = s.c;
  c.mode = 'dc';
  for (const d of circuit.devices) d.accept(c);
  const nodeVoltages: Record<string, number> = { '0': 0 };
  circuit.nodeNames.forEach((nm, i) => (nodeVoltages[nm] = c.x[i]));
  const pinCurrents: Record<string, number[]> = {};
  const info: Record<string, DeviceInfo> = {};
  for (const d of circuit.devices) {
    pinCurrents[d.id] = d.pinCurrents(c);
    info[d.id] = d.info(c);
  }
  return { kind: 'op', ok: true, x: new Float64Array(c.x), nodeVoltages, pinCurrents, info, stats };
}

export interface SweepResult {
  kind: 'dcsweep';
  ok: boolean;
  values: number[];
  nodeVoltages: Record<string, number[]>;
  pinCurrents: Record<string, number[][]>;
  states: Record<string, string[]>;
  error?: string;
  failedAt?: number;
}

/** DC sweep: `set` mutates the swept parameter before each point. */
export function runDcSweep(circuit: Circuit, values: number[], set: (v: number) => void): SweepResult {
  const s = new Solver(circuit);
  s.c.bias = true;
  const res: SweepResult = { kind: 'dcsweep', ok: true, values: [], nodeVoltages: {}, pinCurrents: {}, states: {} };
  for (const nm of circuit.nodeNames) res.nodeVoltages[nm] = [];
  for (const d of circuit.devices) {
    res.pinCurrents[d.id] = [];
    res.states[d.id] = [];
  }
  let prev: Float64Array | undefined;
  for (const v of values) {
    set(v);
    try {
      s.opSettled(prev);
    } catch (e) {
      res.ok = false;
      res.failedAt = v;
      res.error = e instanceof Error ? e.message : String(e);
      break;
    }
    prev = new Float64Array(s.c.x);
    for (const d of circuit.devices) d.accept(s.c);
    res.values.push(v);
    circuit.nodeNames.forEach((nm, i) => res.nodeVoltages[nm].push(s.c.x[i]));
    for (const d of circuit.devices) {
      res.pinCurrents[d.id].push(d.pinCurrents(s.c));
      res.states[d.id].push(d.info(s.c).state ?? '');
    }
  }
  return res;
}

export interface TranOptions {
  tstop: number;
  /** suggested output step (also caps the internal step at tstep·4 unless maxStep given) */
  tstep: number;
  maxStep?: number;
  uic?: boolean;
  /** initial node voltages for UIC */
  ic?: Record<string, number>;
  /** cancellation check polled between steps */
  shouldStop?: () => boolean;
  /** start from this state instead of computing an OP (live/forked runs) */
  resume?: TranState;
}

export interface TranState {
  t: number;
  x: Float64Array;
  xPrev: Float64Array;
  hPrev: number;
  h: number;
}

export interface TranResult {
  kind: 'tran';
  ok: boolean;
  time: Float64Array;
  nodeVoltages: Record<string, Float64Array>;
  /** deviceId → pin index → samples */
  pinCurrents: Record<string, Float64Array[]>;
  /** deviceId → state label at each sample (digital/semiconductor region), only for event devices */
  states: Record<string, string[]>;
  steps: { accepted: number; rejected: number; newtonFailures: number };
  truncated: boolean;
  error?: string;
  /** device state at the last accepted point */
  info?: Record<string, DeviceInfo>;
  final?: TranState;
  stoppedAt?: number;
}

class Recorder {
  t: number[] = [];
  x: Float64Array[] = [];
  cur: Map<string, number[][]> = new Map();
  st: Map<string, string[]> = new Map();
  constructor(private circuit: Circuit) {
    for (const d of circuit.devices) {
      this.cur.set(
        d.id,
        d.pins.map(() => []),
      );
      if (d.hasEvents || d.nonlinear) this.st.set(d.id, []);
    }
  }
  push(c: Ctx, t: number): void {
    this.t.push(t);
    this.x.push(new Float64Array(c.x.subarray(0, this.circuit.numNodes)));
    for (const d of this.circuit.devices) {
      const pc = d.pinCurrents(c);
      const arr = this.cur.get(d.id)!;
      for (let k = 0; k < arr.length; k++) arr[k].push(pc[k] ?? 0);
      const st = this.st.get(d.id);
      if (st) st.push(d.info(c).state ?? '');
    }
  }
  result(base: Omit<TranResult, 'time' | 'nodeVoltages' | 'pinCurrents' | 'states'>): TranResult {
    const N = this.t.length;
    const time = Float64Array.from(this.t);
    const nodeVoltages: Record<string, Float64Array> = { '0': new Float64Array(N) };
    this.circuit.nodeNames.forEach((nm, i) => {
      const a = new Float64Array(N);
      for (let k = 0; k < N; k++) a[k] = this.x[k][i];
      nodeVoltages[nm] = a;
    });
    const pinCurrents: Record<string, Float64Array[]> = {};
    for (const [id, arrs] of this.cur) pinCurrents[id] = arrs.map((a) => Float64Array.from(a));
    const states: Record<string, string[]> = {};
    for (const [id, s] of this.st) states[id] = s;
    return { ...base, time, nodeVoltages, pinCurrents, states };
  }
}

/** Transient analysis with trapezoidal integration, LTE-based step control, breakpoints and event location. */
export function runTran(circuit: Circuit, opts: TranOptions): TranResult {
  const s = new Solver(circuit);
  const c = s.c;
  const o = circuit.opts;
  const devs = circuit.devices;
  const rec = new Recorder(circuit);
  const started = Date.now();
  const hasEvents = devs.some((d) => d.hasEvents);
  let accepted = 0;
  let rejected = 0;
  let nrFail = 0;
  const tstop = opts.tstop;
  let hmax = Math.min(opts.maxStep ?? Infinity, Math.max(opts.tstep, tstop / 2000) * 4, tstop / 20);
  for (const d of devs) hmax = Math.min(hmax, d.maxStep());
  if (!(hmax > 0) || !Number.isFinite(hmax)) hmax = tstop / 50;
  const hmin = Math.max(tstop * 1e-13, 1e-16);

  let t: number;
  let x = new Float64Array(c.n);
  let xPrev = new Float64Array(c.n);
  let hPrev = 0;
  let h: number;
  const tstart0 = opts.resume ? opts.resume.t : 0;

  if (opts.resume) {
    t = opts.resume.t;
    c.x.set(opts.resume.x);
    x.set(opts.resume.x);
    xPrev.set(opts.resume.xPrev);
    hPrev = opts.resume.hPrev;
    h = Math.min(opts.resume.h, hmax);
    c.mode = 'tran';
    c.t = t;
  } else {
    t = 0;
    c.t = 0;
    c.mode = 'dc';
    c.x.fill(0);
    if (opts.uic) {
      // Use-initial-conditions: capacitors/inductors with an `ic` act as fixed sources while a
      // consistent t=0 point is solved; node ICs seed the Newton iteration.
      if (opts.ic)
        for (const [nm, v] of Object.entries(opts.ic)) {
          const i = circuit.nodeIndex.get(nm);
          if (i !== undefined) c.x[i] = v;
        }
      c.uic = true;
    }
    try {
      s.opSettled(c.x);
    } catch (e) {
      c.uic = false;
      return rec.result({
        kind: 'tran',
        ok: false,
        steps: { accepted, rejected, newtonFailures: nrFail },
        truncated: false,
        error: `Initial operating point failed: ${e instanceof Error ? e.message : e}`,
      });
    }
    c.mode = 'tran';
    for (const d of devs) d.initTran(c);
    c.uic = false;
    x.set(c.x);
    xPrev.set(c.x);
    for (const d of devs) d.accept(c);
    rec.push(c, 0);
    h = Math.min(hmax / 10, opts.tstep / 5, tstop / 1000);
  }

  // breakpoint management
  let bps: number[] = [];
  let bpWindowEnd = t;
  const refreshBps = () => {
    const w0 = t;
    const w1 = Math.min(tstop, t + Math.max(hmax * 2000, (tstop - t) / 4, 1e-9));
    const all: number[] = [];
    for (const d of devs) for (const b of d.breakpoints(w0, w1)) all.push(b);
    all.sort((a, b) => a - b);
    bps = [];
    for (const b of all) if (bps.length === 0 || b - bps[bps.length - 1] > hmin * 10) bps.push(b);
    bpWindowEnd = w1;
  };
  refreshBps();
  let afterBreak = true;
  const xPred = new Float64Array(c.n);

  while (t < tstop * (1 - 1e-12)) {
    if (opts.shouldStop?.()) {
      return rec.result({
        kind: 'tran',
        ok: false,
        steps: { accepted, rejected, newtonFailures: nrFail },
        truncated: false,
        error: 'cancelled',
        stoppedAt: t,
      });
    }
    if (Date.now() - started > o.timeBudgetMs) {
      return rec.result({
        kind: 'tran',
        ok: false,
        steps: { accepted, rejected, newtonFailures: nrFail },
        truncated: true,
        error: `time budget exceeded at t=${t.toExponential(3)} s`,
        stoppedAt: t,
      });
    }
    if (rec.t.length >= o.maxPoints) {
      return rec.result({
        kind: 'tran',
        ok: true,
        steps: { accepted, rejected, newtonFailures: nrFail },
        truncated: true,
        error: 'sample limit reached',
        stoppedAt: t,
      });
    }
    // dynamic breakpoints may be added by event devices: re-query when the window is exhausted
    while (bps.length && bps[0] <= t + hmin) bps.shift();
    if (bps.length === 0 && bpWindowEnd < tstop) refreshBps();
    const nextBp = bps.length ? bps[0] : Infinity;
    let hTry = Math.min(h, hmax, tstop - t);
    let hitsBp = false;
    if (t + hTry >= nextBp - hmin) {
      hTry = nextBp - t;
      hitsBp = true;
    } else if (t + 2 * hTry > nextBp) {
      // avoid a tiny step right before a breakpoint
      hTry = (nextBp - t) / 2;
    }
    if (hTry < hmin) hTry = hmin;

    // predictor (linear extrapolation)
    const ratio = hPrev > 0 ? hTry / hPrev : 0;
    for (let i = 0; i < c.n; i++) xPred[i] = x[i] + (afterBreak ? 0 : ratio * (x[i] - xPrev[i]));
    c.x.set(xPred);
    c.t = t + hTry;
    c.h = hTry;
    c.method = afterBreak ? 'be' : 'trap';
    const it = s.newton(o.maxIterTran);
    if (it < 0) {
      nrFail++;
      rejected++;
      h = hTry / 8;
      if (h < hmin) {
        return rec.result({
          kind: 'tran',
          ok: false,
          steps: { accepted, rejected, newtonFailures: nrFail },
          truncated: false,
          error: `Time step too small at t=${t.toExponential(4)} s (Newton failed)`,
          stoppedAt: t,
        });
      }
      c.x.set(x);
      continue;
    }
    // local truncation error estimate on node voltages
    let errRatio = 0;
    if (!afterBreak && hPrev > 0) {
      for (let i = 0; i < s.nNodes; i++) {
        const tol = o.trtol * (o.reltol * Math.max(Math.abs(c.x[i]), Math.abs(x[i])) + o.lteAbs);
        const e = Math.abs(c.x[i] - xPred[i]) / tol;
        if (e > errRatio) errRatio = e;
      }
    }
    if (errRatio > 1 && hTry > hmin * 4) {
      rejected++;
      h = hTry * Math.max(0.2, 0.9 / Math.sqrt(errRatio));
      c.x.set(x);
      continue;
    }
    // event location (threshold crossings)
    let frac: number | null = null;
    for (const d of devs) {
      if (!d.hasEvents) continue;
      const f = d.crossing(c, x, t);
      if (f !== null && (frac === null || f < frac)) frac = f;
    }
    const evTol = Math.max(hmin * 10, 1e-10, hTry * 1e-4);
    if (frac !== null && frac < 1 && (1 - frac) * hTry > evTol) {
      rejected++;
      // land just after the crossing
      h = Math.max(frac * hTry + evTol / 2, hmin);
      if (h >= hTry) h = hTry * 0.5;
      c.x.set(x);
      // temporarily force the next attempt to use exactly h (not limited by growth)
      continue;
    }
    // accept
    xPrev.set(x);
    x.set(c.x);
    hPrev = hTry;
    t = t + hTry;
    accepted++;
    for (const d of devs) d.accept(c);
    let stateChanged = false;
    if (hasEvents) {
      s.updateShunt();
      for (const d of devs) if (d.hasEvents && d.settle(c)) stateChanged = true;
    }
    if (stateChanged) {
      // event devices scheduled new transitions → refresh breakpoints now
      refreshBps();
    }
    rec.push(c, t);
    if (hitsBp || stateChanged) {
      afterBreak = true;
      h = Math.min(hTry, hmax / 10, opts.tstep / 4);
      if (bps.length && Math.abs(bps[0] - t) <= hmin * 10) bps.shift();
    } else {
      afterBreak = false;
      const grow = errRatio > 0 ? Math.min(2, 0.9 / Math.sqrt(errRatio)) : 2;
      h = hTry * Math.max(grow, 0.5);
    }
  }
  return rec.result({
    kind: 'tran',
    ok: true,
    steps: { accepted, rejected, newtonFailures: nrFail },
    truncated: false,
    info: Object.fromEntries(devs.map((d) => [d.id, d.info(c)])),
    final: { t, x: new Float64Array(x), xPrev: new Float64Array(xPrev), hPrev, h },
    stoppedAt: tstart0 === 0 ? undefined : t,
  });
}

export interface AcResult {
  kind: 'ac';
  ok: boolean;
  freq: Float64Array;
  /** node → complex response arrays */
  re: Record<string, Float64Array>;
  im: Record<string, Float64Array>;
  /** branch currents of voltage-defining devices (deviceId → complex arrays) */
  branchRe: Record<string, Float64Array>;
  branchIm: Record<string, Float64Array>;
  op?: OpResult;
  error?: string;
}

export function freqList(fstart: number, fstop: number, points: number, scale: 'log' | 'lin'): number[] {
  const out: number[] = [];
  if (points <= 1) return [fstart];
  if (scale === 'log') {
    const a = Math.log10(fstart);
    const b = Math.log10(fstop);
    for (let i = 0; i < points; i++) out.push(10 ** (a + ((b - a) * i) / (points - 1)));
  } else for (let i = 0; i < points; i++) out.push(fstart + ((fstop - fstart) * i) / (points - 1));
  return out;
}

/**
 * Small-signal AC sweep around the DC operating point.
 * Excitation comes from device stampAC (sources with acMag) — no extra excite needed.
 */
export function runAc(circuit: Circuit, freqs: number[]): AcResult {
  const s = new Solver(circuit);
  s.c.bias = true;
  const op = (() => {
    try {
      const st = s.opSettled();
      return collectOp(circuit, s, st);
    } catch (e) {
      return null;
    }
  })();
  const res: AcResult = {
    kind: 'ac',
    ok: true,
    freq: Float64Array.from(freqs),
    re: {},
    im: {},
    branchRe: {},
    branchIm: {},
    op: op ?? undefined,
  };
  if (!op) {
    res.ok = false;
    res.error = 'DC operating point did not converge; AC analysis needs a valid operating point.';
    return res;
  }
  const N = freqs.length;
  for (const nm of circuit.nodeNames) {
    res.re[nm] = new Float64Array(N);
    res.im[nm] = new Float64Array(N);
  }
  res.re['0'] = new Float64Array(N);
  res.im['0'] = new Float64Array(N);
  const brDevs = circuit.devices.filter((d) => d.nBranch > 0);
  for (const d of brDevs) {
    res.branchRe[d.id] = new Float64Array(N);
    res.branchIm[d.id] = new Float64Array(N);
  }
  const x0 = new Float64Array(s.c.x);
  for (let k = 0; k < N; k++) {
    try {
      const { re, im } = s.acSolve(x0, 2 * Math.PI * freqs[k], () => {});
      circuit.nodeNames.forEach((nm, i) => {
        res.re[nm][k] = re[i];
        res.im[nm][k] = im[i];
      });
      for (const d of brDevs) {
        res.branchRe[d.id][k] = re[d.br];
        res.branchIm[d.id][k] = im[d.br];
      }
    } catch (e) {
      res.ok = false;
      res.error = `AC solve failed at ${freqs[k]} Hz: ${e instanceof Error ? e.message : e}`;
      break;
    }
  }
  return res;
}
