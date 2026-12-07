// Schematic geometry → electrical nets.
//
// Connectivity rules (documented in docs/ARCHITECTURE.md §Netlist):
//  1. Wire endpoints, pins, junction dots and net labels that share a grid point are connected.
//  2. A wire endpoint, pin, junction or label lying on the interior of a wire connects to that wire
//     (T-junction). The editor draws a junction dot there automatically.
//  3. Two wires whose interiors merely cross are NOT connected unless an explicit junction is placed
//     at the crossing point.
//  4. Net labels with the same name are connected. Labels named GND or 0 and ground symbols of the
//     main domain form the reference node "0". Ground symbols with another domain name form an
//     isolated reference "GND_<domain>" (no common reference with the main circuit).
//  5. Supply-rail symbols join the net with their name (e.g. all VCC rails and VCC labels).
import { CircuitDoc, Pt, ptKey, xform, onSegmentInterior } from './doc';
import { COMPONENT_BY_TYPE } from '../catalog/components';
import type { PinDef } from '../catalog/types';

export interface PinRef {
  partId: string;
  pinId: string;
  ref: string;
  pinName: string;
  at: Pt;
  role?: PinDef['role'];
}

export interface Net {
  name: string;
  ground: boolean;
  /** isolated ground domain name, if this is a secondary reference */
  domain?: string;
  pins: PinRef[];
  wires: string[];
  labels: string[];
  junctions: string[];
}

export type Severity = 'error' | 'warning' | 'info';

export interface NetIssue {
  code: string;
  severity: Severity;
  at?: Pt;
  partId?: string;
  wireId?: string;
  net?: string;
  detail?: string;
}

export interface Netlist {
  nets: Net[];
  netByName: Map<string, Net>;
  /** partId → pinId → net name */
  pinNet: Record<string, Record<string, string>>;
  wireNet: Record<string, string>;
  issues: NetIssue[];
  /** net name at a schematic point (pin, wire end or wire interior), or null */
  netAt(p: Pt): string | null;
  /** auto-junction points: where ≥3 branches meet, or a T on a wire interior */
  junctionDots: Pt[];
}

export const GROUND_NAMES = new Set(['0', 'GND', 'gnd', '⏚']);

type Elem =
  | { k: 'wire'; id: string; a: Pt; b: Pt }
  | { k: 'pin'; pin: PinRef }
  | { k: 'junction'; id: string; at: Pt }
  | { k: 'label'; id: string; at: Pt; name: string };

class DSU {
  p: Int32Array;
  constructor(n: number) {
    this.p = new Int32Array(n);
    for (let i = 0; i < n; i++) this.p[i] = i;
  }
  find(a: number): number {
    const p = this.p;
    while (p[a] !== a) {
      p[a] = p[p[a]];
      a = p[a];
    }
    return a;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p[Math.max(ra, rb)] = Math.min(ra, rb);
  }
}

const natCmp = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

export function pinPositions(part: CircuitDoc['parts'][number]): Array<{ def: PinDef; at: Pt }> {
  const def = COMPONENT_BY_TYPE[part.type];
  if (!def) return [];
  return def.pins(part.params).map((pd) => ({ def: pd, at: xform({ x: pd.x, y: pd.y }, part) }));
}

export function buildNetlist(doc: CircuitDoc): Netlist {
  const issues: NetIssue[] = [];
  const elems: Elem[] = [];
  const refs = new Map<string, number>();

  for (const w of doc.wires) elems.push({ k: 'wire', id: w.id, a: w.a, b: w.b });
  for (const part of doc.parts) {
    const def = COMPONENT_BY_TYPE[part.type];
    if (!def) {
      issues.push({ code: 'UNKNOWN_TYPE', severity: 'error', partId: part.id, detail: part.type });
      continue;
    }
    refs.set(part.ref, (refs.get(part.ref) ?? 0) + 1);
    for (const { def: pd, at } of pinPositions(part)) {
      elems.push({ k: 'pin', pin: { partId: part.id, pinId: pd.id, ref: part.ref, pinName: pd.name, at, role: pd.role } });
    }
  }
  for (const [ref, n] of refs) if (n > 1) issues.push({ code: 'DUPLICATE_REF', severity: 'warning', detail: ref });
  for (const j of doc.junctions) elems.push({ k: 'junction', id: j.id, at: j.at });
  for (const l of doc.labels) elems.push({ k: 'label', id: l.id, at: l.at, name: l.name.trim() });

  const dsu = new DSU(elems.length);
  // point buckets: everything that has a location at a point (wire endpoints, pins, junctions, labels)
  const bucket = new Map<string, { at: Pt; ids: number[] }>();
  const addPt = (p: Pt, i: number) => {
    const k = ptKey(p);
    let b = bucket.get(k);
    if (!b) bucket.set(k, (b = { at: p, ids: [] }));
    b.ids.push(i);
  };
  elems.forEach((e, i) => {
    if (e.k === 'wire') {
      addPt(e.a, i);
      addPt(e.b, i);
    } else addPt(e.k === 'pin' ? e.pin.at : e.at, i);
  });
  // rule 1
  for (const b of bucket.values()) for (let k = 1; k < b.ids.length; k++) dsu.union(b.ids[0], b.ids[k]);

  // rule 2: special points on wire interiors (spatially indexed for axis-aligned wires)
  const byY = new Map<number, string[]>();
  const byX = new Map<number, string[]>();
  for (const [k, b] of bucket) {
    const ry = Math.round(b.at.y * 1000);
    const rx = Math.round(b.at.x * 1000);
    (byY.get(ry) ?? byY.set(ry, []).get(ry)!).push(k);
    (byX.get(rx) ?? byX.set(rx, []).get(rx)!).push(k);
  }
  /** wire index → bucket keys on its interior */
  const interiorHits = new Map<number, string[]>();
  elems.forEach((e, i) => {
    if (e.k !== 'wire') return;
    let cands: string[];
    if (Math.abs(e.a.y - e.b.y) < 1e-9) cands = byY.get(Math.round(e.a.y * 1000)) ?? [];
    else if (Math.abs(e.a.x - e.b.x) < 1e-9) cands = byX.get(Math.round(e.a.x * 1000)) ?? [];
    else cands = [...bucket.keys()];
    const hits: string[] = [];
    for (const k of cands) {
      const b = bucket.get(k)!;
      if (onSegmentInterior(b.at, e.a, e.b)) {
        hits.push(k);
        for (const j of b.ids) dsu.union(i, j);
      }
    }
    if (hits.length) interiorHits.set(i, hits);
  });

  // rule 4/5: labels, rails and grounds by name
  const nameGroups = new Map<string, number[]>();
  const groundElems: number[] = [];
  const domainElems = new Map<string, number[]>();
  const nameOf = new Map<number, string>();
  elems.forEach((e, i) => {
    if (e.k === 'label') {
      if (!e.name) return;
      if (GROUND_NAMES.has(e.name)) groundElems.push(i);
      else {
        nameOf.set(i, e.name);
        (nameGroups.get(e.name) ?? nameGroups.set(e.name, []).get(e.name)!).push(i);
      }
    } else if (e.k === 'pin') {
      const part = doc.parts.find((p) => p.id === e.pin.partId)!;
      if (part.type === 'ground') {
        const dom = String(part.params.domain ?? '').trim();
        if (!dom || GROUND_NAMES.has(dom)) groundElems.push(i);
        else (domainElems.get(dom) ?? domainElems.set(dom, []).get(dom)!).push(i);
      } else if (part.type === 'rail') {
        const nm = String(part.params.name ?? 'VCC').trim() || 'VCC';
        if (GROUND_NAMES.has(nm)) groundElems.push(i);
        else {
          nameOf.set(i, nm);
          (nameGroups.get(nm) ?? nameGroups.set(nm, []).get(nm)!).push(i);
        }
      }
    }
  });
  for (const g of [groundElems, ...nameGroups.values(), ...domainElems.values()]) for (let k = 1; k < g.length; k++) dsu.union(g[0], g[k]);

  // group
  const groups = new Map<number, number[]>();
  elems.forEach((_, i) => {
    const r = dsu.find(i);
    (groups.get(r) ?? groups.set(r, []).get(r)!).push(i);
  });
  const groundRoots = new Set(groundElems.map((i) => dsu.find(i)));
  const domainRoot = new Map<number, string>();
  for (const [dom, ids] of domainElems) domainRoot.set(dsu.find(ids[0]), dom);

  const nets: Net[] = [];
  const used = new Set<string>();
  const rootName = new Map<number, string>();
  // deterministic processing order: by smallest element signature
  const sortedRoots = [...groups.keys()].sort((a, b) => a - b);
  for (const r of sortedRoots) {
    const ids = groups.get(r)!;
    const net: Net = { name: '', ground: false, pins: [], wires: [], labels: [], junctions: [] };
    const names = new Set<string>();
    for (const i of ids) {
      const e = elems[i];
      if (e.k === 'wire') net.wires.push(e.id);
      else if (e.k === 'pin') net.pins.push(e.pin);
      else if (e.k === 'junction') net.junctions.push(e.id);
      else net.labels.push(e.id);
      const nm = nameOf.get(i);
      if (nm) names.add(nm);
    }
    net.pins.sort((a, b) => natCmp(a.ref, b.ref) || natCmp(a.pinId, b.pinId));
    let name: string;
    if (groundRoots.has(r)) {
      name = '0';
      net.ground = true;
      if (domainRoot.has(r))
        issues.push({ code: 'GROUND_DOMAIN_JOINED', severity: 'info', detail: domainRoot.get(r) });
    } else if (domainRoot.has(r)) {
      net.domain = domainRoot.get(r)!;
      name = `GND_${net.domain}`;
    } else if (names.size) {
      const list = [...names].sort(natCmp);
      name = list[0];
      if (list.length > 1) issues.push({ code: 'NET_MULTIPLE_NAMES', severity: 'info', net: name, detail: list.join(', ') });
    } else if (net.pins.length) {
      const p = net.pins[0];
      name = `${p.ref}:${p.pinName && p.pinName.length <= 6 ? p.pinName : p.pinId}`;
    } else if (net.wires.length) name = `W:${net.wires.sort()[0]}`;
    else if (net.junctions.length) name = `J:${net.junctions[0]}`;
    else name = `L:${net.labels[0]}`;
    if (used.has(name) && name !== '0') {
      let k = 2;
      while (used.has(`${name}~${k}`)) k++;
      name = `${name}~${k}`;
    }
    if (name === '0' && used.has('0')) {
      // two separate ground groups cannot happen (all grounds are united); keep defensive
      name = '0';
    }
    used.add(name);
    net.name = name;
    rootName.set(r, name);
    if (name === '0' && nets.some((n) => n.name === '0')) {
      const g = nets.find((n) => n.name === '0')!;
      g.pins.push(...net.pins);
      g.wires.push(...net.wires);
      g.labels.push(...net.labels);
      g.junctions.push(...net.junctions);
    } else nets.push(net);
  }

  const pinNet: Record<string, Record<string, string>> = {};
  const wireNet: Record<string, string> = {};
  elems.forEach((e, i) => {
    const nm = rootName.get(dsu.find(i))!;
    if (e.k === 'pin') (pinNet[e.pin.partId] ??= {})[e.pin.pinId] = nm;
    else if (e.k === 'wire') wireNet[e.id] = nm;
  });

  // ── issues ──
  // dangling wire ends and unattached labels
  const touchCount = (key: string, self: number): number => {
    const b = bucket.get(key)!;
    let n = b.ids.filter((j) => j !== self).length;
    // the same wire listed twice (zero-length wire) does not count
    for (const [wi, keys] of interiorHits) if (wi !== self && keys.includes(key)) n++;
    return n;
  };
  elems.forEach((e, i) => {
    if (e.k === 'wire') {
      for (const end of [e.a, e.b]) {
        const k = ptKey(end);
        if (touchCount(k, i) === 0) issues.push({ code: 'WIRE_DANGLING', severity: 'warning', at: end, wireId: e.id, net: wireNet[e.id] });
      }
    } else if (e.k === 'label') {
      if (touchCount(ptKey(e.at), i) === 0) issues.push({ code: 'LABEL_UNATTACHED', severity: 'warning', at: e.at, detail: e.name });
    } else if (e.k === 'junction') {
      if (touchCount(ptKey(e.at), i) === 0) issues.push({ code: 'JUNCTION_UNUSED', severity: 'info', at: e.at });
    }
  });
  // unconnected pins (alone on their net)
  for (const net of nets) {
    if (net.pins.length === 1 && net.wires.length === 0 && net.labels.length === 0) {
      const p = net.pins[0];
      const part = doc.parts.find((x) => x.id === p.partId)!;
      if (part.type === 'ground' || part.type === 'rail') {
        issues.push({ code: 'SYMBOL_UNCONNECTED', severity: 'info', partId: p.partId, net: net.name, at: p.at });
        continue;
      }
      if (part.type === 'scope.probe' && p.pinId === 'R') continue; // unconnected probe reference = ground
      if (/^NC$/i.test(p.pinName)) continue;
      const def = COMPONENT_BY_TYPE[part.type];
      issues.push({
        code: 'PIN_UNCONNECTED',
        severity: def?.digital || def?.pkg?.kind === 'dip' ? 'info' : 'warning',
        partId: p.partId,
        net: net.name,
        at: p.at,
        detail: `${p.ref}.${p.pinName || p.pinId}`,
      });
    }
  }
  // parts with every pin on one net (shorted)
  for (const part of doc.parts) {
    const pn = pinNet[part.id];
    if (!pn) continue;
    const vals = Object.values(pn);
    if (vals.length >= 2 && vals.every((v) => v === vals[0]) && part.type !== 'ground' && part.type !== 'rail')
      issues.push({ code: 'PART_SHORTED', severity: 'warning', partId: part.id, net: vals[0], detail: part.ref });
  }
  // wire crossings without junction (informational: they are NOT connected)
  const hWires: Array<{ i: number; y: number; x0: number; x1: number }> = [];
  const vWires: Array<{ i: number; x: number; y0: number; y1: number }> = [];
  elems.forEach((e, i) => {
    if (e.k !== 'wire') return;
    if (Math.abs(e.a.y - e.b.y) < 1e-9 && Math.abs(e.a.x - e.b.x) > 1e-9)
      hWires.push({ i, y: e.a.y, x0: Math.min(e.a.x, e.b.x), x1: Math.max(e.a.x, e.b.x) });
    else if (Math.abs(e.a.x - e.b.x) < 1e-9 && Math.abs(e.a.y - e.b.y) > 1e-9)
      vWires.push({ i, x: e.a.x, y0: Math.min(e.a.y, e.b.y), y1: Math.max(e.a.y, e.b.y) });
  });
  if (hWires.length * vWires.length < 250000) {
    for (const h of hWires)
      for (const v of vWires) {
        if (v.x > h.x0 + 1e-9 && v.x < h.x1 - 1e-9 && h.y > v.y0 + 1e-9 && h.y < v.y1 - 1e-9) {
          const k = ptKey({ x: v.x, y: h.y });
          if (!bucket.has(k)) {
            const wa = elems[h.i] as { id: string };
            const wb = elems[v.i] as { id: string };
            if (wireNet[wa.id] !== wireNet[wb.id])
              issues.push({ code: 'WIRE_CROSSING', severity: 'info', at: { x: v.x, y: h.y }, detail: `${wa.id}×${wb.id}` });
          }
        }
      }
  }

  // auto junction dots: points where ≥3 branch ends meet, or T on an interior
  const junctionDots: Pt[] = [];
  for (const [k, b] of bucket) {
    let branches = 0;
    for (const j of b.ids) {
      const e = elems[j];
      if (e.k === 'wire') branches += ptKey(e.a) === k && ptKey(e.b) === k ? 0 : 1;
      else if (e.k === 'pin') branches += 1;
    }
    for (const keys of interiorHits.values()) if (keys.includes(k)) branches += 2;
    if (branches >= 3 || b.ids.some((j) => elems[j].k === 'junction')) junctionDots.push(b.at);
  }

  const netByName = new Map(nets.map((n) => [n.name, n]));
  const netAt = (p: Pt): string | null => {
    const b = bucket.get(ptKey(p));
    if (b) return rootName.get(dsu.find(b.ids[0])) ?? null;
    for (let i = 0; i < elems.length; i++) {
      const e = elems[i];
      if (e.k === 'wire' && onSegmentInterior(p, e.a, e.b)) return rootName.get(dsu.find(i)) ?? null;
    }
    return null;
  };
  return { nets, netByName, pinNet, wireNet, issues, netAt, junctionDots };
}
