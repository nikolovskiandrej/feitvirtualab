import { CircuitDoc, emptyDoc, ParamValue, PartInst } from '../../src/circuit/doc';
import { defaultParams, getComponent } from '../../src/catalog/components';
import { pinPositions } from '../../src/circuit/netlist';
import { buildCircuit, Built, BuildOptions, partPinCurrents } from '../../src/sim/build';
import { runOp, runTran, runAc, OpResult, TranResult, AcResult, TranOptions } from '../../src/sim/engine';
import { runPhasor, PhasorResult } from '../../src/sim/phasor';

export interface PartSpec {
  type: string;
  ref: string;
  params?: Record<string, ParamValue>;
  /** pin id → net name ("0" = ground) */
  pins: Record<string, string>;
}

/** Build a document whose connectivity is given by net labels placed on each pin. */
export function docFrom(specs: PartSpec[]): CircuitDoc {
  const doc = emptyDoc('test');
  specs.forEach((s, k) => {
    const def = getComponent(s.type);
    const part: PartInst = {
      id: `p_${s.ref}`,
      type: s.type,
      ref: s.ref,
      x: 100 * (k + 1),
      y: 0,
      rot: 0,
      flip: false,
      params: { ...defaultParams(def), ...(s.params ?? {}) },
    };
    doc.parts.push(part);
    for (const { def: pd, at } of pinPositions(part)) {
      const net = s.pins[pd.id];
      if (net === undefined) continue;
      doc.labels.push({ id: `l_${s.ref}_${pd.id}`, at, name: net });
    }
  });
  return doc;
}

export function build(doc: CircuitDoc, opts?: BuildOptions): Built {
  return buildCircuit(doc, opts);
}

export function errorsOf(b: Built): string[] {
  return b.issues.filter((i) => i.severity === 'error').map((i) => i.code);
}

export interface OpView {
  b: Built;
  r: OpResult;
  v(net: string): number;
  i(ref: string, pin: string): number;
}

export function op(specsOrDoc: PartSpec[] | CircuitDoc, opts?: BuildOptions): OpView {
  const doc = Array.isArray(specsOrDoc) ? docFrom(specsOrDoc) : specsOrDoc;
  const b = buildCircuit(doc, opts);
  const errs = b.issues.filter((i) => i.severity === 'error');
  if (errs.length) throw new Error(`build errors: ${JSON.stringify(errs)}`);
  const r = runOp(b.circuit);
  if (!r.ok) throw new Error(`OP failed: ${r.error}`);
  const pc = partPinCurrents(b, r.pinCurrents);
  return {
    b,
    r,
    v: (net) => {
      const x = r.nodeVoltages[net];
      if (x === undefined) throw new Error(`no net ${net}; have ${Object.keys(r.nodeVoltages).join(',')}`);
      return x;
    },
    i: (ref, pin) => {
      const x = pc[`p_${ref}`]?.[pin];
      if (x === undefined) throw new Error(`no current ${ref}.${pin}`);
      return x;
    },
  };
}

export interface TranView {
  b: Built;
  r: TranResult;
  t: Float64Array;
  v(net: string): Float64Array;
  /** current into part pin (summed over the part's devices) */
  i(ref: string, pin: string): Float64Array;
}

export function tran(specsOrDoc: PartSpec[] | CircuitDoc, o: TranOptions, bo?: BuildOptions): TranView {
  const doc = Array.isArray(specsOrDoc) ? docFrom(specsOrDoc) : specsOrDoc;
  const b = buildCircuit(doc, bo);
  const errs = b.issues.filter((i) => i.severity === 'error');
  if (errs.length) throw new Error(`build errors: ${JSON.stringify(errs)}`);
  const r = runTran(b.circuit, o);
  if (!r.ok) throw new Error(`TRAN failed: ${r.error}`);
  return {
    b,
    r,
    t: r.time,
    v: (net) => {
      const x = r.nodeVoltages[net];
      if (!x) throw new Error(`no net ${net}`);
      return x;
    },
    i: (ref, pin) => {
      const part = b.doc.parts.find((p) => p.ref === ref)!;
      const node = b.nodeOf[b.netlist.pinNet[part.id][pin]];
      const out = new Float64Array(r.time.length);
      for (const d of b.devicesByPart[part.id]) {
        const arrs = r.pinCurrents[d.id];
        d.pins.forEach((p, k) => {
          if (p === node) for (let s = 0; s < out.length; s++) out[s] += arrs[k][s];
        });
      }
      return out;
    },
  };
}

export function ac(specsOrDoc: PartSpec[] | CircuitDoc, freqs: number[]): { b: Built; r: AcResult } {
  const doc = Array.isArray(specsOrDoc) ? docFrom(specsOrDoc) : specsOrDoc;
  const b = buildCircuit(doc);
  const errs = b.issues.filter((i) => i.severity === 'error');
  if (errs.length) throw new Error(`build errors: ${JSON.stringify(errs)}`);
  const r = runAc(b.circuit, freqs);
  if (!r.ok) throw new Error(`AC failed: ${r.error}`);
  return { b, r };
}

export function phasor(specsOrDoc: PartSpec[] | CircuitDoc, f: number): { b: Built; r: PhasorResult } {
  const doc = Array.isArray(specsOrDoc) ? docFrom(specsOrDoc) : specsOrDoc;
  const b = buildCircuit(doc);
  const errs = b.issues.filter((i) => i.severity === 'error');
  if (errs.length) throw new Error(`build errors: ${JSON.stringify(errs)}`);
  const r = runPhasor(b.circuit, f);
  if (!r.ok) throw new Error(`phasor failed: ${r.error}`);
  return { b, r };
}

/** |a − b| ≤ abs + rel·|b| */
export function near(a: number, b: number, abs: number, rel = 0): boolean {
  return Math.abs(a - b) <= abs + rel * Math.abs(b);
}

export function expectNear(actual: number, expected: number, abs: number, rel = 0, what = ''): void {
  if (!near(actual, expected, abs, rel))
    throw new Error(`${what} expected ${expected} ± (${abs} + ${rel}·|x|), got ${actual} (Δ=${actual - expected})`);
}

/** index of first sample with t ≥ tq */
export function idxAt(t: ArrayLike<number>, tq: number): number {
  for (let i = 0; i < t.length; i++) if (t[i] >= tq) return i;
  return t.length - 1;
}
