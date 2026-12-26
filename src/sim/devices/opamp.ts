// Operational amplifier macro-model and comparators.
//
// Op-amp macro-model (pins: in+, in−, out, V+, V−):
//   Rin between the inputs; a transconductance stage I = Imax·tanh(gm·vd/Imax) drives an internal node X
//   loaded by R1 ∥ C1 (DC gain A0 = gm·R1, GBW = gm/(2πC1), slew rate SR = Imax/C1);
//   X is softly clamped to [V− + headLo, V+ − headHi]; the output is a Norton source Gout·vX ∥ Gout.
// Supply pins only define the output limits and draw a quiescent current. Output current is NOT drawn
// from the supply pins (documented approximation).
import { Device, Ctx, ACCtx, DeviceInfo } from '../engine';

export interface OpAmpModel {
  A0: number;
  GBW: number;
  SR: number; // V/s
  Rin: number;
  Rout: number;
  headHi: number;
  headLo: number;
  Iq: number;
  /** minimum total supply for normal operation (diagnostic) */
  vsMin: number;
}

const C1 = 30e-12;
const GCLAMP = 1e-3;
const VS = 0.01;

function softplus(z: number): number {
  return z > 30 ? z : Math.log1p(Math.exp(z));
}
function sigmoid(z: number): number {
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}

export class OpAmp extends Device {
  readonly gm: number;
  readonly R1: number;
  readonly Imax: number;
  private capV = 0;
  private capI = 0;
  private capG = 0;
  private capE = 0;
  private slewing = false;
  private lastVd = 0;
  /** pins [inp, inn, out, vp, vn] */
  constructor(id: string, pins: number[], public m: OpAmpModel) {
    super(id, 'OPAMP', pins);
    this.nonlinear = true;
    this.nInternal = 1;
    this.gm = 2 * Math.PI * m.GBW * C1;
    this.R1 = m.A0 / this.gm;
    this.Imax = m.SR * C1;
  }
  private stage1(vd: number): { i: number; g: number } {
    const z = (this.gm * vd) / this.Imax;
    const th = Math.tanh(z);
    return { i: this.Imax * th, g: this.gm * (1 - th * th) };
  }
  stamp(c: Ctx): void {
    const [inp, inn, out, vp, vn] = this.pins;
    const X = this.internal;
    const m = this.m;
    c.g(inp, inn, 1 / m.Rin);
    c.g(vp, vn, m.Iq / 30);
    // stage 1
    let vd = c.v(inp) - c.v(inn);
    // limit large input steps to keep tanh linearisation meaningful
    const s1 = this.stage1(vd);
    this.lastVd = vd;
    c.vccs(-1, X, inp, inn, s1.g);
    c.cur(-1, X, s1.i - s1.g * vd);
    c.g(X, -1, 1 / this.R1);
    // integrating capacitor
    if (c.mode === 'tran') {
      if (c.method === 'trap') {
        this.capG = (2 * C1) / c.h;
        this.capE = -this.capG * this.capV - this.capI;
      } else {
        this.capG = C1 / c.h;
        this.capE = -this.capG * this.capV;
      }
      c.g(X, -1, this.capG);
      c.cur(X, -1, this.capE);
    }
    // soft clamps to the supply-defined limits
    const vX = c.v(X);
    const wHi = vX - c.v(vp); // clamp active when wHi > −headHi
    const zHi = (wHi + m.headHi) / VS;
    const iHi = GCLAMP * VS * softplus(zHi);
    const gHi = GCLAMP * sigmoid(zHi);
    c.vccs(X, -1, X, vp, gHi);
    c.cur(X, -1, iHi - gHi * wHi);
    const wLo = c.v(vn) - vX;
    const zLo = (wLo + m.headLo) / VS;
    const iLo = GCLAMP * VS * softplus(zLo);
    const gLo = GCLAMP * sigmoid(zLo);
    c.vccs(-1, X, vn, X, gLo);
    c.cur(-1, X, iLo - gLo * wLo);
    // output Norton stage
    const gout = 1 / m.Rout;
    c.vccs(-1, out, X, -1, gout);
    c.g(out, -1, gout);
  }
  stampAC(c: ACCtx): void {
    const [inp, inn, out, vp, vn] = this.pins;
    const X = this.internal;
    const m = this.m;
    c.y(inp, inn, 1 / m.Rin, 0);
    c.y(vp, vn, m.Iq / 30, 0);
    const vd = c.v0(inp) - c.v0(inn);
    const s1 = this.stage1(vd);
    c.vccs(-1, X, inp, inn, s1.g);
    c.y(X, -1, 1 / this.R1, c.omega * C1);
    const vX = c.v0(X);
    const gHi = GCLAMP * sigmoid((vX - c.v0(vp) + m.headHi) / VS);
    const gLo = GCLAMP * sigmoid((c.v0(vn) - vX + m.headLo) / VS);
    c.vccs(X, -1, X, vp, gHi);
    c.vccs(-1, X, vn, X, gLo);
    const gout = 1 / m.Rout;
    c.vccs(-1, out, X, -1, gout);
    c.y(out, -1, gout, 0);
  }
  initTran(c: Ctx): void {
    this.capV = c.v(this.internal);
    this.capI = 0;
  }
  accept(c: Ctx): void {
    const vX = c.v(this.internal);
    this.capI = c.mode === 'tran' ? this.capG * vX + this.capE : 0;
    this.capV = vX;
    const vd = c.v(this.pins[0]) - c.v(this.pins[1]);
    this.slewing = Math.abs((this.gm * vd) / this.Imax) > 1;
  }
  pinCurrents(c: Ctx): number[] {
    const [inp, inn, out, vp, vn] = this.pins;
    const iin = (c.v(inp) - c.v(inn)) / this.m.Rin;
    const iout = (c.v(out) - c.v(this.internal)) / this.m.Rout;
    const isup = (c.v(vp) - c.v(vn)) * (this.m.Iq / 30);
    return [iin, -iin, iout, isup, -isup];
  }
  dcEdges(): Array<[number, number]> {
    return [
      [0, 1],
      [3, 4],
    ];
  }
  anchors(c: Ctx | null): number[] {
    if (!c) return [2];
    const vs = c.v(this.pins[3]) - c.v(this.pins[4]);
    return vs > this.m.vsMin ? [2] : [];
  }
  info(c: Ctx): DeviceInfo {
    const [inp, inn, out, vp, vn] = this.pins;
    const vX = c.v(this.internal);
    const hi = c.v(vp) - this.m.headHi;
    const lo = c.v(vn) + this.m.headLo;
    const vs = c.v(vp) - c.v(vn);
    let state = 'linear';
    const flags: string[] = [];
    if (vs < this.m.vsMin) {
      state = 'unpowered';
      flags.push('OPAMP_NO_SUPPLY');
    } else if (vX > hi - 0.05) state = 'sat+';
    else if (vX < lo + 0.05) state = 'sat-';
    if (this.slewing) flags.push('SLEW_LIMITED');
    return {
      state,
      values: { vd: c.v(inp) - c.v(inn), vout: c.v(out), vHi: hi, vLo: lo, vSupply: vs, vd0: this.lastVd },
      flags,
    };
  }
}

/**
 * Open-collector comparator (LM393/LM311-like educational model). Pins [in+, in−, out, V+, GND].
 * Output transistor conducts (Gon) when V(in−) > V(in+); otherwise the output is high impedance.
 */
export class OCComparator extends Device {
  constructor(
    id: string,
    pins: number[],
    public gon = 1 / 25,
    public vw = 2e-3,
  ) {
    super(id, 'COMP_OC', pins);
    this.nonlinear = true;
  }
  stamp(c: Ctx): void {
    const [inp, inn, out, vp, gnd] = this.pins;
    c.g(vp, gnd, 1 / 20000);
    const vs = c.v(vp) - c.v(gnd);
    const powered = vs > 2;
    const u = (c.v(inn) - c.v(inp)) / this.vw;
    const s = powered ? sigmoid(u) : 0;
    const ds = powered ? s * (1 - s) : 0;
    const vo = c.v(out) - c.v(gnd);
    const i = this.gon * s * vo; // into out, out of gnd
    // ∂i/∂vo = gon·s ; ∂i/∂(vinn − vinp) = gon·ds·vo/vw
    const go = this.gon * s + 1e-9;
    const gu = (this.gon * ds * vo) / this.vw;
    c.g(out, gnd, go);
    c.vccs(out, gnd, inn, inp, gu);
    c.cur(out, gnd, i + 1e-9 * vo - go * vo - gu * (c.v(inn) - c.v(inp)));
  }
  stampAC(c: ACCtx): void {
    const [inp, inn, out, vp, gnd] = this.pins;
    c.y(vp, gnd, 1 / 20000, 0);
    const powered = c.v0(vp) - c.v0(gnd) > 2;
    const s = powered ? sigmoid((c.v0(inn) - c.v0(inp)) / this.vw) : 0;
    c.y(out, gnd, this.gon * s + 1e-9, 0);
    const vo = c.v0(out) - c.v0(gnd);
    c.vccs(out, gnd, inn, inp, (this.gon * s * (1 - s) * vo) / this.vw);
  }
  private last = { s: 0, vo: 0 };
  accept(c: Ctx): void {
    const [inp, inn, out, vp, gnd] = this.pins;
    const powered = c.v(vp) - c.v(gnd) > 2;
    this.last = { s: powered ? sigmoid((c.v(inn) - c.v(inp)) / this.vw) : 0, vo: c.v(out) - c.v(gnd) };
  }
  pinCurrents(c: Ctx): number[] {
    const [, , , vp, gnd] = this.pins;
    const io = this.gon * this.last.s * this.last.vo;
    const is = (c.v(vp) - c.v(gnd)) / 20000;
    return [0, 0, io, is, -is - io];
  }
  dcEdges(): Array<[number, number]> {
    return this.last.s > 0.5 ? [[2, 4], [3, 4]] : [[3, 4]];
  }
  possibleDcEdges(): Array<[number, number]> {
    return [[2, 4], [3, 4]];
  }
  info(c: Ctx): DeviceInfo {
    const [inp, inn] = this.pins;
    return {
      state: this.last.s > 0.5 ? 'output-low' : 'output-open',
      values: { vd: c.v(inp) - c.v(inn) },
    };
  }
}
