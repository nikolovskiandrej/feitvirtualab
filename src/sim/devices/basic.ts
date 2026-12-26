// Linear elements, independent and controlled sources, switches.
import { Device, Ctx, ACCtx, DeviceInfo } from '../engine';
import { Waveform, waveValue, waveBias, waveBreakpoints, waveMaxStep } from '../waveforms';

/** what a source delivers at the point being solved */
const srcValue = (w: Waveform, c: Ctx): number => (c.bias ? waveBias(w) : waveValue(w, c.t));

// UIC: a capacitor with an initial condition is a stiff Norton source during the t=0 solve.
// 1e6 S keeps v(0) within ~ppm of IC for practical loads while staying well conditioned.
const IC_G = 1e6;

export class Resistor extends Device {
  constructor(id: string, a: number, b: number, public R: number) {
    super(id, 'R', [a, b]);
  }
  stamp(c: Ctx): void {
    c.g(this.pins[0], this.pins[1], 1 / this.R);
  }
  stampAC(c: ACCtx): void {
    c.y(this.pins[0], this.pins[1], 1 / this.R, 0);
  }
  pinCurrents(c: Ctx): number[] {
    const i = (c.v(this.pins[0]) - c.v(this.pins[1])) / this.R;
    return [i, -i];
  }
  dcEdges(): Array<[number, number]> {
    return this.R < 1e8 ? [[0, 1]] : [];
  }
  info(c: Ctx): DeviceInfo {
    const v = c.v(this.pins[0]) - c.v(this.pins[1]);
    return { values: { v, i: v / this.R, p: (v * v) / this.R } };
  }
}

export class Capacitor extends Device {
  private vPrev = 0;
  private iPrev = 0;
  private geq = 0;
  private ieq = 0;
  constructor(
    id: string,
    a: number,
    b: number,
    public C: number,
    public ic?: number,
  ) {
    super(id, 'C', [a, b]);
  }
  stamp(c: Ctx): void {
    const [a, b] = this.pins;
    if (c.mode === 'dc') {
      this.geq = 0;
      this.ieq = 0;
      if (c.uic && this.ic !== undefined) {
        c.g(a, b, IC_G);
        c.cur(b, a, IC_G * this.ic);
      }
      return;
    }
    if (c.method === 'trap') {
      this.geq = (2 * this.C) / c.h;
      this.ieq = -this.geq * this.vPrev - this.iPrev;
    } else {
      this.geq = this.C / c.h;
      this.ieq = -this.geq * this.vPrev;
    }
    c.g(a, b, this.geq);
    c.cur(a, b, this.ieq);
  }
  stampAC(c: ACCtx): void {
    c.y(this.pins[0], this.pins[1], 0, c.omega * this.C);
  }
  initTran(c: Ctx): void {
    this.vPrev = c.v(this.pins[0]) - c.v(this.pins[1]);
    this.iPrev = 0;
  }
  accept(c: Ctx): void {
    const v = c.v(this.pins[0]) - c.v(this.pins[1]);
    if (c.mode === 'tran') {
      this.iPrev = this.geq * v + this.ieq;
      this.vPrev = v;
    } else {
      this.iPrev = 0;
      this.vPrev = v;
    }
  }
  pinCurrents(): number[] {
    return [this.iPrev, -this.iPrev];
  }
  info(): DeviceInfo {
    return { values: { v: this.vPrev, i: this.iPrev, energy: 0.5 * this.C * this.vPrev * this.vPrev } };
  }
}

/** seconds: DC resistance per henry used to regularise ideal inductors in the operating point */
export const DC_L_RES = 1e-6;

export class Inductor extends Device {
  private iPrev = 0;
  private vPrev = 0;
  constructor(
    id: string,
    a: number,
    b: number,
    public L: number,
    public ic?: number,
    public Rser = 0,
  ) {
    super(id, 'L', [a, b]);
    this.nBranch = 1;
  }
  stamp(c: Ctx): void {
    const [a, b] = this.pins;
    const br = this.br;
    c.a(a, br, 1);
    c.a(b, br, -1);
    if (c.mode === 'dc') {
      if (c.uic && this.ic !== undefined) {
        c.a(br, br, 1);
        c.rhs(br, this.ic);
      } else {
        c.a(br, a, 1);
        c.a(br, b, -1);
        // DC: an ideal inductor is a short. A tiny resistance proportional to L (DC_L_RES·L) keeps
        // loops of inductors / sources non-singular and splits parallel DC currents as 1/L (flux
        // balance from rest) without measurably changing any practical circuit.
        c.a(br, br, -this.Rser - DC_L_RES * this.L);
      }
      return;
    }
    c.a(br, a, 1);
    c.a(br, b, -1);
    if (c.method === 'trap') {
      const req = (2 * this.L) / c.h;
      c.a(br, br, -req - this.Rser);
      c.rhs(br, -req * this.iPrev - (this.vPrev - this.Rser * this.iPrev));
    } else {
      const req = this.L / c.h;
      c.a(br, br, -req - this.Rser);
      c.rhs(br, -req * this.iPrev);
    }
  }
  stampAC(c: ACCtx): void {
    const [a, b] = this.pins;
    const br = this.br;
    c.a(a, br, 1);
    c.a(b, br, -1);
    c.a(br, a, 1);
    c.a(br, b, -1);
    c.a(br, br, -this.Rser, -c.omega * this.L);
  }
  initTran(c: Ctx): void {
    this.iPrev = c.x[this.br];
    this.vPrev = c.v(this.pins[0]) - c.v(this.pins[1]);
  }
  accept(c: Ctx): void {
    this.iPrev = c.x[this.br];
    this.vPrev = c.v(this.pins[0]) - c.v(this.pins[1]);
  }
  pinCurrents(c: Ctx): number[] {
    const i = c.x[this.br];
    return [i, -i];
  }
  dcEdges(): Array<[number, number]> {
    return [[0, 1]];
  }
  info(c: Ctx): DeviceInfo {
    const i = c.x[this.br];
    return { values: { i, v: this.vPrev, energy: 0.5 * this.L * i * i } };
  }
}

/** Two magnetically coupled inductors. Pins: [a1, b1, a2, b2]; dots at a1 and a2. */
export class CoupledInductors extends Device {
  private i1p = 0;
  private i2p = 0;
  private v1p = 0;
  private v2p = 0;
  readonly M: number;
  constructor(
    id: string,
    pins: number[],
    public L1: number,
    public L2: number,
    public k: number,
    public R1 = 0,
    public R2 = 0,
  ) {
    super(id, 'K', pins);
    this.nBranch = 2;
    this.M = k * Math.sqrt(L1 * L2);
  }
  stamp(c: Ctx): void {
    const [a1, b1, a2, b2] = this.pins;
    const r1 = this.br;
    const r2 = this.br + 1;
    c.a(a1, r1, 1);
    c.a(b1, r1, -1);
    c.a(a2, r2, 1);
    c.a(b2, r2, -1);
    c.a(r1, a1, 1);
    c.a(r1, b1, -1);
    c.a(r2, a2, 1);
    c.a(r2, b2, -1);
    c.a(r1, r1, -this.R1);
    c.a(r2, r2, -this.R2);
    if (c.mode === 'dc') {
      c.a(r1, r1, -DC_L_RES * this.L1);
      c.a(r2, r2, -DC_L_RES * this.L2);
      return;
    }
    const f = c.method === 'trap' ? 2 / c.h : 1 / c.h;
    c.a(r1, r1, -f * this.L1);
    c.a(r1, r2, -f * this.M);
    c.a(r2, r1, -f * this.M);
    c.a(r2, r2, -f * this.L2);
    let rhs1 = -f * (this.L1 * this.i1p + this.M * this.i2p);
    let rhs2 = -f * (this.M * this.i1p + this.L2 * this.i2p);
    if (c.method === 'trap') {
      rhs1 -= this.v1p - this.R1 * this.i1p;
      rhs2 -= this.v2p - this.R2 * this.i2p;
    }
    c.rhs(r1, rhs1);
    c.rhs(r2, rhs2);
  }
  stampAC(c: ACCtx): void {
    const [a1, b1, a2, b2] = this.pins;
    const r1 = this.br;
    const r2 = this.br + 1;
    c.a(a1, r1, 1);
    c.a(b1, r1, -1);
    c.a(a2, r2, 1);
    c.a(b2, r2, -1);
    c.a(r1, a1, 1);
    c.a(r1, b1, -1);
    c.a(r2, a2, 1);
    c.a(r2, b2, -1);
    const w = c.omega;
    c.a(r1, r1, -this.R1, -w * this.L1);
    c.a(r1, r2, 0, -w * this.M);
    c.a(r2, r1, 0, -w * this.M);
    c.a(r2, r2, -this.R2, -w * this.L2);
  }
  initTran(c: Ctx): void {
    this.accept(c);
  }
  accept(c: Ctx): void {
    this.i1p = c.x[this.br];
    this.i2p = c.x[this.br + 1];
    this.v1p = c.v(this.pins[0]) - c.v(this.pins[1]);
    this.v2p = c.v(this.pins[2]) - c.v(this.pins[3]);
  }
  pinCurrents(c: Ctx): number[] {
    const i1 = c.x[this.br];
    const i2 = c.x[this.br + 1];
    return [i1, -i1, i2, -i2];
  }
  dcEdges(): Array<[number, number]> {
    return [
      [0, 1],
      [2, 3],
    ];
  }
}

/** Ideal transformer v1 = n·v2, i2 = −n·i1 (n = N1/N2). Pins [p1, m1, p2, m2]. Passes DC (ideal). */
export class IdealTransformer extends Device {
  constructor(id: string, pins: number[], public n: number) {
    super(id, 'XFMR', pins);
    this.nBranch = 1;
  }
  private st(c: Ctx | ACCtx): void {
    const [p1, m1, p2, m2] = this.pins;
    const br = this.br;
    c.a(p1, br, 1);
    c.a(m1, br, -1);
    c.a(p2, br, -this.n);
    c.a(m2, br, this.n);
    c.a(br, p1, 1);
    c.a(br, m1, -1);
    c.a(br, p2, -this.n);
    c.a(br, m2, this.n);
  }
  stamp(c: Ctx): void {
    this.st(c);
  }
  stampAC(c: ACCtx): void {
    this.st(c);
  }
  pinCurrents(c: Ctx): number[] {
    const i1 = c.x[this.br];
    return [i1, -i1, -this.n * i1, this.n * i1];
  }
  dcEdges(): Array<[number, number]> {
    return [
      [0, 1],
      [2, 3],
    ];
  }
}

export class VoltageSource extends Device {
  /** optional series (internal/output) resistance; implemented with an internal node */
  constructor(
    id: string,
    p: number,
    m: number,
    public wave: Waveform,
    public rSeries = 0,
  ) {
    super(id, 'V', [p, m]);
    this.nBranch = 1;
    if (rSeries > 0) this.nInternal = 1;
  }
  private top(): number {
    return this.rSeries > 0 ? this.internal : this.pins[0];
  }
  stamp(c: Ctx): void {
    const v = srcValue(this.wave, c) * c.srcScale;
    c.vsrc(this.top(), this.pins[1], this.br, v);
    if (this.rSeries > 0) c.g(this.pins[0], this.internal, 1 / this.rSeries);
  }
  stampAC(c: ACCtx): void {
    const mag = this.wave.enabled === false ? 0 : (this.wave.acMag ?? 0);
    const ph = ((this.wave.acPhase ?? 0) * Math.PI) / 180;
    c.vsrc(this.top(), this.pins[1], this.br, mag * Math.cos(ph), mag * Math.sin(ph));
    if (this.rSeries > 0) c.y(this.pins[0], this.internal, 1 / this.rSeries, 0);
  }
  breakpoints(t0: number, t1: number): number[] {
    return waveBreakpoints(this.wave, t0, t1);
  }
  maxStep(): number {
    return waveMaxStep(this.wave);
  }
  pinCurrents(c: Ctx): number[] {
    const i = c.x[this.br];
    return [i, -i];
  }
  dcEdges(): Array<[number, number]> {
    return [[0, 1]];
  }
  idealVoltageEdges(): Array<[number, number]> {
    return this.rSeries > 0 ? [] : [[0, 1]];
  }
  info(c: Ctx): DeviceInfo {
    const i = c.x[this.br];
    const v = c.v(this.pins[0]) - c.v(this.pins[1]);
    // absorbed power in passive sign convention (current into + terminal): negative = delivering
    return { values: { v, i, pAbsorbed: v * i } };
  }
}

/** Current source: current I flows THROUGH the source from pin 0 to pin 1 (arrow 0→1). */
export class CurrentSource extends Device {
  constructor(id: string, from: number, to: number, public wave: Waveform) {
    super(id, 'I', [from, to]);
  }
  stamp(c: Ctx): void {
    c.cur(this.pins[0], this.pins[1], srcValue(this.wave, c) * c.srcScale);
  }
  stampAC(c: ACCtx): void {
    const mag = this.wave.enabled === false ? 0 : (this.wave.acMag ?? 0);
    const ph = ((this.wave.acPhase ?? 0) * Math.PI) / 180;
    c.cur(this.pins[0], this.pins[1], mag * Math.cos(ph), mag * Math.sin(ph));
  }
  breakpoints(t0: number, t1: number): number[] {
    return waveBreakpoints(this.wave, t0, t1);
  }
  maxStep(): number {
    return waveMaxStep(this.wave);
  }
  pinCurrents(c: Ctx): number[] {
    const i = srcValue(this.wave, c);
    // current enters the source at pin 0 and leaves at pin 1
    return [i, -i];
  }
  info(c: Ctx): DeviceInfo {
    const i = srcValue(this.wave, c);
    const v = c.v(this.pins[0]) - c.v(this.pins[1]);
    return { values: { v, i, pAbsorbed: v * i } };
  }
}

/** VCVS: V(op,om) = gain·V(cp,cm). Pins [op, om, cp, cm]. */
export class VCVS extends Device {
  constructor(id: string, pins: number[], public gain: number) {
    super(id, 'E', pins);
    this.nBranch = 1;
  }
  private st(c: Ctx | ACCtx): void {
    const [op, om, cp, cm] = this.pins;
    const br = this.br;
    c.a(op, br, 1);
    c.a(om, br, -1);
    c.a(br, op, 1);
    c.a(br, om, -1);
    c.a(br, cp, -this.gain);
    c.a(br, cm, this.gain);
  }
  stamp(c: Ctx): void {
    this.st(c);
  }
  stampAC(c: ACCtx): void {
    this.st(c);
  }
  pinCurrents(c: Ctx): number[] {
    const i = c.x[this.br];
    return [i, -i, 0, 0];
  }
  dcEdges(): Array<[number, number]> {
    return [[0, 1]];
  }
  idealVoltageEdges(): Array<[number, number]> {
    return [[0, 1]];
  }
}

/** VCCS: current gm·V(cp,cm) flows through the source from op to om. Pins [op, om, cp, cm]. */
export class VCCS extends Device {
  constructor(id: string, pins: number[], public gm: number) {
    super(id, 'G', pins);
  }
  stamp(c: Ctx): void {
    const [op, om, cp, cm] = this.pins;
    c.vccs(op, om, cp, cm, this.gm);
  }
  stampAC(c: ACCtx): void {
    const [op, om, cp, cm] = this.pins;
    c.vccs(op, om, cp, cm, this.gm);
  }
  pinCurrents(c: Ctx): number[] {
    const i = this.gm * (c.v(this.pins[2]) - c.v(this.pins[3]));
    return [i, -i, 0, 0];
  }
}

/**
 * Current-controlled sources with a built-in sense port: pins [op, om, sp, sm].
 * The sense port is an ideal ammeter (0 V) to be inserted in series; i_s flows sp → sm.
 * mode 'F': output current beta·i_s flows through the source from op to om.
 * mode 'H': V(op, om) = r·i_s.
 */
export class CurrentControlled extends Device {
  constructor(
    id: string,
    pins: number[],
    public mode: 'F' | 'H',
    public k: number,
  ) {
    super(id, mode, pins);
    this.nBranch = mode === 'F' ? 1 : 2;
  }
  private st(c: Ctx | ACCtx): void {
    const [op, om, sp, sm] = this.pins;
    const s = this.br;
    c.a(sp, s, 1);
    c.a(sm, s, -1);
    c.a(s, sp, 1);
    c.a(s, sm, -1);
    if (this.mode === 'F') {
      c.a(op, s, this.k);
      c.a(om, s, -this.k);
    } else {
      const o = this.br + 1;
      c.a(op, o, 1);
      c.a(om, o, -1);
      c.a(o, op, 1);
      c.a(o, om, -1);
      c.a(o, s, -this.k);
    }
  }
  stamp(c: Ctx): void {
    this.st(c);
  }
  stampAC(c: ACCtx): void {
    this.st(c);
  }
  pinCurrents(c: Ctx): number[] {
    const is = c.x[this.br];
    const io = this.mode === 'F' ? this.k * is : c.x[this.br + 1];
    return [io, -io, is, -is];
  }
  dcEdges(): Array<[number, number]> {
    return this.mode === 'H' ? [[0, 1], [2, 3]] : [[2, 3]];
  }
  idealVoltageEdges(): Array<[number, number]> {
    return this.mode === 'H' ? [[0, 1], [2, 3]] : [[2, 3]];
  }
}

/** Ideal ammeter (0 V source) — used by DMM current mode and current probes. */
export class Ammeter extends Device {
  constructor(id: string, a: number, b: number, public rShunt = 0) {
    super(id, 'AM', [a, b]);
    this.nBranch = 1;
  }
  stamp(c: Ctx): void {
    c.vsrc(this.pins[0], this.pins[1], this.br, 0);
    if (this.rShunt > 0) c.a(this.br, this.br, -this.rShunt);
  }
  stampAC(c: ACCtx): void {
    c.vsrc(this.pins[0], this.pins[1], this.br, 0);
    if (this.rShunt > 0) c.a(this.br, this.br, -this.rShunt);
  }
  pinCurrents(c: Ctx): number[] {
    const i = c.x[this.br];
    return [i, -i];
  }
  dcEdges(): Array<[number, number]> {
    return [[0, 1]];
  }
  idealVoltageEdges(): Array<[number, number]> {
    return this.rShunt > 0 ? [] : [[0, 1]];
  }
  info(c: Ctx): DeviceInfo {
    return { values: { i: c.x[this.br] } };
  }
}

/**
 * Switch with on/off resistance. Static (`closed`) or time-scheduled: toggles at each time in `toggles`.
 * State at a toggle instant is the OLD state; the new state applies for t > toggle time.
 */
export class Switch extends Device {
  constructor(
    id: string,
    a: number,
    b: number,
    public closed: boolean,
    public ron = 1e-3,
    public roff = 1e9,
    public toggles: number[] = [],
  ) {
    super(id, 'SW', [a, b]);
  }
  stateAt(t: number): boolean {
    let s = this.closed;
    for (const tt of this.toggles) if (t > tt + 1e-15) s = !s;
    return s;
  }
  private gAt(t: number): number {
    return this.stateAt(t) ? 1 / this.ron : 1 / this.roff;
  }
  stamp(c: Ctx): void {
    c.g(this.pins[0], this.pins[1], this.gAt(c.mode === 'dc' ? 0 : c.t));
  }
  stampAC(c: ACCtx): void {
    c.y(this.pins[0], this.pins[1], this.gAt(0), 0);
  }
  breakpoints(t0: number, t1: number): number[] {
    return this.toggles.filter((t) => t > t0 && t <= t1);
  }
  private lastT = 0;
  accept(c: Ctx): void {
    this.lastT = c.mode === 'dc' ? 0 : c.t;
  }
  pinCurrents(c: Ctx): number[] {
    const i = (c.v(this.pins[0]) - c.v(this.pins[1])) * this.gAt(this.lastT);
    return [i, -i];
  }
  dcEdges(): Array<[number, number]> {
    return this.stateAt(this.lastT) ? [[0, 1]] : [];
  }
  /** a switch that changes during the run closes at some time; one left open stays open */
  possibleDcEdges(): Array<[number, number]> {
    return this.closed || this.toggles.length ? [[0, 1]] : [];
  }
  info(): DeviceInfo {
    return { state: this.stateAt(this.lastT) ? 'closed' : 'open' };
  }
}
