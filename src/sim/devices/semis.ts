// Semiconductor devices: junction diode (incl. Zener breakdown and LED), BJT (Ebers–Moll transport
// model with Early effect), MOSFET (smoothed Shichman–Hodges level 1).
import { Device, Ctx, ACCtx, DeviceInfo } from '../engine';

const EXP_LIM = 80;
/** exp with linear continuation above EXP_LIM to keep Newton iterations finite */
export function sexp(x: number): number {
  if (x > EXP_LIM) return Math.exp(EXP_LIM) * (1 + x - EXP_LIM);
  return Math.exp(x);
}
export function dsexp(x: number): number {
  if (x > EXP_LIM) return Math.exp(EXP_LIM);
  return Math.exp(x);
}

/** SPICE3 pn-junction voltage limiting. */
export function pnjlim(vnew: number, vold: number, vt: number, vcrit: number): { v: number; limited: boolean } {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      return { v: arg > 0 ? vold + vt * Math.log(arg) : vcrit, limited: true };
    }
    return { v: vt * Math.log(vnew / vt), limited: true };
  }
  return { v: vnew, limited: false };
}

export interface DiodeModel {
  IS: number;
  N: number;
  RS: number;
  BV?: number;
  IBV?: number;
  NBV?: number;
  CJO?: number;
  /** LED-only: rated current for brightness normalisation and abs. max current */
  ledInom?: number;
  ledImax?: number;
  color?: string;
}

export class Diode extends Device {
  private vdOld = 0;
  private vd = 0;
  private id_ = 0;
  private gd = 0;
  private cqPrev = 0; // junction capacitor history
  private ciPrev = 0;
  private cgeq = 0;
  private cieq = 0;
  readonly vcrit: number;
  /** pins [anode, cathode]; junction is between internal node (if RS) and cathode */
  constructor(id: string, a: number, k: number, public m: DiodeModel, kind = 'D') {
    super(id, kind, [a, k]);
    this.nonlinear = true;
    if (m.RS > 0) this.nInternal = 1;
    const nvt = m.N * 0.025865;
    this.vcrit = nvt * Math.log(nvt / (Math.SQRT2 * m.IS));
  }
  private ja(): number {
    return this.m.RS > 0 ? this.internal : this.pins[0];
  }
  private evalAt(vd: number, vt: number): { i: number; g: number } {
    const m = this.m;
    const nvt = m.N * vt;
    const e = sexp(vd / nvt);
    let i = m.IS * (e - 1);
    let g = (m.IS * dsexp(vd / nvt)) / nvt;
    if (m.BV !== undefined && m.BV > 0) {
      const nb = (m.NBV ?? 1) * vt;
      const arg = -(vd + m.BV) / nb;
      const eb = sexp(arg);
      const ibv = m.IBV ?? 1e-3;
      i -= ibv * eb;
      g += (ibv * dsexp(arg)) / nb;
    }
    return { i, g };
  }
  stamp(c: Ctx): void {
    const a = this.ja();
    const k = this.pins[1];
    const m = this.m;
    let vd = c.v(a) - c.v(k);
    const nvt = m.N * c.vt;
    if (c.firstIter && c.mode === 'dc' && this.vdOld === 0) vd = Math.min(vd, this.vcrit);
    let lim = pnjlim(vd, this.vdOld, nvt, this.vcrit);
    vd = lim.v;
    let limited = lim.limited;
    if (m.BV !== undefined && m.BV > 0 && vd < 0) {
      const nb = (m.NBV ?? 1) * c.vt;
      const vr = -(vd + m.BV);
      const vrOld = -(this.vdOld + m.BV);
      const vcritB = nb * Math.log(nb / (Math.SQRT2 * (m.IBV ?? 1e-3)));
      const l2 = pnjlim(vr, vrOld, nb, vcritB);
      if (l2.limited) {
        vd = -(l2.v + m.BV);
        limited = true;
      }
    }
    if (limited) c.noncon = true;
    this.vdOld = vd;
    const { i, g } = this.evalAt(vd, c.vt);
    const gt = g + c.gmin;
    const it = i + c.gmin * vd;
    this.vd = vd;
    this.id_ = it;
    this.gd = gt;
    c.g(a, k, gt);
    c.cur(a, k, it - gt * vd);
    if (m.RS > 0) c.g(this.pins[0], this.internal, 1 / m.RS);
    if (m.CJO && c.mode === 'tran') {
      if (c.method === 'trap') {
        this.cgeq = (2 * m.CJO) / c.h;
        this.cieq = -this.cgeq * this.cqPrev - this.ciPrev;
      } else {
        this.cgeq = m.CJO / c.h;
        this.cieq = -this.cgeq * this.cqPrev;
      }
      c.g(a, k, this.cgeq);
      c.cur(a, k, this.cieq);
    }
  }
  stampAC(c: ACCtx): void {
    const a = this.ja();
    const k = this.pins[1];
    c.y(a, k, this.gd, c.omega * (this.m.CJO ?? 0));
    if (this.m.RS > 0) c.y(this.pins[0], this.internal, 1 / this.m.RS, 0);
  }
  initTran(c: Ctx): void {
    this.cqPrev = c.v(this.ja()) - c.v(this.pins[1]);
    this.ciPrev = 0;
  }
  accept(c: Ctx): void {
    const v = c.v(this.ja()) - c.v(this.pins[1]);
    if (c.mode === 'tran' && this.m.CJO) {
      this.ciPrev = this.cgeq * v + this.cieq;
    } else this.ciPrev = 0;
    this.cqPrev = v;
    // refresh current at the accepted solution
    const r = this.evalAt(v, c.vt);
    this.vd = v;
    this.id_ = r.i + c.gmin * v;
    this.gd = r.g + c.gmin;
  }
  current(): number {
    return this.id_ + this.ciPrev;
  }
  pinCurrents(): number[] {
    const i = this.current();
    return [i, -i];
  }
  dcEdges(): Array<[number, number]> {
    return Math.abs(this.id_) > 1e-6 ? [[0, 1]] : [];
  }
  possibleDcEdges(): Array<[number, number]> {
    return [[0, 1]];
  }
  region(): string {
    const m = this.m;
    if (this.id_ > 1e-6) return 'forward';
    if (m.BV !== undefined && this.id_ < -1e-6 && this.vd < -0.5 * m.BV) return 'breakdown';
    if (this.vd < 0) return 'reverse';
    return 'off';
  }
  info(c: Ctx): DeviceInfo {
    const vTerm = c.v(this.pins[0]) - c.v(this.pins[1]);
    const values: Record<string, number> = { vd: vTerm, vj: this.vd, id: this.id_, gd: this.gd };
    const flags: string[] = [];
    if (this.m.ledInom) {
      values.brightness = Math.max(0, Math.min(1, this.id_ / this.m.ledInom));
      if (this.m.ledImax && this.id_ > this.m.ledImax) flags.push('LED_OVERCURRENT');
    }
    return { state: this.region(), values, flags };
  }
}

export interface BjtModel {
  type: 'npn' | 'pnp';
  IS: number;
  BF: number;
  BR: number;
  NF: number;
  NR: number;
  VAF: number;
  CJE: number;
  CJC: number;
  TF: number;
}

export class BJT extends Device {
  private vbeOld = 0;
  private vbcOld = 0;
  private op = { vbe: 0, vbc: 0, ic: 0, ib: 0, gm: 0, gpi: 0, go: 0, gmu: 0 };
  private cbe: { v: number; i: number; g: number; e: number } = { v: 0, i: 0, g: 0, e: 0 };
  private cbc: { v: number; i: number; g: number; e: number } = { v: 0, i: 0, g: 0, e: 0 };
  readonly p: number;
  /** pins [C, B, E] */
  constructor(id: string, pins: number[], public m: BjtModel) {
    super(id, 'Q', pins);
    this.nonlinear = true;
    this.p = m.type === 'npn' ? 1 : -1;
  }
  private evalAt(vbe: number, vbc: number, vt: number) {
    const m = this.m;
    const nf = m.NF * vt;
    const nr = m.NR * vt;
    const ebe = sexp(vbe / nf);
    const ebc = sexp(vbc / nr);
    const debe = dsexp(vbe / nf) / nf;
    const debc = dsexp(vbc / nr) / nr;
    const kq = m.VAF > 0 && Number.isFinite(m.VAF) ? Math.max(0.05, 1 - vbc / m.VAF) : 1;
    const dkq = m.VAF > 0 && Number.isFinite(m.VAF) && 1 - vbc / m.VAF > 0.05 ? -1 / m.VAF : 0;
    const icc0 = m.IS * (ebe - ebc);
    const icc = icc0 * kq;
    const dicc_dbe = m.IS * debe * kq;
    const dicc_dbc = -m.IS * debc * kq + icc0 * dkq;
    const ibe = (m.IS / m.BF) * (ebe - 1);
    const ibc = (m.IS / m.BR) * (ebc - 1);
    const dibe = (m.IS / m.BF) * debe;
    const dibc = (m.IS / m.BR) * debc;
    const ic = icc - ibc;
    const ib = ibe + ibc;
    return {
      ic,
      ib,
      dic_dbe: dicc_dbe,
      dic_dbc: dicc_dbc - dibc,
      dib_dbe: dibe,
      dib_dbc: dibc,
    };
  }
  stamp(c: Ctx): void {
    const [C, B, E] = this.pins;
    const p = this.p;
    const m = this.m;
    let vbe = p * (c.v(B) - c.v(E));
    let vbc = p * (c.v(B) - c.v(C));
    const nf = m.NF * c.vt;
    const vcrit = nf * Math.log(nf / (Math.SQRT2 * m.IS));
    if (c.firstIter && c.mode === 'dc' && this.vbeOld === 0 && this.vbcOld === 0) {
      vbe = Math.min(vbe, vcrit);
      vbc = Math.min(vbc, 0);
    }
    const l1 = pnjlim(vbe, this.vbeOld, nf, vcrit);
    const l2 = pnjlim(vbc, this.vbcOld, m.NR * c.vt, vcrit);
    vbe = l1.v;
    vbc = l2.v;
    if (l1.limited || l2.limited) c.noncon = true;
    this.vbeOld = vbe;
    this.vbcOld = vbc;
    const r = this.evalAt(vbe, vbc, c.vt);
    const g = c.gmin;
    // model-space currents into C and B; E = −(C + B)
    const icT = r.ic - g * vbc;
    const ibT = r.ib + g * (vbe + vbc);
    const gc_be = r.dic_dbe;
    const gc_bc = r.dic_dbc - g;
    const gb_be = r.dib_dbe + g;
    const gb_bc = r.dib_dbc + g;
    // node-space linearisation: I_into(node) = p·I_model, dV_model/dV_node = p ⇒ conductances unchanged
    // controls: vbe = V(B) − V(E), vbc = V(B) − V(C)  (times p)
    const stampRow = (row: number, I0: number, gbe: number, gbc: number) => {
      if (row < 0) return;
      // I(row) ≈ p·I0 + gbe·(Δ(VB−VE)) + gbc·(Δ(VB−VC)) in node space
      c.a(row, B, gbe + gbc);
      c.a(row, E, -gbe);
      c.a(row, C, -gbc);
      // rhs: −(p·I0 − gbe·(VB−VE)_lin − gbc·(VB−VC)_lin) with node-space voltages p·vbe, p·vbc
      c.rhs(row, -(p * I0 - gbe * p * vbe - gbc * p * vbc));
    };
    stampRow(C, icT, gc_be, gc_bc);
    stampRow(B, ibT, gb_be, gb_bc);
    stampRow(E, -(icT + ibT), -(gc_be + gb_be), -(gc_bc + gb_bc));
    // junction capacitances (linear, constant) in transient
    if (c.mode === 'tran') {
      this.capStamp(c, B, E, m.CJE, this.cbe);
      this.capStamp(c, B, C, m.CJC, this.cbc);
    }
  }
  private capStamp(c: Ctx, a: number, b: number, C: number, s: { v: number; i: number; g: number; e: number }): void {
    if (!(C > 0)) return;
    if (c.method === 'trap') {
      s.g = (2 * C) / c.h;
      s.e = -s.g * s.v - s.i;
    } else {
      s.g = C / c.h;
      s.e = -s.g * s.v;
    }
    c.g(a, b, s.g);
    c.cur(a, b, s.e);
  }
  initTran(c: Ctx): void {
    const [C, B, E] = this.pins;
    this.cbe = { v: c.v(B) - c.v(E), i: 0, g: 0, e: 0 };
    this.cbc = { v: c.v(B) - c.v(C), i: 0, g: 0, e: 0 };
  }
  accept(c: Ctx): void {
    const [C, B, E] = this.pins;
    const vbeN = c.v(B) - c.v(E);
    const vbcN = c.v(B) - c.v(C);
    if (c.mode === 'tran') {
      if (this.m.CJE > 0) this.cbe.i = this.cbe.g * vbeN + this.cbe.e;
      if (this.m.CJC > 0) this.cbc.i = this.cbc.g * vbcN + this.cbc.e;
    } else {
      this.cbe.i = 0;
      this.cbc.i = 0;
    }
    this.cbe.v = vbeN;
    this.cbc.v = vbcN;
    const vbe = this.p * vbeN;
    const vbc = this.p * vbcN;
    const r = this.evalAt(vbe, vbc, c.vt);
    this.op = {
      vbe,
      vbc,
      ic: r.ic,
      ib: r.ib,
      gm: r.dic_dbe,
      gpi: r.dib_dbe,
      go: -r.dic_dbc - r.dib_dbc > 0 ? -(r.dic_dbc + r.dib_dbc) : Math.abs(r.dic_dbc),
      gmu: r.dib_dbc,
    };
  }
  stampAC(c: ACCtx): void {
    // full small-signal from the stored Jacobian: currents into C and B as functions of vbe, vbc
    const [C, B, E] = this.pins;
    const vbe = this.p * (c.v0(B) - c.v0(E));
    const vbc = this.p * (c.v0(B) - c.v0(C));
    const r = this.evalAt(vbe, vbc, 0.025865);
    const row = (rw: number, gbe: number, gbc: number) => {
      if (rw < 0) return;
      c.a(rw, B, gbe + gbc);
      c.a(rw, E, -gbe);
      c.a(rw, C, -gbc);
    };
    row(C, r.dic_dbe, r.dic_dbc);
    row(B, r.dib_dbe, r.dib_dbc);
    row(E, -(r.dic_dbe + r.dib_dbe), -(r.dic_dbc + r.dib_dbc));
    const w = c.omega;
    const cbe = this.m.CJE + this.m.TF * r.dic_dbe;
    c.y(B, E, 0, w * cbe);
    c.y(B, C, 0, w * this.m.CJC);
  }
  pinCurrents(): number[] {
    const p = this.p;
    const ic = p * this.op.ic - this.cbc.i;
    const ib = p * this.op.ib + this.cbe.i + this.cbc.i;
    return [ic, ib, -(ic + ib)];
  }
  dcEdges(): Array<[number, number]> {
    const e: Array<[number, number]> = [];
    if (Math.abs(this.op.ib) > 1e-7) e.push([1, 2]);
    if (Math.abs(this.op.ic) > 1e-6) e.push([0, 2]);
    return e;
  }
  possibleDcEdges(): Array<[number, number]> {
    return [
      [1, 2],
      [0, 2],
    ];
  }
  region(): string {
    const { vbe, vbc } = this.op;
    const on = 0.5;
    if (vbe < on && vbc < on) return 'cutoff';
    if (vbe >= on && vbc >= 0.4) return 'saturation';
    if (vbe >= on) return 'active';
    return 'reverse';
  }
  info(c: Ctx): DeviceInfo {
    const [C, B, E] = this.pins;
    const { ic, ib, gm } = this.op;
    return {
      state: this.region(),
      values: {
        vbe: c.v(B) - c.v(E),
        vce: c.v(C) - c.v(E),
        vbc: c.v(B) - c.v(C),
        ic: this.p * ic,
        ib: this.p * ib,
        beta: Math.abs(ib) > 1e-15 ? ic / ib : NaN,
        gm,
      },
    };
  }
}

export interface MosModel {
  type: 'nmos' | 'pmos';
  VTO: number; // magnitude, positive for enhancement
  KP: number; // β = KP·W/L in A/V²
  LAMBDA: number;
  CGS: number;
  CGD: number;
  /** subthreshold slope factor for smoothing */
  NSS?: number;
}

export class MOSFET extends Device {
  private vgsOld = 0;
  private vdsOld = 0;
  private op = { vgs: 0, vds: 0, id: 0, gm: 0, gds: 0, rev: false };
  private cgs = { v: 0, i: 0, g: 0, e: 0 };
  private cgd = { v: 0, i: 0, g: 0, e: 0 };
  readonly p: number;
  /** pins [D, G, S] */
  constructor(id: string, pins: number[], public m: MosModel) {
    super(id, 'M', pins);
    this.nonlinear = true;
    this.p = m.type === 'nmos' ? 1 : -1;
  }
  /** id flows D→S (model space, vds ≥ 0) */
  private evalFwd(vgs: number, vds: number, vt: number) {
    const m = this.m;
    const n = (m.NSS ?? 1.5) * vt;
    const u = (vgs - m.VTO) / n;
    // smooth overdrive (softplus)
    const vov = u > 40 ? vgs - m.VTO : n * Math.log1p(Math.exp(u));
    const dvov = u > 40 ? 1 : 1 / (1 + Math.exp(-u));
    const lam = 1 + m.LAMBDA * vds;
    let id: number;
    let gm: number;
    let gds: number;
    if (vds < vov) {
      id = m.KP * (vov * vds - 0.5 * vds * vds) * lam;
      gm = m.KP * vds * lam * dvov;
      gds = m.KP * (vov - vds) * lam + m.KP * (vov * vds - 0.5 * vds * vds) * m.LAMBDA;
    } else {
      id = 0.5 * m.KP * vov * vov * lam;
      gm = m.KP * vov * lam * dvov;
      gds = 0.5 * m.KP * vov * vov * m.LAMBDA;
    }
    return { id, gm, gds };
  }
  private evalAt(vgs: number, vds: number, vt: number) {
    if (vds >= 0) return { ...this.evalFwd(vgs, vds, vt), rev: false };
    // reverse mode: swap D and S. vgd = vgs − vds acts as vgs, vsd = −vds as vds
    const r = this.evalFwd(vgs - vds, -vds, vt);
    // id(D→S) = −r.id ; derivatives w.r.t. (vgs, vds): ∂/∂vgs = −gm ; ∂/∂vds = gm + gds
    return { id: -r.id, gm: -r.gm, gds: r.gm + r.gds, rev: true };
  }
  stamp(c: Ctx): void {
    const [D, G, S] = this.pins;
    const p = this.p;
    let vgs = p * (c.v(G) - c.v(S));
    let vds = p * (c.v(D) - c.v(S));
    // simple limiting of gate swings
    const dv = vgs - this.vgsOld;
    if (Math.abs(dv) > 2 && !c.firstIter) {
      vgs = this.vgsOld + Math.sign(dv) * 2;
      c.noncon = true;
    }
    const dd = vds - this.vdsOld;
    if (Math.abs(dd) > 5 && !c.firstIter) {
      vds = this.vdsOld + Math.sign(dd) * 5;
      c.noncon = true;
    }
    this.vgsOld = vgs;
    this.vdsOld = vds;
    const r = this.evalAt(vgs, vds, c.vt);
    const g = c.gmin;
    const id = r.id + g * vds;
    const gds = r.gds + g;
    // current into D = p·id(vgs, vds); controls vgs = V(G)−V(S), vds = V(D)−V(S)
    const row = (rw: number, sgn: number) => {
      if (rw < 0) return;
      c.a(rw, G, sgn * r.gm);
      c.a(rw, D, sgn * gds);
      c.a(rw, S, -sgn * (r.gm + gds));
      c.rhs(rw, -sgn * (p * id - r.gm * p * vgs - gds * p * vds));
    };
    row(D, 1);
    row(S, -1);
    if (c.mode === 'tran') {
      this.capStamp(c, G, S, this.m.CGS, this.cgs);
      this.capStamp(c, G, D, this.m.CGD, this.cgd);
    }
  }
  private capStamp(c: Ctx, a: number, b: number, C: number, s: { v: number; i: number; g: number; e: number }): void {
    if (!(C > 0)) return;
    if (c.method === 'trap') {
      s.g = (2 * C) / c.h;
      s.e = -s.g * s.v - s.i;
    } else {
      s.g = C / c.h;
      s.e = -s.g * s.v;
    }
    c.g(a, b, s.g);
    c.cur(a, b, s.e);
  }
  initTran(c: Ctx): void {
    const [D, G, S] = this.pins;
    this.cgs = { v: c.v(G) - c.v(S), i: 0, g: 0, e: 0 };
    this.cgd = { v: c.v(G) - c.v(D), i: 0, g: 0, e: 0 };
  }
  accept(c: Ctx): void {
    const [D, G, S] = this.pins;
    const vgsN = c.v(G) - c.v(S);
    const vgdN = c.v(G) - c.v(D);
    if (c.mode === 'tran') {
      if (this.m.CGS > 0) this.cgs.i = this.cgs.g * vgsN + this.cgs.e;
      if (this.m.CGD > 0) this.cgd.i = this.cgd.g * vgdN + this.cgd.e;
    } else {
      this.cgs.i = 0;
      this.cgd.i = 0;
    }
    this.cgs.v = vgsN;
    this.cgd.v = vgdN;
    const vgs = this.p * vgsN;
    const vds = this.p * (c.v(D) - c.v(S));
    const r = this.evalAt(vgs, vds, c.vt);
    this.op = { vgs, vds, id: r.id, gm: r.gm, gds: r.gds, rev: r.rev };
  }
  stampAC(c: ACCtx): void {
    const [D, G, S] = this.pins;
    const vgs = this.p * (c.v0(G) - c.v0(S));
    const vds = this.p * (c.v0(D) - c.v0(S));
    const r = this.evalAt(vgs, vds, 0.025865);
    const row = (rw: number, sgn: number) => {
      if (rw < 0) return;
      c.a(rw, G, sgn * r.gm);
      c.a(rw, D, sgn * r.gds);
      c.a(rw, S, -sgn * (r.gm + r.gds));
    };
    row(D, 1);
    row(S, -1);
    c.y(G, S, 0, c.omega * this.m.CGS);
    c.y(G, D, 0, c.omega * this.m.CGD);
  }
  pinCurrents(): number[] {
    const idD = this.p * this.op.id - this.cgd.i;
    const ig = this.cgs.i + this.cgd.i;
    return [idD, ig, -(idD + ig)];
  }
  dcEdges(): Array<[number, number]> {
    return Math.abs(this.op.id) > 1e-6 ? [[0, 2]] : [];
  }
  possibleDcEdges(): Array<[number, number]> {
    return [[0, 2]];
  }
  region(): string {
    const { vgs, vds } = this.op;
    const vds_ = Math.abs(vds);
    const vgsEff = this.op.rev ? vgs - vds : vgs;
    const vov = vgsEff - this.m.VTO;
    if (vov <= 0) return 'cutoff';
    if (vds_ < vov) return 'triode';
    return 'saturation';
  }
  info(c: Ctx): DeviceInfo {
    const [D, G, S] = this.pins;
    return {
      state: this.region(),
      values: {
        vgs: c.v(G) - c.v(S),
        vds: c.v(D) - c.v(S),
        id: this.p * this.op.id,
        gm: this.op.gm,
        gds: this.op.gds,
      },
    };
  }
}

/**
 * Textbook piecewise-linear diode (ideal / constant-drop / PWL, optional ideal Zener breakdown),
 * smoothed with a 2 mV softplus corner so Newton iterations converge.
 * i = (vd − VON)/RON for vd > VON;  i = −(−vd − VZ)/RZ for vd < −VZ;  else ≈ 0.
 */
export class PwlDiode extends Device {
  private vdOld = 0;
  private vd = 0;
  private id_ = 0;
  private gd = 0;
  static readonly W = 0.002;
  constructor(
    id: string,
    a: number,
    k: number,
    public m: { VON: number; RON: number; VZ?: number; RZ?: number },
    kind = 'DPWL',
  ) {
    super(id, kind, [a, k]);
    this.nonlinear = true;
  }
  private evalAt(vd: number): { i: number; g: number } {
    const w = PwlDiode.W;
    const sp = (z: number) => (z > 30 ? z : Math.log1p(Math.exp(z)));
    const sg = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
    const gon = 1 / this.m.RON;
    const z = (vd - this.m.VON) / w;
    let i = gon * w * sp(z);
    let g = gon * sg(z);
    if (this.m.VZ !== undefined) {
      const gz = 1 / (this.m.RZ ?? 0.01);
      const zz = (-vd - this.m.VZ) / w;
      i -= gz * w * sp(zz);
      g += gz * sg(zz);
    }
    return { i, g };
  }
  stamp(c: Ctx): void {
    const [a, k] = this.pins;
    let vd = c.v(a) - c.v(k);
    const dv = vd - this.vdOld;
    if (Math.abs(dv) > 0.3 && !c.firstIter) {
      vd = this.vdOld + Math.sign(dv) * 0.3;
      c.noncon = true;
    }
    this.vdOld = vd;
    const r = this.evalAt(vd);
    const g = r.g + c.gmin;
    const i = r.i + c.gmin * vd;
    c.g(a, k, g);
    c.cur(a, k, i - g * vd);
    this.gd = g;
  }
  stampAC(c: ACCtx): void {
    c.y(this.pins[0], this.pins[1], this.gd, 0);
  }
  accept(c: Ctx): void {
    const v = c.v(this.pins[0]) - c.v(this.pins[1]);
    const r = this.evalAt(v);
    this.vd = v;
    this.id_ = r.i + c.gmin * v;
    this.gd = r.g + c.gmin;
  }
  pinCurrents(): number[] {
    return [this.id_, -this.id_];
  }
  dcEdges(): Array<[number, number]> {
    return Math.abs(this.id_) > 1e-6 ? [[0, 1]] : [];
  }
  possibleDcEdges(): Array<[number, number]> {
    return [[0, 1]];
  }
  region(): string {
    if (this.id_ > 1e-6) return 'forward';
    if (this.m.VZ !== undefined && this.id_ < -1e-6) return 'breakdown';
    return this.vd < 0 ? 'reverse' : 'off';
  }
  info(): DeviceInfo {
    return { state: this.region(), values: { vd: this.vd, id: this.id_, gd: this.gd } };
  }
}
