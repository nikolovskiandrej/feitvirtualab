// Circuit document → simulation circuit.
import { CircuitDoc } from '../circuit/doc';
import { buildNetlist, Netlist, NetIssue, Severity } from '../circuit/netlist';
import { BuildError, COMPONENT_BY_TYPE, inParamRange, paramRange } from '../catalog/components';
import { BuildCtx, ComponentDef } from '../catalog/types';
import type { PartInst } from '../circuit/doc';
import { parseEng } from '../core/units';
import { Circuit, Device, SimOptions } from './engine';
import { L } from '../logic/values';

export interface BuildOptions {
  startup?: '0' | 'X';
  strict?: boolean;
  /** include instrument loading (DMM 10 MΩ, scope 1 MΩ) — default true */
  meterLoading?: boolean;
  sim?: Partial<SimOptions>;
}

export interface BuildIssue extends NetIssue {
  /** device ids involved (for loops etc.) */
  devices?: string[];
  /** PARAM_RANGE: the parameter key, its allowed range (language-neutral, e.g. “> 0 Ω”) and the value as entered */
  param?: string;
  range?: string;
  value?: string;
}

/**
 * The first numeric parameter of a part outside the bounds its catalog definition declares (the Inspector applies
 * the same bounds while typing). Hidden parameters, empty values and unparseable text are left to the part's own
 * builder, which reports them as PARAM_MISSING / PARAM_INVALID.
 */
export function paramOutOfRange(def: ComponentDef, part: Pick<PartInst, 'params'>): { key: string; range: string; value: string } | null {
  for (const pd of def.params) {
    if (pd.kind !== 'number' || (pd.gt === undefined && pd.min === undefined && pd.max === undefined)) continue;
    if (pd.showIf && !pd.showIf(part.params)) continue;
    const raw = part.params[pd.key];
    if (raw === undefined || raw === '' || typeof raw === 'boolean') continue;
    let v: number;
    if (typeof raw === 'number') v = raw;
    else {
      const r = parseEng(String(raw), pd.unit);
      if (!r.ok) continue;
      v = r.value;
    }
    if (!inParamRange(pd, v)) return { key: pd.key, range: paramRange(pd) ?? '', value: String(raw) };
  }
  return null;
}

export interface Built {
  doc: CircuitDoc;
  revision: number;
  circuit: Circuit;
  netlist: Netlist;
  devicesByPart: Record<string, Device[]>;
  partOfDevice: Record<string, string>;
  /** net name → node index (−1 for ground) */
  nodeOf: Record<string, number>;
  issues: BuildIssue[];
  /** false when an error prevents simulation */
  ok: boolean;
}

export function buildCircuit(doc: CircuitDoc, opts: BuildOptions = {}): Built {
  const netlist = buildNetlist(doc);
  const issues: BuildIssue[] = [...netlist.issues];
  const circuit = new Circuit(opts.sim);
  const devicesByPart: Record<string, Device[]> = {};
  const partOfDevice: Record<string, string> = {};
  const nodeOf: Record<string, number> = {};

  // stable node order: sorted net names
  const names = netlist.nets.map((n) => n.name).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const nm of names) nodeOf[nm] = circuit.node(nm);
  for (const n of netlist.nets) if (n.domain && nodeOf[n.name] >= 0) circuit.domainRefs.add(nodeOf[n.name]);

  const startup: L = opts.startup === 'X' ? 2 : 0;
  const warn = (partId: string, code: string, detail?: string, severity: Severity = 'warning') =>
    issues.push({ code, severity, partId, detail });
  const ctx: BuildCtx = {
    circuit,
    node: (net) => {
      if (net === undefined) throw new Error('internal: undefined net');
      if (!(net in nodeOf)) nodeOf[net] = circuit.node(net);
      return nodeOf[net];
    },
    internal: (partId, name) => circuit.node(`${partId}#${name}`),
    add: (partId, d) => {
      if (partOfDevice[d.id] !== undefined) throw new BuildError(partId, 'DUPLICATE_ID', d.id);
      circuit.add(d);
      (devicesByPart[partId] ??= []).push(d);
      partOfDevice[d.id] = partId;
    },
    opts: { startup, strict: !!opts.strict, meterLoading: opts.meterLoading !== false },
    warn,
  };

  const rails = new Map<string, { v: number; partId: string }>();
  for (const part of doc.parts) {
    const def = COMPONENT_BY_TYPE[part.type];
    if (!def) continue; // reported by netlist
    const pn = { ...(netlist.pinNet[part.id] ?? {}) };
    // an unconnected scope-probe reference lead means ground
    if (part.type === 'scope.probe' && pn.R !== undefined) {
      const net = netlist.netByName.get(pn.R);
      if (net && net.pins.length === 1 && net.wires.length === 0 && net.labels.length === 0) pn.R = '0';
    }
    if (!ctx.opts.meterLoading && def.instrument && (part.type === 'dmm' || part.type === 'scope.probe' || part.type === 'meter.v')) {
      if (part.type !== 'dmm' || !/A$/.test(String(part.params.mode))) continue;
    }
    if (part.type === 'rail') {
      const nm = pn.V;
      const v = parseEng(String(part.params.V), 'V').value;
      const prev = rails.get(nm);
      if (prev) {
        if (Math.abs(prev.v - v) > 1e-12)
          issues.push({ code: 'RAIL_CONFLICT', severity: 'error', partId: part.id, net: nm, detail: `${prev.v} V ≠ ${v} V` });
        continue;
      }
      rails.set(nm, { v, partId: part.id });
      if (nm === '0') {
        issues.push({ code: 'RAIL_ON_GROUND', severity: 'error', partId: part.id, net: nm });
        continue;
      }
    }
    // catalog bounds first: an out-of-range value (a negative resistance, a zero frequency) is reported at its part
    // and the part is left out, so it can never produce an apparently valid result
    const bad = paramOutOfRange(def, part);
    if (bad) {
      issues.push({ code: 'PARAM_RANGE', severity: 'error', partId: part.id, param: bad.key, range: bad.range, value: bad.value, detail: `${bad.key} = ${bad.value}; ${bad.range}` });
      continue;
    }
    try {
      def.build(ctx, part, pn);
    } catch (e) {
      if (e instanceof BuildError) issues.push({ code: e.code, severity: 'error', partId: part.id, detail: e.message });
      else issues.push({ code: 'BUILD_FAILED', severity: 'error', partId: part.id, detail: e instanceof Error ? e.message : String(e) });
    }
  }
  circuit.finalize();

  staticChecks(circuit, netlist, partOfDevice, issues);

  return {
    doc,
    revision: doc.revision,
    circuit,
    netlist,
    devicesByPart,
    partOfDevice,
    nodeOf,
    issues,
    ok: !issues.some((i) => i.severity === 'error'),
  };
}

function staticChecks(circuit: Circuit, netlist: Netlist, partOfDevice: Record<string, string>, issues: BuildIssue[]): void {
  const N = circuit.numNodes;
  if (circuit.devices.length === 0) return;
  // 1. loops of ideal voltage-defining branches (parallel sources, ammeter across a source, …)
  const parent = new Int32Array(N + 1);
  for (let i = 0; i <= N; i++) parent[i] = i;
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const idx = (u: number) => (u < 0 ? N : u);
  const edges: Array<{ dev: Device; a: number; b: number }> = [];
  for (const d of circuit.devices) for (const [i, j] of d.idealVoltageEdges()) edges.push({ dev: d, a: idx(d.pins[i]), b: idx(d.pins[j]) });
  const adj = new Map<number, Array<{ to: number; dev: Device }>>();
  for (const e of edges) {
    if (e.a === e.b) {
      issues.push({ code: 'SOURCE_SHORTED', severity: 'error', partId: partOfDevice[e.dev.id], devices: [e.dev.id] });
      continue;
    }
    const ra = find(e.a);
    const rb = find(e.b);
    if (ra === rb) {
      const path = findPath(adj, e.a, e.b) ?? [];
      const devs = [e.dev.id, ...path.map((d) => d.id)];
      const parts = [...new Set(devs.map((d) => partOfDevice[d]))];
      const kinds = new Set([e.dev, ...path].map((d) => d.kind));
      const code = kinds.has('AM') ? (kinds.has('V') || kinds.has('E') || kinds.has('H') ? 'AMMETER_ACROSS_SOURCE' : 'AMMETER_LOOP') : 'VSOURCE_LOOP';
      issues.push({ code, severity: 'error', partId: parts[0], devices: devs, detail: parts.join(', ') });
      continue;
    }
    parent[ra] = rb;
    (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push({ to: e.b, dev: e.dev });
    (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push({ to: e.a, dev: e.dev });
  }
  // 2. reference: is there any connection to ground?
  const hasGroundNet = netlist.netByName.has('0');
  const touchesGround = circuit.devices.some((d) => d.pins.some((p) => p < 0));
  if (!hasGroundNet && !touchesGround) {
    issues.push({ code: 'NO_GROUND', severity: 'error' });
    return;
  }
  // 3. nets without a DC path to a reference
  circuit.computeAnchors(null);
  const canReach = circuit.canBeReferenced();
  const floating: string[] = [];
  const curSrcNets = new Set<number>();
  /** a pin with nothing on it */
  const loose = (i: number): boolean => {
    const net = i >= 0 ? netlist.netByName.get(circuit.nodeNames[i]) : undefined;
    return !!net && net.pins.length <= 1 && net.wires.length === 0;
  };
  for (const d of circuit.devices)
    if (d.kind === 'I' || d.kind === 'G' || d.kind === 'F') {
      const [a, b] = d.pins;
      if (loose(a) && loose(b)) continue; // just placed, not part of the circuit yet: reported as unconnected pins
      for (const p of [a, b]) if (p >= 0) curSrcNets.add(p);
    }
  for (let i = 0; i < N; i++) {
    if (circuit.isReferenced(i) || canReach[i]) continue;
    const nm = circuit.nodeNames[i];
    if (nm.includes('#')) continue; // internal nodes inherit their part's status
    if (loose(i) && !curSrcNets.has(i)) continue; // reported as unconnected pin
    if (curSrcNets.has(i)) issues.push({ code: 'CURRENT_SOURCE_OPEN', severity: 'error', net: nm });
    else floating.push(nm);
  }
  for (const nm of floating) {
    const net = netlist.netByName.get(nm);
    issues.push({ code: 'NO_DC_PATH', severity: 'warning', net: nm, detail: net?.domain ? `domain ${net.domain}` : undefined });
  }
}

function findPath(adj: Map<number, Array<{ to: number; dev: Device }>>, from: number, to: number): Device[] | null {
  const prev = new Map<number, { node: number; dev: Device } | null>();
  prev.set(from, null);
  const queue = [from];
  while (queue.length) {
    const u = queue.shift()!;
    if (u === to) break;
    for (const e of adj.get(u) ?? []) {
      if (prev.has(e.to)) continue;
      prev.set(e.to, { node: u, dev: e.dev });
      queue.push(e.to);
    }
  }
  if (!prev.has(to)) return null;
  const out: Device[] = [];
  let cur = to;
  while (cur !== from) {
    const p = prev.get(cur)!;
    out.push(p.dev);
    cur = p.node;
  }
  return out;
}

/** current into each part pin (summed over the part's devices), from per-device pin currents */
export function partPinCurrents(built: Built, devCurrents: Record<string, number[]>): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const part of built.doc.parts) {
    const devs = built.devicesByPart[part.id];
    const pn = built.netlist.pinNet[part.id];
    if (!devs || !pn) continue;
    const res: Record<string, number> = {};
    const seenNet = new Set<string>();
    for (const [pinId, net] of Object.entries(pn)) {
      if (seenNet.has(net)) {
        res[pinId] = NaN; // two pins of the part on one net: split is undefined
        continue;
      }
      seenNet.add(net);
      const node = built.nodeOf[net];
      let s = 0;
      for (const d of devs) {
        const cur = devCurrents[d.id];
        if (!cur) continue;
        d.pins.forEach((p, k) => {
          if (p === node) s += cur[k] ?? 0;
        });
      }
      res[pinId] = s;
    }
    out[part.id] = res;
  }
  return out;
}

/** copy discrete device states (logic levels, flip-flops) from a previous build into a new one */
export function carryState(from: Built | null, to: Built): void {
  if (!from) return;
  const prev = new Map(from.circuit.devices.map((d) => [d.id, d]));
  for (const d of to.circuit.devices) {
    const p = prev.get(d.id);
    if (p && p.kind === d.kind) {
      const s = p.saveState();
      if (s !== undefined) d.loadState(s);
    }
  }
}

/** initial guess for a new build from a previous solution (by node / unknown names) */
export function mapInitialGuess(from: { circuit: Circuit; x: Float64Array } | null, to: Circuit): Float64Array | undefined {
  if (!from) return undefined;
  const idx = new Map(from.circuit.unknowns.map((u, i) => [u.name, i]));
  const x = new Float64Array(to.n);
  let hits = 0;
  to.unknowns.forEach((u, i) => {
    const j = idx.get(u.name);
    if (j !== undefined && j < from.x.length) {
      x[i] = from.x[j];
      hits++;
    }
  });
  return hits ? x : undefined;
}
