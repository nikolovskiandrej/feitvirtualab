// Mixed-signal devices: digital ICs on physical pins, NE555 timer, linear regulator.
//
// LogicChip boundary model
// - Inputs: voltage relative to the chip's GND pin compared with the family's typical switching threshold
//   (or VIL/VIH in strict mode, giving X in between). CMOS inputs on a net without any DC path to a
//   voltage-defining element read X (floating). TTL (74LS) inputs have an internal pull-up to VCC.
// - Outputs: high side = conductance to the VCC pin (with a drop and one-way conduction for TTL/NPN
//   outputs), low side = conductance to the GND pin; Z disconnects both; X drives weakly to mid-rail.
// - Supply: below the family's functional minimum the device is unpowered: outputs float, state is lost.
// - Timing: output transitions start tpd after the input event and ramp linearly over tr.
import { Device, Ctx, ACCtx, DeviceInfo, Circuit } from '../engine';
import { ChipDef, ChipIO } from '../../catalog/chips';
import { LogicFamily } from '../../catalog/families';
import { L, LX, lchar } from '../../logic/values';

const VS = 0.02;
/**
 * Internal bleed from an active one-way (emitter-follower / Darlington) high-side output to the chip's
 * ground. Real TTL-style output stages have such a resistor; it fixes the unloaded VOH a little below
 * VCC − drop instead of leaving the node undefined.
 */
const G_BLEED = 1 / 50e3;
function softplus(z: number): number {
  return z > 30 ? z : Math.log1p(Math.exp(z));
}
function sigmoid(z: number): number {
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}

interface Seg {
  t0: number;
  t1: number;
  h: number;
  l: number;
  v: L;
}

function driveOf(v: L, role: string): { h: number; l: number } {
  if (v === 3) return { h: 0, l: 0 };
  if (role === 'oc') return v === 0 ? { h: 0, l: 1 } : v === 1 ? { h: 0, l: 0 } : { h: 0, l: 0.02 };
  if (v === 1) return { h: 1, l: 0 };
  if (v === 0) return { h: 0, l: 1 };
  return { h: 0.02, l: 0.02 };
}

export interface LogicChipOptions {
  def: ChipDef;
  fam: LogicFamily;
  startup: L;
  strict: boolean;
  circuit: Circuit;
}

export class LogicChip extends Device {
  readonly def: ChipDef;
  readonly fam: LogicFamily;
  private circuit: Circuit;
  private strict: boolean;
  private startup: L;
  private vccIdx = -1;
  private gndIdx = -1;
  private inIdx: number[] = [];
  private outIdx: number[] = [];
  private nameToIdx = new Map<string, number>();
  private inVal: L[];
  private prevVal: L[];
  private floating: boolean[];
  private outTarget: L[];
  private base: Array<{ h: number; l: number }>;
  private segs: Seg[][];
  private st: Record<string, any> = {};
  private powered = false;
  private evaluated = false;
  /**
   * False from power-up until the first accepted solution: while the chip's own outputs settle from
   * high impedance to their start-up values, input changes they cause through feedback paths are
   * not treated as clock edges (no spurious counts at power-up).
   */
  private warm = false;
  private outCurrents: number[] = [];
  /** total current through the high-side drives (out of VCC) and the low-side drives (into GND) */
  private iHigh = 0;
  private iLow = 0;
  private forbidden: boolean[];
  private readonly abstract: boolean;

  /** pins: unknown indices in the order of def.pins */
  constructor(id: string, pins: number[], o: LogicChipOptions) {
    super(id, `IC:${o.def.id}`, pins);
    this.def = o.def;
    this.fam = o.fam;
    this.circuit = o.circuit;
    this.strict = o.strict;
    this.startup = o.startup;
    this.hasEvents = true;
    this.abstract = !!o.def.abstract;
    this.nonlinear = !this.abstract && o.fam.vOHdrop > 0;
    o.def.pins.forEach((p, i) => {
      this.nameToIdx.set(p.name, i);
      if (p.role === 'in') this.inIdx.push(i);
      else if (p.role === 'out' || p.role === 'oc' || p.role === 'tri') this.outIdx.push(i);
      else if (p.role === 'vcc') this.vccIdx = i;
      else if (p.role === 'gnd') this.gndIdx = i;
    });
    const n = o.def.pins.length;
    this.inVal = new Array(n).fill(LX);
    this.prevVal = new Array(n).fill(LX);
    this.floating = new Array(n).fill(false);
    this.forbidden = new Array(n).fill(false);
    this.outTarget = new Array(n).fill(3);
    this.base = Array.from({ length: n }, () => ({ h: 0, l: 0 }));
    this.segs = Array.from({ length: n }, () => []);
    this.outCurrents = new Array(n).fill(0);
  }

  private vccNode(): number {
    return this.vccIdx >= 0 ? this.pins[this.vccIdx] : -1;
  }
  private gndNode(): number {
    return this.gndIdx >= 0 ? this.pins[this.gndIdx] : -1;
  }
  supply(c: { v(i: number): number }): number {
    if (this.abstract) return this.fam.vccNom;
    return c.v(this.vccNode()) - c.v(this.gndNode());
  }

  private driveAt(k: number, t: number): { h: number; l: number } {
    let cur = this.base[k];
    for (const s of this.segs[k]) {
      if (t >= s.t1) cur = { h: s.h, l: s.l };
      else if (t > s.t0) {
        const f = (t - s.t0) / (s.t1 - s.t0);
        return { h: cur.h + (s.h - cur.h) * f, l: cur.l + (s.l - cur.l) * f };
      } else break;
    }
    return cur;
  }

  stamp(c: Ctx): void {
    const vcc = this.vccNode();
    const gnd = this.gndNode();
    const fam = this.fam;
    const vs = this.supply(c);
    if (!this.abstract) {
      c.g(vcc, gnd, 1 / fam.rq);
      if (fam.input === 'ttl' && fam.ttlPullup) for (const k of this.inIdx) c.g(this.pins[k], vcc, 1 / fam.ttlPullup);
    }
    const t = c.mode === 'dc' ? -1 : c.t;
    const gH = 1 / fam.rOH(Math.max(vs, 0.1));
    const gL = 1 / fam.rOL(Math.max(vs, 0.1));
    for (const k of this.outIdx) {
      const out = this.pins[k];
      const d = c.mode === 'dc' ? this.base[k] : this.driveAt(k, t);
      if (d.h > 0) {
        const G = gH * d.h;
        if (this.abstract) {
          c.g(out, -1, G);
          c.cur(-1, out, G * fam.vccNom);
        } else if (fam.vOHdrop > 0) {
          // one-way: i(vcc→out) = G·VS·softplus((Vvcc − drop − Vout)/VS)
          const w = c.v(vcc) - c.v(out);
          const z = (w - fam.vOHdrop) / VS;
          const i = G * VS * softplus(z);
          const g = G * sigmoid(z);
          c.vccs(vcc, out, vcc, out, g);
          c.cur(vcc, out, i - g * w);
          c.g(out, gnd, G_BLEED * d.h);
        } else {
          c.g(vcc, out, G);
        }
      }
      if (d.l > 0) c.g(out, gnd, gL * d.l);
    }
  }

  stampAC(c: ACCtx): void {
    // small-signal: outputs act as their output resistances to the rails
    const fam = this.fam;
    const vs = this.abstract ? fam.vccNom : c.v0(this.vccNode()) - c.v0(this.gndNode());
    if (!this.abstract) {
      c.y(this.vccNode(), this.gndNode(), 1 / fam.rq, 0);
      if (fam.input === 'ttl' && fam.ttlPullup) for (const k of this.inIdx) c.y(this.pins[k], this.vccNode(), 1 / fam.ttlPullup, 0);
    }
    for (const k of this.outIdx) {
      const d = this.base[k];
      const out = this.pins[k];
      if (d.h > 0) {
        const gH = d.h / fam.rOH(Math.max(vs, 0.1));
        if (this.abstract) c.y(out, -1, gH, 0);
        else if (fam.vOHdrop > 0) {
          // the slope of the one-way output stage at the operating point (as in `stamp`)
          c.y(out, this.vccNode(), gH * sigmoid((c.v0(this.vccNode()) - c.v0(out) - fam.vOHdrop) / VS), 0);
          c.y(out, this.gndNode(), G_BLEED * d.h, 0);
        } else c.y(out, this.vccNode(), gH, 0);
      }
      if (d.l > 0) c.y(out, this.abstract ? -1 : this.gndNode(), (d.l / fam.rOL(Math.max(vs, 0.1))), 0);
    }
  }

  private thresholds(k: number, vs: number): number[] {
    const fam = this.fam;
    const p = this.def.pins[k];
    if (p.schmitt && this.def.schmitt) {
      return this.inVal[k] === 1 ? [this.def.schmitt[1] * vs] : [this.def.schmitt[0] * vs];
    }
    if (this.strict) return [fam.vil(vs), fam.vih(vs)];
    return [fam.vth(vs)];
  }

  crossing(c: Ctx, xPrev: Float64Array, _tPrev: number): number | null {
    const prevC = { v: (i: number) => (i < 0 ? 0 : xPrev[i]) };
    let best: number | null = null;
    const consider = (a: number, b: number, th: number) => {
      if ((a - th) * (b - th) < 0) {
        const f = (th - a) / (b - a);
        if (best === null || f < best) best = f;
      }
    };
    const vsPrev = this.supply(prevC);
    const vsNow = this.supply(c);
    if (!this.abstract) consider(vsPrev, vsNow, this.fam.vccMinFunctional);
    if (vsNow < this.fam.vccMinFunctional) return best;
    const gnd = this.gndNode();
    for (const k of this.inIdx) {
      const n = this.pins[k];
      const a = prevC.v(n) - prevC.v(gnd);
      const b = c.v(n) - c.v(gnd);
      for (const th of this.thresholds(k, vsNow)) consider(a, b, th);
    }
    return best;
  }

  private readInputs(c: Ctx, vs: number): L[] {
    const vals = this.inVal.slice();
    const gnd = this.gndNode();
    for (const k of this.inIdx) {
      const n = this.pins[k];
      const p = this.def.pins[k];
      this.forbidden[k] = false;
      if (this.fam.input === 'cmos' && !this.circuit.isReferenced(n)) {
        this.floating[k] = true;
        vals[k] = LX;
        continue;
      }
      this.floating[k] = false;
      const v = c.v(n) - c.v(gnd);
      const vil = this.fam.vil(vs);
      const vih = this.fam.vih(vs);
      if (p.schmitt && this.def.schmitt) {
        const [tp, tm] = this.def.schmitt;
        if (v > tp * vs) vals[k] = 1;
        else if (v < tm * vs) vals[k] = 0;
        else vals[k] = this.inVal[k] === LX ? (v > 0.5 * vs ? 1 : 0) : this.inVal[k];
        continue;
      }
      if (v > vil && v < vih) this.forbidden[k] = true;
      if (this.strict) vals[k] = v >= vih ? 1 : v <= vil ? 0 : LX;
      else vals[k] = v > this.fam.vth(vs) ? 1 : 0;
    }
    return vals;
  }

  private runBehavior(): L[] {
    const outs: L[] = this.outTarget.slice();
    const self = this;
    const idx = (name: string) => {
      const k = self.nameToIdx.get(name);
      if (k === undefined) throw new Error(`${self.def.id}: unknown pin ${name}`);
      return k;
    };
    const io: ChipIO = {
      i: (n) => self.inVal[idx(n)],
      p: (n) => self.prevVal[idx(n)],
      rise: (n) => self.prevVal[idx(n)] === 0 && self.inVal[idx(n)] === 1,
      fall: (n) => self.prevVal[idx(n)] === 1 && self.inVal[idx(n)] === 0,
      maybeRise: (n) => {
        const a = self.prevVal[idx(n)];
        const b = self.inVal[idx(n)];
        return (a === 0 && b === LX) || (a === LX && b === 1);
      },
      maybeFall: (n) => {
        const a = self.prevVal[idx(n)];
        const b = self.inVal[idx(n)];
        return (a === 1 && b === LX) || (a === LX && b === 0);
      },
      o: (n, v) => {
        outs[idx(n)] = v;
      },
      s: self.st,
      startup: self.startup,
    };
    this.def.behavior(io);
    return outs;
  }

  /** Apply output targets now (DC) or schedule them (transient). Returns true if anything changed/scheduled. */
  private apply(c: Ctx, outs: L[], immediate: boolean): boolean {
    let changed = false;
    const t = c.t;
    for (const k of this.outIdx) {
      const role = this.def.pins[k].role;
      const v = outs[k];
      if (immediate) {
        const d = driveOf(v, role);
        if (this.outTarget[k] !== v || this.segs[k].length) {
          this.base[k] = d;
          this.segs[k] = [];
          this.outTarget[k] = v;
          changed = true;
        }
        continue;
      }
      // drop not-yet-started transitions (inertial behaviour), then compare with the effective target
      const keep = this.segs[k].filter((s) => s.t0 <= t);
      const eff = keep.length ? keep[keep.length - 1].v : this.outTarget[k];
      this.segs[k] = keep;
      if (v === eff) continue;
      const tpd = this.def.tpd ?? this.fam.tpd;
      const t0 = t + tpd;
      const d = driveOf(v, role);
      this.segs[k].push({ t0, t1: t0 + this.fam.tr, h: d.h, l: d.l, v });
      changed = true;
    }
    return changed;
  }

  settle(c: Ctx): boolean {
    const vs = this.supply(c);
    const immediate = c.mode === 'dc';
    if (vs < this.fam.vccMinFunctional) {
      this.warm = false;
      if (this.powered || !this.evaluated) {
        this.powered = false;
        this.evaluated = true;
        this.st = {};
        this.inVal.fill(LX);
        this.prevVal.fill(LX);
        const outs = this.outTarget.map(() => 3 as L);
        return this.apply(c, outs, true);
      }
      return false;
    }
    const vals = this.readInputs(c, vs);
    if (!this.powered) {
      // power-up: evaluate without edges, outputs appear immediately
      this.powered = true;
      this.evaluated = true;
      this.inVal = vals;
      this.prevVal = vals.slice();
      return this.apply(c, this.runBehavior(), true);
    }
    let same = true;
    for (const k of this.inIdx) if (vals[k] !== this.inVal[k]) same = false;
    if (same) return false;
    // edge-free re-evaluation while settling after power-up (see `warm`)
    this.prevVal = this.warm ? this.inVal : vals.slice();
    this.inVal = vals;
    const outs = this.runBehavior();
    // after evaluation, edges are consumed
    this.prevVal = this.inVal.slice();
    return this.apply(c, outs, immediate);
  }

  breakpoints(t0: number, t1: number): number[] {
    const out: number[] = [];
    for (const k of this.outIdx)
      for (const s of this.segs[k]) {
        if (s.t0 > t0 && s.t0 <= t1) out.push(s.t0);
        if (s.t1 > t0 && s.t1 <= t1) out.push(s.t1);
      }
    return out;
  }

  accept(c: Ctx): void {
    this.warm = this.powered;
    const t = c.mode === 'dc' ? Infinity : c.t;
    for (const k of this.outIdx) {
      // collapse completed segments
      const segs = this.segs[k];
      while (segs.length && segs[0].t1 <= t) {
        const s = segs.shift()!;
        this.base[k] = { h: s.h, l: s.l };
        this.outTarget[k] = s.v;
      }
    }
    // output currents (into the device at the output pin)
    const vs = this.supply(c);
    const gH = 1 / this.fam.rOH(Math.max(vs, 0.1));
    const gL = 1 / this.fam.rOL(Math.max(vs, 0.1));
    this.iHigh = 0;
    this.iLow = 0;
    for (const k of this.outIdx) {
      const out = this.pins[k];
      const d = c.mode === 'dc' ? this.base[k] : this.driveAt(k, c.t);
      const vo = c.v(out);
      let ih = 0;
      if (d.h > 0) {
        if (this.abstract) ih = gH * d.h * (this.fam.vccNom - vo);
        else if (this.fam.vOHdrop > 0)
          ih = gH * d.h * VS * softplus((c.v(this.vccNode()) - vo - this.fam.vOHdrop) / VS);
        else ih = gH * d.h * (c.v(this.vccNode()) - vo);
      }
      let il = d.l > 0 ? gL * d.l * (vo - c.v(this.gndNode())) : 0;
      if (d.h > 0 && !this.abstract && this.fam.vOHdrop > 0) il += G_BLEED * d.h * (vo - c.v(this.gndNode()));
      this.outCurrents[k] = il - ih; // into device at the pin
      this.iHigh += ih;
      this.iLow += il;
    }
  }

  pinCurrents(c: Ctx): number[] {
    // currents INTO the device; KCL over all pins sums to zero
    const cur = this.pins.map(() => 0);
    for (const k of this.outIdx) cur[k] = this.outCurrents[k];
    if (this.abstract) return cur;
    const vcc = this.vccNode();
    const gnd = this.gndNode();
    const iq = (c.v(vcc) - c.v(gnd)) / this.fam.rq;
    let ipu = 0;
    if (this.fam.input === 'ttl' && this.fam.ttlPullup)
      for (const k of this.inIdx) {
        const i = (c.v(vcc) - c.v(this.pins[k])) / this.fam.ttlPullup;
        cur[k] -= i;
        ipu += i;
      }
    // the supply pins carry the whole high-side / low-side current, also the part that flows through both stages
    // of one output (the internal bleed, the overlap during a transition) and never reaches the output pin
    cur[this.vccIdx] = iq + ipu + this.iHigh;
    cur[this.gndIdx] = -iq - this.iLow;
    return cur;
  }

  dcEdges(): Array<[number, number]> {
    const e: Array<[number, number]> = [];
    if (!this.abstract && this.vccIdx >= 0 && this.gndIdx >= 0) {
      e.push([this.vccIdx, this.gndIdx]);
      if (this.fam.input === 'ttl') for (const k of this.inIdx) e.push([k, this.vccIdx]);
    }
    if (this.powered || this.abstract)
      for (const k of this.outIdx) {
        const d = this.base[k];
        if (!this.abstract) {
          if (d.h >= 0.5) e.push([k, this.vccIdx]);
          if (d.l >= 0.5) e.push([k, this.gndIdx]);
        }
      }
    return e;
  }

  anchors(): number[] {
    const a: number[] = [];
    if (!this.powered && !this.abstract) return a;
    for (const k of this.outIdx) {
      const d = this.base[k];
      if (d.h >= 0.5 || d.l >= 0.5) a.push(k);
    }
    return a;
  }

  /** an output reaches ground through the chip's own supply pins, whichever level it drives */
  possibleDcEdges(): Array<[number, number]> {
    const e = this.dcEdges();
    if (!this.abstract) for (const k of this.outIdx) for (const s of [this.vccIdx, this.gndIdx]) if (s >= 0) e.push([k, s]);
    return e;
  }
  possibleAnchors(): number[] {
    return this.abstract ? this.outIdx.slice() : [];
  }

  saveState(): unknown {
    return {
      st: JSON.parse(JSON.stringify(this.st)),
      powered: this.powered,
      inVal: this.inVal.slice(),
      outTarget: this.outTarget.slice(),
    };
  }
  /**
   * Continue from a previous build (live edits): internal state, input levels and output drives carry
   * over, so a changed input (e.g. a pushbutton on a clock pin) is a real edge in the next solve.
   */
  loadState(s: any): void {
    if (!s) return;
    if (s.st) this.st = s.st;
    if (s.powered && Array.isArray(s.inVal) && s.inVal.length === this.inVal.length) {
      this.powered = true;
      this.evaluated = true;
      this.warm = true;
      this.inVal = s.inVal.slice();
      this.prevVal = s.inVal.slice();
      if (Array.isArray(s.outTarget) && s.outTarget.length === this.outTarget.length) {
        for (const k of this.outIdx) {
          this.outTarget[k] = s.outTarget[k];
          this.base[k] = driveOf(s.outTarget[k], this.def.pins[k].role);
        }
      }
    }
  }

  /** logical value present at each pin (inputs as read, outputs as driven) */
  pinLogic(): Array<{ num: number; name: string; role: string; logic: string; floating: boolean; forbidden: boolean }> {
    return this.def.pins.map((p, k) => ({
      num: p.num,
      name: p.name,
      role: p.role,
      logic:
        p.role === 'in'
          ? lchar(this.inVal[k])
          : p.role === 'out' || p.role === 'oc' || p.role === 'tri'
            ? lchar(this.outTarget[k])
            : '',
      floating: this.floating[k],
      forbidden: this.forbidden[k],
    }));
  }

  info(c: Ctx): DeviceInfo {
    const vs = this.supply(c);
    const flags: string[] = [];
    if (!this.abstract) {
      if (vs < this.fam.vccMinFunctional) flags.push(vs < -0.3 ? 'REVERSE_SUPPLY' : 'NO_POWER');
      else if (vs < this.fam.vccMinSpec) flags.push('LOW_SUPPLY');
      if (vs > this.fam.vccAbsMax) flags.push('OVERVOLTAGE');
    }
    this.def.pins.forEach((p, k) => {
      if (p.role === 'in' && this.floating[k] && this.powered) flags.push(`FLOATING_INPUT:${p.num}`);
      if (p.role === 'in' && this.forbidden[k] && this.powered) flags.push(`FORBIDDEN_ZONE:${p.num}`);
      if ((p.role === 'out' || p.role === 'tri' || p.role === 'oc') && Math.abs(this.outCurrents[k]) > 0.025)
        flags.push(`OUTPUT_OVERLOAD:${p.num}`);
    });
    return {
      state: this.abstract || this.powered ? 'powered' : 'unpowered',
      values: { vcc: vs },
      flags,
      detail: { pins: this.pinLogic(), chip: this.def.id, family: this.fam.id, state: this.st },
    };
  }
}

/** NE555 bipolar timer (educational behavioural model). Pins in package order: GND TRIG OUT RESET CTRL THRES DISCH VCC. */
export class Timer555 extends Device {
  private q = 0;
  private powered = false;
  /** pin currents of the accepted solution: computed before `settle` may flip the output for the next one */
  private cur: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
  constructor(id: string, pins: number[]) {
    super(id, '555', pins);
    this.hasEvents = true;
    this.nonlinear = true;
    this.nInternal = 1; // 1/3 divider tap
  }
  stamp(c: Ctx): void {
    const [GND, , OUT, , CTRL, , DIS, VCC] = this.pins;
    const N1 = this.internal;
    c.g(VCC, CTRL, 1 / 5000);
    c.g(CTRL, N1, 1 / 5000);
    c.g(N1, GND, 1 / 5000);
    c.g(VCC, GND, 1 / 1500);
    if (!this.powered) return;
    if (this.q) {
      // output high: one-way source from VCC with ≈1.4 V drop, 10 Ω
      const G = 0.1;
      const w = c.v(VCC) - c.v(OUT);
      const z = (w - 1.4) / VS;
      const i = G * VS * softplus(z);
      const g = G * sigmoid(z);
      c.vccs(VCC, OUT, VCC, OUT, g);
      c.cur(VCC, OUT, i - g * w);
      c.g(OUT, GND, G_BLEED);
      c.g(DIS, GND, 1e-9);
    } else {
      c.g(OUT, GND, 0.1);
      c.g(DIS, GND, 0.1);
    }
  }
  stampAC(c: ACCtx): void {
    const [GND, , OUT, , CTRL, , DIS, VCC] = this.pins;
    const N1 = this.internal;
    c.y(VCC, CTRL, 1 / 5000, 0);
    c.y(CTRL, N1, 1 / 5000, 0);
    c.y(N1, GND, 1 / 5000, 0);
    c.y(VCC, GND, 1 / 1500, 0);
    if (!this.powered) return;
    if (this.q) {
      c.y(OUT, VCC, 0.1 * sigmoid((c.v0(VCC) - c.v0(OUT) - 1.4) / VS), 0);
      c.y(OUT, GND, G_BLEED, 0);
      c.y(DIS, GND, 1e-9, 0);
    } else {
      c.y(OUT, GND, 0.1, 0);
      c.y(DIS, GND, 0.1, 0);
    }
  }
  private conds(v: (i: number) => number) {
    const [GND, TRIG, , RST, CTRL, THR, , VCC] = this.pins;
    return {
      vcc: v(VCC) - v(GND),
      trig: v(this.internal) - v(TRIG), // > 0 ⇒ trigger active
      thr: v(THR) - v(CTRL), // > 0 ⇒ threshold active
      rst: v(RST) - v(GND) - 0.7, // < 0 ⇒ reset active
    };
  }
  crossing(c: Ctx, xPrev: Float64Array): number | null {
    const a = this.conds((i) => (i < 0 ? 0 : xPrev[i]));
    const b = this.conds((i) => c.v(i));
    let best: number | null = null;
    for (const key of ['trig', 'thr', 'rst'] as const) {
      const x0 = a[key];
      const x1 = b[key];
      if (x0 * x1 < 0) {
        const f = -x0 / (x1 - x0);
        if (best === null || f < best) best = f;
      }
    }
    if ((a.vcc - 4.5) * (b.vcc - 4.5) < 0) {
      const f = (4.5 - a.vcc) / (b.vcc - a.vcc);
      if (best === null || f < best) best = f;
    }
    return best;
  }
  settle(c: Ctx): boolean {
    const k = this.conds((i) => c.v(i));
    const pw = k.vcc >= 4.5;
    let changed = pw !== this.powered;
    this.powered = pw;
    if (!pw) {
      if (this.q) changed = true;
      this.q = 0;
      return changed;
    }
    let q = this.q;
    if (k.rst < 0) q = 0;
    else if (k.trig > 0) q = 1;
    else if (k.thr > 0) q = 0;
    if (q !== this.q) {
      this.q = q;
      changed = true;
    }
    return changed;
  }
  accept(c: Ctx): void {
    const [GND, , OUT, , CTRL, , DIS, VCC] = this.pins;
    const vg = c.v(GND);
    const vcc = c.v(VCC);
    const vctl = c.v(CTRL);
    const vo = c.v(OUT) - vg;
    // same elements as in `stamp`: the 5 kΩ divider (CTRL is its upper tap), the supply current, the two outputs
    const iTop = (vcc - vctl) / 5000;
    const iMid = (vctl - c.v(this.internal)) / 5000;
    const iq = (vcc - vg) / 1500;
    let high = 0;
    let low = 0;
    let dis = 0;
    if (this.powered) {
      if (this.q) {
        high = 0.1 * VS * softplus((vcc - c.v(OUT) - 1.4) / VS);
        low = G_BLEED * vo;
        dis = 1e-9 * (c.v(DIS) - vg);
      } else {
        low = 0.1 * vo;
        dis = 0.1 * (c.v(DIS) - vg);
      }
    }
    const ictl = iMid - iTop;
    const ivcc = iTop + iq + high;
    const iout = low - high;
    this.cur = [-(ivcc + iout + ictl + dis), 0, iout, 0, ictl, 0, dis, ivcc];
  }
  pinCurrents(): number[] {
    return this.cur;
  }
  dcEdges(): Array<[number, number]> {
    return [
      [7, 0],
      [7, 4],
    ];
  }
  possibleDcEdges(): Array<[number, number]> {
    return [...this.dcEdges(), [2, 0], [2, 7], [6, 0]];
  }
  anchors(): number[] {
    return this.powered ? [2] : [];
  }
  info(c: Ctx): DeviceInfo {
    const k = this.conds((i) => c.v(i));
    return {
      state: !this.powered ? 'unpowered' : this.q ? 'output-high' : 'output-low',
      values: { vcc: k.vcc, q: this.q },
      flags: this.powered ? [] : ['NO_POWER'],
    };
  }
  saveState(): unknown {
    return { q: this.q };
  }
  loadState(s: any): void {
    if (s && typeof s.q === 'number') this.q = s.q;
  }
}

/**
 * 78xx fixed positive regulator (behavioural): Vout = min(Vnom, Vin − dropout), pins IN GND OUT.
 * The load current is drawn from IN (series pass transistor); an output pulled above its target sinks into GND.
 */
export class Regulator extends Device {
  private lastIn = 0;
  constructor(
    id: string,
    pins: number[],
    public vnom: number,
    public dropout = 2,
    public rout = 0.05,
  ) {
    super(id, 'REG', pins);
    this.nonlinear = true;
  }
  private target(vin: number): { v: number; dv: number } {
    // smooth min(vnom, vin − dropout)
    const a = this.vnom;
    const b = vin - this.dropout;
    const k = 0.05;
    const s = sigmoid((a - b) / k);
    // v ≈ s·b + (1−s)·a with derivative ≈ s (ignoring ds term for stability)
    const v = Math.max(0, s * b + (1 - s) * a);
    return { v, dv: vin - this.dropout > 0 ? s : 0 };
  }
  stamp(c: Ctx): void {
    const [IN, GND, OUT] = this.pins;
    const vin = c.v(IN) - c.v(GND);
    this.lastIn = vin;
    const { v, dv } = this.target(vin);
    const G = 1 / this.rout;
    // Norton: i(out of the device at OUT) = G·(v(vin) − vout_rel), supplied by IN while it is positive
    const from = v >= c.v(OUT) - c.v(GND) ? IN : GND;
    c.vccs(from, OUT, GND, OUT, G);
    c.vccs(from, OUT, IN, GND, G * dv);
    c.cur(from, OUT, G * (v - dv * vin));
    c.g(IN, GND, 1 / 1000); // ≈5 mA quiescent at 5 V
  }
  stampAC(c: ACCtx): void {
    const [IN, GND, OUT] = this.pins;
    const { v, dv } = this.target(c.v0(IN) - c.v0(GND));
    const G = 1 / this.rout;
    const from = v >= c.v0(OUT) - c.v0(GND) ? IN : GND;
    c.vccs(from, OUT, GND, OUT, G);
    c.vccs(from, OUT, IN, GND, G * dv);
    c.y(IN, GND, 1 / 1000, 0);
  }
  pinCurrents(c: Ctx): number[] {
    const [IN, GND, OUT] = this.pins;
    const vin = c.v(IN) - c.v(GND);
    const { v } = this.target(vin);
    const iout = (v - (c.v(OUT) - c.v(GND))) / this.rout; // out of device into OUT net
    const iq = vin / 1000;
    return [iq + Math.max(iout, 0), Math.min(iout, 0) - iq, -iout];
  }
  dcEdges(): Array<[number, number]> {
    return [
      [0, 1],
      [2, 1],
    ];
  }
  anchors(): number[] {
    return this.lastIn > this.dropout ? [2] : [];
  }
  info(c: Ctx): DeviceInfo {
    const [IN, GND, OUT] = this.pins;
    const vin = c.v(IN) - c.v(GND);
    return {
      state: vin - this.dropout >= this.vnom ? 'regulating' : 'dropout',
      values: { vin, vout: c.v(OUT) - c.v(GND) },
    };
  }
}
